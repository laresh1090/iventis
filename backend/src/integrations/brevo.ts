/**
 * The few Brevo API calls Iventis makes. Docs: https://developers.brevo.com/reference
 * Each call takes the API key of the account it acts for: Iventis's own
 * (BREVO_API_KEY) or an organiser's (email_accounts, decrypted).
 *
 *   account   GET  /account                      is the key valid, whose account is it?
 *   senders   GET  /senders                      the account's senders (only active = verified ones can send)
 *   send      POST /smtp/email                   send one transactional email; returns Brevo's messageId
 *   events    GET  /smtp/statistics/events       what happened to sent emails (delivered, opened, bounced...)
 *
 * BREVO_API_URL is https://api.brevo.com/v3 except in tests, which point it at
 * a stand-in server (tests/fake-brevo.ts).
 */
import { AppError } from "../api/errors.ts";
import { env } from "../env.ts";

/** Brevo refused or couldn't be reached. 502: the problem is upstream, not in the request. */
export class BrevoError extends AppError {
  readonly httpStatus: number;
  readonly brevoCode: string | null;
  constructor(message: string, httpStatus: number, brevoCode: string | null = null) {
    super(502, "email_provider_error", message, { provider: "brevo", status: httpStatus, code: brevoCode });
    this.httpStatus = httpStatus;
    this.brevoCode = brevoCode;
  }
  /** The key itself is wrong, revoked, or blocked for this server's IP address: retrying won't help. */
  get keyProblem(): boolean {
    return this.httpStatus === 401 || this.httpStatus === 403;
  }
  /** Worth trying again later: Brevo was down, busy or unreachable. */
  get temporary(): boolean {
    return this.httpStatus === 0 || this.httpStatus === 429 || this.httpStatus >= 500;
  }
}

async function call<T>(apiKey: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${env.BREVO_API_URL}${path}`, {
      method,
      headers: { "api-key": apiKey, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BrevoError("We couldn't reach Brevo. Please try again in a moment.", 0);
  }
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => null)) as (T & { code?: string; message?: string }) | null;
  if (!res.ok) {
    throw new BrevoError(json?.message ?? `Brevo answered ${res.status}.`, res.status, json?.code ?? null);
  }
  return json as T;
}

export type BrevoAccount = { email: string; companyName: string | null; plan: string | null; credits: number | null };

export async function account(apiKey: string): Promise<BrevoAccount> {
  const d = await call<{ email: string; companyName?: string; plan?: { type: string; credits?: number; creditsType?: string }[] }>(apiKey, "GET", "/account");
  const plan = d.plan?.find((p) => p.creditsType === "sendLimit") ?? d.plan?.[0];
  return { email: d.email, companyName: d.companyName ?? null, plan: plan?.type ?? null, credits: plan?.credits ?? null };
}

export type BrevoSender = { id: number; name: string; email: string; active: boolean };

export async function senders(apiKey: string): Promise<BrevoSender[]> {
  const d = await call<{ senders?: { id: number; name: string; email: string; active: boolean }[] }>(apiKey, "GET", "/senders");
  return (d.senders ?? []).map((s) => ({ id: s.id, name: s.name, email: s.email.toLowerCase(), active: s.active }));
}

export type OutgoingEmail = {
  from: { name: string; email: string };
  to: { email: string; name?: string };
  replyTo?: { email: string; name?: string } | null;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Shown in Brevo's own logs, e.g. ["iventis", "ticket"] */
  tags?: string[];
};

export async function send(apiKey: string, email: OutgoingEmail): Promise<{ messageId: string }> {
  const d = await call<{ messageId: string }>(apiKey, "POST", "/smtp/email", {
    sender: email.from,
    to: [email.to],
    ...(email.replyTo ? { replyTo: email.replyTo } : {}),
    subject: email.subject,
    htmlContent: email.html,
    textContent: email.text,
    ...(email.headers ? { headers: email.headers } : {}),
    ...(email.tags?.length ? { tags: email.tags } : {}),
  });
  return { messageId: d.messageId };
}

/** Brevo's event names, mapped to ours (email_events.type). Brevo events not listed are ignored. */
export const EVENT_TYPES: Record<string, string> = {
  delivered: "delivered",
  opened: "opened",
  uniqueOpened: "opened",
  clicks: "clicked",
  softBounces: "soft_bounce",
  hardBounces: "hard_bounce",
  blocked: "blocked",
  invalid: "invalid",
  spam: "complained",
  unsubscribed: "unsubscribed",
  deferred: "deferred",
  error: "error",
};

export type BrevoEvent = { messageId: string; email: string; event: string; date: string; reason?: string; link?: string };

/**
 * Events between two days (Brevo filters by whole days, in its account's time
 * zone), oldest first, up to 2,500 at a time: call again with a larger offset
 * while a full page comes back.
 */
export async function events(apiKey: string, query: { startDate: string; endDate: string; offset: number; limit: number }): Promise<BrevoEvent[]> {
  const qs = new URLSearchParams({
    startDate: query.startDate,
    endDate: query.endDate,
    offset: String(query.offset),
    limit: String(query.limit),
    sort: "asc",
  });
  const d = await call<{ events?: BrevoEvent[] }>(apiKey, "GET", `/smtp/statistics/events?${qs}`);
  return d.events ?? [];
}
