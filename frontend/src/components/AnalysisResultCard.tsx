"use client";

import Link from "next/link";
import { useState } from "react";
import type { AnalysisOut } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

interface AnalysisResultCardProps {
  analysis: AnalysisOut;
  submissionId?: string;
  title?: string;
  showHistoryLink?: boolean;
}

export function AnalysisResultCard({
  analysis,
  submissionId,
  title = "Analysis Summary",
  showHistoryLink = false,
}: AnalysisResultCardProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(analysis.analysis_text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      setCopied(false);
    }
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-indigo-200/80 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50/80 via-white to-slate-50 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-semibold text-white">
            AI
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">
              Generated {formatDateTime(analysis.created_at)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 tabular-nums">
            {analysis.word_count} / 100 words
          </span>
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            {analysis.model_used}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
          >
            {copied ? (
              <>
                <svg
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-emerald-600"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                    clipRule="evenodd"
                  />
                </svg>
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <svg
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-slate-500"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path d="M7 3.5A1.5 1.5 0 018.5 2h3.879a1.5 1.5 0 011.06.44l3.122 3.12A1.5 1.5 0 0117 6.622V12.5a1.5 1.5 0 01-1.5 1.5h-1v-3.379a3 3 0 00-.879-2.121L10.5 5.379A3 3 0 008.379 4.5H7v-1z" />
                  <path d="M4.5 6A1.5 1.5 0 003 7.5v9A1.5 1.5 0 004.5 18h7a1.5 1.5 0 001.5-1.5v-5.879a1.5 1.5 0 00-.44-1.06L9.44 6.439A1.5 1.5 0 008.378 6H4.5z" />
                </svg>
                <span>Copy text</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="px-5 py-5">
        <p className="whitespace-pre-line text-base leading-relaxed text-slate-800">
          {analysis.analysis_text}
        </p>

        {showHistoryLink && submissionId ? (
          <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3">
            <Link
              href={`/history/${submissionId}`}
              className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-700"
            >
              <span>View full submission &amp; 10 passages</span>
              <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
        ) : null}
      </div>
    </article>
  );
}
