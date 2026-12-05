from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError
from dataclasses import dataclass

import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from config import settings
from services.word_count import count_words, enforce_word_limit


class AIServiceError(Exception):
    status_code: int = 502

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


class AITimeoutError(AIServiceError):
    def __init__(self, message: str = "AI analysis request timed out.") -> None:
        super().__init__(message, status_code=504)


class AIUpstreamError(AIServiceError):
    def __init__(self, message: str = "AI analysis service is unavailable.") -> None:
        super().__init__(message, status_code=502)


@dataclass(frozen=True)
class AnalysisResult:
    analysis_text: str
    word_count: int
    model_used: str


TRANSIENT_STATUS_CODES = {408, 429, 500, 502, 503, 504}


def build_analysis_prompt(texts: list[str]) -> str:
    numbered_passages = "\n\n".join(
        f"Passage {idx}:\n{content.strip()}"
        for idx, content in enumerate(texts, start=1)
    )
    return (
        "Analyze the following 10 passages together and produce a single, cohesive "
        "executive synthesis covering the shared themes, key contrasts, and overarching "
        "takeaways.\n\n"
        "STRICT CONSTRAINTS:\n"
        "- Write plain prose in 1 to 2 concise paragraphs (no bullet lists or headings).\n"
        "- The entire response MUST be 100 words or fewer (aim for 75 to 95 words).\n"
        "- End with a complete sentence.\n\n"
        f"{numbered_passages}"
    )


def _is_transient_api_error(exc: genai_errors.APIError) -> bool:
    code = getattr(exc, "code", None)
    return isinstance(code, int) and code in TRANSIENT_STATUS_CODES


def _invoke_gemini_once(
    prompt: str,
    *,
    api_key: str,
    model: str,
    timeout_seconds: float,
) -> str:
    # google-genai expects HttpOptions.timeout in milliseconds
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=int(max(1.0, timeout_seconds) * 1000)),
    )

    def _call() -> str:
        response = client.models.generate_content(
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.3,
                # Reserve headroom for thinking models (e.g. gemini-2.5-flash);
                # enforce_word_limit deterministically caps output at <=100 words.
                max_output_tokens=2048,
            ),
        )
        return (getattr(response, "text", None) or "").strip()

    with ThreadPoolExecutor(max_workers=1) as executor:
        future = executor.submit(_call)
        try:
            return future.result(timeout=timeout_seconds)
        except FuturesTimeoutError as exc:
            raise TimeoutError(
                f"Gemini request exceeded {timeout_seconds:.1f}s timeout."
            ) from exc


def analyze_passages(
    texts: list[str],
    *,
    api_key: str | None = None,
    model: str | None = None,
    timeout_seconds: float | None = None,
    max_retries: int | None = None,
) -> AnalysisResult:
    resolved_api_key = (api_key if api_key is not None else settings.gemini_api_key).strip()
    if not resolved_api_key:
        raise AIUpstreamError("GEMINI_API_KEY is not configured on the backend.")

    resolved_model = (model if model is not None else settings.gemini_model).strip() or "gemini-2.5-flash"
    resolved_timeout = timeout_seconds if timeout_seconds is not None else settings.ai_timeout_seconds
    resolved_retries = max_retries if max_retries is not None else settings.ai_max_retries

    prompt = build_analysis_prompt(texts)
    last_error: Exception | None = None

    for attempt in range(resolved_retries + 1):
        try:
            raw_text = _invoke_gemini_once(
                prompt,
                api_key=resolved_api_key,
                model=resolved_model,
                timeout_seconds=resolved_timeout,
            )
            bounded_text = enforce_word_limit(raw_text, max_words=100)
            wc = count_words(bounded_text)
            if wc == 0:
                raise AIUpstreamError("Gemini returned an empty analysis response.")
            return AnalysisResult(
                analysis_text=bounded_text,
                word_count=wc,
                model_used=resolved_model,
            )
        except (TimeoutError, FuturesTimeoutError, httpx.TimeoutException) as exc:
            last_error = exc
            if attempt < resolved_retries:
                time.sleep(0.5 * (2**attempt))
                continue
            raise AITimeoutError(
                "Gemini analysis timed out after multiple attempts. Please retry."
            ) from exc
        except genai_errors.APIError as exc:
            last_error = exc
            if _is_transient_api_error(exc) and attempt < resolved_retries:
                time.sleep(0.5 * (2**attempt))
                continue
            raise AIUpstreamError(
                "Gemini AI service returned an upstream error. Please try again."
            ) from exc
        except AIServiceError:
            raise
        except Exception as exc:
            last_error = exc
            if attempt < resolved_retries:
                time.sleep(0.5 * (2**attempt))
                continue
            raise AIUpstreamError(
                "Unexpected error while communicating with Gemini AI service."
            ) from exc

    raise AIUpstreamError("Failed to generate AI analysis.") from last_error
