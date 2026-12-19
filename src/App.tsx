import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Engine } from "./lib/engine";
import { Player, type PlayerState } from "./lib/player";
import { flatten, segment } from "./lib/sentences";
import { deleteDoc, listDocs, loadPrefs, putDoc, savePrefs, type Doc, type Prefs } from "./lib/store";
import { importFile, importPasted, importUrl, type ImportedDoc } from "./lib/importers";
import { exportMp3 } from "./lib/exporter";
import { saveFile } from "./lib/platform";
import { DEFAULT_VOICE, SPEEDS, voicesFor } from "./lib/voices";
import { LANG_CODES, LANGUAGES, detectLang, voiceLang, type Lang } from "./lib/languages";
import { SAMPLE } from "./lib/sample";
import { Icon } from "./Icon";
import { countWords, listenTime } from "./lib/time";

type ModelState = {
  status: "loading" | "ready" | "error";
  loaded: number;
  total: number;
  message?: string;
  device?: string;
};
type Modal = null | "paste" | "url";

const ACCEPT = ".pdf,.epub,.txt,.md,.markdown,.html,.htm";

// One engine (one web worker, one copy of the model) for the whole app.
const sharedEngine = new Engine();

// Word counts per document, so the library doesn't recount whole books on every update.
const wordCache = new Map<string, { length: number; words: number }>();
function wordsIn(d: Doc): number {
  const hit = wordCache.get(d.id);
  if (hit && hit.length === d.text.length) return hit.words;
  const words = countWords(d.text);
  wordCache.set(d.id, { length: d.text.length, words });
  return words;
}

/** Listening time left in a library document at its saved position. */
function timeLeft(d: Doc, speed: number): string | null {
  if (d.total > 1 && d.position >= d.total - 1) return null; // finished
  const done = d.position ? d.position / Math.max(1, d.total) : 0;
  return listenTime(wordsIn(d) * (1 - done), speed);
}

type Sleep = { kind: "off" } | { kind: "paragraph" } | { kind: "minutes"; until: number };

