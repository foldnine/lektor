<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-wordmark-dark.svg" />
  <img src="docs/logo-wordmark-light.svg" alt="Lektor" width="280" />
</picture>

<br />

**An open-source Speechify alternative that runs 100% on your machine.**
Listen to PDFs, EPUBs, web pages and your own text with natural AI voices.
No account. No subscription. Your documents never leave your computer.

**Website: [lektor.foldnine.dev](https://lektor.foldnine.dev)**

[Download](https://github.com/foldnine/lektor/releases/latest) · [Features](#features) · [How it works](#how-it-works) · [Roadmap](#roadmap)

<img src="docs/screenshot.png" alt="Lektor reading a document aloud, with the current sentence highlighted" width="860" />

</div>

## Why

Text-to-speech readers are great for focus, for accessibility, and for getting through a reading list on a walk.
But the good ones cost $139 a year, want an account, and send every document you open to their servers.

Open-source neural voices are now good enough that none of that is necessary. Lektor runs
[Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), an 82M-parameter text-to-speech model, directly on your
computer. After a one-time model download, it works with the Wi-Fi off.

## Features

- **Reads PDF, EPUB, TXT, Markdown, HTML and web pages.** Drag and drop a file, paste text, or give it a URL.
- **Follow along.** The sentence being read is highlighted and kept in view. Click any sentence to jump there.
- **14 natural voices**, US and UK English, at 0.75× to 2× speed.
- **Turn anything into an audiobook.** Export a whole document as an MP3.
- **Remembers your place** in every document in your library.
- **Keyboard first:** <kbd>Space</kbd> play and pause, <kbd>←</kbd> <kbd>→</kbd> previous and next sentence.
- **Private by design.** No telemetry, no account, no server. Documents are stored locally.
- **Uses your GPU when it can** (WebGPU), and falls back to the CPU.

## Lektor vs Speechify

|                                 | Lektor                     | Speechify Premium         |
| ------------------------------- | -------------------------- | ------------------------- |
| Price                           | **Free**                   | $139/year or $29/month    |
| Account required                | **No**                     | Yes                       |
| Where your text is turned into speech | **On your computer** | Their cloud               |
| Works without internet          | **Always** (after first run) | Downloaded content only |
| MP3 export                      | Yes                        | Yes                       |
| Open source                     | **Yes (MIT)**              | No                        |
| Languages                       | English (more coming)      | 60+                       |
| Mobile apps                     | Not yet                    | Yes                       |

Speechify does a lot more than Lektor today. Lektor's point is that the core of it, a great reading voice, should be free and private.

## Install

Grab the installer for your system from [**Releases**](https://github.com/foldnine/lektor/releases/latest):

| System | File |
| --- | --- |
| macOS (Apple Silicon) | `Lektor_x.y.z_aarch64.dmg` |
| macOS (Intel) | `Lektor_x.y.z_x64.dmg` |
| Windows | `Lektor_x.y.z_x64-setup.exe` |
| Linux (experimental) | `.AppImage` / `.deb` |

The first launch downloads the voice model once (about 330 MB; low-end machines with fewer than 4 CPU threads get a smaller 90 MB version, which is slower). After that, Lektor runs offline.

> **Linux note:** the Linux build uses WebKitGTK, which currently loads the voice model very slowly or not at all.
> Until that's fixed, Linux users can run the web version locally (see below) in Chrome or Firefox.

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
  so there is no gap between sentences.
- **Desktop shell:** [Tauri 2](https://tauri.app). The installer is small because it uses the system webview, not a bundled browser.
- **Storage:** IndexedDB for your library, the browser cache for the model. Nothing is sent anywhere.

## Roadmap

- [x] Clean PDF text: skips running headers, footers and page numbers; keeps paragraphs whole across pages, columns and footnotes
- [ ] Word-level highlighting
- [ ] Browser extension: read any page with one click
- [ ] More languages (Kokoro supports Spanish, French, Japanese, Chinese, Hindi, Italian and Portuguese)
- [ ] Native (Rust) inference for faster generation on older machines
- [ ] OCR for scanned PDFs
- [ ] Mobile apps

Have an idea? [Open an issue](https://github.com/foldnine/lektor/issues).

## Contributing

PRs are welcome. Good first issues are labeled
[`good first issue`](https://github.com/foldnine/lektor/labels/good%20first%20issue).
Run `npm run dev`, make your change, and open a PR with a short description and a screenshot if the UI changed.

## Credits

- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad (Apache 2.0)
- [kokoro-js](https://github.com/hexgrad/kokoro/tree/main/kokoro.js) and [Transformers.js](https://github.com/huggingface/transformers.js) by Hugging Face
- [pdf.js](https://mozilla.github.io/pdf.js/) and [Readability](https://github.com/mozilla/readability) by Mozilla

## License

MIT © [FoldNine](https://foldnine.dev). If Lektor saves you $139 a year, a ⭐ helps other people find it.
