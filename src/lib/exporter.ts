import { Mp3Encoder } from "@breezystack/lamejs";
import type { Engine } from "./engine";
import { speakable, type Paragraph } from "./sentences";

/**
 * Render a whole document to one MP3: sentence by sentence, with short pauses
 * between sentences and longer ones between paragraphs.
 */
export async function exportMp3(
  engine: Engine,
  paragraphs: Paragraph[],
  voice: string,
  speed: number,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const total = paragraphs.reduce((n, p) => n + p.sentences.length, 0);
  let encoder: Mp3Encoder | null = null;
  let rate = 24000;
  const chunks: Uint8Array[] = [];
  let done = 0;

  const write = (samples: Float32Array) => {
    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    for (let i = 0; i < pcm.length; i += 1152) {
      const out = encoder!.encodeBuffer(pcm.subarray(i, i + 1152));
      if (out.length) chunks.push(new Uint8Array(out));
    }
  };

  for (const p of paragraphs) {
    for (const s of p.sentences) {
      if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");
      const job = engine.synth(speakable(s.text), voice, speed);
      const onAbort = () => engine.cancel([job.id]);
      signal.addEventListener("abort", onAbort, { once: true });
      const clip = await job.clip.finally(() => signal.removeEventListener("abort", onAbort));
      if (!encoder) {
        rate = clip.sampleRate;
        encoder = new Mp3Encoder(1, rate, 96);
      }
      write(clip.audio);
      write(new Float32Array(Math.round(rate * 0.15)));
      onProgress(++done, total);
    }
    if (encoder) write(new Float32Array(Math.round(rate * 0.35)));
  }
  if (!encoder) throw new Error("Nothing to export");
  const tail = encoder.flush();
  if (tail.length) chunks.push(new Uint8Array(tail));

  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
