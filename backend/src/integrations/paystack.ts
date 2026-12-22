/**
 * The few Paystack API calls Iventis makes, each with the organiser's own
 * secret key. Docs: https://paystack.com/docs/api/
 *
 *   checkKey      GET  /balance                 is the key valid, which currencies can it take?
 *   initialize    POST /transaction/initialize  start a checkout; returns Paystack's payment page
 *   verify        GET  /transaction/verify/:ref the truth about a payment (never trust the browser)
 *   refund        POST /refund                  send the money back
 *
 * PAYSTACK_API_URL is https://api.paystack.co except in tests, which point it
 * at a stand-in server (tests/fake-paystack.ts).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "../api/errors.ts";
import { env } from "../env.ts";

type Envelope<T> = { status: boolean; message: string; data: T };

/** Paystack refused or couldn't be reached. 502: the problem is upstream, not in the request. */
export class PaystackError extends AppError {
  readonly httpStatus: number;
  constructor(message: string, httpStatus: number) {
    super(502, "payment_provider_error", message, { provider: "paystack", status: httpStatus });
    this.httpStatus = httpStatus;
  }
}

async function call<T>(secretKey: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${env.PAYSTACK_API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${secretKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PaystackError("We couldn't reach Paystack. Please try again in a moment.", 0);
  }
  const json = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || !json?.status) {
    throw new PaystackError(json?.message ?? `Paystack answered ${res.status}.`, res.status);
  }
  return json.data;
}

/** Valid key → the currencies the account holds balances in (the ones it can be paid in). */
export async function checkKey(secretKey: string): Promise<string[]> {
  const balances = await call<{ currency: string }[]>(secretKey, "GET", "/balance");
  return [...new Set(balances.map((b) => b.currency))];
}

export async function initialize(
  secretKey: string,
  input: { email: string; amount: number; currency: string; reference: string; callbackUrl: string; metadata: Record<string, unknown> },
): Promise<{ authorizationUrl: string }> {
  const data = await call<{ authorization_url: string }>(secretKey, "POST", "/transaction/initialize", {
    email: input.email,
    amount: input.amount,
    currency: input.currency,
    reference: input.reference,
    callback_url: input.callbackUrl,
    metadata: input.metadata,
  });
  return { authorizationUrl: data.authorization_url };
}

export type Verified = {
  /** success | failed | abandoned | ongoing | pending | reversed … */
  status: string;
  amount: number;
  currency: string;
  id: number | string;
  paidAt: string | null;
  gatewayResponse: string | null;
};

export async function verify(secretKey: string, reference: string): Promise<Verified> {
  const d = await call<{ status: string; amount: number; currency: string; id: number; paid_at: string | null; gateway_response: string | null }>(
    secretKey,
    "GET",
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
  return { status: d.status, amount: d.amount, currency: d.currency, id: d.id, paidAt: d.paid_at, gatewayResponse: d.gateway_response };
}

export async function refund(secretKey: string, reference: string): Promise<void> {
  await call(secretKey, "POST", "/refund", { transaction: reference });
}

/** Paystack signs each webhook: HMAC-SHA512 of the raw body with the secret key, hex, in x-paystack-signature. */
export function signatureMatches(secretKey: string, rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(createHmac("sha512", secretKey).update(rawBody).digest("hex"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Currencies Paystack can charge in (of the ones Iventis offers). */
export const PAYSTACK_CURRENCIES = ["NGN", "USD", "KES"];
