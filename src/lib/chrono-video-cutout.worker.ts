import { env, pipeline } from "@huggingface/transformers";

type WorkerRequest = { type: "frame"; bitmap: ImageBitmap };
type WorkerMessage =
  | { type: "progress"; value: number; label: string }
  | { type: "result"; blob: Blob }
  | { type: "error"; message: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerMessage) => void;
};

let segmenter: Promise<(input: ImageBitmap) => Promise<Array<{ toBlob: () => Promise<Blob> }>>> | null = null;

workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const bitmap = event.data.bitmap;
  try {
    env.useBrowserCache = true;
    env.allowLocalModels = false;
    if (!segmenter) {
      segmenter = pipeline("background-removal", "Xenova/modnet", {
        progress_callback: (progress: { status?: string; progress?: number }) => {
          workerScope.postMessage({
            type: "progress",
            value: Math.max(0, Math.min(100, Math.round(progress.progress ?? 0))),
            label: progress.status === "progress" ? "Downloading cutout model in worker…" : "Preparing cutout model…",
          } satisfies WorkerMessage);
        },
      }) as unknown as NonNullable<typeof segmenter>;
    }
    const removeBackground = await segmenter;
    const result = await removeBackground(bitmap);
    if (!result[0]) throw new Error("The portrait model did not return a cutout.");
    const blob = await result[0].toBlob();
    workerScope.postMessage({ type: "result", blob } satisfies WorkerMessage);
  } catch (error) {
    workerScope.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Video segmentation failed.",
    } satisfies WorkerMessage);
  } finally {
    bitmap.close();
  }
};
