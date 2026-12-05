"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AnalysisResultCard } from "@/components/AnalysisResultCard";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Navbar } from "@/components/Navbar";
import { TextBoxCard } from "@/components/TextBoxCard";
import {
  ApiError,
  createSubmission,
  getMe,
  type SubmissionDetailOut,
  type UserOut,
} from "@/lib/api";
import { SAMPLE_TEXTS } from "@/lib/sampleTexts";
import {
  MAX_PASSAGE_CHARS,
  MAX_PASSAGE_WORDS,
  MIN_PASSAGE_WORDS,
  REQUIRED_PASSAGES,
  validatePassage,
} from "@/lib/wordCount";

function createEmptyPassages(): string[] {
  return Array.from({ length: REQUIRED_PASSAGES }, () => "");
}

export default function HomePage() {
  const [user, setUser] = useState<UserOut | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [passages, setPassages] = useState<string[]>(createEmptyPassages);
  const [showHighlights, setShowHighlights] = useState(false);
  const [serverItemErrors, setServerItemErrors] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{
    title: string;
    message: string;
    retryAfterSeconds?: number;
  } | null>(null);
  const [result, setResult] = useState<SubmissionDetailOut | null>(null);

  const resultRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    getMe()
      .then((currentUser) => {
        if (active) {
          setUser(currentUser);
        }
      })
      .catch(() => {
        if (active) {
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingAuth(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const summary = useMemo(() => {
    let validCount = 0;
    let totalWords = 0;
    let firstInvalidIndex = -1;

    passages.forEach((text, index) => {
      const validation = validatePassage(text);
      totalWords += validation.wordCount;
      const isItemValid =
        validation.status === "valid" && text.length <= MAX_PASSAGE_CHARS;
      if (isItemValid) {
        validCount += 1;
      } else if (firstInvalidIndex === -1) {
        firstInvalidIndex = index;
      }
    });

    return {
      validCount,
      totalWords,
      firstInvalidIndex,
      allValid: validCount === REQUIRED_PASSAGES,
    };
  }, [passages]);

  function handlePassageChange(index: number, nextValue: string) {
    setPassages((prev) => {
      const updated = [...prev];
      updated[index] = nextValue;
      return updated;
    });

    if (serverItemErrors[index]) {
      setServerItemErrors((prev) => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
    }
  }

  function handleFillSamples() {
    setPassages([...SAMPLE_TEXTS]);
    setShowHighlights(false);
    setServerItemErrors({});
    setSubmitError(null);
  }

  function handleClearAll() {
    setPassages(createEmptyPassages());
    setShowHighlights(false);
    setServerItemErrors({});
    setSubmitError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSubmitError(null);
    setServerItemErrors({});

    if (!summary.allValid) {
      setShowHighlights(true);
      setSubmitError({
        title: "Passages incomplete",
        message: `All ${REQUIRED_PASSAGES} passages must contain ${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS} words (max ${MAX_PASSAGE_CHARS.toLocaleString()} characters). Currently ${summary.validCount} of ${REQUIRED_PASSAGES} are valid.`,
      });
      if (summary.firstInvalidIndex !== -1) {
        const element = document.getElementById(
          `passage-input-${summary.firstInvalidIndex + 1}`
        );
        if (element) {
          element.scrollIntoView({ behavior: "smooth", block: "center" });
          element.focus();
        }
      }
      return;
    }

    setSubmitting(true);
    try {
      const submission = await createSubmission(passages);
      setResult(submission);
      setShowHighlights(false);
      window.setTimeout(() => {
        resultRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 50);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setUser(null);
        }
        if (Object.keys(err.itemErrors).length > 0) {
          setServerItemErrors(err.itemErrors);
          setShowHighlights(true);
        }
        setSubmitError({
          title:
            err.status === 429
              ? "Rate limit reached"
              : err.status === 504 || err.status === 502
                ? "AI synthesis unavailable"
                : "Submission could not be analyzed",
          message: err.message,
          retryAfterSeconds: err.retryAfterSeconds,
        });
      } else {
        setSubmitError({
          title: "Submission failed",
          message: "An unexpected error occurred while analyzing your passages.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        user={user}
        loadingAuth={loadingAuth}
        onLoggedOut={() => {
          setUser(null);
          setResult(null);
          setSubmitError(null);
        }}
      />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {loadingAuth ? (
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-48 animate-pulse rounded-xl border border-slate-200 bg-white"
                />
              ))}
            </div>
          </div>
        ) : !user ? (
          <section className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <span>Gemini Text Analyzer</span>
              <span>•</span>
              <span>10 Passages &rarr; &le;100 Words</span>
            </div>

            <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Analyze 10 passages into one 100-word summary.
            </h1>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              Paste or write 10 passages of 150–250 words each. Each submission is
              validated, summarized by Gemini in 100 words or fewer, and saved to
              your account history.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  1. Validate
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  Live word counter
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Live 150–250 word checks per box, plus sample data to test quickly.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  2. Summarize
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  Capped at &le;100 words
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Backend trims and verifies the 100-word limit before saving.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  3. Review
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  Saved history
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  View past analyses and all 10 original passages anytime.
                </p>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/signup"
                className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
              >
                Create free account
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
              >
                Sign in
              </Link>
            </div>
          </section>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                  10-Passage Text Analyzer
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Enter 10 passages ({MIN_PASSAGE_WORDS}–{MAX_PASSAGE_WORDS} words each) to
                  generate a concise AI analysis strictly within 100 words.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6" noValidate>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-2xs sm:px-5">
                <div className="flex flex-wrap items-center gap-3">
                  <div
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold tabular-nums ${
                      summary.allValid
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-slate-100 text-slate-800"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        summary.allValid ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                    <span>
                      Valid Passages: {summary.validCount} / {REQUIRED_PASSAGES}
                    </span>
                  </div>

                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    Total input: {summary.totalWords.toLocaleString()} words
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleFillSamples}
                    disabled={submitting}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                  >
                    Fill 10 Sample Texts
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    disabled={submitting}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                  >
                    Clear All
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors focus:ring-2 focus:ring-indigo-500/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70 sm:text-sm ${
                      summary.allValid
                        ? "bg-indigo-600 hover:bg-indigo-700"
                        : "bg-slate-700 hover:bg-slate-800"
                    }`}
                  >
                    {submitting ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        <span>Analyzing with Gemini...</span>
                      </>
                    ) : (
                      <span>Analyze 10 Texts</span>
                    )}
                  </button>
                </div>
              </div>

              {submitError ? (
                <ErrorBanner
                  title={submitError.title}
                  message={submitError.message}
                  retryAfterSeconds={submitError.retryAfterSeconds}
                  onDismiss={() => setSubmitError(null)}
                />
              ) : null}

              {result ? (
                <div ref={resultRef}>
                  <AnalysisResultCard
                    analysis={result.analysis}
                    submissionId={result.id}
                    showHistoryLink
                  />
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {passages.map((value, index) => (
                  <TextBoxCard
                    key={index}
                    index={index}
                    value={value}
                    onChange={handlePassageChange}
                    disabled={submitting}
                    highlighted={showHighlights}
                    serverError={serverItemErrors[index]}
                  />
                ))}
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
