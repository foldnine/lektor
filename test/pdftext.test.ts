import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { layoutToText, toPdfItem, type PdfItem } from "../src/lib/pdftext";

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const expected: Record<string, string[]> = JSON.parse(readFileSync(fixture("expected.json"), "utf8"));

async function extract(name: string): Promise<string[]> {
  const data = new Uint8Array(readFileSync(fixture(`${name}.pdf`)));
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  const pages: PdfItem[][] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    pages.push(content.items.filter((it) => "str" in it).map(toPdfItem));
  }
  return layoutToText(pages).split("\n\n");
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

describe("layoutToText on real PDFs", () => {
  for (const name of Object.keys(expected)) {
    it(`rebuilds the paragraphs of ${name}.pdf`, async () => {
      const got = await extract(name);
      expect(got.map(clean)).toEqual(expected[name].map(clean));
    });
  }
});

describe("layoutToText rules", () => {
  const line = (str: string, y: number, x = 50, size = 10, w = 400): PdfItem => ({ str, x, y, w, size, eol: true });

  it("drops page numbers and running headers that repeat across pages", () => {
    const page = (n: number, body: string) => [
      line("My Running Title", 800, 200, 8, 100),
      line(body, 700),
      line(String(n), 40, 290, 8, 10),
    ];
    const text = layoutToText([page(1, "One."), page(2, "Two."), page(3, "Three.")]);
    expect(text).toBe("One.\n\nTwo.\n\nThree.");
  });

  it("joins a paragraph that runs across a page break, and re-joins hyphenation", () => {
    const text = layoutToText([[line("A sentence that continues on the next pa-", 700)], [line("ge and ends here.", 700)]]);
    expect(text).toBe("A sentence that continues on the next page and ends here.");
  });

  it("keeps a paragraph whole when a footnote interrupts it at a page break", () => {
    const text = layoutToText([
      [line("Body text that runs on to the", 700), line("1 A footnote in smaller type.", 60, 50, 8)],
      [line("next page and ends here.", 700)],
    ]);
    expect(text).toBe("1 A footnote in smaller type.\n\nBody text that runs on to the next page and ends here.");
  });

  it("splits a heading in a larger font from the text after it", () => {
    const text = layoutToText([[line("Big Heading", 700, 50, 16, 120), line("Body text that follows.", 680)]]);
    expect(text).toBe("Big Heading\n\nBody text that follows.");
  });
});
