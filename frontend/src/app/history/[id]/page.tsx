"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnalysisResultCard } from "@/components/AnalysisResultCard";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Navbar } from "@/components/Navbar";
import {
  ApiError,
  getMe,
  getSubmission,
  type SubmissionDetailOut,
  type UserOut,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export default function SubmissionDetailPage() {
  const params = useParams<{ id: string }>();
  const submissionId = typeof params?.id === "string" ? params.id : "";

  const [user, setUser] = useState<UserOut | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);

  const [submission, setSubmission] = useState<SubmissionDetailOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [expandedPositions, setExpandedPositions] = useState<Record<number, boolean>>(
    {}
  );

  useEffect(() => {
    let active = true;

    async function load() {
      if (!submissionId) {
        setNotFound(true);
        setLoading(false);
        setLoadingAuth(false);
        return;
      }

      try {
        const currentUser = await getMe();
        if (!active) return;
        setUser(currentUser);
        setLoadingAuth(false);
      } catch (err) {
        if (!active) return;
        setLoadingAuth(false);
        if (err instanceof ApiError && err.status === 401) {
          setUnauthenticated(true);
          setLoading(false);
          return;
        }
      }

      try {
        const detail = await getSubmission(submissionId);
        if (!active) return;
        setSubmission(detail);
        const initialExpanded: Record<number, boolean> = {};
        detail.items.forEach((item) => {
          initialExpanded[item.position] = true;
        });
        setExpandedPositions(initialExpanded);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError) {
          if (err.status === 401) {
            setUnauthenticated(true);
          } else if (err.status === 404 || err.status === 422) {
            setNotFound(true);
          } else {
            setError(err.message);
          }
        } else {
          setError("Unable to load submission details.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [submissionId]);

  const sortedItems = useMemo(() => {
    if (!submission) return [];
    return [...submission.items].sort((a, b) => a.position - b.position);
  }, [submission]);

  const totalInputWords = useMemo(
    () => sortedItems.reduce((sum, item) => sum + item.word_count, 0),
    [sortedItems]
  );

  function toggleAll(open: boolean) {
    const next: Record<number, boolean> = {};
    sortedItems.forEach((item) => {
      next[item.position] = open;
    });
    setExpandedPositions(next);
  }

  function toggleOne(position: number) {
    setExpandedPositions((prev) => ({
      ...prev,
      [position]: !prev[position],
    }));
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        user={user}
        loadingAuth={loadingAuth}
        onLoggedOut={() => {
          setUser(null);
          setUnauthenticated(true);
          setSubmission(null);
        }}
      />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-6">
          <Link
            href="/history"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-indigo-600"
          >
            <span aria-hidden="true">&larr;</span>
            <span>Back to History</span>
          </Link>
        </div>

        {loading ? (
          <div className="space-y-4">
            <div className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
        ) : unauthenticated ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
            <h1 className="text-lg font-semibold text-slate-900">
              Sign in required
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Please sign in with the account that owns this submission.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link
                href="/login"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Create account
              </Link>
            </div>
          </div>
        ) : notFound ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
            <h1 className="text-lg font-semibold text-slate-900">
              Submission not found
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              This submission does not exist or belongs to another account.
            </p>
            <Link
              href="/history"
              className="mt-5 inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Return to History
            </Link>
          </div>
        ) : error ? (
          <ErrorBanner title="Failed to load submission" message={error} />
        ) : submission ? (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                  Submission Details
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Submitted {formatDateTime(submission.created_at)} &bull;{" "}
                  {totalInputWords.toLocaleString()} total input words across{" "}
                  {sortedItems.length} passages
                </p>
              </div>
            </div>

            <AnalysisResultCard analysis={submission.analysis} />

            <section aria-labelledby="submitted-passages-heading" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="submitted-passages-heading"
                  className="text-lg font-semibold text-slate-900"
                >
                  Submitted Passages ({sortedItems.length})
                </h2>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleAll(true)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Expand all
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAll(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Collapse all
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {sortedItems.map((item) => {
                  const isOpen = Boolean(expandedPositions[item.position]);
                  const panelId = `submitted-passage-panel-${item.position}`;
                  return (
                    <div
                      key={item.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleOne(item.position)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-semibold text-slate-900">
                            Passage {item.position}
                          </span>
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 tabular-nums">
                            {item.word_count} words
                          </span>
                        </div>
                        <svg
                          aria-hidden="true"
                          className={`h-4 w-4 text-slate-500 transition-transform ${
                            isOpen ? "rotate-180" : ""
                          }`}
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path
                            fillRule="evenodd"
                            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                            clipRule="evenodd"
                          />
                        </svg>
                      </button>

                      {isOpen ? (
                        <div
                          id={panelId}
                          className="border-t border-slate-100 px-4 py-4 text-sm leading-relaxed text-slate-700"
                        >
                          <p className="whitespace-pre-line">{item.content}</p>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
