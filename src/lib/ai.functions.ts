import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

// Free AI via Groq (OpenAI-compatible API). Add GROQ_API_KEY in Vercel -> Settings -> Environment Variables.
// Optional: set GROQ_MODEL to force one specific model. Otherwise the best available model is picked automatically.
const GROQ_URL = "https://api.groq.com/openai/v1";
const CHAT_PREFERENCE = [
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
  "qwen/qwen3-32b",
  "llama-3.1-8b-instant",
];
const STT_PREFERENCE = ["whisper-large-v3-turbo", "whisper-large-v3"];

type Msg = { role: "user" | "assistant"; content: string };

type AiOperation = "auto_captions" | "translate_captions" | "edit_plan" | "transcription" | "caption_generation" | "summarization";
type AiJobStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";
type AiJobContext = { supabase: SupabaseClient<Database>; userId: string };

async function createAiJob(context: AiJobContext, operation: AiOperation, metadata: Json): Promise<string> {
  const { data, error } = await context.supabase
    .from("ai_processing_jobs")
    .insert({
      owner_id: context.userId,
      operation,
      status: "processing",
      progress: 5,
      stage: "Preparing approved request",
      metadata,
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[AI] Could not create processing job", error);
    throw new Error("AI processing could not be safely started. Please try again.");
  }
  return data.id;
}

async function updateAiJob(
  context: AiJobContext,
  id: string,
  patch: { status?: AiJobStatus; progress?: number; stage?: string; error_code?: string | null },
): Promise<void> {
  const terminal = patch.status === "completed" || patch.status === "failed" || patch.status === "cancelled";
  const { error } = await context.supabase
    .from("ai_processing_jobs")
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
      ...(terminal ? { completed_at: new Date().toISOString() } : {}),
    })
    .eq("id", id)
    .eq("owner_id", context.userId);
  if (error) console.error("[AI] Could not update processing job", error);
}

class AiError extends Error {
  constructor(
    public kind: "missing_key" | "rate_limit" | "auth" | "no_model" | "failed",
    message: string,
  ) {
    super(message);
  }
}

function friendly(e: unknown): string {
  console.error("AI request failed", e);
  if (e instanceof AiError) {
    if (e.kind === "missing_key") return "AI is not set up yet. Add GROQ_API_KEY in your Vercel settings.";
    if (e.kind === "rate_limit") return "AI is busy right now. Please wait a moment and try again.";
    if (e.kind === "auth") return "The AI key was rejected. Check GROQ_API_KEY in your Vercel settings.";
    if (e.kind === "no_model") return "No AI model is available for this key right now.";
  }
  return "AI request failed. Please try again.";
}

function apiKey(): string {
  const key = process.env["GROQ_API_KEY"];
  if (!key) throw new AiError("missing_key", "GROQ_API_KEY is not set");
  return key;
}

async function groqFetch(path: string, init: RequestInit): Promise<Response> {
  const res = await fetch(`${GROQ_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${apiKey()}`, ...(init.headers ?? {}) },
  });
  if (res.ok) return res;
  const body = await res.text().catch(() => "");
  if (res.status === 429) throw new AiError("rate_limit", body);
  if (res.status === 401 || res.status === 403) throw new AiError("auth", body);
  if (res.status === 404 || /model_not_found|decommissioned/i.test(body)) throw new AiError("no_model", body);
  throw new AiError("failed", `${res.status} ${body}`);
}

let modelCache: { at: number; ids: string[] } | null = null;

/** Asks Groq which models this key can use right now (cached for 10 minutes). */
async function availableModels(signal?: AbortSignal): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 10 * 60 * 1000) return modelCache.ids;
  const res = await groqFetch("/models", { method: "GET", signal });
  const json = (await res.json()) as { data?: Array<{ id: string; active?: boolean }> };
  const ids = (json.data ?? []).filter((m) => m.active !== false).map((m) => m.id);
  modelCache = { at: Date.now(), ids };
  return ids;
}

async function chatCandidates(signal?: AbortSignal): Promise<string[]> {
  const ids = await availableModels(signal);
  const usable = ids.filter((id) => !/whisper|tts|guard|safeguard|orpheus|embed|compound/i.test(id));
  const override = process.env["GROQ_MODEL"];
  const ordered = [
    ...(override ? [override] : []),
    ...CHAT_PREFERENCE.filter((id) => usable.includes(id)),
    ...usable,
  ];
  return [...new Set(ordered)].slice(0, 4);
}

