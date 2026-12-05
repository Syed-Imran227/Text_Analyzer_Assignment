export const MIN_PASSAGE_WORDS = 150;
export const MAX_PASSAGE_WORDS = 250;
export const MAX_PASSAGE_CHARS = 5000;
export const REQUIRED_PASSAGES = 10;

export type PassageValidationStatus =
  | "empty"
  | "too_short"
  | "valid"
  | "too_long";

export interface PassageValidationResult {
  wordCount: number;
  status: PassageValidationStatus;
  message: string;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export function validatePassage(text: string): PassageValidationResult {
  const wordCount = countWords(text);

  if (wordCount === 0) {
    return {
      wordCount,
      status: "empty",
      message: `Enter ${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS} words to analyze.`,
    };
  }

  if (wordCount < MIN_PASSAGE_WORDS) {
    const remaining = MIN_PASSAGE_WORDS - wordCount;
    return {
      wordCount,
      status: "too_short",
      message: `${remaining} more ${remaining === 1 ? "word" : "words"} needed (minimum ${MIN_PASSAGE_WORDS}).`,
    };
  }

  if (wordCount > MAX_PASSAGE_WORDS) {
    const excess = wordCount - MAX_PASSAGE_WORDS;
    return {
      wordCount,
      status: "too_long",
      message: `${excess} ${excess === 1 ? "word" : "words"} over the ${MAX_PASSAGE_WORDS}-word limit.`,
    };
  }

  return {
    wordCount,
    status: "valid",
    message: `Valid (${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS})`,
  };
}
