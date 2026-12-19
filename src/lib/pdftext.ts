/**
 * Turns positioned PDF text (as pdf.js reports it) into clean paragraphs:
 * rebuilds lines, drops running headers/footers and page numbers, finds
 * paragraph breaks from spacing, indentation and font size, and joins
 * paragraphs and hyphenated words that run across a page or column break.
 *
 * Pure function: no pdf.js dependency, so it can be tested in Node.
 */

/** One text run. PDF coordinates: y grows upwards. */
export type PdfItem = { str: string; x: number; y: number; w: number; size: number; eol: boolean };

/** Convert a pdf.js TextItem. */
export function toPdfItem(it: {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL: boolean;
}): PdfItem {
  const [, , c, d, x, y] = it.transform;
  return { str: it.str, x, y, w: it.width, size: Math.hypot(c, d) || it.height, eol: it.hasEOL };
}

type Line ={ text: string; x: number; y: number; end: number; size: number };

/** Relative font-size difference that counts as a different style (footnotes, captions, headings). */
const SIZE_TOL = 0.08;
const TERMINAL =/[.!?…]["'”’»)\]]*$/;
const PAGE_NUMBER = /^(page\s*)?(#|[ivxlcdm]+)(\s*(of|\/)\s*#)?$/i;
const CAPTION = /^(figure|fig\.|table|listing)\s*\d+[a-z]?\s*[.:]/i;
const CONTINUES = /^[\p{Ll}.,;:)\]]/u; // a line that can only be the rest of a sentence
const BULLET = /^([•◦▪‣∙·*–—-]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s/;

function toLines(items: PdfItem[]): Line[] {
  const lines: Line[] = [];
  let cur: Line | null = null;
  // Characters per font size on the current line: a line's size is the one most of it is set in,
  // so a large math symbol or a small superscript doesn't change it.
  let sizes = new Map<number, number>();
  const flush = () => {
    if (cur && cur.text.trim()) {
      const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? cur.size;
      lines.push({ ...cur, size, text: cur.text.replace(/\s+/g, " ").trim() });
    }
    cur = null;
    sizes = new Map();
  };
  for (const it of items) {
    // A clear vertical move starts a new line, even without an explicit EOL.
    if (cur && Math.abs(it.y - cur.y) > Math.max(cur.size, it.size, 1) * 0.6) flush();
    if (it.str) {
      if (!cur) cur = { text: "", x: it.x, y: it.y, end: it.x, size: 0 };
      const gap = it.x - cur.end;
      if (cur.text && gap > it.size * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += " ";
      cur.text += it.str;
      if (it.str.trim()) {
        cur.end = Math.max(cur.end, it.x + it.w);
        cur.x = Math.min(cur.x, it.x);
        cur.size = Math.max(cur.size, it.size);
        const k = Math.round(it.size * 4) / 4;
        sizes.set(k, (sizes.get(k) ?? 0) + it.str.trim().length);
      }
    }
    if (it.eol) flush();
  }
  flush();
  return lines;
}

const norm = (s: string) => s.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/** Running headers/footers: lines at the top or bottom edge that repeat across pages. */
function stripFurniture(pages: Line[][]): Line[][] {
  const EDGE = 2;
  const edges = pages.map((lines) => {
    const byY = [...lines].sort((a, b) => b.y - a.y);
    return new Set([...byY.slice(0, EDGE), ...byY.slice(-EDGE)]);
  });
  const counts = new Map<string, number>();
  edges.forEach((set) => {
    new Set(Array.from(set, (l) => norm(l.text))).forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1));
  });
  const minRepeats = Math.max(2, Math.ceil(pages.length * 0.4));
  return pages.map((lines, i) =>
    lines.filter((l) => {
      if (!edges[i].has(l)) return true;
      const k = norm(l.text);
      if (PAGE_NUMBER.test(k)) return false;
      return !(pages.length >= 3 && (counts.get(k) ?? 0) >= minRepeats);
    }),
  );
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

export function layoutToText(pageItems: PdfItem[][]): string {
  const pages = stripFurniture(pageItems.map(toLines));
  const all = pages.flat();
  if (!all.length) return "";

  // Body text size: the size carrying the most characters.
  const weight = new Map<number, number>();
  for (const l of all) {
    const k = Math.round(l.size * 2) / 2;
    weight.set(k, (weight.get(k) ?? 0) + l.text.length);
  }
  const bodySize = [...weight].sort((a, b) => b[1] - a[1])[0][0] || 10;
  const isBody = (l: Line) => Math.abs(l.size - bodySize) <= bodySize * SIZE_TOL;

  // Typical line pitch and full line width of body text.
  const pitches: number[] = [];
  for (const lines of pages) {
    for (let i = 1; i < lines.length; i++) {
      const dy = lines[i - 1].y - lines[i].y;
      if (isBody(lines[i]) && isBody(lines[i - 1]) && dy > bodySize * 0.8 && dy < bodySize * 3) pitches.push(dy);
    }
  }
  const pitch = median(pitches) || bodySize * 1.2;
  const fullWidth = percentile(all.filter(isBody).map((l) => l.end - l.x), 0.9);

  const paragraphs: { text: string; body: boolean }[] = [];
  const join = (a: string, b: string) =>
    /\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`; // re-join hyphenation
  const lowerStart = (s: string) => /^\p{Ll}/u.test(s);
  let prev: Line | null = null;

  for (const [p, lines] of pages.entries()) {
    for (const [i, line] of lines.entries()) {
      const last = paragraphs[paragraphs.length - 1];
      const body = isBody(line) && !CAPTION.test(line.text);
      if (!prev || !last) {
        paragraphs.push({ text: line.text, body });
        prev = line;
        continue;
      }
      const sameFlow = i > 0 || p === 0; // false on the first line of a new page
      const dy = prev.y - line.y;
      const ends = TERMINAL.test(prev.text);
      const sizeChange = Math.abs(line.size - prev.size) > bodySize * SIZE_TOL;
      const short = fullWidth > 0 && prev.end - prev.x < fullWidth * 0.85;

      // Body text resuming mid-sentence after a footnote or caption: keep the
      // interrupted paragraph in one piece (the footnote/caption is read just before it).
      const nextLine = sameFlow && dy > 0 && dy < pitch * 1.3; // directly below the previous line
      if (body && lowerStart(line.text) && !last.body && !nextLine) {
        const at = paragraphs.findLastIndex((q) => q.body);
        const home = paragraphs[at];
        if (home && !TERMINAL.test(home.text)) {
          paragraphs.splice(at, 1);
          paragraphs.push({ text: join(home.text, line.text), body: true });
          prev = line;
          continue;
        }
      }

      let brk: boolean;
      if (CAPTION.test(line.text)) brk = true;
      else if (!ends && CONTINUES.test(line.text)) brk = false; // mid-sentence (inline math, figures in between)
      else if (sizeChange) brk = true; // headings, footnotes
      else if (!sameFlow || dy < 0 || dy > pitch * 3) brk = ends; // new page or column
      else if (dy > pitch * 1.3) brk = true; // extra vertical space
      else if (BULLET.test(line.text)) brk = true;
      else if (ends && short) brk = true; // last line of a paragraph
      else if (ends && line.x - prev.x > bodySize * 0.8) brk = true; // first-line indent
      else brk = false;

      if (brk) paragraphs.push({ text: line.text, body });
      else last.text = join(last.text, line.text);
      prev = line;
    }
  }
  return paragraphs.map((q) => q.text.trim()).filter(Boolean).join("\n\n");
}
