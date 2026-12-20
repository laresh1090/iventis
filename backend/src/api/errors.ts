/**
 * API errors.
 *
 * Services throw an AppError when something expected goes wrong ("event not
 * found", "slug taken"). The route wrapper (handler.ts) turns it into the
 * standard error JSON:
 *
 *   { "error": { "code": "slug_taken", "message": "...", "requestId": "..." } }
 *
 * Anything else that is thrown is treated as our bug: the client gets a 500
 * with a generic message, and the real error is logged on the server.
 */
import { z } from "zod";

export class AppError extends Error {
  /** HTTP status code, e.g. 404. */
  readonly status: number;
  /** Stable machine-readable code in snake_case, e.g. "event_not_found". */
  readonly code: string;
  /** Extra information for the client, e.g. which fields are invalid. */
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Shortcuts for the common cases, so services read clearly. */
export const errors = {
  invalidInput: (message: string, details?: Record<string, unknown>) =>
    new AppError(400, "invalid_input", message, details),
  unauthorized: (message = "Please log in to continue.") => new AppError(401, "unauthorized", message),
  forbidden: (message = "You don't have permission to do that.") => new AppError(403, "forbidden", message),
  notFound: (code: string, message: string) => new AppError(404, code, message),
  conflict: (code: string, message: string, details?: Record<string, unknown>) =>
    new AppError(409, code, message, details),
  businessRule: (code: string, message: string, details?: Record<string, unknown>) =>
    new AppError(422, code, message, details),
  rateLimited: (retryAfterSeconds: number) =>
    new AppError(429, "rate_limited", "Too many requests. Please wait a moment and try again.", {
      retryAfterSeconds,
    }),
};

/** The error body, as a Zod schema, so it appears in the OpenAPI document. */
export const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** Postgres error code for "unique value already exists". */
export function isUniqueViolation(err: unknown): boolean {
  const cause = (err as { cause?: unknown })?.cause ?? err;
  return (cause as { code?: string })?.code === "23505";
}
