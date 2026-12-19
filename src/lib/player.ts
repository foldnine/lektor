import { AbortedError, type Clip, type Engine } from "./engine";
import { speakable, splitHead, type Sentence } from "./sentences";

const PREFETCH = 3;

export type PlayerState = { index: number; playing: boolean; buffering: boolean };

export type Settings = { voice: string; speed: number };

/** One sentence's audio, possibly in parts (a short head first, for a fast start). */
type Job = { ids: number[]; clips: Promise<Clip>[] };

/**
 * Plays a list of sentences one by one, generating audio a few sentences ahead
 * so playback doesn't stall between them.
 */
export class Player {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private cache = new Map<number, Job>(); // sentence index -> job
  private run = 0; // bumps on every stop/seek so stale async work bails out
  private sentences: Sentence[] = [];
  state: PlayerState = { index: 0, playing: false, buffering: false };

  private engine: Engine;
  private settings: Settings;
  private onChange: (s: PlayerState) => void;

  constructor(
    engine: Engine,
    settings: Settings,
    onChange: (s: PlayerState) => void,
  ) {
    this.engine = engine;
    this.settings = settings;
    this.onChange = onChange;
  }

  setSentences(sentences: Sentence[], index = 0) {
    this.stop();
    this.invalidate();
    this.sentences = sentences;
    this.set({ index: Math.min(index, Math.max(0, sentences.length - 1)) });
    this.warm();
  }

  /** New voice or speed: cached audio no longer matches. */
  setSettings(settings: Settings) {
    this.settings = settings;
    this.invalidate();
  }

  private invalidate() {
    const ids = Array.from(this.cache.values(), (j) => j.ids).flat();
    if (ids.length) this.engine.cancel(ids);
    this.cache.clear();
    if (this.state.playing) this.play(this.state.index);
    else this.warm();
  }

  /** Start generating the sentence under the cursor so pressing play is instant. */
  private warm() {
    if (this.sentences.length) this.job(this.state.index, true);
  }

  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  /** Audio for sentence i; `fastStart` splits off a short head when not cached yet. */
  private job(i: number, fastStart = false): Job {
    let j = this.cache.get(i);
    if (!j) {
      const { voice, speed } = this.settings;
      const text = speakable(this.sentences[i].text);
      const parts = (fastStart ? splitHead(text) : [text]).map((t) => this.engine.synth(t, voice, speed));
      j = { ids: parts.map((p) => p.id), clips: parts.map((p) => p.clip) };
      this.cache.set(i, j);
    }
    return j;
  }

  private prefetch(from: number) {
    for (let i = from; i < Math.min(from + PREFETCH + 1, this.sentences.length); i++) this.job(i);
    // Drop cached audio far behind the playhead to keep memory flat.
    for (const k of this.cache.keys()) if (k < from - 2) this.cache.delete(k);
  }

  async play(index = this.state.index) {
    if (!this.sentences.length) return;
    this.stopSource();
    const run = ++this.run;
    this.ctx ??= new AudioContext();
    await this.ctx.resume();
    this.set({ index, playing: true });

    for (let i = index; i < this.sentences.length; i++) {
      if (run !== this.run) return;
      this.set({ index: i });
      // Queue this sentence first (split for a fast start), then the ones after it.
      const job = this.job(i, i === index);
      this.prefetch(i);
      for (const pending of job.clips) {
        let clip: Clip;
        try {
          const ready = await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), 60))]);
          if (!ready) {
            this.set({ buffering: true });
            clip = await pending;
          } else clip = ready;
        } catch (e) {
          if (e instanceof AbortedError || run !== this.run) return;
          console.error(e);
          continue; // skip a part that failed to synthesize
        } finally {
          if (run === this.run) this.set({ buffering: false });
        }
        if (run !== this.run) return;
        await this.playClip(clip);
      }
    }
    if (run === this.run) this.set({ playing: false, index: this.sentences.length - 1 });
  }

  private playClip(clip: Clip): Promise<void> {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, clip.audio.length, clip.sampleRate);
    buffer.copyToChannel(clip.audio as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    this.source = src;
    return new Promise((resolve) => {
      src.onended = () => resolve();
      src.start();
    });
  }

  private stopSource() {
    if (this.source) {
      this.source.onended = null;
      try {
        this.source.stop();
      } catch {
        /* already stopped */
      }
      this.source = null;
    }
  }

  stop() {
    this.run++;
    this.stopSource();
    this.set({ playing: false, buffering: false });
  }

  toggle() {
    if (this.state.playing) this.stop();
    else this.play();
  }

  seek(index: number) {
    const i = Math.max(0, Math.min(index, this.sentences.length - 1));
    if (this.state.playing) this.play(i);
    else {
      // Paused: drop audio queued for the old position and warm up the new one.
      for (const [k, j] of this.cache) {
        if (k === i) continue;
        this.engine.cancel(j.ids);
        this.cache.delete(k);
      }
      this.set({ index: i });
      this.warm();
    }
  }
}
