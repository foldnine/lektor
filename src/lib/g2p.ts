/**
 * Text to Kokoro phonemes for the languages that use eSpeak NG, following what
 * Kokoro was trained on (misaki's EspeakG2P): eSpeak's IPA with stress marks,
 * a few multi-letter phonemes folded into one symbol, punctuation kept.
 *
 * `espeak` returns eSpeak's IPA with "_" between phonemes and one line per
 * clause, for one piece of text without punctuation.
 */
export type Espeak = (text: string) => string;

// Punctuation Kokoro hears (plus marks we map to it), with the spaces around it.
const PUNCT = /(\s*[;:,.!?¡¿—…"«»“”()।॥]+\s*)+/g;

// Multi-letter phonemes Kokoro writes as a single symbol.
const FOLD: Record<string, string> = {
  aɪ: "I",
  aʊ: "W",
  dz: "ʣ",
  dʒ: "ʤ",
  eɪ: "A",
  oʊ: "O",
  əʊ: "Q",
  ss: "S",
  ts: "ʦ",
  tʃ: "ʧ",
  ɔɪ: "Y",
};

/** One run of words (no punctuation) to phonemes. */
function words(espeak: Espeak, text: string): string {
  if (!/[\p{L}\p{N}]/u.test(text)) return "";
  return espeak(text)
    .split("\n")
    .map((line) =>
      line
        .trim()
        .split(" ")
        .map((word) =>
          word
            .split("_")
            .map((ph) => {
              // A stress mark comes first, as in "ˈeɪ".
              const stress = /^[ˈˌ]/.test(ph) ? ph[0] : "";
              return stress + (FOLD[ph.slice(stress.length)] ?? ph.slice(stress.length));
            })
            .join(""),
        )
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean)
    .join(" ")
    .replace(/-/g, "");
}

/** Map punctuation to the symbols in Kokoro's vocabulary. */
function punctuation(p: string): string {
  return p
    .replace(/[¡¿]/g, "")
    .replace(/«/g, "“")
    .replace(/»/g, "”")
    .replace(/[।॥]/g, ".");
}

export function phonemize(espeak: Espeak, text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(PUNCT)) {
    out += words(espeak, text.slice(last, m.index));
    out += punctuation(m[0]);
    last = m.index + m[0].length;
  }
  out += words(espeak, text.slice(last));
  return out.replace(/\s+/g, " ").trim();
}