export default function App() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [model, setModel] = useState<ModelState>({ status: "loading", loaded: 0, total: 0 });
  const [player, setPlayer] = useState<PlayerState>({ index: 0, playing: false, buffering: false });
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);
  const exportAbort = useRef<AbortController | null>(null);

  const engine = sharedEngine;
  useEffect(
    () =>
      engine.subscribe({
        progress: (loaded, total) => setModel((m) => ({ ...m, loaded, total })),
        status: (message) => setModel((m) => ({ ...m, message })),
        ready: (device) => setModel((m) => ({ ...m, status: "ready", device })),
        error: (message) => setModel((m) => ({ ...m, status: "error", message })),
      }),
    [engine],
  );
  const [p] = useState(() => new Player(engine, prefs, setPlayer));

  const docText = doc?.text;
  const docLang: Lang = useMemo(() => doc?.lang ?? (docText ? detectLang(docText) : "en"), [doc?.lang, docText]);
  const paragraphs = useMemo(
    () => (docText ? segment(docText, LANGUAGES[docLang].locale) : []),
    [docText, docLang],
  );
  const sentences = useMemo(() => flatten(paragraphs), [paragraphs]);

  // Sleep timer: stop after some minutes, or at the end of the paragraph.
  const [sleep, setSleep] = useState<Sleep>({ kind: "off" });
  const [now, setNow] = useState(() => Date.now());
  const paragraphEnd = useMemo(() => {
    const end = new Map<number, number>();
    for (const para of paragraphs) for (const s of para.sentences) end.set(s.id, para.sentences.at(-1)!.id);
    return end;
  }, [paragraphs]);
  useEffect(() => {
    const off = () => setSleep({ kind: "off" });
    if (sleep.kind !== "minutes") return;
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    // When time is up, finish the sentence being read, then stop.
    const timer = setTimeout(() => {
      if (p.state.playing) p.stopAfter(p.state.index, off);
      else off();
    }, sleep.until - Date.now());
    return () => {
      clearInterval(tick);
      clearTimeout(timer);
    };
  }, [sleep, p]);
  useEffect(() => {
    if (sleep.kind === "paragraph") {
      p.stopAfter(paragraphEnd.get(player.index) ?? player.index, () => setSleep({ kind: "off" }));
    } else if (sleep.kind === "off") p.stopAfter(null);
  }, [sleep, paragraphEnd, player.index, p]);
  // Words up to and including each sentence, for "time left".
  const wordsThrough = useMemo(() => {
    let n = 0;
    return sentences.map((s) => (n += countWords(s.text)));
  }, [sentences]);
  const totalWords = wordsThrough[wordsThrough.length - 1] ?? 0;
  const wordsLeft = totalWords - (wordsThrough[player.index - 1] ?? 0);

  useEffect(() => {
    engine.load();
    listDocs().then(setDocs).catch(() => {});
  }, [engine]);

  // Load sentences into the player when the document changes.
  useEffect(() => {
    p.setSentences(sentences, doc?.position ?? 0);
  }, [sentences]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist reading position.
  useEffect(() => {
    if (!doc || doc.position === player.index) return;
    const t = setTimeout(() => {
      const next = { ...doc, position: player.index };
      setDoc(next);
      putDoc(next).catch(() => {});
      setDocs((all) => all.map((d) => (d.id === next.id ? next : d)));
    }, 400);
    return () => clearTimeout(t);
  }, [player.index]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the active sentence in view.
  useEffect(() => {
    document
      .querySelector(`[data-sid="${player.index}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [player.index, doc?.id]);

  const updatePrefs = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    if (patch.voice) next.voices = { ...prefs.voices, [voiceLang(patch.voice)]: patch.voice };
    setPrefs(next);
    savePrefs(next);
    p.setSettings(next);
  };

  /** A voice in another language means the reader is telling us the document's language. */
  const pickVoice = (voice: string) => {
    updatePrefs({ voice });
    const lang = voiceLang(voice);
    if (!doc || lang === docLang) return;
    const next = { ...doc, lang, total: flatten(segment(doc.text, LANGUAGES[lang].locale)).length };
    setDoc(next);
    putDoc(next).catch(() => {});
    setDocs((all) => all.map((d) => (d.id === next.id ? next : d)));
  };

  const openDoc = useCallback(
    async (d: Doc) => {
      p.stop();
      // Read each document in its own language: switch to that language's voice.
      const lang = d.lang ?? detectLang(d.text);
      if (voiceLang(prefs.voice) !== lang) updatePrefs({ voice: prefs.voices?.[lang] ?? DEFAULT_VOICE[lang] });
      const opened = { ...d, openedAt: Date.now() };
      setDoc(opened);
      await putDoc(opened).catch(() => {});
      setDocs(await listDocs());
    },
    [p, prefs], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const addDoc = useCallback(
    async (imported: ImportedDoc) => {
      if (!imported.text.trim()) throw new Error("No readable text found in that document.");
      const now = Date.now();
      const lang = detectLang(imported.text);
      const total = flatten(segment(imported.text, LANGUAGES[lang].locale)).length;
      const d: Doc = { id: crypto.randomUUID(), ...imported, lang, position: 0, total, createdAt: now, openedAt: now };
      await openDoc(d);
    },
    [openDoc],
  );

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || String(e));
    } finally {
      setBusy(null);
    }
  }, []);

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      if (!list.length) return;
      run(`Opening ${list[0].name}…`, async () => {
        for (const f of list) await addDoc(await importFile(f));
      });
    },
    [addDoc, run],
  );

  const removeDoc = async (id: string) => {
    await deleteDoc(id);
    if (doc?.id === id) {
      p.stop();
      setDoc(null);
    }
    setDocs(await listDocs());
  };

  const startExport = () => {
    if (!doc) return;
    const ctrl = new AbortController();
    exportAbort.current = ctrl;
    setExporting({ done: 0, total: sentences.length });
    run("", async () => {
      try {
        const mp3 = await exportMp3(
          engine,
          paragraphs,
          prefs.voice,
          prefs.speed,
          (done, total) => setExporting({ done, total }),
          ctrl.signal,
        );
        const name = `${doc.title.replace(/[^\p{L}\p{N} _.-]+/gu, "").trim() || "lektor"}.mp3`;
        await saveFile(name, mp3, "audio/mpeg");
      } catch (e) {
        if ((e as Error).name !== "AbortError" && !ctrl.signal.aborted) throw e;
      } finally {
        setExporting(null);
      }
    });
  };

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (modal || t.closest("input, textarea, select")) return;
      if (e.code === "Space") {
        e.preventDefault();
        p.toggle();
      } else if (e.key === "ArrowRight") p.seek(p.state.index + 1);
      else if (e.key === "ArrowLeft") p.seek(p.state.index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p, modal]);

  // Media keys and the OS media controls.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({ title: doc?.title ?? "Lektor", artist: "Lektor" });
    session.playbackState = player.playing ? "playing" : "paused";
    session.setActionHandler("play", () => {
      if (!p.state.playing) p.toggle();
    });
    session.setActionHandler("pause", () => {
      if (p.state.playing) p.toggle();
    });
    session.setActionHandler("previoustrack", () => p.seek(p.state.index - 1));
    session.setActionHandler("nexttrack", () => p.seek(p.state.index + 1));
    return () => {
      for (const action of ["play", "pause", "previoustrack", "nexttrack"] as const) {
        session.setActionHandler(action, null);
      }
    };
  }, [p, doc, player.playing]);

  // Highlight the word being spoken. A CSS highlight moves a range over the
  // text, so the page doesn't re-render for every word.
  useEffect(() => {
    if (!("highlights" in CSS) || typeof Highlight === "undefined") return;
    const stop = p.followSpokenWords((w) => {
      const text = w && document.querySelector(`[data-sid="${w.index}"]`)?.firstChild;
      if (!w || !(text instanceof Text)) return void CSS.highlights.delete("lektor-word");
      const range = new Range();
      range.setStart(text, Math.min(w.from, text.length));
      range.setEnd(text, Math.min(w.to, text.length));
      CSS.highlights.set("lektor-word", new Highlight(range));
    });
    return () => {
      stop();
      CSS.highlights.delete("lektor-word");
    };
  }, [p]);

  // Drag & drop anywhere.
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer?.files.length) handleFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [handleFiles]);

  const fileInput = useRef<HTMLInputElement>(null);
  const progress = sentences.length ? (player.index + 1) / sentences.length : 0;

  return (
    <div className="flex h-full">
      {/* Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-ink-100 bg-paper-100">
        <div className="flex items-center gap-2.5 px-5 pt-6 pb-5">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-8 w-8 rounded-[9px] dark:ring-1 dark:ring-ink-200" />
          <div>
            <div className="font-serif text-xl leading-none font-semibold tracking-tight">Lektor</div>
            <div className="mt-1 text-[11px] text-ink-500">Reads aloud · 100% offline</div>
          </div>
        </div>

        <div className="space-y-1 px-3">
          <SideButton icon="file" onClick={() => fileInput.current?.click()}>
            Open file
          </SideButton>
          <SideButton icon="clipboard" onClick={() => setModal("paste")}>
            Paste text
          </SideButton>
          <SideButton icon="link" onClick={() => setModal("url")}>
            From a web page
          </SideButton>
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {import.meta.env.VITE_WEB_DEMO && (
          <a
            href="https://github.com/foldnine/lektor"
            target="_blank"
            rel="noreferrer"
            className="mx-3 mt-4 block rounded-lg border border-ink-100 px-3 py-2.5 text-xs leading-relaxed text-ink-500 hover:border-ink-200 hover:text-ink-700"
          >
            This is the web version. Get the desktop app, or the source, on{" "}
            <span className="font-medium text-ink-700 underline underline-offset-2">GitHub</span>
          </a>
        )}

        <div className="mt-6 px-5 text-xs font-medium text-ink-500">Library</div>
        <div className="mt-2 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {docs.length === 0 && <div className="px-2 py-3 text-sm text-ink-500">Nothing here yet.</div>}
          {docs.map((d) => {
            const pct = d.position ? Math.round(((d.position + 1) / Math.max(1, d.total)) * 100) : 0;
            const left = timeLeft(d, prefs.speed);
            return (
              <div
                key={d.id}
                className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 ${
                  doc?.id === d.id ? "bg-paper-200" : "hover:bg-paper-200/60"
                }`}
                onClick={() => openDoc(d)}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{d.title}</div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-ink-100">
                      <div className="h-full bg-accent-500" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="shrink-0 text-[11px] text-ink-500 tabular-nums">
                      {left === null ? "Finished" : `${left} left`}
                    </span>
                  </div>
                </div>
                <button
                  title="Remove"
                  className="rounded p-1 text-ink-400 opacity-0 group-hover:opacity-100 hover:bg-ink-100 hover:text-ink-700"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeDoc(d.id);
                  }}
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <ModelBadge
          model={model}
          onRetry={() => {
            setModel({ status: "loading", loaded: 0, total: 0 });
            engine.retry();
          }}
        />
      </aside>

      {/* Main */}
      <main className="flex min-w-0 flex-1 flex-col bg-paper-50">
        {error && (
          <div className="flex items-center gap-3 border-b border-red-200 bg-red-50 px-6 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError(null)} className="text-red-600 hover:text-red-900 dark:text-red-300 dark:hover:text-red-100">
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>
        )}
        {busy && (
          <div className="border-b border-ink-100 bg-paper-100 px-6 py-2 text-sm text-ink-600">{busy}</div>
        )}

        <div className="flex-1 overflow-y-auto" tabIndex={0} aria-label="Document">
          {doc ? (
            <article className="mx-auto max-w-[44rem] px-8 pt-14 pb-40">
              <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight">{doc.title}</h1>
              <div className="mt-2 mb-10 truncate text-sm text-ink-500">
                {doc.source} · {listenTime(totalWords, prefs.speed)} listen
              </div>
              <div className="font-serif text-[1.2rem] leading-[1.85] text-ink-800">
                {paragraphs.map((para, pi) => (
                  <p key={pi} className="mb-6">
                    {para.sentences.map((s) => (
                      <span
                        key={s.id}
                        data-sid={s.id}
                        onClick={() => p.play(s.id)}
                        className={`cursor-pointer rounded-[3px] transition-colors duration-200 ${
                          s.id === player.index
                            ? "bg-accent-200 box-decoration-clone px-0.5 text-ink-950"
                            : s.id < player.index
                              ? "text-ink-500 hover:bg-paper-200"
                              : "hover:bg-paper-200"
                        }`}
                      >
                        {s.text}{" "}
                      </span>
                    ))}
                  </p>
                ))}
              </div>
            </article>
          ) : (
            <Empty
              resume={docs.find((d) => timeLeft(d, prefs.speed) !== null) ?? null}
              speed={prefs.speed}
              downloading={model.status === "loading" && model.total > 0}
              onOpen={() => fileInput.current?.click()}
              onSample={() => run("", () => addDoc(SAMPLE))}
              onResume={openDoc}
            />
          )}
        </div>

        {/* Player bar */}
        {doc && (
          <div className="border-t border-ink-100 bg-paper-50/95 backdrop-blur">
            <div
              className="group h-1.5 cursor-pointer bg-ink-100"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                p.seek(Math.floor(((e.clientX - r.left) / r.width) * sentences.length));
              }}
            >
              <div className="h-full bg-accent-500 transition-[width]" style={{ width: `${progress * 100}%` }} />
            </div>
            <div className="flex items-center gap-4 px-6 py-3 max-xl:gap-3">
              <div className="flex items-center gap-1">
                <RoundButton title="Previous sentence (←)" onClick={() => p.seek(player.index - 1)}>
                  <Icon name="prev" className="h-4 w-4" />
                </RoundButton>
                <button
                  title="Play / pause (space)"
                  disabled={model.status === "error"}
                  onClick={() => p.toggle()}
                  className="grid h-12 w-12 place-items-center rounded-full bg-ink-900 text-paper-50 shadow-sm transition hover:bg-ink-800 disabled:opacity-40"
                >
                  {player.playing && (player.buffering || model.status === "loading") ? (
                    <Icon name="spinner" className="h-5 w-5 animate-spin" />
                  ) : player.playing ? (
                    <Icon name="pause" className="h-5 w-5" />
                  ) : (
                    <Icon name="play" className="ml-0.5 h-5 w-5" />
                  )}
                </button>
                <RoundButton title="Next sentence (→)" onClick={() => p.seek(player.index + 1)}>
                  <Icon name="next" className="h-4 w-4" />
                </RoundButton>
              </div>

              <div className="min-w-0 flex-1 truncate text-sm text-ink-500 tabular-nums">
                {player.index + 1} of {sentences.length}
                <span className="text-ink-500"> · {listenTime(wordsLeft, prefs.speed)} left</span>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <span className="text-ink-500 max-xl:sr-only">Voice</span>
                <select
                  value={prefs.voice}
                  onChange={(e) => pickVoice(e.target.value)}
                  className="rounded-md border border-ink-200 bg-surface px-2 py-1.5"
                >
                  {LANG_CODES.map((lang) => (
                    <optgroup key={lang} label={LANGUAGES[lang].name}>
                      {voicesFor(lang).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} · {v.accent ? `${v.accent} ` : ""}
                          {v.gender}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-sm">
                <span className="text-ink-500 max-xl:sr-only">Speed</span>
                <select
                  value={prefs.speed}
                  onChange={(e) => updatePrefs({ speed: Number(e.target.value) })}
                  className="rounded-md border border-ink-200 bg-surface px-2 py-1.5 tabular-nums"
                >
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-sm" title="Sleep timer">
                <Icon name="moon" className="h-4 w-4 text-ink-500" />
                <span className="sr-only">Sleep timer</span>
                <select
                  value={sleep.kind === "minutes" ? "timer" : sleep.kind}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "off" || v === "paragraph") setSleep({ kind: v });
                    else if (v !== "timer") {
                      setNow(Date.now());
                      setSleep({ kind: "minutes", until: Date.now() + Number(v) * 60_000 });
                    }
                  }}
                  className="rounded-md border border-ink-200 bg-surface px-2 py-1.5 tabular-nums"
                >
                  <option value="off">Off</option>
                  {sleep.kind === "minutes" && (
                    <option value="timer">{Math.max(1, Math.ceil((sleep.until - now) / 60_000))} min left</option>
                  )}
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="60">60 min</option>
                  <option value="paragraph">Paragraph</option>
                </select>
              </label>

              {exporting ? (
                <button
                  onClick={() => exportAbort.current?.abort()}
                  className="flex items-center gap-2 rounded-md border border-ink-200 bg-surface px-3 py-1.5 text-sm tabular-nums hover:bg-paper-100"
                  title="Cancel export"
                >
                  <Icon name="spinner" className="h-4 w-4 animate-spin" />
                  {Math.round((exporting.done / Math.max(1, exporting.total)) * 100)}%
                  <Icon name="x" className="h-3.5 w-3.5 text-ink-400" />
                </button>
              ) : (
                <button
                  onClick={startExport}
                  disabled={model.status === "error"}
                  className="flex items-center gap-2 rounded-md border border-ink-200 bg-surface px-3 py-1.5 text-sm hover:bg-paper-100 disabled:opacity-40"
                  title="Export the whole document as an MP3 audiobook"
                >
                  <Icon name="download" className="h-4 w-4" />
                  <span className="max-xl:sr-only">MP3</span>
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-accent-500 bg-paper-50/85">
          <div className="font-serif text-2xl text-ink-800">Drop to read it aloud</div>
        </div>
      )}

      {modal === "paste" && (
        <TextModal
          title="Paste text"
          placeholder="Paste anything: an email, an article, your notes…"
          multiline
          submit="Read it"
          onClose={() => setModal(null)}
          onSubmit={(v) => run("", () => addDoc(importPasted(v)))}
        />
      )}
      {modal === "url" && (
        <TextModal
          title="Read a web page"
          placeholder="https://…"
          submit="Fetch"
          onClose={() => setModal(null)}
          onSubmit={(v) => run(`Fetching ${v}…`, async () => addDoc(await importUrl(v.trim())))}
        />
      )}
    </div>
  );
}

