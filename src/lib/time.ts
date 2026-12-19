/** Kokoro at 1x speaks about 164 words a minute, pauses included (measured on the sample). */
const WORDS_PER_MINUTE = 164;

export function countWords(text: string): number {
  return text.match(/\S+/g)?.length ?? 0;
}

/** Listening time for `words` at the given playback speed, e.g. "12 min" or "1 h 5 min". */
export function listenTime(words: number, speed = 1): string {
  const min = Math.round(words / WORDS_PER_MINUTE / speed);
  if (min < 1) return "under a minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
