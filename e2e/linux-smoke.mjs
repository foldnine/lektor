// End-to-end check of the Linux desktop app (WebKitGTK) through tauri-driver.
// Starts the app, waits for the voice model to load, then plays the sample and
// checks that audio starts. Usage: node e2e/linux-smoke.mjs <path-to-binary>
const app = process.argv[2];
const DRIVER = "http://127.0.0.1:4444";
const LOAD_TIMEOUT = 20 * 60_000;

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...a);

async function wd(method, path, body) {
  const res = await fetch(DRIVER + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path}: ${JSON.stringify(json.value ?? json).slice(0, 500)}`);
  return json.value;
}

let session;
for (let i = 0; i < 30 && !session; i++) {
  try {
    session = (await wd("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application: app } } } }))
      .sessionId;
  } catch (e) {
    if (i === 29) throw e;
    await new Promise((r) => setTimeout(r, 1000));
  }
}
// Generating speech on a CI CPU is slow; allow scripts to wait for it.
await wd("POST", `/session/${session}/timeouts`, { script: 300_000 });
const run = (script, ...args) => wd("POST", `/session/${session}/execute/sync`, { script, args });
const runAsync = (script, ...args) => wd("POST", `/session/${session}/execute/async`, { script, args });

log("user agent:", await run("return navigator.userAgent"));
log("crossOriginIsolated:", await run("return self.crossOriginIsolated"), "webgpu:", await run("return 'gpu' in navigator"));

const badge = () => run(`const el = document.querySelector("aside > div:last-child"); return el ? el.innerText.replace(/\\s+/g, " ") : ""`);
let last = "";
let ready = false;
while (Date.now() - t0 < LOAD_TIMEOUT) {
  const b = await badge();
  if (b !== last) {
    log("badge:", b);
    last = b;
  }
  if (/Voice ready/.test(b)) {
    log("model loaded in", ((Date.now() - t0) / 1000).toFixed(0), "s");
    ready = true;
    break;
  }
  if (/Try again/.test(b)) break;
  await new Promise((r) => setTimeout(r, 5000));
}
if (!ready) {
  log("FAIL: the voice model did not load");
  await wd("DELETE", `/session/${session}`).catch(() => {});
  process.exit(1);
}

// Count audio clips that start playing, then play the sample.
await run(`
  window.__clips = 0;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { window.__clips++; return start.apply(this, a); };
`);
await run(`[...document.querySelectorAll("button")].find((b) => /try a sample/i.test(b.innerText)).click()`);
await new Promise((r) => setTimeout(r, 1000));
await run(`document.querySelector('[title="Play / pause (space)"]').click()`);
const played = await runAsync(`
  const done = arguments[arguments.length - 1];
  const t = Date.now();
  const tick = () => (window.__clips >= 2 || Date.now() - t > 240000 ? done(window.__clips) : setTimeout(tick, 500));
  tick();
`);
log("clips played:", played);
await wd("DELETE", `/session/${session}`).catch(() => {});
if (played < 2) {
  log("FAIL: playback did not start");
  process.exit(1);
}
log("OK");