function SideButton({ icon, children, onClick }: { icon: string; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-700 hover:bg-paper-200"
    >
      <Icon name={icon} className="h-4 w-4 text-ink-500" />
      {children}
    </button>
  );
}

function RoundButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="grid h-9 w-9 place-items-center rounded-full text-ink-600 hover:bg-paper-200"
    >
      {children}
    </button>
  );
}

function ModelBadge({ model, onRetry }: { model: ModelState; onRetry: () => void }) {
  if (model.status === "ready")
    return (
      <div className="flex items-center gap-2 border-t border-ink-100 px-5 py-3 text-xs text-ink-500">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Voice ready · runs on your {model.device === "webgpu" ? "GPU" : "CPU"}
      </div>
    );
  if (model.status === "error")
    return (
      <div className="border-t border-ink-100 px-5 py-3 text-xs">
        <div className="text-red-700 dark:text-red-400">{model.message}</div>
        <button onClick={onRetry} className="mt-2 font-medium text-ink-800 underline underline-offset-2 hover:text-ink-950">
          Try again
        </button>
      </div>
    );
  const downloading = model.total > 0 && model.loaded < model.total;
  const pct = model.total ? Math.round((model.loaded / model.total) * 100) : 0;
  const mb = (bytes: number) => Math.round(bytes / 1e6);
  return (
    <div className="border-t border-ink-100 px-5 py-3 text-xs text-ink-500">
      <div className="flex justify-between gap-2">
        <span className="truncate">
          {downloading ? "Downloading the voice" : (model.message ?? "Loading the voice…")}
        </span>
        {downloading && (
          <span className="shrink-0 tabular-nums">
            {mb(model.loaded)} of {mb(model.total)} MB
          </span>
        )}
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-ink-100">
        <div className="h-full bg-ink-700 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Empty(props: {
  resume: Doc | null;
  speed: number;
  downloading: boolean;
  onOpen: () => void;
  onSample: () => void;
  onResume: (d: Doc) => void;
}) {
  const { resume } = props;
  const pct = resume?.position ? Math.round(((resume.position + 1) / Math.max(1, resume.total)) * 100) : 0;
  return (
    <div className="grid h-full place-items-center px-8">
      <div className="max-w-xl text-center">
        <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight text-balance">
          <span className="block">Listen to anything.</span>
          <span className="block text-ink-400">Nothing leaves your machine.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-md text-ink-500">
          Drop a PDF, EPUB, text file or web page here. Lektor reads it aloud with natural AI voices that run
          entirely on your computer.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <button
            onClick={props.onOpen}
            className="rounded-lg bg-ink-900 px-5 py-2.5 text-sm font-medium text-paper-50 hover:bg-ink-800"
          >
            Open a file
          </button>
          <button
            onClick={props.onSample}
            className="rounded-lg border border-ink-200 bg-surface px-5 py-2.5 text-sm font-medium hover:bg-paper-100"
          >
            Try a sample
          </button>
        </div>
        {props.downloading && (
          <p className="mt-6 text-xs text-ink-500">
            The first launch downloads the voice once (about 330 MB). After that, Lektor works offline.
          </p>
        )}
        {resume && (
          <button
            onClick={() => props.onResume(resume)}
            className="mx-auto mt-12 flex w-full max-w-sm items-center gap-4 rounded-xl border border-ink-100 bg-surface px-4 py-3 text-left transition-colors hover:border-ink-200 hover:bg-paper-100"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-900 text-paper-50">
              <Icon name="play" className="ml-0.5 h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink-500">Continue listening</span>
              <span className="block truncate text-sm font-medium">{resume.title}</span>
              <span className="mt-1.5 flex items-center gap-2">
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-ink-100">
                  <span className="block h-full bg-accent-500" style={{ width: `${pct}%` }} />
                </span>
                <span className="text-[11px] text-ink-500 tabular-nums">{timeLeft(resume, props.speed)} left</span>
              </span>
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

function TextModal(props: {
  title: string;
  placeholder: string;
  submit: string;
  multiline?: boolean;
  onClose: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  const done = () => {
    if (!value.trim()) return;
    props.onSubmit(value);
    props.onClose();
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6" onClick={props.onClose}>
      <div
        className="w-full max-w-xl rounded-2xl bg-paper-50 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") props.onClose();
          if (e.key === "Enter" && (!props.multiline || e.metaKey || e.ctrlKey)) done();
        }}
      >
        <h3 className="font-serif text-xl font-semibold">{props.title}</h3>
        {props.multiline ? (
          <textarea
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={props.placeholder}
            className="mt-4 h-64 w-full resize-none rounded-lg border border-ink-200 bg-surface p-3 text-sm outline-none focus:border-ink-400"
          />
        ) : (
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={props.placeholder}
            className="mt-4 w-full rounded-lg border border-ink-200 bg-surface p-3 text-sm outline-none focus:border-ink-400"
          />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={props.onClose} className="rounded-lg px-4 py-2 text-sm text-ink-600 hover:bg-paper-200">
            Cancel
          </button>
          <button
            onClick={done}
            className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-medium text-paper-50 hover:bg-ink-800"
          >
            {props.submit}
          </button>
        </div>
      </div>
    </div>
  );
}
