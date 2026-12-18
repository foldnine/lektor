import { AbortedError, type Clip, type Engine } from "./engine";
import type { Sentence } from "./sentences";

const PREFETCH = 3;

export type PlayerState = { index: number; playing: boolean; buffering: boolean };

type Job = { id: number; clip: Promise<Clip> };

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
  private settings: () => { voice: string; speed: number };
  private onChange: (s: PlayerState) => void;

  constructor(
    engine: Engine,
    settings: () => { voice: string; speed: number },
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
  }

  /** Call when voice or speed changes: cached audio no longer matches. */
  invalidate() {
    const ids = Array.from(this.cache.values(), (j) => j.id);
    if (ids.length) this.engine.cancel(ids);
    this.cache.clear();
    if (this.state.playing) this.play(this.state.index);
  }

  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  private job(i: number): Job {
    let j = this.cache.get(i);
    if (!j) {
      const { voice, speed } = this.settings();
      j = this.engine.synth(this.sentences[i].text, voice, speed);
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
      this.prefetch(i);
      let clip: Clip;
      try {
        const pending = this.job(i).clip;
        const ready = await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), 60))]);
        if (!ready) {
          this.set({ buffering: true });
          clip = await pending;
        } else clip = ready;
      } catch (e) {
        if (e instanceof AbortedError || run !== this.run) return;
        console.error(e);
        continue; // skip a sentence that failed to synthesize
      } finally {
        if (run === this.run) this.set({ buffering: false });
      }
      if (run !== this.run) return;
      await this.playClip(clip);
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
    else this.set({ index: i });
  }
}
