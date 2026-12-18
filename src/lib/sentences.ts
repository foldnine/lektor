export type Sentence = { id: number; text: string };
export type Paragraph = { sentences: Sentence[] };

const MAX_CHARS = 280;

/** Split long sentences on commas/semicolons so each TTS chunk stays short. */
function chunk(sentence: string): string[] {
  if (sentence.length <= MAX_CHARS) return [sentence];
  const parts: string[] = [];
  let current = "";
  for (const piece of sentence.split(/(?<=[,;:—–])\s+/)) {
    if ((current + " " + piece).trim().length > MAX_CHARS && current) {
      parts.push(current.trim());
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current.trim()) parts.push(current.trim());
  // Hard split anything still too long (e.g. text with no punctuation).
  return parts.flatMap((p) => {
    if (p.length <= MAX_CHARS) return [p];
    const words = p.split(/\s+/);
    const out: string[] = [];
    let buf = "";
    for (const w of words) {
      if ((buf + " " + w).length > MAX_CHARS && buf) {
        out.push(buf);
        buf = w;
      } else buf = buf ? `${buf} ${w}` : w;
    }
    if (buf) out.push(buf);
    return out;
  });
}

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("en", { granularity: "sentence" })
    : null;

function splitSentences(paragraph: string): string[] {
  if (segmenter) {
    return Array.from(segmenter.segment(paragraph), (s) => s.segment.trim()).filter(Boolean);
  }
  return paragraph.match(/[^.!?]+[.!?]+["')\]]*|\S[^.!?]*$/g)?.map((s) => s.trim()) ?? [paragraph];
}

/** Turn raw text into paragraphs of short, speakable sentences with stable ids. */
export function segment(text: string): Paragraph[] {
  let id = 0;
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((p) => ({
      sentences: splitSentences(p)
        .flatMap(chunk)
        .filter((s) => /[\p{L}\p{N}]/u.test(s))
        .map((s) => ({ id: id++, text: s })),
    }))
    .filter((p) => p.sentences.length > 0);
}

export function flatten(paragraphs: Paragraph[]): Sentence[] {
  return paragraphs.flatMap((p) => p.sentences);
}
