/**
 * What can go wrong when asking a provider, sorted into a few kinds the
 * waterfall acts on, and the "Ivy can't write right now" error callers see.
 *
 * Callers of runTask() only ever handle AppErrors: IvyUnavailable (503) when
 * no key could answer, and the allowance / rate limit errors. They never see
 * one provider's error: the waterfall moves on to the next key instead.
 */
import { AppError } from "../api/errors.ts";
import type { AiAttempt } from "../db/schema/ai.ts";

export type FailureKind =
  | "rate_limit" // 429, quota used up, over capacity: bench the key for a while
  | "key_rejected" // 401/403: the key is wrong, revoked or out of credit
  | "timeout"
  | "network"
  | "server" // the provider's own 5xx
  | "bad_request" // 400: our request (or the model id) is wrong for this provider
  | "refused" // the model declined (safety)
  | "empty" // answered with no text
  | "cut_short"; // stopped at the length cap

export class ProviderError extends Error {
  readonly kind: FailureKind;
  readonly status: number | undefined;
  /** How long the provider asked us to wait, when it said. */
  readonly retryAfterSeconds: number | undefined;

  constructor(kind: FailureKind, message: string, opts: { status?: number; retryAfterSeconds?: number } = {}) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
    this.status = opts.status;
    this.retryAfterSeconds = opts.retryAfterSeconds;
  }
}

/** Words providers use when the real problem is a rate limit or quota, whatever the status code. */
const RATE_LIMIT_WORDS = [
  "rate limit",
  "rate_limit",
  "ratelimit",
  "too many requests",
  "quota",
  "resource_exhausted",
  "resource exhausted",
  "insufficient_quota",
  "requests per day",
  "requests per minute",
  "tokens per minute",
  "over capacity",
  "overloaded",
];

export function looksRateLimited(status: number | undefined, message: string): boolean {
  if (status === 429 || status === 529) return true;
  const m = message.toLowerCase();
  return RATE_LIMIT_WORDS.some((w) => m.includes(w));
}

/**
 * Sorts an HTTP failure into a kind. Used by the REST adapters; the Claude
 * adapter maps the SDK's typed errors itself and falls back to this.
 */
export function classifyHttp(status: number, message: string, retryAfterSeconds?: number): ProviderError {
  const short = message.slice(0, 300);
  if (looksRateLimited(status, message)) return new ProviderError("rate_limit", short, { status, retryAfterSeconds });
  if (status === 401 || status === 403) return new ProviderError("key_rejected", short, { status });
  if (status === 402) return new ProviderError("key_rejected", `Out of credit: ${short}`, { status });
  if (status === 408) return new ProviderError("timeout", short, { status });
  if (status >= 500) return new ProviderError("server", short, { status });
  return new ProviderError("bad_request", short, { status });
}

/**
 * How long a provider asked us to wait, in seconds, from (in this order):
 *   - the Retry-After header: seconds ("30") or a date
 *   - Gemini's RetryInfo detail: { "@type": "...RetryInfo", "retryDelay": "30s" }
 *   - words in the message: "try again in 7.66s", "retry in 2m", "Please retry in 450ms"
 */
export function retryAfterFrom(headers: Headers | undefined, body: unknown, message: string, now = Date.now()): number | undefined {
  const header = headers?.get("retry-after");
  if (header) {
    const n = Number(header);
    if (Number.isFinite(n)) return Math.max(0, n);
    const at = Date.parse(header);
    if (!Number.isNaN(at)) return Math.max(0, Math.ceil((at - now) / 1000));
  }
  const details = (body as { error?: { details?: unknown } } | undefined)?.error?.details;
  if (Array.isArray(details)) {
    for (const d of details) {
      const delay = (d as { retryDelay?: unknown })?.retryDelay;
      if (typeof delay === "string") {
        const n = parseFloat(delay);
        if (Number.isFinite(n)) return n;
      }
    }
  }
  const words = message.match(/(?:retry|try again)\s+(?:in|after)\s+([\d.]+)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hours?)\b/i);
  if (words) {
    const n = parseFloat(words[1]!);
    const unit = words[2]!.toLowerCase();
    if (unit.startsWith("ms") || unit.startsWith("milli")) return n / 1000;
    if (unit.startsWith("h")) return n * 3600;
    if (unit.startsWith("m")) return n * 60;
    return n;
  }
  return undefined;
}

/** Thrown when no key could answer. Callers show "Ivy can't write right now" and carry on without Ivy's words. */
export class IvyUnavailable extends AppError {
  readonly reason: "not_configured" | "paused" | "all_failed" | "over_budget";
  readonly attempts: AiAttempt[];

  constructor(reason: IvyUnavailable["reason"], attempts: AiAttempt[] = []) {
    const messages = {
      not_configured: "Ivy's writing isn't set up on this server yet.",
      paused: "Ivy's writing is paused for a moment. Everything else works as usual.",
      all_failed: "Ivy can't write right now. Please try again in a minute.",
      over_budget: "Ivy has done as much writing as it can today. Please try again tomorrow.",
    };
    super(503, "ivy_unavailable", messages[reason], { reason });
    this.name = "IvyUnavailable";
    this.reason = reason;
    this.attempts = attempts;
  }
}
