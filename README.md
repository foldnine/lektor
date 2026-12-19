<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-wordmark-dark.svg" />
  <img src="docs/logo-wordmark-light.svg" alt="Lektor" width="280" />
</picture>

<br />

**An open-source Speechify alternative that runs 100% on your machine.**
Listen to PDFs, EPUBs, web pages and your own text with natural AI voices.
No account. No subscription. Your documents never leave your computer.

[![CI](https://github.com/foldnine/lektor/actions/workflows/ci.yml/badge.svg)](https://github.com/foldnine/lektor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-e2a300)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/foldnine/lektor?style=flat&color=e2a300)](https://github.com/foldnine/lektor/stargazers)

**[Try it in your browser](https://lektor.foldnine.dev/app/)** · [Download](https://github.com/foldnine/lektor/releases/latest) · [Website](https://lektor.foldnine.dev) · [How it works](#how-it-works)

<img src="docs/demo.gif" alt="Lektor reading its welcome document aloud: the highlight follows the voice sentence by sentence, and clicking a sentence jumps there" width="860" />

</div>

## Why

Text-to-speech readers are great for focus, for accessibility, and for getting through a reading list on a walk.
But the good ones cost $139 a year, want an account, and send every document you open to their servers.

Open-source neural voices are now good enough that none of that is necessary. Lektor runs
[Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), an 82M-parameter text-to-speech model, directly on your
computer. After a one-time model download, it works with the Wi-Fi off.

## Features

- **Reads PDF, EPUB, TXT, Markdown, HTML and web pages.** Drag and drop a file, paste text, or give it a URL.
- **Follow along word by word.** The sentence being read is highlighted, the word being spoken stands out inside it, and the page keeps it in view. Click any sentence to jump there.
- **25 natural voices in 6 languages:** English (US and UK), Spanish, French, Italian, Brazilian Portuguese and
  Hindi, at 0.75× to 2× speed. Lektor recognizes a document's language and picks a matching voice.
- **Turn anything into an audiobook.** Export a whole document as an MP3.
- **Remembers your place** in every document in your library.
- **Keyboard first:** <kbd>Space</kbd> play and pause, <kbd>←</kbd> <kbd>→</kbd> previous and next sentence. Media keys and your system's media controls work too.
- **Sleep timer.** Stop after 15, 30 or 60 minutes, or at the end of the paragraph.
- **Reads papers properly.** Citation markers like [12] and (Smith et al., 2020) are skipped when speaking, but stay on screen.
- **Dark mode** that follows your system.
- **Private by design.** No telemetry, no account, no server. Documents are stored locally.
- **Uses your GPU when it can** (WebGPU), and falls back to the CPU.
- **Clean PDF text.** Running headers, footers and page numbers are skipped, and paragraphs stay whole across
  pages, columns, footnotes and figures.

## Lektor vs Speechify

|                                 | Lektor                     | Speechify Premium         |
| ------------------------------- | -------------------------- | ------------------------- |
| Price                           | **Free**                   | $139/year or $29/month    |
| Account required                | **No**                     | Yes                       |
| Where your text is turned into speech | **On your computer** | Their cloud               |
| Works without internet          | **Always** (after first run) | Downloaded content only |
| MP3 export                      | Yes                        | Yes                       |
| Open source                     | **Yes (MIT)**              | No                        |
| Languages                       | 6 (more coming)            | 60+                       |
| Mobile apps                     | Not yet                    | Yes                       |

Speechify does a lot more than Lektor today. Lektor's point is that the core of it, a great reading voice, should be free and private.

## Install

**No install:** open [lektor.foldnine.dev/app](https://lektor.foldnine.dev/app/) in Chrome or Edge. It's the same
app, running in your browser; your files are never uploaded.

**Desktop app:** grab the installer for your system from [**Releases**](https://github.com/foldnine/lektor/releases/latest):

| System | File |
| --- | --- |
| macOS (Apple Silicon) | `Lektor_x.y.z_aarch64.dmg` |
| macOS (Intel) | `Lektor_x.y.z_x64.dmg` |
| Windows | `Lektor_x.y.z_x64-setup.exe` |
| Linux (experimental) | `.AppImage` / `.deb` |

The first launch downloads the voice model once (about 330 MB; low-end machines with fewer than 4 CPU threads get a smaller 90 MB version, which is slower). After that, Lektor runs offline.

> **macOS note:** Lektor isn't notarized by Apple yet, so the first time you open it macOS says it can't verify the
> developer. Open it once from **System Settings → Privacy & Security → Open Anyway** (or right-click the app → Open).

> **Linux note:** the Linux build uses WebKitGTK, which currently loads the voice model very slowly or not at all.
> Until that's fixed, use the [web version](https://lektor.foldnine.dev/app/) in Chrome or Edge.

## Run from source

```bash
git clone https://github.com/foldnine/lektor
cd lektor
npm install

npm run dev           # web version at http://localhost:1420
npm run tauri dev     # desktop app (needs Rust: https://rustup.rs)
npm run tauri build   # build an installer for your system
```

## How it works

```
 PDF / EPUB / URL ─▶ text extraction ─▶ sentence splitter ─▶ Web Worker ─▶ Kokoro-82M (ONNX)
                     (pdf.js, Readability)                  (queue, prefetch)  WebGPU or WASM
                                                                                     │
         highlighted sentence ◀── player (Web Audio, 3 sentences buffered ahead) ◀──┘
```

- **Frontend:** React, TypeScript, Vite and Tailwind.
- **Speech:** [`kokoro-js`](https://www.npmjs.com/package/kokoro-js) on [ONNX Runtime Web](https://onnxruntime.ai/).
  The model runs in a Web Worker, so the UI never freezes. Lektor generates a few sentences ahead of playback,
  so there is no gap between sentences, and starts on the sentence under the cursor as soon as you open a document,
  so pressing play is instant.
- **PDF text:** pdf.js gives positioned text runs; [`pdftext.ts`](src/lib/pdftext.ts) rebuilds lines and finds
  paragraphs from spacing, indents and font sizes, and drops repeated headers, footers and page numbers.
- **Desktop shell:** [Tauri 2](https://tauri.app). The installer is small because it uses the system webview, not a bundled browser.
- **Storage:** IndexedDB for your library, the browser cache for the model. The voices ship with the app.
  The only network request is the one-time model download from Hugging Face; your documents are never sent anywhere.

## FAQ

**Is it really offline?** Yes, after the first launch. The model (about 330 MB) is downloaded once from Hugging Face
and cached; voices are bundled. Importing a web page by its URL needs a connection, of course.

**How fast is it?** On a desktop GPU (RTX 4070) it generates speech about 6× faster than real time; on a recent
desktop CPU (Core i5-13400F) about real time. Lektor generates a few sentences ahead, so playback stays smooth
whenever generation keeps up.

**Why Kokoro?** It's the best-sounding open TTS model that's small enough (82M parameters) to run in real time on
ordinary computers, and it's Apache 2.0.

**Which languages?** English (US and UK), Spanish, French, Italian, Brazilian Portuguese and Hindi. English text is
turned into phonemes by kokoro-js; the other languages use [eSpeak NG](https://github.com/espeak-ng/espeak-ng), as
Kokoro itself does. Japanese and Chinese need their own phonemizers and are next.

## Roadmap

- [x] Clean PDF text: skips running headers, footers and page numbers; keeps paragraphs whole across pages, columns and footnotes
- [x] Word-level highlighting
- [x] Sleep timer, dark mode, media keys
- [ ] Browser extension: read any page with one click
- [x] Spanish, French, Italian, Brazilian Portuguese and Hindi
- [ ] Japanese and Chinese
- [ ] Native (Rust) inference for faster generation on older machines
- [ ] OCR for scanned PDFs
- [ ] Mobile apps

Have an idea? [Open an issue](https://github.com/foldnine/lektor/issues).

## Contributing

PRs are welcome. Good first issues are labeled
[`good first issue`](https://github.com/foldnine/lektor/labels/good%20first%20issue).
Run `npm run dev`, make your change, run `npm test`, and open a PR with a short description and a screenshot if the
UI changed. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad (Apache 2.0)
- [kokoro-js](https://github.com/hexgrad/kokoro/tree/main/kokoro.js) and [Transformers.js](https://github.com/huggingface/transformers.js) by Hugging Face
- [pdf.js](https://mozilla.github.io/pdf.js/) and [Readability](https://github.com/mozilla/readability) by Mozilla
- [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL-3.0), via the [Echogarden](https://github.com/echogarden-project/espeak-ng-emscripten) WebAssembly build

## License

MIT © [FoldNine](https://foldnine.dev). If Lektor saves you $139 a year, a ⭐ helps other people find it.
