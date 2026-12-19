import type { WorkerIn, WorkerOut } from "../tts.worker";
import type { WordTiming } from "./words";

/** Audio for one piece of text, with when each of its words is heard. */
export type Clip = { audio: Float32Array; sampleRate: number; words: WordTiming[] };

export class AbortedError extends Error {
  constructor() {
    super("aborted");
  }
}

type Listener = {
  progress?: (loaded: number, total: number) => void;
  status?: (text: string) => void;
  ready?: (device: string) => void;
  error?: (message: string) => void;
};

/** Thin client around the TTS web worker. */
export class Engine {
  private worker = new Worker(new URL("../tts.worker.ts", import.meta.url), { type: "module" });
  private nextId = 1;
  private pending = new Map<number, { resolve: (c: Clip) => void; reject: (e: Error) => void }>();
  ready = false;
  device = "";

  private on: Listener = {};
  private loadRequested = false;

  constructor() {
    this.worker.onerror = (e) => {
      this.on.error?.(`The voice engine crashed: ${e.message || "unknown error"}`);
    };
    this.worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === "progress") this.on.progress?.(m.loaded, m.total);
      else if (m.type === "status") this.on.status?.(m.text);
      else if (m.type === "ready") {
        this.ready = true;
        this.device = m.device;
        this.on.ready?.(m.device);
      } else if (m.type === "audio") {
        this.pending.get(m.id)?.resolve({ audio: m.audio, sampleRate: m.sampleRate, words: m.words });
        this.pending.delete(m.id);
      } else if (m.type === "error") {
        if (m.id === undefined) this.on.error?.(m.message);
        else {
          this.pending.get(m.id)?.reject(new Error(m.message));
          this.pending.delete(m.id);
        }
      }
    };
  }

  private send(msg: WorkerIn) {
    this.worker.postMessage(msg);
  }

  /** Attach UI callbacks; replays current state so late subscribers stay in sync. */
  subscribe(on: Listener): () => void {
    this.on = on;
    if (this.ready) on.ready?.(this.device);
    return () => {
      if (this.on === on) this.on = {};
    };
  }

  load() {
    if (this.loadRequested) return;
    this.loadRequested = true;
    this.send({ type: "load" });
  }

  /** Try loading the model again after an error (e.g. the download failed). */
  retry() {
    this.loadRequested = false;
    this.load();
  }

  synth(text: string, voice: string, speed: number): { id: number; clip: Promise<Clip> } {
    const id = this.nextId++;
    const clip = new Promise<Clip>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    clip.catch(() => {}); // callers that drop a prefetch shouldn't cause unhandled rejections
    this.send({ type: "generate", id, text, voice, speed });
    return { id, clip };
  }

  cancel(ids?: number[]) {
    this.send({ type: "cancel", ids });
    const targets = ids ?? Array.from(this.pending.keys());
    for (const id of targets) {
      this.pending.get(id)?.reject(new AbortedError());
      this.pending.delete(id);
    }
  }
}
