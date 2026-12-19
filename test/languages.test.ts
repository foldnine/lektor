import { describe, expect, it } from "vitest";
import { detectLang, voiceLang } from "../src/lib/languages";
import { DEFAULT_VOICE, VOICES } from "../src/lib/voices";

describe("detectLang", () => {
  it.each([
    ["en", "The quick brown fox jumps over the lazy dog, and it was the best day of the year for him."],
    ["es", "El perro corre por la calle y los niños juegan en el parque con sus amigos."],
    ["fr", "Les enfants jouent dans le jardin et nous sommes très contents pour vous."],
    ["it", "Il treno è arrivato alla stazione e gli amici della scuola non sono ancora qui."],
    ["pt", "O carro vermelho está na garagem da minha casa e você não pode usar."],
    ["hi", "आज मौसम बहुत अच्छा है और मैं पार्क में टहलने जा रहा हूँ।"],
  ])("recognizes %s", (lang, text) => {
    expect(detectLang(text)).toBe(lang);
  });

  it("falls back to English for text with no clues", () => {
    expect(detectLang("1234 5678")).toBe("en");
  });
});

describe("voices", () => {
  it("map to their language by id", () => {
    expect(voiceLang("af_heart")).toBe("en");
    expect(voiceLang("bm_george")).toBe("en");
    expect(voiceLang("ef_dora")).toBe("es");
    expect(voiceLang("pf_dora")).toBe("pt");
    expect(voiceLang("hm_psi")).toBe("hi");
  });

  it("include a default voice for every language", () => {
    for (const [lang, voice] of Object.entries(DEFAULT_VOICE)) {
      expect(VOICES.some((v) => v.id === voice)).toBe(true);
      expect(voiceLang(voice)).toBe(lang);
    }
  });
});
