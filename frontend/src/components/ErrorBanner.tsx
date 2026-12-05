"use client";

interface ErrorBannerProps {
  title?: string;
  message: string;
  retryAfterSeconds?: number;
  onDismiss?: () => void;
}

export function ErrorBanner({
  title = "Something went wrong",
  message,
  retryAfterSeconds,
  onDismiss,
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 shadow-2xs"
    >
      <div className="flex items-start gap-2.5">
        <svg
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-5a.75.75 0 01.75.75v4.5a.75.75 0 01-1.5 0v-4.5A.75.75 0 0110 5zm0 10a1 1 0 100-2 1 1 0 000 2z"
            clipRule="evenodd"
          />
        </svg>
        <div>
          <p className="font-semibold text-rose-950">{title}</p>
          <p className="mt-0.5 text-rose-800">{message}</p>
          {retryAfterSeconds ? (
            <p className="mt-1 text-xs font-medium text-rose-700">
              Retry-After: wait approximately {retryAfterSeconds} seconds before trying again.
            </p>
          ) : null}
        </div>
      </div>

      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="rounded-md p-1 text-rose-600 transition-colors hover:bg-rose-100 hover:text-rose-900"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
