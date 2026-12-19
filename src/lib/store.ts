import type { Lang } from "./languages";

export type Doc = {
  id: string;
  title: string;
  text: string;
  source: string;
  position: number; // sentence id to resume from
  total: number; // sentence count, for the progress bar
  lang?: Lang; // missing in documents saved before Lektor read other languages
  createdAt: number;
  openedAt: number;
};

const DB = "lektor";
const STORE = "docs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const listDocs = async () =>
  (await tx<Doc[]>("readonly", (s) => s.getAll())).sort((a, b) => b.openedAt - a.openedAt);
export const getDoc = (id: string) => tx<Doc | undefined>("readonly", (s) => s.get(id));
export const putDoc = (doc: Doc) => tx("readwrite", (s) => s.put(doc));
export const deleteDoc = (id: string) => tx("readwrite", (s) => s.delete(id));

const PREFS = "lektor:prefs";
/** `voices` remembers the voice last picked for each language. */
export type Prefs = { voice: string; speed: number; voices?: Partial<Record<Lang, string>> };
export function loadPrefs(): Prefs {
  try {
    return { voice: "af_heart", speed: 1, ...JSON.parse(localStorage.getItem(PREFS) ?? "{}") };
  } catch {
    return { voice: "af_heart", speed: 1 };
  }
}
export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS, JSON.stringify(p));
  } catch {
    /* storage unavailable: preferences just won't persist */
  }
}
