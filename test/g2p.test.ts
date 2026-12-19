import { beforeAll, describe, expect, it } from "vitest";
import init from "@echogarden/espeak-ng-emscripten";
import { phonemize, type Espeak } from "../src/lib/g2p";

describe("phonemize", () => {
  it("folds multi-letter phonemes, keeping their stress", () => {
    const fake: Espeak = () => "b_ˈeɪ_ŋ t_ʃ_a dʒ_ˈaɪ\n";
    expect(phonemize(fake, "x")).toBe("bˈAŋ tʃa ʤˈI");
  });

  it("keeps punctuation and joins clauses", () => {
    const fake: Espeak = (t) => (t.trim() === "Hola" ? "ˈo_l_a\n" : "k_ˈo_m_o\ne_s_t_ˈa_s\n");
    expect(phonemize(fake, "Hola, ¿cómo estás?")).toBe("ˈola, kˈomo estˈas?");
  });

  it("maps punctuation Kokoro doesn't know", () => {
    const fake: Espeak = () => "a\n";
    expect(phonemize(fake, "«a» a।")).toBe("“a” a.");
  });
});

describe("phonemize with eSpeak NG", () => {
  let espeak: (voice: string) => Espeak;
  beforeAll(async () => {
    const m = await init();
    const w = new m.eSpeakNGWorker();
    espeak = (voice) => (text) => (w.set_voice(voice), w.synthesize_ipa(text).ipa);
  });

  it.each([
    ["roa/es", "Hola, ¿cómo estás?", "ˈola, kˈomo estˈas?"],
    ["roa/it", "Il treno è arrivato.", "il trˈɛno e arɾivˈato."],
    ["roa/pt-BR", "Tudo bem?", "tˈudʊ bˈAŋ?"],
    ["inc/hi", "नमस्ते, आप कैसे हैं?", "nəmˈʌsteː, ˌaːp kˈɛːseː hɛ̃?"],
  ])("%s", (voice, text, expected) => {
    expect(phonemize(espeak(voice), text)).toBe(expected);
  });
});
