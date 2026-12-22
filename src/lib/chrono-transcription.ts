export type ChronoTranscriptChunk = { text: string; start: number; end: number };
export type ChronoTranscriptionProgress = { value: number; label: string };

export async function decodeChronoAudio(file: Blob): Promise<Float32Array> {
  const AudioContextConstructor = window.AudioContext;
  if (!AudioContextConstructor) throw new Error("Audio decoding is not supported in this browser.");
  const context = new AudioContextConstructor();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration > 600)
      throw new Error("For mobile performance, transcribe clips up to 10 minutes at a time.");
    const length = Math.ceil(decoded.duration * 16_000);
    const offline = new OfflineAudioContext(1, length, 16_000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  } finally {
    await context.close();
  }
}

export function transcribeChronoAudio(
  audio: Float32Array,
  onProgress?: (progress: ChronoTranscriptionProgress) => void,
): Promise<ChronoTranscriptChunk[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./chrono-transcription.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<
        | { type: "progress"; value: number; label: string }
        | { type: "result"; chunks: ChronoTranscriptChunk[] }
        | { type: "error"; message: string }
      >,
    ) => {
      if (event.data.type === "progress")
        onProgress?.({ value: event.data.value, label: event.data.label });
      if (event.data.type === "result") {
        worker.terminate();
        resolve(event.data.chunks);
      }
      if (event.data.type === "error") {
        worker.terminate();
        reject(new Error(event.data.message));
      }
    };
    worker.onerror = () => {
      worker.terminate();
      reject(
        new Error(
          "The speech model could not start. Check your connection and browser memory, then try again.",
        ),
      );
    };
    worker.postMessage({ audio, sampleRate: 16_000 }, [audio.buffer]);
  });
}

export function splitChronoTranscript(
  chunks: ChronoTranscriptChunk[],
  clipStart: number,
  clipEnd: number,
  mediaOffset = 0,
): Array<{ text: string; start: number; duration: number }> {
  const valid = chunks
    .map((chunk) => ({
      text: chunk.text.trim(),
      start: Math.max(0, chunk.start),
      end: Math.max(chunk.start, chunk.end),
    }))
    .filter((chunk) => chunk.text.length > 0 && chunk.end > chunk.start);
  return valid
    .filter((chunk) => chunk.end > mediaOffset)
    .map((chunk) => {
      const start = Math.max(clipStart, clipStart + chunk.start - mediaOffset);
      const end = Math.min(clipEnd, clipStart + chunk.end - mediaOffset);
      return { text: chunk.text, start, duration: end - start };
    })
    .filter((chunk) => chunk.start < clipEnd && chunk.duration > 0);
}
