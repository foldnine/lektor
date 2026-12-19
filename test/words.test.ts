import { describe, expect, it } from "vitest";
import { alignWords, locateWords, phonemeWords } from "../src/lib/words";

// "$ab cd$" with one duration unit per token: pads, a, b, space, c, d.
const ids = [0, 43, 44, 16, 45, 46, 0];
const durations = [1, 1, 1, 1, 1, 1, 1];

describe("phonemeWords", () => {
  it("splits on spaces and scales durations to the clip length", () => {
    expect(phonemeWords(ids, durations, 7)).toEqual([
      { tokens: 2, start: 1, end: 3 },
      { tokens: 2, start: 4, end: 6 },
    ]);
    expect(phonemeWords(ids, durations, 3.5)[1]).toEqual({ tokens: 2, start: 2, end: 3 });
  });

  it("accepts bigint ids, as int64 tensors give them", () => {
    expect(phonemeWords(ids.map(BigInt), durations, 7)).toHaveLength(2);
  });

  it("returns nothing for an empty clip", () => {
    expect(phonemeWords(ids, durations, 0)).toEqual([]);
    expect(phonemeWords(ids, [0, 0, 0, 0, 0, 0, 0], 7)).toEqual([]);
  });
});

describe("alignWords", () => {
  it("pairs words one to one when the counts agree", () => {
    const spoken = phonemeWords(ids, durations, 7);
    expect(alignWords("Hello, world.", spoken)).toEqual([
      { from: 0, to: 6, start: 1, end: 3 },
      { from: 7, to: 13, start: 4, end: 6 },
    ]);
  });

  it("places words by their share of the text when the counts differ", () => {
    // "In 1990." spoken as "in nineteen ninety."
    const spoken = [
      { tokens: 2, start: 0, end: 0.2 },
      { tokens: 8, start: 0.3, end: 0.9 },
      { tokens: 7, start: 1, end: 1.5 },
    ];
    const words = alignWords("In 1990.", spoken);
    expect(words.map((w) => [w.from, w.to])).toEqual([
      [0, 2],
      [3, 8],
    ]);
    expect(words[0].start).toBe(0);
    expect(words[1].end).toBe(1.5);
    expect(words[0].end).toBeLessThanOrEqual(words[1].start);
  });
});

describe("locateWords", () => {
  it("maps spoken words back into the displayed sentence across parts", () => {
    const display = "Water boils at 100 degrees [12], as everyone knows.";
    const head = "Water boils at 100 degrees,";
    const tail = "as everyone knows.";
    const parts = [
      { text: head, words: alignWords(head, [1, 2, 3, 4, 5].map((i) => ({ tokens: 3, start: i, end: i + 0.5 }))) },
      { text: tail, words: alignWords(tail, [1, 2, 3].map((i) => ({ tokens: 3, start: i, end: i + 0.5 }))) },
    ];
    const found = locateWords(display, parts);
    expect(found.map((w) => display.slice(w.from, w.to))).toEqual([
      "Water",
      "boils",
      "at",
      "100",
      "as",
      "everyone",
      "knows.",
    ]);
    expect(found.find((w) => display.slice(w.from, w.to) === "as")).toMatchObject({ part: 1, start: 1 });
  });
});
