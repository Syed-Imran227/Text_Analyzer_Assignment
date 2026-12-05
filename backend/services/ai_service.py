from __future__ import annotations

import logging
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

logger = logging.getLogger(__name__)

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_GEMINI_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
)
TRANSIENT_STATUS_CODES = {408, 429, 500, 502, 503, 504}
MODEL_UNAVAILABLE_MARKERS = (
    "not found",
    "deprecated",
    "no longer available",
    "not supported",
)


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


def _extract_api_error_info(exc: genai_errors.APIError) -> tuple[int | None, str]:
    raw_code = getattr(exc, "code", None)
    code = raw_code if isinstance(raw_code, int) else None
    parts = [
        str(getattr(exc, "message", "") or ""),
        str(getattr(exc, "status", "") or ""),
        str(exc),
    ]
    return code, " ".join(part for part in parts if part).lower()


def _is_transient_api_error(code: int | None) -> bool:
    return code is not None and code in TRANSIENT_STATUS_CODES


def _is_auth_error(code: int | None, error_text: str) -> bool:
    return code in {401, 403} or "api key" in error_text or "api_key" in error_text


def _is_model_unavailable_error(code: int | None, error_text: str) -> bool:
    if code == 404:
        return True
    return any(marker in error_text for marker in MODEL_UNAVAILABLE_MARKERS)


def _format_api_upstream_error(code: int | None, error_text: str) -> AIUpstreamError:
    if _is_auth_error(code, error_text):
        return AIUpstreamError(
            "Gemini API key rejected (check GEMINI_API_KEY configuration)."
        )
    if code == 429:
        return AIUpstreamError(
            "Gemini free-tier quota or rate limit reached. Please try again shortly."
        )
    if code == 404:
        return AIUpstreamError("Configured Gemini model was not found.")
    if code is not None:
        return AIUpstreamError(
            f"Gemini AI service error (status {code}). Please try again."
        )
    return AIUpstreamError("Gemini AI service error. Please try again.")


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
                # Reserve headroom for thinking models; enforce_word_limit caps output at <=100 words.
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
    resolved_api_key = (
        (api_key if api_key is not None else settings.gemini_api_key)
        .strip()
        .strip("'\"")
        .strip()
    )
    if not resolved_api_key:
        raise AIUpstreamError("GEMINI_API_KEY is not configured on the backend.")

    resolved_model = (
        (model if model is not None else settings.gemini_model)
        .strip()
        .strip("'\"")
        .strip()
        or DEFAULT_GEMINI_MODEL
    )
    resolved_timeout = (
        timeout_seconds if timeout_seconds is not None else settings.ai_timeout_seconds
    )
    resolved_retries = (
        max_retries if max_retries is not None else settings.ai_max_retries
    )

    candidate_models = [resolved_model]
    for fallback_model in FALLBACK_GEMINI_MODELS:
        if fallback_model not in candidate_models:
            candidate_models.append(fallback_model)

    prompt = build_analysis_prompt(texts)
    last_error: Exception | None = None

    for model_idx, active_model in enumerate(candidate_models):
        has_fallback = model_idx < len(candidate_models) - 1

        for attempt in range(resolved_retries + 1):
            try:
                raw_text = _invoke_gemini_once(
                    prompt,
                    api_key=resolved_api_key,
                    model=active_model,
                    timeout_seconds=resolved_timeout,
                )
                bounded_text = enforce_word_limit(raw_text, max_words=100)
                wc = count_words(bounded_text)
                if wc == 0:
                    raise AIUpstreamError("Gemini returned an empty analysis response.")
                return AnalysisResult(
                    analysis_text=bounded_text,
                    word_count=wc,
                    model_used=active_model,
                )
            except (TimeoutError, FuturesTimeoutError, httpx.TimeoutException) as exc:
                last_error = exc
                logger.warning(
                    "Gemini request timed out (model=%s, attempt=%d/%d)",
                    active_model,
                    attempt + 1,
                    resolved_retries + 1,
                )
                if attempt < resolved_retries:
                    time.sleep(0.5 * (2**attempt))
                    continue
                raise AITimeoutError(
                    "Gemini analysis timed out after multiple attempts. Please retry."
                ) from exc
            except genai_errors.APIError as exc:
                last_error = exc
                code, error_text = _extract_api_error_info(exc)

                if _is_auth_error(code, error_text):
                    logger.error(
                        "Gemini API authentication rejected (model=%s, status=%s)",
                        active_model,
                        code,
                    )
                    raise _format_api_upstream_error(code, error_text) from exc

                if _is_model_unavailable_error(code, error_text):
                    logger.warning(
                        "Gemini model unavailable (model=%s, status=%s, fallback=%s)",
                        active_model,
                        code,
                        has_fallback,
                    )
                    if has_fallback:
                        break
                    raise _format_api_upstream_error(code, error_text) from exc

                if _is_transient_api_error(code) and attempt < resolved_retries:
                    logger.warning(
                        "Transient Gemini API error (model=%s, status=%s, attempt=%d/%d)",
                        active_model,
                        code,
                        attempt + 1,
                        resolved_retries + 1,
                    )
                    time.sleep(0.5 * (2**attempt))
                    continue

                logger.error(
                    "Gemini upstream API error (model=%s, status=%s)",
                    active_model,
                    code,
                )
                raise _format_api_upstream_error(code, error_text) from exc
            except AIServiceError:
                raise
            except Exception as exc:
                last_error = exc
                logger.warning(
                    "Unexpected Gemini invocation error (model=%s, attempt=%d/%d): %s",
                    active_model,
                    attempt + 1,
                    resolved_retries + 1,
                    type(exc).__name__,
                )
                if attempt < resolved_retries:
                    time.sleep(0.5 * (2**attempt))
                    continue
                raise AIUpstreamError(
                    "Unexpected error while communicating with Gemini AI service."
                ) from exc

    raise AIUpstreamError("Failed to generate AI analysis.") from last_error
