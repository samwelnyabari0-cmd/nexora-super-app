import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchStoryInteractiveStickers,
  fetchStoryStickerResponses,
  fetchStoryStickerResults,
  submitStoryStickerResponse,
  type StoryInteractiveSticker,
  type StoryStickerResponse,
  type StoryStickerResult,
} from "@/lib/story-interactions";

type Props = { storyId: string; ownerId: string; viewerId: string };

export function StoryStickerViewer({ storyId, ownerId, viewerId }: Props) {
  const isOwner = ownerId === viewerId;
  const [stickers, setStickers] = useState<StoryInteractiveSticker[]>([]);
  const [responses, setResponses] = useState<Record<string, StoryStickerResponse[]>>({});
  const [myResponses, setMyResponses] = useState<Record<string, StoryStickerResponse>>({});
  const [results, setResults] = useState<Record<string, StoryStickerResult[]>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const rows = await fetchStoryInteractiveStickers(storyId);
        if (!active) return;
        setStickers(rows);
        if (isOwner) {
          const responseRows = await Promise.all(rows.map((row) => fetchStoryStickerResponses(row.id)));
          if (!active) return;
          setResponses(Object.fromEntries(rows.map((row, index) => [row.id, responseRows[index]])));
          const resultRows = await Promise.all(rows.filter((row) => row.sticker_type !== "question").map((row) => fetchStoryStickerResults(row.id)));
          if (!active) return;
          const resultStickers = rows.filter((row) => row.sticker_type !== "question");
          setResults(Object.fromEntries(resultStickers.map((row, index) => [row.id, resultRows[index]])));
        } else if (rows.length) {
          const { data, error } = await (supabase as any)
            .from("story_sticker_responses")
            .select("id,sticker_id,responder_id,selected_option_index,answer_text,is_correct,created_at")
            .eq("responder_id", viewerId)
            .in("sticker_id", rows.map((row) => row.id));
          if (error) throw error;
          if (active) setMyResponses(Object.fromEntries((data ?? []).map((row: StoryStickerResponse) => [row.sticker_id, row])));
        }
      } catch (error) {
        if (active) console.warn("Story stickers could not be loaded:", error);
      }
    };
    void load();
    return () => { active = false; };
  }, [storyId, ownerId, viewerId, isOwner]);

  const submit = async (sticker: StoryInteractiveSticker, optionIndex?: number) => {
    setBusy(sticker.id);
    try {
      await submitStoryStickerResponse({
        stickerId: sticker.id,
        selectedOptionIndex: optionIndex ?? null,
        answerText: sticker.sticker_type === "question" ? answers[sticker.id] ?? "" : null,
      });
      const { data, error } = await (supabase as any)
        .from("story_sticker_responses")
        .select("id,sticker_id,responder_id,selected_option_index,answer_text,is_correct,created_at")
        .eq("sticker_id", sticker.id)
        .eq("responder_id", viewerId)
        .single();
      if (error) throw error;
      setMyResponses((current) => ({ ...current, [sticker.id]: data }));
      if (sticker.sticker_type !== "question") {
        setResults((current) => ({ ...current, [sticker.id]: awaitResultsPlaceholder }));
        const counts = await fetchStoryStickerResults(sticker.id);
        setResults((current) => ({ ...current, [sticker.id]: counts }));
      }
      toast.success(sticker.sticker_type === "question" ? "Your answer was sent." : "Your vote was recorded.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit your response.");
    } finally {
      setBusy(null);
    }
  };

  if (!stickers.length) return null;
  return <div className="absolute inset-x-3 bottom-28 z-10 mx-auto max-h-56 max-w-md space-y-2 overflow-y-auto">
    {stickers.map((sticker) => {
      const mine = myResponses[sticker.id];
      const counts = results[sticker.id] ?? [];
      const total = counts.reduce((sum, row) => sum + row.response_count, 0);
      const ownerResponses = responses[sticker.id] ?? [];
      return <section key={sticker.id} className="rounded-2xl bg-white/95 p-3 text-zinc-950 shadow-xl">
        <p className="mb-2 text-center text-sm font-bold">{sticker.prompt}</p>
        {sticker.sticker_type === "question" ? isOwner
          ? <div className="space-y-1">{ownerResponses.length ? ownerResponses.map((response) => <p key={response.id} className="rounded-lg bg-zinc-100 p-2 text-xs">{response.answer_text}</p>) : <p className="text-center text-xs text-zinc-500">No answers yet.</p>}</div>
          : mine ? <p className="text-center text-xs text-zinc-600">Your answer was sent: {mine.answer_text}</p>
          : <div className="flex gap-2"><input value={answers[sticker.id] ?? ""} onChange={(event) => setAnswers((current) => ({ ...current, [sticker.id]: event.target.value }))} maxLength={1000} placeholder="Write your answer…" className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-xs" /><Button type="button" size="sm" disabled={busy === sticker.id || !(answers[sticker.id] ?? "").trim()} onClick={() => void submit(sticker)}>Send</Button></div>
          : <div className="space-y-1.5">{sticker.options.map((option, index) => {
            const count = counts.find((row) => row.option_index === index)?.response_count ?? 0;
            const chosen = mine?.selected_option_index === index;
            return <button key={index} type="button" disabled={isOwner || !!mine || busy === sticker.id} onClick={() => void submit(sticker, index)} className={"flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs " + (chosen ? "border-violet-600 bg-violet-100" : "border-zinc-200 bg-white")}>
              <span>{option}{chosen ? " · Your choice" : ""}</span>
              {mine || isOwner ? <span className="font-semibold">{total ? Math.round(count / total * 100) : 0}%</span> : null}
            </button>;
          })}</div>}
        {sticker.sticker_type === "quiz" && mine && <p className={"mt-2 text-center text-xs font-semibold " + (mine.is_correct ? "text-emerald-700" : "text-rose-700")}>{mine.is_correct ? "Correct answer!" : "Not quite — try again next time."}</p>}
        {(isOwner || mine) && sticker.sticker_type !== "question" && <p className="mt-1 text-center text-[10px] text-zinc-500">{total} response{total === 1 ? "" : "s"}</p>}
      </section>;
    })}
  </div>;
}

const awaitResultsPlaceholder: StoryStickerResult[] = [];
