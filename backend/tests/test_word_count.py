from __future__ import annotations

import pytest

from services.word_count import count_words, enforce_word_limit


def test_count_words_handles_whitespace_and_empty() -> None:
    assert count_words("") == 0
    assert count_words("   \n\t  ") == 0
    assert count_words("hello world") == 2
    assert count_words("  one   two\nthree\tfour  ") == 4


def test_enforce_word_limit_preserves_text_within_limit() -> None:
    text = " ".join(f"w{i}" for i in range(1, 101))
    result = enforce_word_limit(text, max_words=100)
    assert count_words(result) == 100
    assert result == text


def test_enforce_word_limit_handles_empty_input() -> None:
    assert enforce_word_limit("   ") == ""


def test_enforce_word_limit_prefers_sentence_boundary_after_60_words() -> None:
    first_sentence = " ".join(f"alpha{i}" for i in range(1, 70)) + "."
    second_sentence = " ".join(f"beta{i}" for i in range(1, 55)) + "."
    text = f"{first_sentence} {second_sentence}"

    result = enforce_word_limit(text, max_words=100)
    wc = count_words(result)

    assert 60 <= wc <= 100
    assert result == first_sentence
    assert result.endswith(".")


def test_enforce_word_limit_supports_exclamation_and_question_boundaries() -> None:
    first_part = " ".join(f"term{i}" for i in range(1, 75)) + "!"
    second_part = " ".join(f"extra{i}" for i in range(1, 50)) + "?"
    result = enforce_word_limit(f"{first_part} {second_part}", max_words=100)

    assert result == first_part
    assert count_words(result) == 74


def test_enforce_word_limit_falls_back_to_ellipsis_when_no_late_sentence_end() -> None:
    early_sentence = " ".join(f"early{i}" for i in range(1, 20)) + "."
    long_tail = " ".join(f"tail{i}" for i in range(1, 110))
    result = enforce_word_limit(f"{early_sentence} {long_tail}", max_words=100)

    assert count_words(result) == 100
    assert result.endswith("...")


def test_enforce_word_limit_strips_trailing_comma_before_ellipsis() -> None:
    words = [f"tok{i}" for i in range(1, 120)]
    words[99] = "clause,"
    result = enforce_word_limit(" ".join(words), max_words=100)

    assert count_words(result) == 100
    assert result.endswith("clause...")
    assert not result.endswith(",...")


def test_enforce_word_limit_rejects_non_positive_max_words() -> None:
    with pytest.raises(ValueError):
        enforce_word_limit("some text", max_words=0)
