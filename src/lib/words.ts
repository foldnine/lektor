/** A word of the spoken text and when it is heard, in seconds from the start of its clip. */
export type WordTiming = { from: number; to: number; start: number; end: number };

/** A run of phoneme tokens between spaces, with its time span. */
export type PhonemeWord = { tokens: number; start: number; end: number };

const SPACE = 16; // Kokoro's token id for " "
const PAD = 0; // "$", added at both ends of the input

/**
 * Split the model input into phoneme words and time them. Kokoro predicts a
 * duration for every input token; their running sum, scaled to the clip
 * length, gives when each token is spoken.
 */
export function phonemeWords(
  ids: ArrayLike<number | bigint>,
  durations: ArrayLike<number>,
  seconds: number,
): PhonemeWord[] {
  let total = 0;
  for (let i = 0; i < durations.length; i++) total += Math.max(0, durations[i]);
  if (!total || !seconds) return [];
  const scale = seconds / total;
  const words: PhonemeWord[] = [];
  let t = 0;
  let current: PhonemeWord | null = null;
  for (let i = 0; i < ids.length; i++) {
    const id = Number(ids[i]);
    const d = Math.max(0, durations[i] ?? 0) * scale;
    if (id === SPACE || id === PAD) {
      if (current) words.push(current);
      current = null;
    } else {
      current ??= { tokens: 0, start: t, end: t };
      current.tokens++;
      current.end = t + d;
    }
    t += d;
  }
  if (current) words.push(current);
  return words;
}

/**
 * Match the words of `text` to the phoneme words the model spoke. When the
 * counts agree (the usual case) they pair up one to one; otherwise, for
 * example when "1990" became "nineteen ninety", words are placed by their
 * share of the text.
 */
export function alignWords(text: string, spoken: PhonemeWord[]): WordTiming[] {
  const words = Array.from(text.matchAll(/\S+/g), (m) => ({ from: m.index, to: m.index + m[0].length }));
  if (!words.length || !spoken.length) return [];
  if (words.length === spoken.length) {
    return words.map((w, i) => ({ ...w, start: spoken[i].start, end: spoken[i].end }));
  }
  // Piecewise-linear map from a fraction of the phoneme tokens to a time.
  const tokenTotal = spoken.reduce((n, w) => n + w.tokens, 0);
  const timeAt = (f: number) => {
    let acc = 0;
    for (const w of spoken) {
      const share = w.tokens / tokenTotal;
      if (f <= acc + share || w === spoken[spoken.length - 1]) {
        const within = share ? Math.min(1, Math.max(0, (f - acc) / share)) : 0;
        return w.start + within * (w.end - w.start);
      }
      acc += share;
    }
    return spoken[spoken.length - 1].end;
  };
  const charTotal = words.reduce((n, w) => n + (w.to - w.from), 0);
  let acc = 0;
  return words.map((w) => {
    const a = acc / charTotal;
    acc += w.to - w.from;
    return { ...w, start: timeAt(a), end: timeAt(acc / charTotal) };
  });
}

/**
 * Find spoken words in the displayed sentence. The spoken text can differ from
 * what is shown (citations are dropped, a long sentence is split into parts),
 * so each word is searched for in order, after the previous one. Words that
 * can't be found are left out. The search starts at `from`.
 */
export function locateWords(
  display: string,
  parts: { text: string; words: WordTiming[] }[],
  from = 0,
): { from: number; to: number; part: number; start: number; end: number }[] {
  const out: { from: number; to: number; part: number; start: number; end: number }[] = [];
  let cursor = from;
  parts.forEach(({ text, words }, part) => {
    for (const w of words) {
      const word = text.slice(w.from, w.to);
      const at = display.indexOf(word, cursor);
      if (at < 0) continue;
      out.push({ from: at, to: at + word.length, part, start: w.start, end: w.end });
      cursor = at + word.length;
    }
  });
  return out;
}
