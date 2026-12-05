import { describe, expect, it } from "vitest";
import { SAMPLE_PASSAGES, SAMPLE_TEXTS } from "@/lib/sampleTexts";
import {
  countWords,
  MAX_PASSAGE_CHARS,
  MAX_PASSAGE_WORDS,
  MIN_PASSAGE_WORDS,
  REQUIRED_PASSAGES,
  validatePassage,
} from "@/lib/wordCount";

describe("SAMPLE_TEXTS", () => {
  it("contains exactly 10 distinct passages", () => {
    expect(SAMPLE_TEXTS).toHaveLength(REQUIRED_PASSAGES);
    expect(SAMPLE_PASSAGES).toHaveLength(REQUIRED_PASSAGES);
    expect(new Set(SAMPLE_TEXTS).size).toBe(REQUIRED_PASSAGES);
  });

  it("ensures every sample passage is valid (150-250 words) and ~190-210 words (strictly 180-220)", () => {
    for (const [idx, text] of SAMPLE_TEXTS.entries()) {
      const wc = countWords(text);
      const validation = validatePassage(text);

      expect(wc, `Sample ${idx + 1} word count`).toBeGreaterThanOrEqual(
        MIN_PASSAGE_WORDS
      );
      expect(wc, `Sample ${idx + 1} word count`).toBeLessThanOrEqual(
        MAX_PASSAGE_WORDS
      );
      expect(wc, `Sample ${idx + 1} target window`).toBeGreaterThanOrEqual(180);
      expect(wc, `Sample ${idx + 1} target window`).toBeLessThanOrEqual(220);
      expect(text.length, `Sample ${idx + 1} char count`).toBeLessThanOrEqual(
        MAX_PASSAGE_CHARS
      );
      expect(validation.status).toBe("valid");
    }
  });
});
