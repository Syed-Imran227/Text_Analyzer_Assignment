from __future__ import annotations

import re

SENTENCE_END_RE = re.compile(r'[.!?]["\')\]]*$')


def count_words(text: str) -> int:
    if not text:
        return 0
    return len(text.strip().split())


def enforce_word_limit(text: str, max_words: int = 100) -> str:
    """Cap output at max_words, preferring a sentence boundary at >= 60 words."""
    if max_words < 1:
        raise ValueError("max_words must be at least 1")

    cleaned = (text or "").strip()
    if not cleaned:
        return ""

    words = cleaned.split()
    if len(words) <= max_words:
        result = cleaned
        assert count_words(result) <= max_words
        return result

    candidate_words = words[:max_words]
    min_sentence_words = 60 if max_words >= 60 else max(1, int(max_words * 0.6))

    sentence_end_idx: int | None = None
    for idx in range(len(candidate_words) - 1, min_sentence_words - 2, -1):
        if SENTENCE_END_RE.search(candidate_words[idx]):
            sentence_end_idx = idx
            break

    if sentence_end_idx is not None:
        result = " ".join(candidate_words[: sentence_end_idx + 1])
    else:
        # Attach ellipsis directly to the last word so we don't add an extra token
        last_word = candidate_words[-1].rstrip(",;:-")
        if last_word.endswith("..."):
            truncated_last = last_word
        elif last_word:
            truncated_last = f"{last_word}..."
        else:
            truncated_last = "..."
        result = " ".join([*candidate_words[:-1], truncated_last])

    assert count_words(result) <= max_words
    return result
