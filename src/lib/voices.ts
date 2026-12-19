import { voiceLang, type Lang } from "./languages";

export const VOICES = [
  { id: "af_heart", name: "Heart", accent: "US", gender: "F" },
  { id: "af_bella", name: "Bella", accent: "US", gender: "F" },
  { id: "af_nicole", name: "Nicole (soft)", accent: "US", gender: "F" },
  { id: "af_sarah", name: "Sarah", accent: "US", gender: "F" },
  { id: "af_nova", name: "Nova", accent: "US", gender: "F" },
  { id: "am_michael", name: "Michael", accent: "US", gender: "M" },
  { id: "am_fenrir", name: "Fenrir", accent: "US", gender: "M" },
  { id: "am_puck", name: "Puck", accent: "US", gender: "M" },
  { id: "am_adam", name: "Adam", accent: "US", gender: "M" },
  { id: "bf_emma", name: "Emma", accent: "UK", gender: "F" },
  { id: "bf_isabella", name: "Isabella", accent: "UK", gender: "F" },
  { id: "bm_george", name: "George", accent: "UK", gender: "M" },
  { id: "bm_fable", name: "Fable", accent: "UK", gender: "M" },
  { id: "bm_lewis", name: "Lewis", accent: "UK", gender: "M" },
  { id: "ef_dora", name: "Dora", accent: "", gender: "F" },
  { id: "em_alex", name: "Alex", accent: "", gender: "M" },
  { id: "ff_siwis", name: "Siwis", accent: "", gender: "F" },
  { id: "if_sara", name: "Sara", accent: "", gender: "F" },
  { id: "im_nicola", name: "Nicola", accent: "", gender: "M" },
  { id: "pf_dora", name: "Dora", accent: "", gender: "F" },
  { id: "pm_alex", name: "Alex", accent: "", gender: "M" },
  { id: "hf_alpha", name: "Alpha", accent: "", gender: "F" },
  { id: "hf_beta", name: "Beta", accent: "", gender: "F" },
  { id: "hm_omega", name: "Omega", accent: "", gender: "M" },
  { id: "hm_psi", name: "Psi", accent: "", gender: "M" },
] as const;

/** The voice to use for a language when the reader hasn't picked one yet. */
export const DEFAULT_VOICE: Record<Lang, string> = {
  en: "af_heart",
  es: "ef_dora",
  fr: "ff_siwis",
  it: "if_sara",
  pt: "pf_dora",
  hi: "hf_alpha",
};

export const voicesFor = (lang: Lang) => VOICES.filter((v) => voiceLang(v.id) === lang);

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
