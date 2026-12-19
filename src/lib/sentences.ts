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

const HEAD_MIN = 15;
const HEAD_MAX = 70;

/**
 * Split off a short head so the first audio is ready sooner. Prefers a clause
 * break (natural pause); falls back to a word boundary only for long sentences,
 * where the wait for the whole sentence would be worst.
 */
export function splitHead(text: string): string[] {
  if (text.length <= HEAD_MAX) return [text];
  const clause = /[,;:—–]\s+/g;
  for (let m; (m = clause.exec(text)); ) {
    const end = m.index + 1;
    if (end > HEAD_MAX) break;
    if (end >= HEAD_MIN) return [text.slice(0, end).trim(), text.slice(end).trim()];
  }
  if (text.length < 120) return [text];
  const cut = text.lastIndexOf(" ", 50);
  return cut >= HEAD_MIN ? [text.slice(0, cut), text.slice(cut + 1)] : [text];
}

const segmenters = new Map<string, Intl.Segmenter>();
function segmenterFor(locale: string): Intl.Segmenter | null {
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) return null;
  let s = segmenters.get(locale);
  if (!s) segmenters.set(locale, (s = new Intl.Segmenter(locale, { granularity: "sentence" })));
  return s;
}

function splitSentences(paragraph: string, locale: string): string[] {
  const segmenter = segmenterFor(locale);
  if (segmenter) {
    return Array.from(segmenter.segment(paragraph), (s) => s.segment.trim()).filter(Boolean);
  }
  return paragraph.match(/[^.!?।]+[.!?।]+["')\]»]*|\S[^.!?।]*$/g)?.map((s) => s.trim()) ?? [paragraph];
}

/**
 * Turn raw text into paragraphs of short, speakable sentences with stable ids.
 * `locale` is the text's language, for sentence boundaries.
 */
export function segment(text: string, locale = "en"): Paragraph[] {
  let id = 0;
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((p) => ({
      sentences: splitSentences(p, locale)
        .flatMap(chunk)
        .filter((s) => /[\p{L}\p{N}]/u.test(s))
        .map((s) => ({ id: id++, text: s })),
    }))
    .filter((p) => p.sentences.length > 0);
}

export function flatten(paragraphs: Paragraph[]): Sentence[] {
  return paragraphs.flatMap((p) => p.sentences);
}

const BRACKET_CITATION_RE = /\s*\[\s*\d+(?:\s*[,;–-]\s*\d+)*\s*\]/g;
const AUTHOR_YEAR_CITATION_RE =
  /\s*\(\s*[A-Z][A-Za-z'’-]+(?:\s+(?:et al\.|&|and)\s+[A-Z][A-Za-z'’-]+|\s+et al\.)?,?\s+\d{4}[a-z]?(?:\s*,\s*pp?\.\s*\d+(?:\s*[–-]\s*\d+)?)?(?:\s*;\s*[A-Z][A-Za-z'’-]+(?:\s+(?:et al\.|&|and)\s+[A-Z][A-Za-z'’-]+|\s+et al\.)?,?\s+\d{4}[a-z]?(?:\s*,\s*pp?\.\s*\d+(?:\s*[–-]\s*\d+)?)?)*\s*\)/g;

/** Strip inline citation markers like `[12]`, `[3, 7]`, and `(Smith et al., 2020)` for speech output. */
export function speakable(text: string): string {
  const cleaned = text
    .replace(BRACKET_CITATION_RE, "")
    .replace(AUTHOR_YEAR_CITATION_RE, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || text;
}
