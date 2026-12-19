export type Lang = "en" | "es" | "fr" | "it" | "pt" | "hi";

/**
 * Languages Lektor can read. `espeak` is the eSpeak NG voice that turns text into
 * phonemes for Kokoro; English uses kokoro-js's own phonemizer instead.
 */
export const LANGUAGES: Record<Lang, { name: string; locale: string; espeak?: string }> = {
  en: { name: "English", locale: "en" },
  es: { name: "Español", locale: "es", espeak: "roa/es" },
  fr: { name: "Français", locale: "fr", espeak: "roa/fr" },
  it: { name: "Italiano", locale: "it", espeak: "roa/it" },
  pt: { name: "Português (Brasil)", locale: "pt-BR", espeak: "roa/pt-BR" },
  hi: { name: "हिन्दी", locale: "hi", espeak: "inc/hi" },
};

export const LANG_CODES = Object.keys(LANGUAGES) as Lang[];

/** Kokoro voice ids start with a letter for their language: af_heart, ef_dora, ff_siwis… */
const VOICE_PREFIX: Record<string, Lang> = { a: "en", b: "en", e: "es", f: "fr", h: "hi", i: "it", p: "pt" };

export function voiceLang(voice: string): Lang {
  return VOICE_PREFIX[voice[0]] ?? "en";
}

// Short, frequent words that tell these languages apart.
const STOPWORDS: Partial<Record<Lang, string[]>> = {
  en: ["the", "and", "of", "to", "is", "that", "with", "for", "you", "this", "are", "was", "it", "on", "have"],
  es: ["el", "la", "los", "las", "que", "y", "en", "es", "por", "con", "para", "una", "del", "se", "pero", "como"],
  fr: ["le", "la", "les", "et", "des", "est", "que", "une", "dans", "pour", "pas", "du", "qui", "sur", "avec", "vous"],
  it: ["il", "la", "che", "di", "e", "è", "per", "non", "una", "gli", "del", "della", "sono", "con", "anche", "lo"],
  pt: ["o", "a", "os", "as", "que", "e", "de", "do", "da", "não", "em", "um", "uma", "para", "com", "é", "você"],
};

/**
 * Guess a text's language from its script and common words. Only needs to be
 * right often enough to pick a sensible default voice; the reader can change it.
 */
export function detectLang(text: string): Lang {
  const sample = text.slice(0, 20000);
  const devanagari = sample.match(/[\u0900-\u097F]/g)?.length ?? 0;
  const latin = sample.match(/[A-Za-zÀ-ÿ]/g)?.length ?? 0;
  if (devanagari > latin) return "hi";
  const words = sample.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  let best: Lang = "en";
  let bestScore = 0;
  for (const [lang, list] of Object.entries(STOPWORDS) as [Lang, string[]][]) {
    const score = list.reduce((n, w) => n + (counts.get(w) ?? 0), 0);
    if (score > bestScore) [best, bestScore] = [lang, score];
  }
  return best;
}
