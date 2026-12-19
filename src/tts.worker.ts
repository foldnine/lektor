/// <reference lib="webworker" />
import { KokoroTTS } from "kokoro-js";
import { env } from "@huggingface/transformers";
import { alignWords, phonemeWords, type WordTiming } from "./lib/words";
import { phonemize } from "./lib/g2p";
import { LANGUAGES, voiceLang } from "./lib/languages";
import espeakData from "./vendor/espeak-data.bin?url";
import { FILES, PACKAGE_SIZE } from "./vendor/espeak-data";
// Bundle the ONNX runtime with the app so nothing loads from a CDN.
import ortMjs from "../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url";
import ortWasm from "../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url";

env.backends.onnx.wasm!.wasmPaths = { mjs: ortMjs, wasm: ortWasm };

// Ship the voices with the app. kokoro-js downloads each voice from Hugging Face
// the first time it is used, which breaks offline use; serve the bundled copy instead.
const bundledVoices = import.meta.glob(
  // Keep in step with VOICES in lib/voices.ts.
  "../node_modules/kokoro-js/voices/{af_heart,af_bella,af_nicole,af_sarah,af_nova,am_michael,am_fenrir,am_puck,am_adam,bf_emma,bf_isabella,bm_george,bm_fable,bm_lewis,ef_dora,em_alex,ff_siwis,if_sara,im_nicola,pf_dora,pm_alex,hf_alpha,hf_beta,hm_omega,hm_psi}.bin",
  { query: "?url", import: "default", eager: true },
) as Record<string, string>;
const voiceUrl = new Map(
  Object.entries(bundledVoices).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -4), url]),
);
const networkFetch = self.fetch.bind(self);
self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const local = /\/voices\/([a-z]{2}_[a-z]+)\.bin$/.exec(href)?.[1];
  return networkFetch(local && voiceUrl.has(local) ? voiceUrl.get(local)! : input, init);
};

// WebKitGTK (Linux desktop app) stalls with multi-threaded WASM; run single-threaded there.
const ua = self.navigator.userAgent;
if (/Linux/.test(ua) && /AppleWebKit/.test(ua) && !/Chrome|Chromium/.test(ua)) {
  env.backends.onnx.wasm!.numThreads = 1;
}

// The "timestamped" export is the same model with one more output: how long
// each input token is spoken, which gives word timings for the highlight.
const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";

export type WorkerIn =
  | { type: "load" }
  | { type: "generate"; id: number; text: string; voice: string; speed: number }
  | { type: "cancel"; ids?: number[] };

export type WorkerOut =
  | { type: "progress"; loaded: number; total: number }
  | { type: "status"; text: string }
  | { type: "ready"; device: string }
  | { type: "audio"; id: number; audio: Float32Array; sampleRate: number; words: WordTiming[] }
  | { type: "error"; id?: number; message: string };

let tts: KokoroTTS | null = null;
let timing: { ids: ArrayLike<number | bigint>; durations: ArrayLike<number> } | null = null;
const lastTiming = () => timing;
let loading: Promise<void> | null = null;
const queue: Extract<WorkerIn, { type: "generate" }>[] = [];
let busy = false;
const post = (m: WorkerOut, transfer: Transferable[] = []) => self.postMessage(m, transfer);

type Adapter = {
  isFallbackAdapter?: boolean;
  info?: { vendor?: string; architecture?: string; description?: string; isFallbackAdapter?: boolean };
};

async function pickDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const gpu = (self.navigator as unknown as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
    const adapter = gpu ? await gpu.requestAdapter() : null;
    if (!adapter) return "wasm";
    const info = adapter.info ?? {};
    const label = `${info.vendor ?? ""} ${info.architecture ?? ""} ${info.description ?? ""}`;
    // Software "GPUs" (llvmpipe, SwiftShader) are far slower than WASM on the CPU.
    if (adapter.isFallbackAdapter || info.isFallbackAdapter || /llvmpipe|lavapipe|swiftshader|software/i.test(label)) {
      return "wasm";
    }
    return "webgpu";
  } catch {
    return "wasm";
  }
}

/**
 * fp32 is the fastest model on WASM too: ORT's int8 kernels are slow, so q8 runs
 * ~1.8-2.5x slower than fp32 and fp16 slower still (measured on an i5-13400F).
 * q8 is kept only for small machines, where the 330 MB fp32 model would strain
 * memory. Leave numThreads at ORT's default (4): 8 threads was measurably slower
 * on a hybrid P/E-core CPU.
 */
function pickDtype(device: "webgpu" | "wasm"): "fp32" | "q8" {
  if (device === "webgpu") return "fp32";
  const cores = self.navigator.hardwareConcurrency ?? 0;
  const memory = (self.navigator as unknown as { deviceMemory?: number }).deviceMemory;
  return cores >= 4 && (memory === undefined || memory >= 4) ? "fp32" : "q8";
}

