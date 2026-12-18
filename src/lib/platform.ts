export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Fetch a page as text. In the desktop app this goes through Rust, so CORS doesn't apply. */
export async function fetchText(url: string): Promise<string> {
  if (isTauri) {
    const { fetch } = await import("@tauri-apps/plugin-http");
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
    return res.text();
  }
  const res = await fetch(url).catch(() => {
    throw new Error("The browser blocked this request (CORS). URL import works in the desktop app.");
  });
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return res.text();
}

/** Save a binary file: native save dialog in the desktop app, a download in the browser. */
export async function saveFile(name: string, data: Uint8Array, mime: string): Promise<boolean> {
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({ defaultPath: name });
    if (!path) return false;
    await writeFile(path, data);
    return true;
  }
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
