import { env, pipeline } from "@huggingface/transformers";

type WorkerRequest = { audio: Float32Array; sampleRate: number };
type WorkerMessage =
  | { type: "progress"; value: number; label: string }
  | { type: "result"; chunks: Array<{ text: string; start: number; end: number }> }
  | { type: "error"; message: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerMessage) => void;
};
let transcriber: Promise<unknown> | null = null;

workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  try {
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    if (!transcriber) {
      transcriber = pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny", {
        dtype: "q8",
        device: "wasm",
        progress_callback: (progress: { status?: string; progress?: number }) => {
          const value = Math.max(0, Math.min(100, Math.round(progress.progress ?? 0)));
          workerScope.postMessage({
            type: "progress",
            value,
            label:
              progress.status === "progress"
                ? "Downloading speech model"
                : "Preparing speech model",
          } satisfies WorkerMessage);
        },
      });
    }
    const recognize = (await transcriber) as (
      audio: Float32Array,
      options: {
        sampling_rate: number;
        chunk_length_s: number;
        stride_length_s: number;
        return_timestamps: boolean;
      },
    ) => Promise<{
      text?: string;
      chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
    }>;
    workerScope.postMessage({
      type: "progress",
      value: 100,
      label: "Transcribing speech on this device",
    } satisfies WorkerMessage);
    const result = await recognize(event.data.audio, {
      sampling_rate: event.data.sampleRate,
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    });
    const chunks = (result.chunks ?? [])
      .map((chunk: { text?: string; timestamp?: [number | null, number | null] }) => ({
        text: (chunk.text ?? "").trim(),
        start: Math.max(0, chunk.timestamp?.[0] ?? 0),
        end: Math.max(0, chunk.timestamp?.[1] ?? 0),
      }))
      .filter((chunk: { text: string; start: number; end: number }) => chunk.text.length > 0);
    if (!chunks.length && result.text?.trim()) {
      workerScope.postMessage({
        type: "result",
        chunks: [
          {
            text: result.text.trim(),
            start: 0,
            end: event.data.audio.length / event.data.sampleRate,
          },
        ],
      } satisfies WorkerMessage);
      return;
    }
    workerScope.postMessage({ type: "result", chunks } satisfies WorkerMessage);
  } catch (error) {
    workerScope.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Speech transcription failed.",
    } satisfies WorkerMessage);
  }
};
