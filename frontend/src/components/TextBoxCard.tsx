"use client";

import {
  MAX_PASSAGE_CHARS,
  MAX_PASSAGE_WORDS,
  MIN_PASSAGE_WORDS,
  type PassageValidationStatus,
  validatePassage,
} from "@/lib/wordCount";

export interface TextBoxCardProps {
  index: number;
  value: string;
  onChange: (index: number, nextValue: string) => void;
  disabled?: boolean;
  highlighted?: boolean;
  serverError?: string;
}

const STATUS_STYLES: Record<
  PassageValidationStatus,
  {
    cardBorder: string;
    badge: string;
    dot: string;
    feedbackText: string;
    shortLabel: string;
  }
> = {
  empty: {
    cardBorder: "border-slate-200 bg-white",
    badge: "border-slate-200 bg-slate-100 text-slate-600",
    dot: "bg-slate-400",
    feedbackText: "text-slate-500",
    shortLabel: `Needs ${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS}`,
  },
  too_short: {
    cardBorder: "border-amber-300 bg-amber-50/30",
    badge: "border-amber-200 bg-amber-100 text-amber-800",
    dot: "bg-amber-500",
    feedbackText: "text-amber-700",
    shortLabel: `Too short (${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS})`,
  },
  too_long: {
    cardBorder: "border-amber-300 bg-amber-50/30",
    badge: "border-amber-200 bg-amber-100 text-amber-800",
    dot: "bg-amber-500",
    feedbackText: "text-amber-700",
    shortLabel: `Too long (${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS})`,
  },
  valid: {
    cardBorder: "border-emerald-300 bg-emerald-50/20",
    badge: "border-emerald-200 bg-emerald-100 text-emerald-800",
    dot: "bg-emerald-500",
    feedbackText: "text-emerald-700",
    shortLabel: `Valid (${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS})`,
  },
};

export function TextBoxCard({
  index,
  value,
  onChange,
  disabled = false,
  highlighted = false,
  serverError,
}: TextBoxCardProps) {
  const passageNumber = index + 1;
  const validation = validatePassage(value);
  const exceedsCharLimit = value.length > MAX_PASSAGE_CHARS;
  const hasValidationIssue =
    validation.status !== "valid" || exceedsCharLimit || Boolean(serverError);

  const style = STATUS_STYLES[validation.status];
  const textareaId = `passage-input-${passageNumber}`;
  const feedbackId = `passage-feedback-${passageNumber}`;

  const wordUnit = validation.wordCount === 1 ? "word" : "words";
  const counterLabel = `${validation.wordCount} ${wordUnit} • ${style.shortLabel}`;

  const ringClass = serverError
    ? "border-rose-400 ring-2 ring-rose-500/20"
    : highlighted && hasValidationIssue
      ? "border-amber-400 ring-2 ring-amber-400/40"
      : style.cardBorder;

  return (
    <div
      data-testid={`passage-card-${passageNumber}`}
      className={`flex flex-col rounded-xl border p-4 shadow-2xs transition-colors ${ringClass}`}
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={textareaId}
          className="text-sm font-semibold text-slate-900"
        >
          Passage {passageNumber}
        </label>

        <span
          data-testid={`passage-counter-${passageNumber}`}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
          <span>{counterLabel}</span>
        </span>
      </div>

      <textarea
        id={textareaId}
        name={`passage-${passageNumber}`}
        rows={6}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(index, event.target.value)}
        placeholder={`Paste or write Passage ${passageNumber} (${MIN_PASSAGE_WORDS}–${MAX_PASSAGE_WORDS} words)...`}
        aria-invalid={
          Boolean(serverError) ||
          exceedsCharLimit ||
          (highlighted && validation.status !== "valid")
        }
        aria-describedby={feedbackId}
        className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
      />

      <div
        id={feedbackId}
        className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <span className={serverError ? "font-medium text-rose-600" : style.feedbackText}>
          {serverError
            ? serverError
            : exceedsCharLimit
              ? `Exceeds ${MAX_PASSAGE_CHARS.toLocaleString()} character limit (${value.length.toLocaleString()} chars).`
              : validation.message}
        </span>

        <span className="text-slate-400 tabular-nums">
          {value.length.toLocaleString()} / {MAX_PASSAGE_CHARS.toLocaleString()} chars
        </span>
      </div>
    </div>
  );
}
