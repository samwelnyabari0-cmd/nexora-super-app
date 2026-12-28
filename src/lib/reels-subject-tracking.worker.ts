import { env, pipeline } from "@huggingface/transformers";

type Detection = {
  box: { xmin: number; ymin: number; xmax: number; ymax: number };
  label: string;
  score: number;
};
type WorkerRequest = { type: "frame"; id: number; bitmap: ImageBitmap };
type WorkerMessage =
  | { type: "progress"; value: number; label: string }
  | { type: "result"; id: number; detections: Detection[] }
  | { type: "error"; id: number; message: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerMessage) => void;
};

let detector: Promise<(input: ImageBitmap) => Promise<Detection[]>> | null = null;

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, bitmap } = event.data;
  try {
    env.useBrowserCache = true;
    env.allowLocalModels = false;
    if (!detector) {
      detector = pipeline("object-detection", "Xenova/yolos-tiny", {
        progress_callback: (progress: { status?: string; progress?: number }) => {
          scope.postMessage({
            type: "progress",
            value: Math.max(0, Math.min(100, Math.round(progress.progress ?? 0))),
            label: progress.status === "progress" ? "Downloading AI subject model…" : "Preparing on-device AI model…",
          });
        },
      }) as unknown as NonNullable<typeof detector>;
    }
    const detect = await detector;
    const detections = await detect(bitmap);
    scope.postMessage({ type: "result", id, detections: detections.filter((item) => item.score >= 0.2) });
  } catch (error) {
    scope.postMessage({
      type: "error",
      id,
      message: error instanceof Error ? error.message : "On-device subject detection failed.",
    });
  } finally {
    bitmap.close();
  }
};
