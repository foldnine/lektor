# Contributing to Lektor

Thanks for helping. Lektor is a small codebase on purpose, so most changes are easy to find and review.

## Setup

```bash
git clone https://github.com/foldnine/lektor
cd lektor
npm install
npm run dev          # web version at http://localhost:1420
npm run tauri dev    # desktop app (needs Rust: https://rustup.rs)
```

The first run downloads the voice model (about 330 MB) into the browser cache.

## Before you open a PR

```bash
npm run lint
npm test
npm run build
```

CI runs the same three commands.

## Where things live

| Path | What it does |
| --- | --- |
| `src/tts.worker.ts` | Loads Kokoro in a Web Worker (WebGPU or WASM) and generates audio |
| `src/lib/engine.ts` | The app's single client for that worker |
| `src/lib/player.ts` | Sentence-by-sentence playback, prefetching and fast start |
| `src/lib/sentences.ts` | Paragraph and sentence splitting |
| `src/lib/languages.ts`, `src/lib/g2p.ts` | Languages, language detection, and eSpeak NG phonemes for non-English voices |
| `scripts/espeak-data.mjs` | Builds the small eSpeak NG data file (runs on install and build) |
| `src/lib/pdftext.ts` | PDF layout analysis: lines, paragraphs, headers and footers |
| `src/lib/importers.ts` | PDF, EPUB, HTML, URL and pasted-text import |
| `src/lib/exporter.ts` | MP3 export |
| `src/App.tsx` | The UI |
| `src-tauri/` | Desktop shell |
| `site/` | The website, deployed with the web version of the app at `/app/` |

## PDF import

If a PDF reads badly, that's a great first contribution. Add a small fixture that shows the problem to
`test/fixtures/make-pdfs.mjs` (or a hand-built case in `test/pdftext.test.ts`), make the test pass in
`src/lib/pdftext.ts`, and check that the other fixtures still pass.

## Pull requests

- One change per PR, with a short description of what and why.
- A screenshot or short clip if the UI changed.
- No new runtime dependencies without a reason in the PR description.
