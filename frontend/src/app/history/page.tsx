"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Navbar } from "@/components/Navbar";
import {
  ApiError,
  getMe,
  listSubmissions,
  type SubmissionSummaryOut,
  type UserOut,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const PAGE_SIZE = 10;

export default function HistoryPage() {
  const [user, setUser] = useState<UserOut | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);

  const [items, setItems] = useState<SubmissionSummaryOut[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async (nextOffset: number) => {
    setLoadingList(true);
    setError(null);
    try {
      const data = await listSubmissions(PAGE_SIZE, nextOffset);
      setItems(data.items);
      setTotal(data.total);
      setOffset(data.offset);
      setUnauthenticated(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUnauthenticated(true);
        setUser(null);
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to load submission history.");
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      try {
        const currentUser = await getMe();
        if (!active) return;
        setUser(currentUser);
        setLoadingAuth(false);
        await fetchHistory(0);
      } catch (err) {
        if (!active) return;
        setLoadingAuth(false);
        if (err instanceof ApiError && err.status === 401) {
          setUnauthenticated(true);
          setLoadingList(false);
        } else {
          setError(
            err instanceof ApiError
              ? err.message
              : "Unable to verify session."
          );
          setLoadingList(false);
        }
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [fetchHistory]);

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        user={user}
        loadingAuth={loadingAuth}
        onLoggedOut={() => {
          setUser(null);
          setUnauthenticated(true);
          setItems([]);
        }}
      />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Submission History
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Browse your past 10-passage submissions and generated summaries.
            </p>
          </div>

          {user ? (
            <Link
              href="/"
              className="inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
            >
              New Analysis
            </Link>
          ) : null}
        </div>

        {loadingAuth || loadingList ? (
          <div className="space-y-4" aria-label="Loading history">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : unauthenticated ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
            <h2 className="text-lg font-semibold text-slate-900">
              Sign in to view your history
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
              Your past 10-passage submissions and Gemini analyses are private to your
              account.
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
        ) : error ? (
          <ErrorBanner
            title="Could not load history"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <h2 className="text-lg font-semibold text-slate-900">
              No analyses saved yet
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
              Submit 10 passages from the analyzer to see your saved summaries here.
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex items-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
            >
              Analyze 10 Texts
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs font-medium text-slate-500">
              Showing {offset + 1}–{Math.min(offset + items.length, total)} of {total}{" "}
              {total === 1 ? "submission" : "submissions"}
            </div>

            {items.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs transition-shadow hover:shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-semibold text-slate-900">
                      {formatDateTime(item.created_at)}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
                      {item.total_input_words.toLocaleString()} input words &bull;{" "}
                      {item.item_count} passages
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 tabular-nums">
                      {item.analysis.word_count} / 100 words
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      {item.analysis.model_used}
                    </span>
                  </div>
                </div>

                <div className="mt-3.5 space-y-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                      Summary
                    </p>
                    <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-slate-800">
                      {item.analysis.analysis_text}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
                    <p className="text-xs font-medium text-slate-500">
                      Passage 1 excerpt
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                      {item.first_excerpt}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex justify-end">
                  <Link
                    href={`/history/${item.id}`}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 transition-colors hover:text-indigo-700"
                  >
                    <span>Open full submission</span>
                    <span aria-hidden="true">&rarr;</span>
                  </Link>
                </div>
              </article>
            ))}

            {total > PAGE_SIZE ? (
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => fetchHistory(Math.max(0, offset - PAGE_SIZE))}
                  disabled={offset === 0}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Previous
                </button>
                <span className="text-xs font-medium text-slate-600 tabular-nums">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => fetchHistory(offset + PAGE_SIZE)}
                  disabled={offset + PAGE_SIZE >= total}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}
