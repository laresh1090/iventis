/**
 * Calling our own API from the browser: `await api("/events/x/guests", { method: "POST", body })`.
 * Throws ApiError with the server's message, so a form can show it as is.
 */
import { ACCEPTED_IMAGES, MAX_UPLOAD_BYTES } from "@iventis/backend/schemas/file";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field → message, from a 400 validation error ({ issues: [{ path, message }] }). */
  get fieldErrors(): Record<string, string> {
    const issues = (this.details?.issues ?? []) as { path: string; message: string }[];
    return Object.fromEntries(issues.map((i) => [i.path, i.message]));
  }
}

const FALLBACK = "Something went wrong. Please try again.";

/** The API error inside a failed response (or a generic one). */
export async function apiError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } };
    return new ApiError(res.status, body.error?.code ?? "unknown", body.error?.message ?? FALLBACK, body.error?.details);
  } catch {
    return new ApiError(res.status, "unknown", FALLBACK);
  }
}

export async function api<T>(
  path: string,
  { method = "GET", body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "offline", "We couldn't reach Iventis. Check your connection and try again.");
  }
  if (!res.ok) throw await apiError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * Sends a picture as the raw request body (our upload endpoints take bytes, not forms):
 *   const file = await upload<FileDto>("/files?purpose=cover", input.files[0]);
 * Type and size are checked here first, so the person hears at once and nothing is sent.
 */
export async function upload<T>(path: string, file: File, method = "POST"): Promise<T> {
  if (!ACCEPTED_IMAGES.split(",").includes(file.type)) {
    throw new ApiError(415, "unsupported_image", "Use a JPEG, PNG, WebP or GIF picture.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError(413, "file_too_large", `Use a picture under ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers: { "Content-Type": file.type }, body: file });
  } catch {
    throw new ApiError(0, "offline", "We couldn't reach Iventis. Check your connection and try again.");
  }
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as T;
}