/**
 * Load ONNX Runtime's threaded module from a blob URL. It starts its worker threads
 * from its own URL, and the Windows desktop app (WebView2) can't start a worker from
 * the app's asset URLs inside another worker: the threads never started and the
 * engine hung at startup. Workers made from blob URLs start fine everywhere.
 */
async function runtimeFromBlob() {
  try {
    const code = await (await networkFetch(ortMjs)).blob();
    const mjs = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    env.backends.onnx.wasm!.wasmPaths = { mjs, wasm: new URL(ortWasm, self.location.href).href };
  } catch {
    // Keep the plain URLs; they work in browsers.
  }
}

function load() {
  loading ??= (async () => {
    await runtimeFromBlob();
    const device = await pickDevice();
    const dtype = pickDtype(device);
    post({ type: "status", text: "Starting the voice engine…" });
    const files = new Map<string, { loaded: number; total: number }>();
    tts = await KokoroTTS.from_pretrained(MODEL, {
      dtype,
      device,
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status !== "progress" || !p.file) return;
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
        let loaded = 0;
        let total = 0;
        files.forEach((f) => ((loaded += f.loaded), (total += f.total)));
        post({ type: "progress", loaded, total });
      },
    });
    // Keep the token durations of the last run; kokoro-js only returns the audio.
    type Run = (inputs: { input_ids: { data: ArrayLike<number | bigint> } }) => Promise<{
      durations?: { data: ArrayLike<number> };
    }>;
    const patched = tts as unknown as { model: Run };
    const run = patched.model;
    patched.model = async (inputs) => {
      const out = await run(inputs);
      timing = out.durations ? { ids: inputs.input_ids.data, durations: out.durations.data } : null;
      return out;
    };
    post({ type: "status", text: "Getting the voice ready…" });
    await tts.generate("Ready.", { voice: "af_heart" });
    post({ type: "ready", device });
  })().catch((e) => {
    loading = null;
    post({ type: "error", message: `Couldn't load the voice model: ${e?.message ?? e}` });
    throw e;
  });
  return loading;
}

/**
 * eSpeak NG, for the languages kokoro-js can't phonemize. Loaded the first time
 * one of them is read. Its data package is rebuilt from the slim file made by
 * scripts/espeak-data.mjs: each file goes back to its offset, the rest stays empty.
 */
let espeak: Promise<(voice: string, text: string) => string> | null = null;
function loadEspeak() {
  espeak ??= (async () => {
    const [{ default: init }, slim] = await Promise.all([
      import("@echogarden/espeak-ng-emscripten"),
      networkFetch(espeakData).then((r) => r.arrayBuffer()),
    ]);
    const pkg = new Uint8Array(PACKAGE_SIZE);
    for (const [start, length, at] of FILES) pkg.set(new Uint8Array(slim, at, length), start);
    const module = await init({ getPreloadedPackage: () => pkg.buffer });
    const worker = new module.eSpeakNGWorker();
    let current = "";
    return (voice: string, text: string) => {
      if (voice !== current) worker.set_voice((current = voice));
      return worker.synthesize_ipa(text).ipa;
    };
  })().catch((e) => {
    espeak = null;
    throw e;
  });
  return espeak;
}

async function speak(text: string, voice: string, speed: number) {
  const lang = LANGUAGES[voiceLang(voice)];
  if (!lang.espeak) return tts!.generate(text, { voice: voice as never, speed });
  const ipa = await loadEspeak();
  const phonemes = phonemize((t) => ipa(lang.espeak!, t), text);
  const { input_ids } = tts!.tokenizer(phonemes, { truncation: true });
  return tts!.generate_from_ids(input_ids, { voice: voice as never, speed });
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const job = queue.shift()!;
      try {
        await load();
        timing = null;
        const out = await speak(job.text, job.voice, job.speed);
        const audio = out.audio as Float32Array;
        const seconds = audio.length / out.sampling_rate;
        const t = lastTiming();
        const words = t ? alignWords(job.text, phonemeWords(t.ids, t.durations, seconds)) : [];
        post({ type: "audio", id: job.id, audio, sampleRate: out.sampling_rate, words }, [audio.buffer]);
      } catch (e) {
        post({ type: "error", id: job.id, message: String((e as Error)?.message ?? e) });
      }
    }
  } finally {
    busy = false;
  }
}

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  if (msg.type === "load") load().catch(() => {});
  else if (msg.type === "generate") {
    queue.push(msg);
    pump();
  } else if (msg.type === "cancel") {
    if (!msg.ids) queue.length = 0;
    else {
      const drop = new Set(msg.ids);
      for (let i = queue.length - 1; i >= 0; i--) if (drop.has(queue[i].id)) queue.splice(i, 1);
    }
  }
};