async function chat(model: string, instructions: string, input: Msg[], signal?: AbortSignal): Promise<string> {
  const res = await groqFetch("/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.6,
      max_tokens: 2000,
      messages: [{ role: "system", content: instructions }, ...input],
    }),
    signal,
  });
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AiError("failed", "Empty AI response");
  return text;
}

async function run(instructions: string, input: Msg[], signal?: AbortSignal) {
  const models = await chatCandidates(signal);
  if (!models.length) throw new AiError("no_model", "No chat models available");
  let lastError: unknown;
  for (const model of models) {
    try {
      return await chat(model, instructions, input, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e;
      // A missing or rejected key will fail on every model, so stop right away.
      if (e instanceof AiError && (e.kind === "missing_key" || e.kind === "auth")) throw e;
      console.warn(`AI model ${model} failed; trying the next one`, e);
    }
  }
  throw lastError;
}

const COMPANION = `You are NEXORA's AI companion inside a Kenyan super-app (feeds, messages, maps, wallet, live, clubs, hub tools).
Be concise, warm and practical. Use markdown. Never claim to perform payments, send messages, or access live location; explain where in the app the user can do it.`;

export const aiChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { messages: Msg[] }) => {
    const messages = (d?.messages ?? [])
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-30)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
    if (!messages.length) throw new Error("Empty conversation");
    return { messages };
  })
  .handler(async ({ data }) => {
    try {
      return { text: await run(COMPANION, data.messages), error: null as string | null };
    } catch (e) {
      return { text: "", error: friendly(e) };
    }
  });

const TASKS = {
  summarize: `Summarize the user's content. Return markdown with sections: **Summary** (2-4 sentences), **Action items** (bullets), **Tags** (5-8 #hashtags on one line). If the content is only a URL, say you cannot open links and ask them to paste the text.`,
  caption: `You are a creator copilot. From the user's idea, return markdown with: **3 titles**, **Caption** (under 150 words), **Hashtags** (8-12), **Hook ideas** (3 one-line opening hooks for a short video).`,
  edit: `You are NEXORA Edits AI, an expert short-form video editor. The user supplies timeline metadata only, not actual pixels or audio. Recommend a tasteful edit based only on the supplied filenames, durations, aspect ratio and track metadata. Return ONLY one valid JSON object with keys: effect (none|mono|sepia|blur|vivid), brightness (0.7-1.3), contrast (0.7-1.4), saturation (0.6-1.5), scale (0.9-1.35), rotation (-8 to 8), motion (none|zoom-in|zoom-out|rotate), mask (none|circle|diamond|rounded), caption (short optional overlay text), rationale (one concise sentence). Never invent scene contents, spoken words, or claim to have analyzed the media. Keep the look suitable for the requested aspect ratio.`,
  translate: `Translate the supplied text into {language}. Preserve meaning, names, numbers, tone and formatting. Return only the translation; do not add explanations or invented context.`,
} as const;

export const aiTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { task: keyof typeof TASKS; text: string; language?: string }) => {
    if (!(d?.task in TASKS)) throw new Error("Unknown task");
    const text = String(d.text ?? "")
      .trim()
      .slice(0, 20000);
    if (!text) throw new Error("Nothing to process");
    const language = String(d.language ?? "Swahili").trim().slice(0, 40);
    if (d.task === "translate" && !/^[\p{L}\p{M}][\p{L}\p{M}\s-]{1,39}$/u.test(language)) {
      throw new Error("Choose a valid target language");
    }
    return { task: d.task, text, language };
  })
  .handler(async ({ data, signal, context }) => {
    const jobContext = context as unknown as AiJobContext;
    let jobId: string | null = null;
    try {
      const operation: AiOperation | null =
        data.task === "translate" ? "translate_captions" :
        data.task === "edit" ? "edit_plan" :
        data.task === "caption" ? "caption_generation" :
        data.task === "summarize" ? "summarization" : null;
      if (operation) {
        const metadata: Json = {
          input_chars: data.text.length,
          ...(data.task === "translate" ? { target_language: data.language } : {}),
        };
        jobId = await createAiJob(jobContext, operation, metadata);
        await updateAiJob(jobContext, jobId, { progress: 28, stage: "Sending approved text to AI" });
      }
      const instructions = data.task === "translate"
        ? TASKS.translate.replace("{language}", data.language)
        : TASKS[data.task];
      const text = await run(instructions, [{ role: "user", content: data.text }], signal);
      if (jobId) await updateAiJob(jobContext, jobId, { status: "completed", progress: 100, stage: "Completed" });
      return { text, error: null as string | null };
    } catch (e) {
      if (jobId) {
        await updateAiJob(jobContext, jobId, {
          status: signal?.aborted ? "cancelled" : "failed",
          stage: signal?.aborted ? "Cancelled" : "Failed",
          error_code: signal?.aborted ? "cancelled" : e instanceof AiError ? e.kind : "failed",
        });
      }
      return { text: "", error: friendly(e) };
    }
  });

