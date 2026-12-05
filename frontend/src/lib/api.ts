export interface UserOut {
  id: string;
  email: string;
  created_at: string;
}

export interface AuthResponse {
  user: UserOut;
  access_token: string;
  token_type: string;
}

export interface MessageResponse {
  message: string;
}

export interface SubmissionItemOut {
  id: string;
  position: number;
  content: string;
  word_count: number;
}

export interface AnalysisOut {
  id: string;
  analysis_text: string;
  word_count: number;
  model_used: string;
  created_at: string;
}

export interface SubmissionDetailOut {
  id: string;
  created_at: string;
  items: SubmissionItemOut[];
  analysis: AnalysisOut;
}

export interface SubmissionSummaryOut {
  id: string;
  created_at: string;
  item_count: number;
  total_input_words: number;
  first_excerpt: string;
  analysis: AnalysisOut;
}

export interface SubmissionListOut {
  items: SubmissionSummaryOut[];
  total: number;
  limit: number;
  offset: number;
}

export interface ValidationItemError {
  index?: number;
  field?: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;
  validationErrors: ValidationItemError[];
  itemErrors: Record<number, string>;

  constructor(
    status: number,
    message: string,
    options?: {
      retryAfterSeconds?: number;
      validationErrors?: ValidationItemError[];
      itemErrors?: Record<number, string>;
    }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.validationErrors = options?.validationErrors ?? [];
    this.itemErrors = options?.itemErrors ?? {};
  }
}

interface FastApiValidationDetailItem {
  loc?: Array<string | number>;
  msg?: string;
  type?: string;
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const parsed = Number.parseInt(headerValue, 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return undefined;
}

function fallbackStatusMessage(
  status: number,
  retryAfterSeconds?: number
): string {
  switch (status) {
    case 401:
      return "Your session has expired or you are not signed in.";
    case 404:
      return "The requested resource was not found.";
    case 409:
      return "An account with this email already exists.";
    case 422:
      return "Please check your inputs and fix the highlighted validation errors.";
    case 429:
      return retryAfterSeconds
        ? `Rate limit exceeded. Please retry in ${retryAfterSeconds} seconds.`
        : "Too many requests. Please wait a moment and try again.";
    case 502:
      return "The AI analysis service returned an upstream error. Nothing was saved, so please try again.";
    case 504:
      return "The AI analysis request timed out. Nothing was saved, so please try again.";
    default:
      return `Request failed with status ${status}.`;
  }
}

export function extractFastApiError(
  status: number,
  body: unknown,
  retryAfterHeader: string | null = null
): ApiError {
  const retryAfterSeconds = parseRetryAfter(retryAfterHeader);
  const validationErrors: ValidationItemError[] = [];
  const itemErrors: Record<number, string> = {};

  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;

    if (typeof detail === "string" && detail.trim()) {
      let message = detail.trim();
      if (status === 429 && retryAfterSeconds && !/\d+/.test(message)) {
        message = `${message} Retry in ${retryAfterSeconds}s.`;
      }
      return new ApiError(status, message, { retryAfterSeconds });
    }

    if (Array.isArray(detail) && detail.length > 0) {
      const messages: string[] = [];

      for (const entry of detail as FastApiValidationDetailItem[]) {
        if (!entry || typeof entry !== "object") continue;
        const msg =
          typeof entry.msg === "string" && entry.msg.trim()
            ? entry.msg.trim()
            : "Invalid value.";
        const loc = Array.isArray(entry.loc) ? entry.loc : [];

        // Map FastAPI ["body", "texts", idx] errors to the corresponding passage box.
        const textsIdxPosition = loc.indexOf("texts");
        if (
          textsIdxPosition !== -1 &&
          typeof loc[textsIdxPosition + 1] === "number"
        ) {
          const idx = loc[textsIdxPosition + 1] as number;
          itemErrors[idx] = msg;
          validationErrors.push({ index: idx, field: "texts", message: msg });
        } else {
          const lastLoc = loc[loc.length - 1];
          const field =
            typeof lastLoc === "string" || typeof lastLoc === "number"
              ? String(lastLoc)
              : undefined;
          validationErrors.push({ field, message: msg });
        }

        messages.push(msg);
      }

      const summary =
        messages.length === 1
          ? messages[0]
          : messages.length > 1
            ? `${messages[0]} (${messages.length} validation issues total)`
            : fallbackStatusMessage(status, retryAfterSeconds);

      return new ApiError(status, summary, {
        retryAfterSeconds,
        validationErrors,
        itemErrors,
      });
    }
  }

  return new ApiError(
    status,
    fallbackStatusMessage(status, retryAfterSeconds),
    { retryAfterSeconds }
  );
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      0,
      "Unable to reach the backend service. Please check your connection and try again."
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  let parsedBody: unknown = null;

  if (contentType.includes("application/json")) {
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
  } else {
    try {
      const text = await response.text();
      parsedBody = text ? { detail: text } : null;
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    throw extractFastApiError(
      response.status,
      parsedBody,
      response.headers.get("retry-after")
    );
  }

  return parsedBody as T;
}

export async function getMe(): Promise<UserOut> {
  return apiFetch<UserOut>("/auth/me", { method: "GET" });
}

export async function signup(
  email: string,
  password: string
): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function login(
  email: string,
  password: string
): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function logout(): Promise<MessageResponse> {
  return apiFetch<MessageResponse>("/auth/logout", {
    method: "POST",
  });
}

export async function createSubmission(
  texts: string[]
): Promise<SubmissionDetailOut> {
  return apiFetch<SubmissionDetailOut>("/submissions", {
    method: "POST",
    body: JSON.stringify({ texts }),
  });
}

export async function listSubmissions(
  limit = 20,
  offset = 0
): Promise<SubmissionListOut> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return apiFetch<SubmissionListOut>(`/submissions?${params.toString()}`, {
    method: "GET",
  });
}

export async function getSubmission(
  submissionId: string
): Promise<SubmissionDetailOut> {
  return apiFetch<SubmissionDetailOut>(
    `/submissions/${encodeURIComponent(submissionId)}`,
    {
      method: "GET",
    }
  );
}
