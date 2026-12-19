import { describe, expect, it } from "vitest";
import { speakable } from "./sentences";

describe("speakable", () => {
  it("strips bracketed numeric citation markers", () => {
    expect(speakable("Water boils at 100 degrees [12].")).toBe("Water boils at 100 degrees.");
    expect(speakable("Prior work confirms this [3, 7] and expands it [1–4].")).toBe(
      "Prior work confirms this and expands it.",
    );
  });

  it("strips author-year parenthetical citation markers", () => {
    expect(speakable("The model converged quickly (Smith et al., 2020).")).toBe(
      "The model converged quickly.",
    );
    expect(speakable("Multiple studies agree (Smith, 2020; Lee & Park, 2021).")).toBe(
      "Multiple studies agree.",
    );
  });

  it("leaves regular parenthetical prose and plain sentences untouched", () => {
    expect(speakable("The cache (about 10 MB) stays in memory.")).toBe(
      "The cache (about 10 MB) stays in memory.",
    );
    expect(speakable("Plain sentence with no citations.")).toBe(
      "Plain sentence with no citations.",
    );
  });
});
