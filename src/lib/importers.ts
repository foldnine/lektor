import JSZip from "jszip";
import { Readability } from "@mozilla/readability";
import { fetchText } from "./platform";

export type ImportedDoc = { title: string; text: string; source: string };

function baseName(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

async function importPdf(file: File): Promise<ImportedDoc> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    let pageText = "";
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const y = item.transform[5];
      // A big vertical jump usually means a new paragraph.
      if (lastY !== null && Math.abs(lastY - y) > (item.height || 12) * 1.8) pageText += "\n\n";
      pageText += item.str;
      if (item.hasEOL) pageText += pageText.endsWith("-") ? "" : " ";
      lastY = y;
    }
    // Re-join words hyphenated across line breaks.
    pages.push(pageText.replace(/(\p{L})- (\p{Ll})/gu, "$1$2"));
  }
  const meta = await pdf.getMetadata().catch(() => null);
  const info = meta?.info as { Title?: string } | undefined;
  return {
    title: info?.Title?.trim() || baseName(file.name),
    text: pages.join("\n\n"),
    source: file.name,
  };
}

function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, nav, aside, footer, sup, figure").forEach((el) => el.remove());
  const blocks = doc.body.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,dd,dt");
  if (blocks.length === 0) return doc.body.textContent ?? "";
  return Array.from(blocks)
    .filter((el) => !el.querySelector("p,li")) // avoid duplicating nested blocks
    .map((el) => el.textContent?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n");
}

async function importEpub(file: File): Promise<ImportedDoc> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const container = await zip.file("META-INF/container.xml")?.async("text");
  if (!container) throw new Error("Not a valid EPUB (missing container.xml)");
  const parser = new DOMParser();
  const opfPath = parser
    .parseFromString(container, "application/xml")
    .querySelector("rootfile")
    ?.getAttribute("full-path");
  if (!opfPath) throw new Error("Not a valid EPUB (missing OPF)");
  const opf = parser.parseFromString((await zip.file(opfPath)?.async("text")) ?? "", "application/xml");
  const dir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const manifest = new Map<string, string>();
  opf.querySelectorAll("manifest > item").forEach((item) => {
    manifest.set(item.getAttribute("id") ?? "", item.getAttribute("href") ?? "");
  });
  const chapters: string[] = [];
  for (const ref of Array.from(opf.querySelectorAll("spine > itemref"))) {
    const href = manifest.get(ref.getAttribute("idref") ?? "");
    if (!href) continue;
    const html = await zip.file(decodeURIComponent(dir + href))?.async("text");
    if (html) chapters.push(htmlToText(html));
  }
  const title = opf.querySelector("metadata > title, metadata title")?.textContent?.trim();
  return { title: title || baseName(file.name), text: chapters.join("\n\n"), source: file.name };
}

export async function importFile(file: File): Promise<ImportedDoc> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return importPdf(file);
  if (name.endsWith(".epub")) return importEpub(file);
  if (name.endsWith(".html") || name.endsWith(".htm")) {
    return { title: baseName(file.name), text: htmlToText(await file.text()), source: file.name };
  }
  return { title: baseName(file.name), text: await file.text(), source: file.name };
}

export async function importUrl(url: string): Promise<ImportedDoc> {
  const html = await fetchText(url);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const base = doc.createElement("base");
  base.href = url;
  doc.head.append(base);
  const article = new Readability(doc).parse();
  if (!article?.content) throw new Error("Couldn't find readable text on that page");
  return {
    title: article.title?.trim() || new URL(url).hostname,
    text: htmlToText(article.content),
    source: url,
  };
}

export function importPasted(text: string): ImportedDoc {
  const firstLine = text.trim().split("\n")[0].slice(0, 60);
  return { title: firstLine || "Pasted text", text, source: "clipboard" };
}