export const aiTranscribe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: FormData) => {
    if (!(d instanceof FormData)) throw new Error("Expected form data");
    const f = d.get("file");
    if (!(f instanceof Blob) || f.size === 0 || !f.type.startsWith("audio/")) throw new Error("Choose an audio recording to transcribe.");
    if (f.size > 20 * 1024 * 1024) throw new Error("Audio too large (max 20 MB)");
    const includeSummary = d.get("includeSummary") !== "false";
    return { file: f, includeSummary };
  })
  .handler(async ({ data, signal, context }) => {
    const jobContext = context as unknown as AiJobContext;
    let jobId: string | null = null;
    try {
      // Audio is streamed through this request only. We persist job metadata, never the audio or transcript.
      jobId = await createAiJob(
        jobContext,
        data.includeSummary ? "transcription" : "auto_captions",
        { audio_bytes: data.file.size, include_summary: data.includeSummary },
      );
      await updateAiJob(jobContext, jobId, { progress: 18, stage: "Preparing temporary audio" });
      const blob = data.file as Blob;
      const file =
        blob instanceof File
          ? blob
          : new File([blob], "voice.webm", { type: blob.type || "audio/webm" });
      const form = new FormData();
      form.append("file", file);
      const ids = await availableModels(signal);
      const sttModel = STT_PREFERENCE.find((id) => ids.includes(id)) ?? ids.find((id) => /whisper/i.test(id));
      if (!sttModel) throw new AiError("no_model", "No speech model available");
      form.append("model", sttModel);
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "segment");
      await updateAiJob(jobContext, jobId, { progress: 42, stage: "Transcribing approved audio with phrase timing" });
      const res = await groqFetch("/audio/transcriptions", { method: "POST", body: form, signal });
      const payload = (await res.json()) as { text?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
      const transcript = payload.text ?? "";
      const segments = (payload.segments ?? []).filter((segment) => typeof segment.start === "number" && typeof segment.end === "number" && typeof segment.text === "string").map((segment) => ({ start: segment.start as number, end: segment.end as number, text: (segment.text ?? "").trim() })).filter((segment) => segment.text.length > 0);
      if (!transcript.trim()) {
        await updateAiJob(jobContext, jobId, { status: "completed", progress: 100, stage: "No speech detected" });
        return { transcript: "", segments: [], summary: "", error: "No speech detected." };
      }
      if (data.includeSummary) await updateAiJob(jobContext, jobId, { progress: 82, stage: "Summarizing transcript" });
      const summary = data.includeSummary
        ? await run(TASKS.summarize, [{ role: "user", content: transcript }], signal)
        : "";
      await updateAiJob(jobContext, jobId, { status: "completed", progress: 100, stage: "Completed" });
      return { transcript, segments, summary, error: null as string | null };
    } catch (e) {
      if (jobId) {
        await updateAiJob(jobContext, jobId, {
          status: signal?.aborted ? "cancelled" : "failed",
          stage: signal?.aborted ? "Cancelled" : "Failed",
          error_code: signal?.aborted ? "cancelled" : e instanceof AiError ? e.kind : "failed",
        });
      }
      return { transcript: "", segments: [], summary: "", error: friendly(e) };
    }
  });


export type AiVideoGenerationQuota = {
  tier: "free" | "pro" | "studio";
  daily_limit: number;
  used: number;
  reserved: number;
  remaining: number;
  usage_date: string;
  resets_at: string;
};

/**
 * Reads the server-calculated AI video allowance. The database derives the
 * allowance from the active, payment-verified subscription row; no client
 * supplied tier is trusted. Provider generation itself remains unavailable
 * until a server-side provider credential is configured.
 */
export const getAiVideoGenerationQuota = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(() => ({}))
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const userId = (context as unknown as { userId: string }).userId;
    const { data, error } = await admin.rpc("get_ai_video_generation_quota", {
      p_user_id: userId,
    });
    if (error || !data) {
      console.error("[AI Video] Could not read daily generation quota", error);
      throw new Error("AI video quota is temporarily unavailable.");
    }
    return data as AiVideoGenerationQuota;
  });
