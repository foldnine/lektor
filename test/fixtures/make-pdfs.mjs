// Generates the PDF fixtures used by test/pdftext.test.ts, plus the paragraphs
// each one should come back as. Run: node test/fixtures/make-pdfs.mjs
// (needs a Chromium for Playwright: npx playwright install chromium)
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"));

const words = (
  "the reader follows the voice across the page while each sentence lights up in turn and nothing is sent " +
  "anywhere because the model runs on this computer which makes it private quick and free to use for as long " +
  "as anyone likes whether that means a single article or a whole shelf of books read aloud on a long walk"
).split(" ");
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
function sentence() {
  const n = 9 + Math.floor(rnd() * 14);
  const w = Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]);
  // A few long words so automatic hyphenation has something to break.
  if (rnd() < 0.4) w.splice(3, 0, "extraordinarily");
  if (rnd() < 0.3) w.splice(6, 0, "incomprehensibility");
  const s = w.join(" ");
  return s[0].toUpperCase() + s.slice(1) + (rnd() < 0.15 ? "?" : ".");
}
const paragraph = (label, n) => `${label} ${Array.from({ length: n }, sentence).join(" ")}`;

const fixtures = {
  // Novel-style: no gap between paragraphs, first-line indent, justified and
  // hyphenated, running header, page numbers, chapters on new pages.
  book: {
    css: `body{font:11pt Georgia;margin:0} p{margin:0;text-indent:1.6em;text-align:justify;hyphens:auto}
          h2{font-size:18pt;margin:0 0 18pt;break-before:page} h2:first-child{break-before:auto}`,
    header: "The Lektor Test Book",
    blocks: [
      ["h2", "Chapter One"],
      ...Array.from({ length: 7 }, (_, i) => ["p", paragraph(`Para A${i + 1}.`, 3 + (i % 4) * 2)]),
      ["h2", "Chapter Two"],
      ...Array.from({ length: 6 }, (_, i) => ["p", paragraph(`Para B${i + 1}.`, 2 + (i % 3) * 3)]),
    ],
  },
  // Paper-style: two columns, same-size bold section headings, a list.
  paper: {
    // Each "page" div is its own two-column block: Chrome clips columns that overflow a page.
    css: `body{font:10pt Arial;margin:0} .page{columns:2;column-gap:20pt;break-after:page}
          p{margin:0 0 6pt;text-align:justify} h3{font-size:10pt;font-weight:bold;margin:8pt 0 4pt} li{margin:0 0 2pt}`,
    header: "Proceedings of the Lektor Workshop",
    blocks: [
      ["page"],
      ["h3", "1 Introduction"],
      ...Array.from({ length: 3 }, (_, i) => ["p", paragraph(`Intro ${i + 1}.`, 2 + i)]),
      ["ul", ["First point of the list.", "Second point of the list.", "Third point of the list."]],
      ["h3", "2 Method"],
      ...Array.from({ length: 3 }, (_, i) => ["p", paragraph(`Method ${i + 1}.`, 2 + (i % 3))]),
      ["page"],
      ["h3", "3 Results"],
      ...Array.from({ length: 4 }, (_, i) => ["p", paragraph(`Result ${i + 1}.`, 2 + (i % 3))]),
      ["page"],
      ["h3", "4 Discussion"],
      ...Array.from({ length: 3 }, (_, i) => ["p", paragraph(`Discussion ${i + 1}.`, 2 + i)]),
    ],
  },
  // Web-style: space between paragraphs, headings without periods.
  spaced: {
    css: `body{font:12pt Georgia;margin:0} p{margin:0 0 12pt} h2{font-size:15pt;margin:18pt 0 8pt}`,
    header: "Spaced Out",
    blocks: [1, 2, 3].flatMap((c) => [
      ["h2", `Section ${c}: a heading without a period`],
      ...Array.from({ length: 4 }, (_, i) => ["p", paragraph(`Text ${c}.${i + 1}.`, 2 + i)]),
      ["p", "A short line."],
    ]),
  },
};

const browser = await chromium.launch();
const page = await browser.newPage();
const expected = {};
for (const [name, f] of Object.entries(fixtures)) {
  let html = f.blocks
    .map(([tag, c]) =>
      tag === "page" ? `</div><div class="page">` : tag === "ul" ? `<ul>${c.map((li) => `<li>${li}</li>`).join("")}</ul>` : `<${tag}>${c}</${tag}>`,
    )
    .join("");
  html = `<div>${html}</div>`;
  // List markers are drawn, not written as text, so they don't come back.
  expected[name] = f.blocks.filter(([tag]) => tag !== "page").flatMap(([tag, c]) => (tag === "ul" ? c : [c]));
  await page.setContent(`<html lang="en"><head><style>${f.css}</style></head><body>${html}</body></html>`);
  await page.pdf({
    path: path.join(dir, `${name}.pdf`),
    format: "A5",
    margin: { top: "56px", bottom: "56px", left: "48px", right: "48px" },
    displayHeaderFooter: true,
    headerTemplate: `<div style="font-size:8px;width:100%;text-align:center;font-family:Georgia">${f.header}</div>`,
    footerTemplate: `<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span></div>`,
  });
}
fs.writeFileSync(path.join(dir, "expected.json"), JSON.stringify(expected, null, 1) + "\n");
await browser.close();
console.log("wrote", Object.keys(fixtures).join(", "));
