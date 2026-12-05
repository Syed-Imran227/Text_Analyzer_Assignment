import { describe, expect, it } from "vitest";
import {
  countWords,
  MAX_PASSAGE_WORDS,
  MIN_PASSAGE_WORDS,
  validatePassage,
} from "@/lib/wordCount";

function makeWords(count: number): string {
  return Array.from({ length: count }, (_, idx) => `word${idx + 1}`).join(" ");
}

describe("countWords", () => {
  it("returns 0 for empty and whitespace-only strings", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   ")).toBe(0);
    expect(countWords("\n\t  \r\n")).toBe(0);
  });

  it("matches Python len(text.strip().split()) across mixed whitespace", () => {
    expect(countWords("hello")).toBe(1);
    expect(countWords("  hello   world\tfoo\nbar  ")).toBe(4);
    expect(countWords("one, two; three—four.")).toBe(3);
  });
});

describe("validatePassage", () => {
  it("classifies empty input", () => {
    const result = validatePassage("   \n ");
    expect(result.wordCount).toBe(0);
    expect(result.status).toBe("empty");
  });

  it("classifies inputs below 150 words as too_short", () => {
    const oneWord = validatePassage("alpha");
    expect(oneWord.wordCount).toBe(1);
    expect(oneWord.status).toBe("too_short");
    expect(oneWord.message).toContain("149 more words needed");

    const boundaryLow = validatePassage(makeWords(MIN_PASSAGE_WORDS - 1));
    expect(boundaryLow.wordCount).toBe(149);
    expect(boundaryLow.status).toBe("too_short");
    expect(boundaryLow.message).toContain("1 more word needed");
  });

  it("classifies inputs between 150 and 250 words inclusive as valid", () => {
    const minValid = validatePassage(makeWords(MIN_PASSAGE_WORDS));
    expect(minValid.wordCount).toBe(150);
    expect(minValid.status).toBe("valid");

    const midValid = validatePassage(makeWords(200));
    expect(midValid.wordCount).toBe(200);
    expect(midValid.status).toBe("valid");

    const maxValid = validatePassage(makeWords(MAX_PASSAGE_WORDS));
    expect(maxValid.wordCount).toBe(250);
    expect(maxValid.status).toBe("valid");
  });

  it("classifies inputs above 250 words as too_long", () => {
    const boundaryHigh = validatePassage(makeWords(MAX_PASSAGE_WORDS + 1));
    expect(boundaryHigh.wordCount).toBe(251);
    expect(boundaryHigh.status).toBe("too_long");
    expect(boundaryHigh.message).toContain("1 word over");

    const wayOver = validatePassage(makeWords(260));
    expect(wayOver.wordCount).toBe(260);
    expect(wayOver.status).toBe("too_long");
    expect(wayOver.message).toContain("10 words over");
  });
});
