# 14. Paid tickets with Paystack

**Goal:** guests can buy paid tickets on the event page and pay with Paystack. The money goes **straight to the organiser's own Paystack account**: Iventis never holds it.
- **Settings › Payments & tools:** the organiser pastes their Paystack secret key. Iventis checks it with Paystack, stores it encrypted, and shows the webhook address to paste into Paystack.
- **Event page:** paid tickets can be picked. The form shows the price, Paystack's fee (unless the organiser absorbs it) and the total, and the button reads "Pay ₦…". The guest goes to Paystack's checkout; **their place is held for 30 minutes** while they pay.
- **`/pay/<reference>`:** Paystack sends the guest back here. Iventis asks Paystack whether the payment really went through and, if so, opens the ticket (and emails it with the amount and reference). Otherwise it says what happened.
- **Webhook:** Paystack also tells Iventis about each payment directly, so a guest who closes the page after paying still gets their place.
- **Refunds:** a payment that can't become a place (the event filled up after the hold ran out, the wrong amount was paid) is refunded automatically, and the guest is emailed.
- **Event page (organiser):** "Ticket revenue" shows how much was paid online, and warns if a refund needs doing by hand.

**Time:** about 5–6 hours.

**Before you start:** guide 13 is done, `npm test` passes (137 tests) and `npm run db:seed` works. You need no Paystack account to follow this guide: the tests use a stand-in server. To try a real checkout, create a free account at paystack.com and use its **test** secret key (`sk_test_…`).

## What you will build

```
Organiser                                    Guest's browser
  Settings › Connect Paystack                  /e/<ws>/<event> › pick a paid ticket › Pay ₦…
  PUT /workspaces/current/payments/paystack      │
    │ GET https://api.paystack.co/balance        ▼
    │   401 → 422 paystack_key_rejected        POST /pages/{ws}/{event}/registrations
    │ key encrypted (AES-256-GCM)                │ checks as in guide 13, then:
    ▼                                            │ already registered? → email the ticket, no charge
  payment_accounts (one per workspace)           │ order "pending", expires in 30 min (holds the place)
                                                 │ POST https://api.paystack.co/transaction/initialize
                                                 ▼
                                    { status: "payment_required", paymentUrl }  → browser goes to Paystack
                                                 │
                     guest pays on Paystack ─────┤
                                                 │
      Paystack → POST /webhooks/paystack/{workspaceId}      Paystack → browser → /pay/<reference>
                 (signed with the secret key)                          │
                           └──────────────┬────────────────────────────┘
                                          ▼
                                 completeOrder(reference)
                                   GET /transaction/verify/<reference>   (never trust the browser)
                                   success + right amount + right currency?
                                     lock tickets → register guest (source "page") → order "paid"
                                     no place / already registered / wrong amount → refund
                                   done twice? → same answer, nothing done twice
```

Words used in this guide:
- **Secret key:** the organiser's Paystack API key (`sk_test_…` or `sk_live_…`). Whoever has it can move the organiser's money, so it is encrypted in the database and never sent back to a browser.
- **Test mode / live mode:** a `sk_test_` key only takes Paystack's test cards; `sk_live_` takes real money.
- **Order:** one attempt to buy one ticket: who, which ticket, how much, and its state (`pending`, `paid`, `failed`, `refunded`, `refund_failed`).
- **Reference:** the order's unique name that Paystack and Iventis share (`iv-` + 32 hex characters). It is in the return address, so it must be hard to guess.
- **Hold:** a `pending` order that hasn't expired. It counts as a taken place everywhere places are counted.
- **Webhook:** Paystack calling our server when something happens. The call carries an `x-paystack-signature` header: an HMAC-SHA512 of the body made with the secret key, so we can tell it really came from Paystack.
- **Minor units:** amounts are whole numbers of kobo (or cents): ₦25,000 is `2500000`. Paystack uses the same units.

Decisions for this guide: D-57 to D-61 in `DECISIONS.md`.

---

## Step 1: Settings: the encryption key and Paystack's address

### 1a. Make an encryption key

Run this once and copy the output:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Add it to the root `.env`:

```
ENCRYPTION_KEY=<the output>
```

and add an empty, explained entry to `.env.example` (the file that **is** committed):

```
# Encrypts organisers' payment keys (AES-256-GCM). 32 random bytes as base64:
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# Never change it after organisers have connected accounts.
ENCRYPTION_KEY=
```

> **Never change this key once someone has connected Paystack.** Keys saved with the old one can't be read any more, and every organiser would have to connect again.

### 1b. Declare the settings

In `backend/src/env.ts`, inside the `schema` object, after the email settings:

```ts
  // Encrypts organisers' payment keys (lib/secrets.ts), AES-256-GCM.
  // 32 random bytes as base64. Needed only once someone connects an account.
  // Never change it once used: stored keys could no longer be read.
  ENCRYPTION_KEY: optional,

  // Paystack's API. Only tests change it (they point it at a stand-in server).
  PAYSTACK_API_URL: z.string().url().default("https://api.paystack.co"),
```

`ENCRYPTION_KEY` is optional so that the app still starts without it; only connecting Paystack then fails, with a clear message.

### 1c. Test settings

In `backend/vitest.config.ts`, add to the `env` object:

```ts
      // Test-only key (32 zero-ish bytes); real keys live in .env.
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      // A stand-in for Paystack that tests start themselves (tests/fake-paystack.ts).
      PAYSTACK_API_URL: "http://127.0.0.1:4599",
```

Because the test settings live here, GitHub Actions needs no new secret.

## Step 2: Encrypting secrets (new file)

`backend/src/lib/secrets.ts`. Each value gets its own random 12-byte IV; the GCM tag means a changed value fails to decrypt instead of giving rubbish. The stored text starts with `v1.` so a future key rotation can tell old values from new ones.

```ts
/**
 * Encrypting secrets organisers give us (their Paystack secret key; Brevo later)
 * before they go into the database: AES-256-GCM with ENCRYPTION_KEY.
 *
 * Stored form: "v1.<iv>.<tag>.<ciphertext>" (base64url parts). GCM also checks
 * the data wasn't changed: a tampered value fails to decrypt instead of
 * returning garbage. The "v1" lets us move to a new key or method later
 * without guessing how an old value was stored.
 *
 * A database copy alone (a backup, a leaked dump) is not enough to use the
 * keys: ENCRYPTION_KEY lives only in the server's settings.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../env.ts";
import { AppError } from "../api/errors.ts";

function key(): Buffer {
  const raw = env.ENCRYPTION_KEY ? Buffer.from(env.ENCRYPTION_KEY, "base64") : null;
  if (!raw || raw.length !== 32) {
    // Our setup problem, not the caller's: logged, and a 500 with a plain message.
    console.error("[secrets] ENCRYPTION_KEY is missing or not 32 bytes of base64 (see .env.example).");
    throw new AppError(500, "encryption_not_configured", "Connecting accounts isn't set up on this server yet.");
  }
  return raw;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
```

## Step 3: Tables

### 3a. Payment accounts and orders (new file)

`backend/src/db/schema/payments.ts`:

```ts
/**
 * Payments: each organiser connects their own Paystack account, and money from
 * ticket sales goes straight to them (Iventis takes no fee on ticket sales,
 * as the pricing page says).
 *
 *   payment_accounts  one connected Paystack account per workspace. The secret
 *                     key is stored encrypted (lib/secrets.ts); only its last
 *                     4 characters are ever shown again.
 *   orders            one checkout of one paid ticket. While "pending" and not
 *                     expired it holds a place, so two people can't both pay
 *                     for the last seat. When Paystack confirms the payment the
 *                     guest is registered and the order points at the
 *                     registration.
 *
 * Order status:
 *   pending        sent to Paystack, waiting for the guest to pay (holds a place until expires_at)
 *   paid           confirmed with Paystack; the guest is registered
 *   failed         the payment failed or was never finished
 *   refunded       paid, but no place could be given (full, or already registered): money sent back
 *   refund_failed  as refunded, but Paystack refused the refund: the organiser must refund by hand
 */
import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events, ticketTypes } from "./events.ts";
import { registrations } from "./guests.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const paymentAccounts = pgTable("payment_accounts", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  provider: text().notNull().default("paystack"),
  secretKey: text().notNull(), // encrypted, "v1.<iv>.<tag>.<data>"
  keyLast4: text().notNull(),
  mode: text().notNull(), // test | live (from the key: sk_test_… / sk_live_…)
  // Currencies the account can take, as Paystack reported when it was connected (e.g. ["NGN"])
  currencies: text().array().notNull(),
  connectedBy: text().references(() => user.id, { onDelete: "set null" }),
  ...timestamps,
});

export const orders = pgTable(
  "orders",
  {
    id: text().primaryKey(), // ord_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    ticketTypeId: text().references(() => ticketTypes.id, { onDelete: "set null" }),
    // Who is buying (they become a contact and a guest only once they have paid)
    email: text().notNull(),
    name: text().notNull(),
    phone: text(),
    company: text(),
    jobTitle: text(),
    // Money, in the smallest unit: what the ticket costs, the fee added for the guest (0 when absorbed), the total charged
    priceMinor: integer().notNull(),
    feeMinor: integer().notNull().default(0),
    amountMinor: integer().notNull(),
    currency: text().notNull(),
    provider: text().notNull().default("paystack"),
    // Our reference, sent to Paystack. Unguessable: the payment return page is reached with it.
    reference: text().notNull(),
    authorizationUrl: text(), // Paystack's checkout page, to continue an unfinished payment
    status: text().notNull().default("pending"),
    expiresAt: timestamp({ withTimezone: true, precision: 3 }).notNull(), // the place is held until then
    paidAt: timestamp({ withTimezone: true, precision: 3 }),
    providerTransactionId: text(),
    failureReason: text(),
    registrationId: text().references(() => registrations.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("orders_reference_idx").on(t.reference),
    index("orders_event_status_idx").on(t.eventId, t.status),
    index("orders_ticket_hold_idx").on(t.ticketTypeId, t.status, t.expiresAt),
  ],
);
```

Why each index:
- `orders_reference_key` (unique): every lookup from Paystack is by reference;
- `orders_event_status_idx`: the organiser's summary per event;
- `orders_ticket_hold_idx`: counting holds per ticket (`status = 'pending' and expires_at > now()`) on every registration.

### 3b. Export it and give orders an id prefix

In `backend/src/db/schema/index.ts` add:

```ts
export * from "./payments.ts";
```

In `backend/src/lib/id.ts`, add `"ord"` to the `IdPrefix` type, so `newId("ord")` makes ids like `ord_8fK2…`.

### 3c. Migration

```bash
cd backend
npx drizzle-kit generate --name payments
npm run db:migrate
```

The generated `backend/src/db/migrations/0007_payments.sql` should be:

```sql
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"ticket_type_id" text,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"company" text,
	"job_title" text,
	"price_minor" integer NOT NULL,
	"fee_minor" integer DEFAULT 0 NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"provider" text DEFAULT 'paystack' NOT NULL,
	"reference" text NOT NULL,
	"authorization_url" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"paid_at" timestamp (3) with time zone,
	"provider_transaction_id" text,
	"failure_reason" text,
	"registration_id" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_accounts" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'paystack' NOT NULL,
	"secret_key" text NOT NULL,
	"key_last4" text NOT NULL,
	"mode" text NOT NULL,
	"currencies" text[] NOT NULL,
	"connected_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_ticket_type_id_ticket_types_id_fk" FOREIGN KEY ("ticket_type_id") REFERENCES "public"."ticket_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_registration_id_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."registrations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_reference_idx" ON "orders" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "orders_event_status_idx" ON "orders" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "orders_ticket_hold_idx" ON "orders" USING btree ("ticket_type_id","status","expires_at");
```

## Step 4: Paystack's fee (new file)

`backend/src/shared/paystack-fee.ts`. It lives in `shared/` because the server works it out and the page shows the same number.

Paystack's Nigerian pricing: 1.5% + ₦100; the ₦100 is waived under ₦2,500; the fee never goes above ₦2,000. When the organiser doesn't absorb fees, the guest pays the **smallest** extra amount that leaves the organiser at least the ticket price after Paystack's cut. (Simply adding `paystackFee(price)` isn't enough: the fee is then charged on the bigger total.) For other currencies the fee is 0 because Iventis doesn't know that account's pricing (D-60).

```ts
/**
 * Paystack's fee, and what to charge a guest so the organiser still receives
 * the full ticket price when they pass the fee on ("Absorb fees" off in the builder).
 *
 * Paystack's local (NGN) pricing: 1.5% + ₦100, the ₦100 waived under ₦2,500,
 * the whole fee capped at ₦2,000. Other currencies have their own pricing;
 * we only pass the fee on for NGN and otherwise charge the ticket price (the
 * organiser absorbs it). All amounts are in kobo (smallest unit).
 *
 * Pure code: the event page imports it to show "₦25,000 + ₦475 fee".
 */
const RATE = 0.015;
const FLAT = 10_000; // ₦100
const FLAT_FROM = 250_000; // ₦2,500
const CAP = 200_000; // ₦2,000

/** Paystack's fee on a charge of `amount` kobo in NGN. */
export function paystackFee(amount: number): number {
  const fee = Math.ceil(amount * RATE) + (amount >= FLAT_FROM ? FLAT : 0);
  return Math.min(fee, CAP);
}

/**
 * The fee to add to a ticket price so that, after Paystack's fee, the organiser
 * gets `price`. 0 for free tickets, other currencies, or when fees are absorbed.
 */
export function feeForGuest(price: number, currency: string, absorbFees: boolean): number {
  if (price <= 0 || absorbFees || currency !== "NGN") return 0;
  // Smallest total whose fee leaves the full price. Start from the formula, then
  // step up a kobo at a time if rounding left it a little short.
  const candidates = [Math.ceil(price / (1 - RATE)), Math.ceil((price + FLAT) / (1 - RATE)), price + CAP];
  let best = Number.POSITIVE_INFINITY;
  for (let total of candidates) {
    while (total - paystackFee(total) < price) total++;
    best = Math.min(best, total);
  }
  return best - price;
}
```

Worked example, ₦25,000 ticket (`2500000`): the fee on ₦25,000 is 1.5% × 2,500,000 + 10,000 = 47,500. On a total of 2,548,224, Paystack takes 38,223 + 10,000 = 48,223, leaving 2,500,001: just enough. So the guest sees **₦25,000 + ₦482.24 = ₦25,482.24**.

## Step 5: Talking to Paystack (new file)

`backend/src/integrations/paystack.ts`: the only file that knows Paystack's API. Every call has a 15-second timeout. A network failure or a Paystack error becomes `PaystackError` (status 502), which still carries Paystack's own HTTP status so callers can tell "key rejected" (401) from "Paystack is down".

```ts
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
```

> The class sets `httpStatus` in the constructor body, not as a `constructor(readonly httpStatus…)` parameter property. The backend's `tsconfig` has `erasableSyntaxOnly`, which forbids parameter properties (Node runs our `.ts` files by stripping types only).

## Step 6: The ticket email, moved and extended (new file)

The ticket email was inside `services/pages.ts`. Payments send it too, so it moves to `backend/src/services/ticket-email.ts`. For a paid ticket it adds "Paid: ₦… (reference iv-…)." Delete the old copies of `dateFmt`, `appUrl` and `emailTicket` from `pages.ts`.

```ts
/**
 * The email that carries a guest's ticket: sent when someone registers on the
 * event page, pays for a ticket, or asks for their ticket again.
 * Real designed templates arrive with email in Phase 3.
 */
import type { events } from "../db/schema/index.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { CURRENCIES } from "../schemas/event.ts";

type EventRow = typeof events.$inferSelect;

export const dateFmt = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(at);

export const appUrl = (path: string) => `${env.APP_URL.replace(/\/$/, "")}${path}`;

export function moneyText(minor: number, currency: string) {
  const symbol = CURRENCIES[currency as keyof typeof CURRENCIES] ?? `${currency} `;
  return symbol + (minor / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

export async function emailTicket(
  to: string,
  name: string,
  event: EventRow,
  code: string,
  options: { again?: boolean; paid?: { amountMinor: number; currency: string; reference: string } } = {},
) {
  const when = event.startsAt ? dateFmt(event.startsAt, event.timezone) : null;
  const where = event.format === "online" ? "Online" : [event.venueName, event.city].filter(Boolean).join(", ") || null;
  const first = name.split(/\s+/)[0] || name;
  await sendEmail({
    kind: "ticket",
    to,
    subject: `Your ticket: ${event.title}`,
    text: [
      options.again
        ? `Hi ${first}, you asked for your ticket to ${event.title} again. Here it is.`
        : `Hi ${first}, you're registered for ${event.title}.`,
      [when, where].filter(Boolean).join("\n"),
      options.paid
        ? `Paid: ${moneyText(options.paid.amountMinor, options.paid.currency)} (reference ${options.paid.reference}).`
        : "",
      event.onlineUrl && event.format !== "in_person" ? `Join online: ${event.onlineUrl}` : "",
      event.format === "online"
        ? "Keep this email: the link above is only for registered guests."
        : "Show the QR code on your ticket at the door. Keep the link private: anyone with it can use the ticket.",
      options.again ? "If this wasn't you, you can ignore this email." : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    action: { label: "View your ticket", url: appUrl(`/t/${code}`) },
  });
}
```

In `backend/src/email/index.ts`, add `"refund"` to `EmailKind`:

```ts
export type EmailKind = "magic_link" | "reset_password" | "invitation" | "ticket" | "refund";
```

## Step 7: Shapes of payment data (new file)

`backend/src/schemas/payment.ts`:

```ts
/**
 * Shapes of payment data: connecting Paystack, and what an organiser sees
 * about an event's online payments.
 */
import { z } from "zod";

export const connectPaystackSchema = z
  .object({
    secretKey: z
      .string()
      .trim()
      .regex(/^sk_(test|live)_[A-Za-z0-9]{20,100}$/, "Paste the secret key: it starts with sk_test_ or sk_live_."),
  })
  .strict();
export type ConnectPaystackInput = z.infer<typeof connectPaystackSchema>;

export const paymentSettingsSchema = z.object({
  paystack: z
    .object({
      mode: z.enum(["test", "live"]).describe("test keys take test cards only; live keys take real money"),
      keyLast4: z.string(),
      currencies: z.array(z.string()).describe("Currencies the Paystack account can be paid in"),
      webhookUrl: z.string().describe("Paste into Paystack › Settings › API Keys & Webhooks › Webhook URL"),
      connectedAt: z.iso.datetime(),
    })
    .nullable()
    .describe("null when Paystack isn't connected"),
});
export type PaymentSettingsDto = z.infer<typeof paymentSettingsSchema>;

export const ORDER_STATUSES = ["pending", "paid", "failed", "refunded", "refund_failed"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const eventPaymentsSchema = z.object({
  currency: z.string(),
  paid: z.number().describe("Paid orders"),
  collectedMinor: z.number().describe("Total of paid orders, fees included"),
  refunded: z.number(),
  refundFailed: z.number().describe("Paid, no place could be given, and Paystack refused the refund: refund these by hand"),
});
export type EventPaymentsDto = z.infer<typeof eventPaymentsSchema>;

/** What the payment return page shows. */
export type OrderOutcome =
  | { status: "paid"; ticketPath: string }
  | { status: "pending"; continueUrl: string | null; eventPath: string }
  | { status: "failed" | "refunded" | "refund_failed"; eventPath: string; message: string };

export const webhookParamsSchema = z.object({ workspaceId: z.string().min(1).max(64) });
```

In `backend/src/schemas/page.ts`:
- each public ticket gains `feeMinor: z.number()` (what the guest pays on top, 0 when absorbed);
- the public page gains `payments: z.boolean()` (paid tickets can be bought);
- the registration result's `status` gains `"payment_required"`, and the result gains `paymentUrl: z.string().nullable()`.

The full file:

```ts
/**
 * Shapes of event-page data going in and out of the API.
 *
 * Two audiences:
 *   - guests (no login): read a published event's page and register on it;
 *   - organisers: set how their pages look and see each page's visits.
 */
import { z } from "zod";
import { slugSchema } from "./workspace.ts";
import { EVENT_FORMATS, EVENT_PHASES, SALE_STATES } from "./event.ts";

export const PAGE_THEMES = ["photo", "dark", "light"] as const;
export type PageTheme = (typeof PAGE_THEMES)[number];
/** The button colours offered on the Pages screen (the same five as the design). */
export const PAGE_ACCENTS = ["#0E8F62", "#E8B04B", "#C2255C", "#5F3DC4", "#1864AB"] as const;

// ---------------------------------------------------------------- style (organisers)

export const pageSettingsSchema = z.object({
  theme: z.enum(PAGE_THEMES).describe("photo (cover picture on top), dark or light"),
  accent: z.enum(PAGE_ACCENTS).describe("Colour of the Register button and icons."),
  showCountdown: z.boolean(),
  showGoing: z.boolean().describe('Show how many people are going ("412 going"). Never names.'),
  showTicketsLeft: z
    .boolean()
    .describe('Show "Only 9 left" on limited tickets. The event\'s own "Show tickets left" must be on too.'),
});
export type PageSettingsDto = z.infer<typeof pageSettingsSchema>;
export const DEFAULT_PAGE_SETTINGS: PageSettingsDto = {
  theme: "photo",
  accent: "#0E8F62",
  showCountdown: true,
  showGoing: true,
  showTicketsLeft: true,
};

export const updatePageSettingsSchema = pageSettingsSchema
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdatePageSettingsInput = z.infer<typeof updatePageSettingsSchema>;

/** One event's page on the Pages screen. */
export const pageListItemSchema = z.object({
  eventId: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published", "archived"]),
  phase: z.enum(EVENT_PHASES),
  cover: z.string().nullable(),
  path: z.string().describe("The page's address on this site, e.g. /e/lagos-founders/product-summit"),
  visits: z.number().describe("Times the page was opened in a browser."),
  pageSignups: z.number().describe("Guests who registered on the page itself (source page), still registered."),
});
export type PageListItemDto = z.infer<typeof pageListItemSchema>;

// ---------------------------------------------------------------- the public page (guests)

export const pageParamsSchema = z.object({
  workspace: slugSchema,
  event: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/, "Not an event address."),
});

const publicTicketSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceMinor: z.number(),
  saleState: z.enum(SALE_STATES),
  salesStart: z.iso.datetime().nullable(),
  salesEnd: z.iso.datetime().nullable(),
  left: z.number().nullable().describe("Places left, only when the organiser shows it and the ticket is limited."),
  feeMinor: z.number().describe("Payment fee added for the guest (0 when the organiser absorbs it, or for free tickets)."),
});

export const publicPageSchema = z.object({
  workspace: z.object({ name: z.string(), slug: z.string(), logoUrl: z.string().nullable() }),
  style: pageSettingsSchema,
  event: z.object({
    title: z.string(),
    slug: z.string(),
    category: z.string().nullable(),
    format: z.enum(EVENT_FORMATS),
    summary: z.string().nullable(),
    description: z.string().nullable(),
    tags: z.array(z.string()),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    timezone: z.string(),
    venueName: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    cover: z.string().nullable().describe('"library:<name>", "file:fil_..." or an https link'),
    currency: z.string(),
    registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
  }),
  payments: z.boolean().describe("Paid tickets can be bought here (the organiser's Paystack is connected and takes this currency)."),
  going: z.number().nullable().describe("Registered guests, or null when the organiser hides it."),
  tickets: z.array(publicTicketSchema).describe("Visible tickets only (hidden ones never leave the server)."),
  agenda: z.array(z.object({ time: z.string().nullable(), title: z.string() })),
  speakers: z.array(
    z.object({ name: z.string(), role: z.string().nullable(), bio: z.string().nullable(), photoUrl: z.string().nullable() }),
  ),
  registration: z.object({
    open: z.boolean(),
    closedReason: z.enum(["event_over", "archived"]).nullable(),
  }),
});
export type PublicPageDto = z.infer<typeof publicPageSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .nullish()
    .transform((v) => v || null);

export const registerOnPageSchema = z
  .object({
    ticketTypeId: z.string().min(1, "Choose a ticket.").max(40),
    name: z.string().trim().min(1, "Enter your name.").max(120, "Use 120 characters or fewer."),
    email: z.email("Enter a valid email address.").max(254).transform((v) => v.toLowerCase()),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    // A field people never see. Bots that fill every field fill this one too.
    website: z.string().max(500).optional(),
  })
  .strict();
export type RegisterOnPageInput = z.infer<typeof registerOnPageSchema>;

export const registerOnPageResult = z.object({
  status: z
    .enum(["registered", "already_registered", "payment_required"])
    .describe(
      "already_registered: the ticket is emailed again instead of shown, so nobody can fetch someone else's ticket by typing their email. " +
        "payment_required: send the guest to paymentUrl (Paystack); the place is held while they pay.",
    ),
  ticketPath: z.string().nullable().describe("/t/<code> for a new registration; null otherwise."),
  paymentUrl: z.string().nullable().describe("Paystack's checkout page, for payment_required; null otherwise."),
  message: z.string(),
});
export type RegisterOnPageResult = z.infer<typeof registerOnPageResult>;

// ---------------------------------------------------------------- the organiser's page (guests)

const organiserEventSchema = z.object({
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  format: z.enum(EVENT_FORMATS),
  startsAt: z.iso.datetime().nullable(),
  timezone: z.string(),
  venueName: z.string().nullable(),
  city: z.string().nullable(),
  cover: z.string().nullable(),
});

export const organiserPageSchema = z.object({
  workspace: z.object({ name: z.string(), slug: z.string(), logoUrl: z.string().nullable() }),
  style: pageSettingsSchema,
  upcoming: z.array(organiserEventSchema).describe("Published events not over yet, soonest first."),
  past: z.array(organiserEventSchema).describe("The 6 most recent events that are over."),
});
export type OrganiserPageDto = z.infer<typeof organiserPageSchema>;

export const organiserParamsSchema = z.object({ workspace: slugSchema });
```

## Step 8: The payments service (new file)

`backend/src/services/payments.ts`. Read it top to bottom; the important rules:

1. **Connecting** asks Paystack for the account's balance. That proves the key works and tells us the account's currencies. Only then is the key saved, encrypted. Only the last 4 characters are ever shown again.
2. **`canSell(account, currency)`**: paid tickets are open only when an account is connected **and** it takes the event's currency.
3. **`heldPlaces(tx, eventId)`**: pending, unexpired orders per ticket type. Used by `assertCapacity` (Step 9) and by the public page.
4. **`createOrder`** runs inside the registration transaction (with the ticket lock held), so two guests can't both hold the last place.
5. **`beginPayment`** runs *after* that transaction commits: we never hold a database lock while waiting for Paystack. If Paystack refuses, the order is marked `failed` (which frees the place) and the guest gets a 502 with a clear message.
6. **`completeOrder(reference)`** is the only place an order becomes a guest. It **always asks Paystack** (`verify`) and never trusts the browser or the webhook body. It checks the amount and the currency. It locks the order row (`for update`), so the return page and the webhook arriving together can't register the guest twice: the second one sees `paid` and returns the same ticket.
7. **A payment that can't become a place is refunded** (`refundOrder`): the event filled up after the hold expired, the buyer registered another way meanwhile, or the wrong amount was paid. If Paystack refuses the refund, the order becomes `refund_failed` and the organiser sees it (Step 13).
8. **The webhook** checks the signature with the workspace's own key, then only acts on `charge.success` for that workspace's orders. Anything else answers 200, so Paystack doesn't keep retrying.

```ts
/**
 * Online payments with the organiser's own Paystack account.
 *
 * The flow for a paid ticket on an event page:
 *   1. registerOnPage (services/pages.ts) checks the ticket like a free one, then
 *      createOrder() saves a "pending" order inside the same locked transaction.
 *      A pending order holds a place for HOLD_MINUTES, so two people can't both
 *      pay for the last seat (assertCapacity and the page count holds as taken).
 *   2. beginPayment() asks Paystack for a checkout page; the guest pays there.
 *   3. Paystack sends the guest back to /pay/<reference>, and separately calls our
 *      webhook. Both call completeOrder(), which asks Paystack directly whether
 *      the payment succeeded (the browser's word is never trusted), checks the
 *      amount and currency, and registers the guest. It runs once per order: a
 *      second call finds the order already paid.
 *   4. A payment that can't become a place (the event filled up after the hold
 *      expired, the person was already registered, the ticket was removed) is
 *      refunded at once. If Paystack refuses the refund, the order is marked
 *      refund_failed and the organiser sees it on the event page.
 */
import { randomBytes } from "node:crypto";
import { and, count, eq, gt, sql, sum } from "drizzle-orm";
import { db } from "../db/client.ts";
import { events, orders, paymentAccounts, registrations, ticketTypes, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { AppError, errors } from "../api/errors.ts";
import { sendEmail } from "../email/index.ts";
import * as paystack from "../integrations/paystack.ts";
import { newId } from "../lib/id.ts";
import { decryptSecret, encryptSecret } from "../lib/secrets.ts";
import type { ConnectPaystackInput, EventPaymentsDto, OrderOutcome, PaymentSettingsDto } from "../schemas/payment.ts";
import type { RegisterOnPageInput } from "../schemas/page.ts";
import { feeForGuest } from "../shared/paystack-fee.ts";
import { findEventRow, type Tx } from "./events.ts";
import { assertCapacity, lockTickets, register } from "./guests.ts";
import { upsertContacts } from "./people.ts";
import { appUrl, emailTicket, moneyText } from "./ticket-email.ts";

type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
type AccountRow = typeof paymentAccounts.$inferSelect;

/** How long a place is held while the guest is on Paystack's page. */
export const HOLD_MINUTES = 30;

const webhookUrl = (workspaceId: string) => appUrl(`/api/v1/webhooks/paystack/${workspaceId}`);

// ---------------------------------------------------------------- connecting Paystack (organisers)

function toSettings(row: AccountRow | undefined): PaymentSettingsDto {
  if (!row) return { paystack: null };
  return {
    paystack: {
      mode: row.mode as "test" | "live",
      keyLast4: row.keyLast4,
      currencies: row.currencies,
      webhookUrl: webhookUrl(row.workspaceId),
      connectedAt: row.createdAt.toISOString(),
    },
  };
}

export async function paymentAccount(workspaceId: string, tx: Tx | typeof db = db): Promise<AccountRow | null> {
  const [row] = await tx.select().from(paymentAccounts).where(eq(paymentAccounts.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}

/** GET /workspaces/current/payments */
export async function getPaymentSettings(ctx: WorkspaceContext): Promise<PaymentSettingsDto> {
  return toSettings((await paymentAccount(ctx.workspace.id)) ?? undefined);
}

/** PUT /workspaces/current/payments/paystack: checks the key with Paystack, then saves it encrypted. */
export async function connectPaystack(ctx: WorkspaceContext, input: ConnectPaystackInput): Promise<PaymentSettingsDto> {
  let currencies: string[];
  try {
    currencies = await paystack.checkKey(input.secretKey);
  } catch (err) {
    if (err instanceof paystack.PaystackError && err.httpStatus === 401) {
      throw errors.businessRule("paystack_key_rejected", "Paystack didn't accept that key. Copy the secret key again from Paystack › Settings › API Keys & Webhooks.");
    }
    throw err;
  }
  const values = {
    secretKey: encryptSecret(input.secretKey),
    keyLast4: input.secretKey.slice(-4),
    mode: input.secretKey.startsWith("sk_live_") ? "live" : "test",
    currencies: currencies.length ? currencies : ["NGN"],
    connectedBy: ctx.user.id,
  };
  const [row] = await db
    .insert(paymentAccounts)
    .values({ workspaceId: ctx.workspace.id, ...values })
    .onConflictDoUpdate({ target: paymentAccounts.workspaceId, set: { ...values, createdAt: sql`now()` } })
    .returning();
  return toSettings(row);
}

/** DELETE /workspaces/current/payments/paystack. Paid tickets stop being sold online at once. */
export async function disconnectPaystack(ctx: WorkspaceContext): Promise<PaymentSettingsDto> {
  await db.delete(paymentAccounts).where(eq(paymentAccounts.workspaceId, ctx.workspace.id));
  return { paystack: null };
}

/** Can this account be paid in this currency? */
export function canSell(account: AccountRow | null, currency: string): boolean {
  return !!account && paystack.PAYSTACK_CURRENCIES.includes(currency) && account.currencies.includes(currency);
}

// ---------------------------------------------------------------- holds and checkout

/** Places held by people paying right now, per ticket type. */
export async function heldPlaces(tx: Tx | typeof db, eventId: string): Promise<Map<string, number>> {
  const rows = await tx
    .select({ ticketTypeId: orders.ticketTypeId, n: count() })
    .from(orders)
    .where(and(eq(orders.eventId, eventId), eq(orders.status, "pending"), gt(orders.expiresAt, sql`now()`)))
    .groupBy(orders.ticketTypeId);
  return new Map(rows.filter((r) => r.ticketTypeId).map((r) => [r.ticketTypeId!, r.n]));
}

/** Saves a pending order (and so holds a place). Call inside the transaction that locked the tickets. */
export async function createOrder(tx: Tx, event: EventRow, ticket: TicketRow, input: RegisterOnPageInput, now = new Date()): Promise<OrderRow> {
  const feeMinor = feeForGuest(ticket.priceMinor, event.currency, event.absorbFees);
  const [order] = await tx
    .insert(orders)
    .values({
      id: newId("ord"),
      workspaceId: event.workspaceId,
      eventId: event.id,
      ticketTypeId: ticket.id,
      email: input.email,
      name: input.name,
      phone: input.phone,
      company: input.company,
      jobTitle: input.jobTitle,
      priceMinor: ticket.priceMinor,
      feeMinor,
      amountMinor: ticket.priceMinor + feeMinor,
      currency: event.currency,
      // Paystack allows letters, digits, "-", "." and "=". 128 random bits: the return page is reached with it.
      reference: `iv-${randomBytes(16).toString("hex")}`,
      expiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
    })
    .returning();
  return order!;
}

/** Starts the checkout on Paystack. If Paystack refuses, the order fails and the place is free again. */
export async function beginPayment(order: OrderRow, account: AccountRow, event: EventRow, ticket: TicketRow): Promise<string> {
  try {
    const { authorizationUrl } = await paystack.initialize(decryptSecret(account.secretKey), {
      email: order.email,
      amount: order.amountMinor,
      currency: order.currency,
      reference: order.reference,
      callbackUrl: appUrl(`/pay/${order.reference}`),
      metadata: { event: event.title, ticket: ticket.name, name: order.name, iventis_order: order.id },
    });
    await db.update(orders).set({ authorizationUrl }).where(eq(orders.id, order.id));
    return authorizationUrl;
  } catch (err) {
    await db
      .update(orders)
      .set({ status: "failed", failureReason: err instanceof Error ? err.message.slice(0, 300) : "initialize failed" })
      .where(eq(orders.id, order.id));
    if (err instanceof AppError) {
      throw new AppError(502, "payment_provider_error", "We couldn't start the payment with Paystack. Please try again in a moment.");
    }
    throw err;
  }
}

// ---------------------------------------------------------------- finishing a payment

async function loadOrder(reference: string) {
  const [row] = await db
    .select({ order: orders, event: events, workspaceSlug: workspace.slug, account: paymentAccounts })
    .from(orders)
    .innerJoin(events, eq(events.id, orders.eventId))
    .innerJoin(workspace, eq(workspace.id, orders.workspaceId))
    .leftJoin(paymentAccounts, eq(paymentAccounts.workspaceId, orders.workspaceId))
    .where(eq(orders.reference, reference))
    .limit(1);
  return row ?? null;
}

async function codeOf(registrationId: string | null): Promise<string | null> {
  if (!registrationId) return null;
  const [r] = await db.select({ code: registrations.ticketCode }).from(registrations).where(eq(registrations.id, registrationId));
  return r?.code ?? null;
}

/** Thrown inside the registering transaction when the payment can't become a place. */
class NoPlace extends Error {}

const REFUND_REASONS: Record<string, string> = {
  sold_out: "the ticket sold out before your payment came through",
  already_registered: "you're already registered for this event",
  ticket_gone: "that ticket is no longer offered",
  amount_mismatch: "the amount paid didn't match the ticket price",
};

/** Sends the money back and records how it went. */
async function refundOrder(order: OrderRow, secretKey: string | null, reason: keyof typeof REFUND_REASONS, eventTitle: string) {
  let status: "refunded" | "refund_failed" = "refund_failed";
  if (secretKey) {
    try {
      await paystack.refund(secretKey, order.reference);
      status = "refunded";
    } catch (err) {
      console.error(`[payments] refund of ${order.reference} failed:`, err);
    }
  }
  await db.update(orders).set({ status, failureReason: reason }).where(eq(orders.id, order.id));
  const why = REFUND_REASONS[reason]!;
  await sendEmail({
    kind: "refund",
    to: order.email,
    subject: `Your payment for ${eventTitle}`,
    text:
      status === "refunded"
        ? `Hi ${order.name.split(/\s+/)[0]}, we couldn't give you a place at ${eventTitle} because ${why}.\n\nYour payment of ${moneyText(order.amountMinor, order.currency)} has been refunded. It can take a few working days to reach your account (reference ${order.reference}).`
        : `Hi ${order.name.split(/\s+/)[0]}, we couldn't give you a place at ${eventTitle} because ${why}.\n\nThe organiser will refund your payment of ${moneyText(order.amountMinor, order.currency)} (reference ${order.reference}).`,
  }).catch((err) => console.error("[payments] could not email refund notice:", err));
  return {
    status,
    message:
      status === "refunded"
        ? `We couldn't give you a place because ${why}. Your payment has been refunded; it can take a few working days to arrive.`
        : `We couldn't give you a place because ${why}. The organiser will refund your payment.`,
  };
}

/**
 * Finishes an order: asks Paystack whether it was paid and, if so, registers the
 * guest. Safe to call any number of times (the return page, the webhook, a reload).
 * null when the reference is unknown.
 */
export async function completeOrder(reference: string, now = new Date()): Promise<OrderOutcome | null> {
  const found = await loadOrder(reference);
  if (!found) return null;
  const { order, event, workspaceSlug, account } = found;
  const eventPath = `/e/${workspaceSlug}/${event.slug}`;

  if (order.status === "paid") {
    const code = await codeOf(order.registrationId);
    return code ? { status: "paid", ticketPath: `/t/${code}` } : { status: "failed", eventPath, message: "This ticket was cancelled." };
  }
  if (order.status === "refunded" || order.status === "refund_failed") {
    const why = REFUND_REASONS[order.failureReason ?? ""] ?? "it couldn't be completed";
    return {
      status: order.status,
      eventPath,
      message:
        order.status === "refunded"
          ? `We couldn't give you a place because ${why}. Your payment has been refunded.`
          : `We couldn't give you a place because ${why}. The organiser will refund your payment.`,
    };
  }
  if (!account) {
    return { status: "failed", eventPath, message: "Payments for this event are switched off. Contact the organiser." };
  }

  const secret = decryptSecret(account.secretKey);
  const paid = await paystack.verify(secret, reference);
  if (paid.status !== "success") {
    if (["failed", "reversed"].includes(paid.status)) {
      await db.update(orders).set({ status: "failed", failureReason: paid.gatewayResponse ?? paid.status }).where(eq(orders.id, order.id));
      return { status: "failed", eventPath, message: "You haven't been charged. You can try again from the event page, with the same card or another one." };
    }
    // Abandoned or still in progress: the guest can go back and finish while the place is held.
    return { status: "pending", continueUrl: order.expiresAt > now ? order.authorizationUrl : null, eventPath };
  }
  if (paid.amount !== order.amountMinor || paid.currency !== order.currency) {
    console.error(`[payments] ${reference}: paid ${paid.amount} ${paid.currency}, expected ${order.amountMinor} ${order.currency}`);
    return { ...(await refundOrder(order, secret, "amount_mismatch", event.title)), eventPath };
  }

  let code: string;
  try {
    code = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, order.id)).for("update");
      if (current!.status === "paid") {
        // Another call (the webhook or a reload) finished it a moment ago.
        const [r] = await tx.select({ code: registrations.ticketCode }).from(registrations).where(eq(registrations.id, current!.registrationId!));
        return r!.code;
      }
      if (current!.status !== "pending" && current!.status !== "failed") throw new NoPlace("ticket_gone");
      const tickets = await lockTickets(tx, event.id);
      if (!tickets.some((t) => t.id === order.ticketTypeId)) throw new NoPlace("ticket_gone");
      // Paid first: the order's own hold stops counting, then the place is checked.
      await tx
        .update(orders)
        .set({ status: "paid", paidAt: paid.paidAt ? new Date(paid.paidAt) : now, providerTransactionId: String(paid.id) })
        .where(eq(orders.id, order.id));
      const people = await upsertContacts(
        tx,
        event.workspaceId,
        [{ email: order.email, name: order.name, phone: order.phone, company: order.company, jobTitle: order.jobTitle }],
        "page",
      );
      const contactId = people.get(order.email)!.id;
      const added = await register(tx, { workspaceId: event.workspaceId, userId: null }, event, [{ contactId, ticketTypeId: order.ticketTypeId }], "page");
      if (!added.size) throw new NoPlace("already_registered");
      try {
        await assertCapacity(tx, event.id, tickets);
      } catch (err) {
        if (err instanceof AppError && err.code === "sold_out") throw new NoPlace("sold_out");
        throw err;
      }
      const [reg] = await tx
        .select({ id: registrations.id, code: registrations.ticketCode })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
      await tx.update(orders).set({ registrationId: reg!.id }).where(eq(orders.id, order.id));
      return reg!.code;
    });
  } catch (err) {
    if (!(err instanceof NoPlace)) throw err;
    // The transaction rolled back (the order is still pending): refund instead.
    return { ...(await refundOrder(order, secret, err.message as keyof typeof REFUND_REASONS, event.title)), eventPath };
  }

  await emailTicket(order.email, order.name, event, code, {
    paid: { amountMinor: order.amountMinor, currency: order.currency, reference },
  }).catch((err) => console.error("[payments] could not email ticket:", err));
  return { status: "paid", ticketPath: `/t/${code}` };
}

/**
 * POST /webhooks/paystack/{workspaceId}: Paystack telling us about a payment.
 * Signed with the workspace's secret key; anything unsigned is refused (401).
 * We only act on charge.success, and even then we ask Paystack again (completeOrder).
 */
export async function paystackWebhook(workspaceId: string, rawBody: string, signature: string | null): Promise<void> {
  const account = await paymentAccount(workspaceId);
  if (!account || !paystack.signatureMatches(decryptSecret(account.secretKey), rawBody, signature)) {
    throw new AppError(401, "invalid_signature", "Signature doesn't match.");
  }
  let body: { event?: string; data?: { reference?: string } };
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new AppError(400, "invalid_json", "The request body is not valid JSON.");
  }
  const reference = body.data?.reference;
  if (body.event !== "charge.success" || !reference) return;
  const [order] = await db.select({ workspaceId: orders.workspaceId }).from(orders).where(eq(orders.reference, reference)).limit(1);
  if (!order || order.workspaceId !== workspaceId) return; // not one of ours (the account may sell elsewhere too)
  await completeOrder(reference);
}

// ---------------------------------------------------------------- what organisers see

/** GET /events/{id}/payments: online payments for one event. */
export async function eventPayments(ctx: WorkspaceContext, eventRef: string): Promise<EventPaymentsDto> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db
    .select({ status: orders.status, n: count(), total: sum(orders.amountMinor).mapWith(Number) })
    .from(orders)
    .where(and(eq(orders.workspaceId, ctx.workspace.id), eq(orders.eventId, event.id)))
    .groupBy(orders.status);
  const of = (s: string) => rows.find((r) => r.status === s);
  return {
    currency: event.currency,
    paid: of("paid")?.n ?? 0,
    collectedMinor: of("paid")?.total ?? 0,
    refunded: of("refunded")?.n ?? 0,
    refundFailed: of("refund_failed")?.n ?? 0,
  };
}
```

## Step 9: Holds count as taken places

In `backend/src/services/guests.ts`:

1. Import `heldPlaces`:
   ```ts
   import { heldPlaces } from "./payments.ts";
   ```
   (`payments.ts` imports `register`, `lockTickets` and `assertCapacity` from `guests.ts`. That circle is fine because both only use each other inside functions, never while the files load.)
2. In `assertCapacity`, count holds next to registrations, and mention them in the message. The function now reads:

```ts
/**
 * Refuses (422, rolling everything back) when a ticket type now has more guests
 * than its quantity. Places held by people paying right now (pending orders,
 * services/payments.ts) count as taken, so they can't be given away under them.
 */
export async function assertCapacity(tx: Tx, eventId: string, tickets: TicketRow[]) {
  const limited = tickets.filter((t) => t.capacity !== null);
  if (limited.length === 0) return;
  const [rows, holds] = await Promise.all([
    tx
      .select({ ticketTypeId: registrations.ticketTypeId, n: count() })
      .from(registrations)
      .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")))
      .groupBy(registrations.ticketTypeId),
    heldPlaces(tx, eventId),
  ]);
  for (const t of limited) {
    const held = holds.get(t.id) ?? 0;
    const n = (rows.find((r) => r.ticketTypeId === t.id)?.n ?? 0) + held;
    if (n > t.capacity!) {
      const holding = held ? ` (${held} held for people paying now)` : "";
      throw errors.businessRule(
        "sold_out",
        n - t.capacity! === 1
          ? `"${t.name}" is sold out (${t.capacity} of ${t.capacity} taken${holding}).`
          : `Not enough places on "${t.name}": it has ${t.capacity}, and this would make ${n}${holding}.`,
        { ticketTypeId: t.id, capacity: t.capacity, wouldBe: n, held },
      );
    }
  }
}
```

This one change protects every way a guest is added (by hand, import, walk-in, the page) from taking a place someone is paying for.

> **Watch out:** `completeOrder` registers the paying guest while their own order is already `paid`, so it no longer counts as a hold. That is why the order is marked paid *before* `register` runs (see Step 8, inside `completeOrder`).

## Step 10: The event page sells paid tickets

`backend/src/services/pages.ts` changes:
- `publicPage` loads the payment account and sets `payments: canSell(account, event.currency)`; each ticket gets `feeMinor` from `feeForGuest`, and "sold" counts holds too.
- `registerOnPage` ends in one of three outcomes: `registered` (free ticket), `existing` (already on the list: ticket emailed, **no charge**), or `pay` (an order was created in the transaction). For `pay`, `beginPayment` runs after the transaction and the answer is `{ status: "payment_required", paymentUrl, message: "Your place is held for 30 minutes while you pay." }`.
- A paid ticket when `canSell` is false still answers 422 `payment_not_available`.

The full file:

```ts
/**
 * Event pages: the public page of a published event, and registering on it.
 *
 * Address: /e/<workspace slug>/<event slug>. Both slugs are fixed once the
 * event is published (services/events.ts), so shared links keep working.
 *
 * Rules for guests registering themselves (organisers are not held to the
 * sale-date rules, D-47):
 *   - only published events take registrations, and only until the event ends;
 *   - only visible tickets (hidden ones are for the team to give);
 *   - only tickets on sale now: inside their sale dates and not sold out;
 *   - only free tickets until online payments are connected (D-52);
 *   - the questions the organiser turned on (phone, company) must be answered;
 *   - a person already registered gets their ticket by email, never on screen,
 *     so nobody can fetch someone else's ticket by typing their email (D-53).
 *
 * Everything here works without a login. Nothing private leaves the server:
 * no guest names, no online link (that goes to registered guests only), no
 * hidden tickets.
 */
import { and, asc, count, desc, eq, inArray, sql, sum } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, pageSettings, pageViews, registrations, ticketTypes, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { consume } from "../api/rate-limit.ts";
import { refToUrl } from "../schemas/file.ts";
import {
  DEFAULT_PAGE_SETTINGS,
  type OrganiserPageDto,
  type PageListItemDto,
  type PageSettingsDto,
  type PublicPageDto,
  type RegisterOnPageInput,
  type RegisterOnPageResult,
  type UpdatePageSettingsInput,
} from "../schemas/page.ts";
import { saleState } from "../shared/tickets.ts";
import { childrenOf, phaseOf } from "./events.ts";
import { assertCapacity, lockTickets, register } from "./guests.ts";
import { upsertContacts } from "./people.ts";
import { beginPayment, canSell, createOrder, heldPlaces, HOLD_MINUTES, paymentAccount } from "./payments.ts";
import { dateFmt, emailTicket } from "./ticket-email.ts";
import { feeForGuest } from "../shared/paystack-fee.ts";

type EventRow = typeof events.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;

/** The page's address on this site. */
export const eventPagePath = (workspaceSlug: string, eventSlug: string) => `/e/${workspaceSlug}/${eventSlug}`;

// ---------------------------------------------------------------- style

function toSettings(row: typeof pageSettings.$inferSelect | undefined): PageSettingsDto {
  if (!row) return { ...DEFAULT_PAGE_SETTINGS };
  return {
    theme: row.theme as PageSettingsDto["theme"],
    accent: row.accent as PageSettingsDto["accent"],
    showCountdown: row.showCountdown,
    showGoing: row.showGoing,
    showTicketsLeft: row.showTicketsLeft,
  };
}

async function settingsOf(workspaceId: string): Promise<PageSettingsDto> {
  const [row] = await db.select().from(pageSettings).where(eq(pageSettings.workspaceId, workspaceId)).limit(1);
  return toSettings(row);
}

/** GET /workspaces/current/page-settings */
export async function getPageSettings(ctx: WorkspaceContext): Promise<PageSettingsDto> {
  return settingsOf(ctx.workspace.id);
}

/** PATCH /workspaces/current/page-settings: changes only the fields sent. */
export async function updatePageSettings(ctx: WorkspaceContext, input: UpdatePageSettingsInput): Promise<PageSettingsDto> {
  const [row] = await db
    .insert(pageSettings)
    .values({ workspaceId: ctx.workspace.id, ...DEFAULT_PAGE_SETTINGS, ...input })
    .onConflictDoUpdate({ target: pageSettings.workspaceId, set: { ...input, updatedAt: sql`now()` } })
    .returning();
  return toSettings(row);
}

/**
 * GET /pages: every event's page with its visits and sign-ups. Live events
 * first (soonest first), then drafts, then past ones; archived events are left out.
 */
export async function listPages(ctx: WorkspaceContext): Promise<PageListItemDto[]> {
  const [ws] = await db.select({ slug: workspace.slug }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), inArray(events.status, ["draft", "published"])));
  const ids = rows.map((r) => r.id);
  const [visits, signups] = ids.length
    ? await Promise.all([
        db
          .select({ eventId: pageViews.eventId, n: sum(pageViews.views).mapWith(Number) })
          .from(pageViews)
          .where(inArray(pageViews.eventId, ids))
          .groupBy(pageViews.eventId),
        db
          .select({ eventId: registrations.eventId, n: count() })
          .from(registrations)
          .where(
            and(
              inArray(registrations.eventId, ids),
              eq(registrations.source, "page"),
              eq(registrations.status, "registered"),
            ),
          )
          .groupBy(registrations.eventId),
      ])
    : [[], []];
  const visitsOf = new Map(visits.map((v) => [v.eventId, v.n]));
  const signupsOf = new Map(signups.map((v) => [v.eventId, v.n]));
  const order = { live: 0, draft: 1, past: 2, archived: 3 } as const;
  const time = (r: EventRow) => r.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return rows
    .map((r) => ({ row: r, phase: phaseOf(r) }))
    .sort((a, b) =>
      order[a.phase] - order[b.phase] ||
      (a.phase === "past" ? time(b.row) - time(a.row) : time(a.row) - time(b.row)),
    )
    .map(({ row, phase }) => ({
      eventId: row.id,
      title: row.title,
      status: row.status as PageListItemDto["status"],
      phase,
      cover: row.cover,
      path: eventPagePath(ws!.slug, row.slug),
      visits: visitsOf.get(row.id) ?? 0,
      pageSignups: signupsOf.get(row.id) ?? 0,
    }));
}

// ---------------------------------------------------------------- the public page

/** A published (or archived) event by its two slugs. Drafts don't exist for the public. */
async function findPageEvent(workspaceSlug: string, eventSlug: string): Promise<{ event: EventRow; ws: WorkspaceRow }> {
  const [row] = await db
    .select({ event: events, ws: workspace })
    .from(events)
    .innerJoin(workspace, eq(workspace.id, events.workspaceId))
    .where(
      and(
        eq(workspace.slug, workspaceSlug),
        eq(events.slug, eventSlug),
        inArray(events.status, ["published", "archived"]),
      ),
    )
    .limit(1);
  if (!row) throw errors.notFound("page_not_found", "This event page doesn't exist, or isn't published yet.");
  return row;
}

/** Why registration is closed, or null while it is open. */
function closedReason(event: EventRow, now: Date): PublicPageDto["registration"]["closedReason"] {
  if (event.status === "archived") return "archived";
  const end = event.endsAt ?? event.startsAt;
  return end && now >= end ? "event_over" : null;
}

/** GET /pages/{workspace}/{event}: everything the public page shows. */
export async function publicPage(workspaceSlug: string, eventSlug: string, now = new Date()): Promise<PublicPageDto> {
  const { event, ws } = await findPageEvent(workspaceSlug, eventSlug);
  const [style, children, holds, account] = await Promise.all([
    settingsOf(ws.id),
    childrenOf([event.id], db, true),
    heldPlaces(db, event.id),
    paymentAccount(ws.id),
  ]);
  const tickets = children.tickets.get(event.id) ?? [];
  const guests = children.guests.get(event.id);
  // Places held by people paying right now count as taken for everyone else.
  const sold = (id: string) => (guests?.byTicket.get(id) ?? 0) + (holds.get(id) ?? 0);
  const showLeft = style.showTicketsLeft && event.showTicketsLeft;
  const reason = closedReason(event, now);
  return {
    workspace: { name: ws.name, slug: ws.slug, logoUrl: ws.logo },
    style,
    event: {
      title: event.title,
      slug: event.slug,
      category: event.category,
      format: event.format as PublicPageDto["event"]["format"],
      summary: event.summary,
      description: event.description,
      tags: event.tags,
      startsAt: event.startsAt?.toISOString() ?? null,
      endsAt: event.endsAt?.toISOString() ?? null,
      timezone: event.timezone,
      venueName: event.venueName,
      address: event.address,
      city: event.city,
      cover: event.cover,
      currency: event.currency,
      registrationForm: event.registrationForm,
    },
    payments: canSell(account, event.currency),
    going: style.showGoing ? (guests?.total ?? 0) : null,
    tickets: tickets
      .filter((t) => !t.hidden)
      .map((t) => ({
        id: t.id,
        name: t.name,
        priceMinor: t.priceMinor,
        saleState: saleState({ ...t, sold: sold(t.id) }, event.endsAt ?? event.startsAt, now),
        salesStart: t.salesStart?.toISOString() ?? null,
        salesEnd: t.salesEnd?.toISOString() ?? null,
        left: showLeft && t.capacity !== null ? Math.max(0, t.capacity - sold(t.id)) : null,
        feeMinor: feeForGuest(t.priceMinor, event.currency, event.absorbFees),
      })),
    agenda: (children.agenda.get(event.id) ?? []).map((a) => ({ time: a.time, title: a.title })),
    speakers: (children.speakers.get(event.id) ?? []).map((s) => ({
      name: s.name,
      role: s.role,
      bio: s.bio,
      photoUrl: refToUrl(s.photo),
    })),
    registration: { open: reason === null, closedReason: reason },
  };
}

/**
 * POST /pages/{workspace}/{event}/views: counts one visit. The page calls it
 * once per browser tab session, from the browser, so link previews and most
 * bots (which don't run scripts) aren't counted.
 */
export async function recordView(workspaceSlug: string, eventSlug: string): Promise<void> {
  const { event } = await findPageEvent(workspaceSlug, eventSlug);
  await db
    .insert(pageViews)
    .values({ workspaceId: event.workspaceId, eventId: event.id, day: sql`(now() at time zone 'utc')::date`, views: 1 })
    .onConflictDoUpdate({ target: [pageViews.eventId, pageViews.day], set: { views: sql`${pageViews.views} + 1` } });
}

/**
 * GET /pages/{workspace}: the organiser's own page, with their published events.
 * Only their events: Iventis has no browsing across organisers (D-12).
 */
export async function organiserPage(workspaceSlug: string, now = new Date()): Promise<OrganiserPageDto> {
  const [ws] = await db.select().from(workspace).where(eq(workspace.slug, workspaceSlug)).limit(1);
  if (!ws) throw errors.notFound("page_not_found", "This organiser page doesn't exist.");
  const end = sql`coalesce(${events.endsAt}, ${events.startsAt})`;
  const published = and(eq(events.workspaceId, ws.id), eq(events.status, "published"));
  const [style, upcoming, past] = await Promise.all([
    settingsOf(ws.id),
    db.select().from(events).where(and(published, sql`(${end} is null or ${end} > ${now})`)).orderBy(asc(events.startsAt)).limit(50),
    db.select().from(events).where(and(published, sql`${end} <= ${now}`)).orderBy(desc(events.startsAt)).limit(6),
  ]);
  const card = (e: EventRow) => ({
    title: e.title,
    slug: e.slug,
    summary: e.summary,
    format: e.format as OrganiserPageDto["upcoming"][number]["format"],
    startsAt: e.startsAt?.toISOString() ?? null,
    timezone: e.timezone,
    venueName: e.venueName,
    city: e.city,
    cover: e.cover,
  });
  return {
    workspace: { name: ws.name, slug: ws.slug, logoUrl: ws.logo },
    style,
    upcoming: upcoming.map(card),
    past: past.map(card),
  };
}

// ---------------------------------------------------------------- registering

function notOnSale(name: string, state: ReturnType<typeof saleState>, salesStart: Date | null, timeZone: string) {
  if (state === "scheduled" && salesStart) {
    return errors.businessRule("ticket_not_on_sale", `"${name}" goes on sale ${dateFmt(salesStart, timeZone)}.`, { saleState: state });
  }
  if (state === "sold_out") return errors.businessRule("sold_out", `"${name}" is sold out.`, { saleState: state });
  return errors.businessRule("ticket_not_on_sale", `Sales for "${name}" have ended.`, { saleState: state });
}

/**
 * POST /pages/{workspace}/{event}/registrations: a guest registers themselves.
 * Free tickets register at once; paid tickets hold a place and send the guest
 * to Paystack (services/payments.ts finishes the registration once paid).
 */
export async function registerOnPage(
  workspaceSlug: string,
  eventSlug: string,
  input: RegisterOnPageInput,
  now = new Date(),
): Promise<RegisterOnPageResult> {
  const checkEmail: RegisterOnPageResult = {
    status: "already_registered",
    ticketPath: null,
    paymentUrl: null,
    message: `You're already registered. We've emailed your ticket to ${input.email}.`,
  };
  // Honeypot filled in: a bot. Answer like a normal repeat so it learns nothing.
  if (input.website) return checkEmail;

  const { event } = await findPageEvent(workspaceSlug, eventSlug);
  if (closedReason(event, now)) {
    throw errors.businessRule("registration_closed", "Registration for this event has closed.");
  }
  const missing = [
    event.registrationForm.phone && !input.phone ? { path: "phone", message: "Enter your phone number." } : null,
    event.registrationForm.company && !input.company ? { path: "company", message: "Enter your company." } : null,
  ].filter((m) => m !== null);
  if (missing.length) throw errors.invalidInput("Some fields are not valid.", { in: "body", issues: missing });

  const account = await paymentAccount(event.workspaceId);

  type Outcome =
    | { kind: "registered"; code: string }
    | { kind: "existing"; code: string }
    | { kind: "pay"; order: Awaited<ReturnType<typeof createOrder>>; ticket: (typeof ticketTypes.$inferSelect) };

  const outcome = await db.transaction(async (tx): Promise<Outcome> => {
    const tickets = await lockTickets(tx, event.id);
    const ticket = tickets.find((t) => t.id === input.ticketTypeId && !t.hidden);
    if (!ticket) throw errors.businessRule("ticket_not_found", "That ticket isn't available. Refresh the page and pick again.");
    if (ticket.priceMinor > 0 && !canSell(account, event.currency)) {
      throw errors.businessRule(
        "payment_not_available",
        `"${ticket.name}" can't be bought online yet. Contact the organiser to get a place.`,
      );
    }
    const [[taken], holds] = await Promise.all([
      tx
        .select({ n: count() })
        .from(registrations)
        .where(and(eq(registrations.ticketTypeId, ticket.id), eq(registrations.status, "registered"))),
      heldPlaces(tx, event.id),
    ]);
    const sold = (taken?.n ?? 0) + (holds.get(ticket.id) ?? 0);
    const state = saleState({ ...ticket, sold }, event.endsAt ?? event.startsAt, now);
    if (state !== "on_sale") throw notOnSale(ticket.name, state, ticket.salesStart, event.timezone);

    if (ticket.priceMinor > 0) {
      // Never charge someone who already has a place: email their ticket instead.
      const [existing] = await tx
        .select({ code: registrations.ticketCode })
        .from(registrations)
        .innerJoin(contacts, eq(contacts.id, registrations.contactId))
        .where(
          and(
            eq(registrations.eventId, event.id),
            eq(registrations.status, "registered"),
            eq(contacts.workspaceId, event.workspaceId),
            eq(contacts.email, input.email),
          ),
        )
        .limit(1);
      if (existing) return { kind: "existing", code: existing.code };
      return { kind: "pay", order: await createOrder(tx, event, ticket, input, now), ticket };
    }

    const people = await upsertContacts(
      tx,
      event.workspaceId,
      [{ email: input.email, name: input.name, phone: input.phone, company: input.company, jobTitle: input.jobTitle }],
      "page",
    );
    const contactId = people.get(input.email)!.id;
    const added = await register(tx, { workspaceId: event.workspaceId, userId: null }, event, [
      { contactId, ticketTypeId: ticket.id },
    ], "page");
    if (added.size) await assertCapacity(tx, event.id, tickets);
    const [reg] = await tx
      .select({ code: registrations.ticketCode })
      .from(registrations)
      .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
    return added.size ? { kind: "registered", code: reg!.code } : { kind: "existing", code: reg!.code };
  });

  if (outcome.kind === "pay") {
    const paymentUrl = await beginPayment(outcome.order, account!, event, outcome.ticket);
    return {
      status: "payment_required",
      ticketPath: null,
      paymentUrl,
      message: `Your place is held for ${HOLD_MINUTES} minutes while you pay.`,
    };
  }
  if (outcome.kind === "existing") {
    // Re-sending is limited per address, so the form can't be used to flood someone's inbox.
    const resend = await consume(`page:resend:${event.id}:${input.email}`, { max: 3, window: 3600 });
    if (resend.allowed) {
      await emailTicket(input.email, input.name, event, outcome.code, { again: true }).catch((err) =>
        console.error("[pages] could not email ticket again:", err),
      );
    }
    return checkEmail;
  }
  // The registration is saved; a failed email must not undo it (the ticket is on screen).
  await emailTicket(input.email, input.name, event, outcome.code).catch((err) =>
    console.error("[pages] could not email ticket:", err),
  );
  return {
    status: "registered",
    ticketPath: `/t/${outcome.code}`,
    paymentUrl: null,
    message: `You're in! We've also emailed your ticket to ${input.email}.`,
  };
}
```

## Step 11: Endpoints and routes

### 11a. Endpoints (new file)

`backend/src/api/endpoints/payments.ts`. Connecting is limited to 10 tries per 10 minutes (it calls Paystack). The webhook is public, with no login, because Paystack calls it; its own signature check is the protection.

```ts
import { connectPaystackSchema, eventPaymentsSchema, paymentSettingsSchema, webhookParamsSchema } from "../../schemas/payment.ts";
import { eventParamsSchema } from "../../schemas/event.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Payments";

export const getPaymentSettings = defineEndpoint({
  id: "payments.getSettings",
  method: "GET",
  path: "/workspaces/current/payments",
  summary: "Which payment account is connected",
  description: "Never returns the key itself: only its last 4 characters and whether it is a test or live key.",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: paymentSettingsSchema,
});

export const connectPaystack = defineEndpoint({
  id: "payments.connectPaystack",
  method: "PUT",
  path: "/workspaces/current/payments/paystack",
  summary: "Connect your Paystack account",
  description:
    "Send your secret key (Paystack › Settings › API Keys & Webhooks). It is checked with Paystack, then stored encrypted. " +
    "Money from ticket sales goes straight to your Paystack account. 422 paystack_key_rejected when Paystack refuses the key.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: connectPaystackSchema,
  response: paymentSettingsSchema,
  rateLimit: { max: 10, window: 600 },
});

export const disconnectPaystack = defineEndpoint({
  id: "payments.disconnectPaystack",
  method: "DELETE",
  path: "/workspaces/current/payments/paystack",
  summary: "Disconnect Paystack",
  description: "Deletes the stored key. Paid tickets stop being sold on event pages at once.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: paymentSettingsSchema,
  successStatus: 200,
});

export const eventPayments = defineEndpoint({
  id: "payments.forEvent",
  method: "GET",
  path: "/events/{id}/payments",
  summary: "Online payments for one event",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  params: eventParamsSchema,
  response: eventPaymentsSchema,
});

export const paystackWebhook = defineEndpoint({
  id: "payments.paystackWebhook",
  method: "POST",
  path: "/webhooks/paystack/{workspaceId}",
  summary: "Paystack's payment notifications",
  description:
    "Called by Paystack, signed with the workspace's secret key (x-paystack-signature, HMAC-SHA512 of the body). " +
    "401 when the signature doesn't match. Only charge.success is acted on, and the payment is checked with Paystack again.",
  tag,
  access: "public",
  params: webhookParamsSchema,
  response: null,
  successStatus: 200,
  rateLimit: { max: 600, window: 60 },
});
```

Register them in `backend/src/api/endpoints/index.ts`: add `import * as payments from "./payments.ts";` with the other imports, and these lines inside the `endpoints` object:

```ts
  getPaymentSettings: payments.getPaymentSettings,
  connectPaystack: payments.connectPaystack,
  disconnectPaystack: payments.disconnectPaystack,
  eventPayments: payments.eventPayments,
  paystackWebhook: payments.paystackWebhook,
```

### 11b. Route files (frontend, new)

`frontend/src/app/api/v1/workspaces/current/payments/route.ts`:

```ts
/** GET /api/v1/workspaces/current/payments */
import { endpoints, handle } from "@iventis/backend/api";
import { getPaymentSettings } from "@iventis/backend/services/payments";

export const GET = handle(endpoints.getPaymentSettings, ({ ctx }) => getPaymentSettings(ctx));
```

`frontend/src/app/api/v1/workspaces/current/payments/paystack/route.ts`:

```ts
/** PUT and DELETE /api/v1/workspaces/current/payments/paystack */
import { endpoints, handle } from "@iventis/backend/api";
import { connectPaystack, disconnectPaystack } from "@iventis/backend/services/payments";

export const PUT = handle(endpoints.connectPaystack, ({ ctx, body }) => connectPaystack(ctx, body));

export const DELETE = handle(endpoints.disconnectPaystack, ({ ctx }) => disconnectPaystack(ctx));
```

`frontend/src/app/api/v1/events/[id]/payments/route.ts`:

```ts
/** GET /api/v1/events/{id}/payments */
import { endpoints, handle } from "@iventis/backend/api";
import { eventPayments } from "@iventis/backend/services/payments";

export const GET = handle(endpoints.eventPayments, ({ ctx, params }) => eventPayments(ctx, params.id));
```

`frontend/src/app/api/v1/webhooks/paystack/[workspaceId]/route.ts`. It reads the body as **text**: the signature is made over the exact bytes Paystack sent, and parsing the JSON first and turning it back into text could change them.

```ts
/** POST /api/v1/webhooks/paystack/{workspaceId}: the raw body is read here, because the signature covers its exact bytes. */
import { endpoints, handle } from "@iventis/backend/api";
import { paystackWebhook } from "@iventis/backend/services/payments";

export const POST = handle(endpoints.paystackWebhook, async ({ params, request }) =>
  paystackWebhook(params.workspaceId, await request.text(), request.headers.get("x-paystack-signature")),
);
```

## Step 12: Tests

### 12a. A stand-in Paystack (new file)

`backend/tests/fake-paystack.ts` answers the four calls Iventis makes, the way Paystack does, on `127.0.0.1:4599`. A test decides what happens: `pay(reference)`, `fail(reference)`, `options.refuseRefunds`, `options.failInitialize`.

```ts
/**
 * A stand-in for Paystack's API, for tests only. It answers the four calls
 * Iventis makes (balance, initialize, verify, refund) like Paystack does, and
 * lets a test decide what happens: pay(), fail(), refuse refunds.
 * The tests point PAYSTACK_API_URL at it (vitest.config.ts).
 */
import { createServer, type IncomingMessage, type Server } from "node:http";

export const GOOD_KEY = `sk_test_${"a1b2c3d4".repeat(5)}`;

type Txn = { amount: number; currency: string; email: string; status: string; paidAmount?: number };

export function fakePaystack(port = 4599) {
  const txns = new Map<string, Txn>();
  const refunds: string[] = [];
  const options = { refuseRefunds: false, failInitialize: false, currencies: ["NGN"] };
  let server: Server;

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    });

  const handler = async (req: IncomingMessage, send: (status: number, body: unknown) => void) => {
    if (req.headers.authorization !== `Bearer ${GOOD_KEY}`) return send(401, { status: false, message: "Invalid key" });
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/balance") {
      return send(200, { status: true, message: "ok", data: options.currencies.map((currency) => ({ currency, balance: 0 })) });
    }
    if (req.method === "POST" && url.pathname === "/transaction/initialize") {
      const body = await read(req);
      if (options.failInitialize) return send(400, { status: false, message: "Currency not supported by merchant" });
      const reference = String(body.reference);
      txns.set(reference, { amount: Number(body.amount), currency: String(body.currency), email: String(body.email), status: "abandoned" });
      return send(200, { status: true, message: "ok", data: { authorization_url: `https://checkout.paystack.test/${reference}`, reference } });
    }
    const verify = url.pathname.match(/^\/transaction\/verify\/(.+)$/);
    if (req.method === "GET" && verify) {
      const t = txns.get(decodeURIComponent(verify[1]!));
      if (!t) return send(404, { status: false, message: "Transaction reference not found" });
      return send(200, {
        status: true,
        message: "ok",
        data: {
          status: t.status,
          amount: t.paidAmount ?? t.amount,
          currency: t.currency,
          id: 4242,
          paid_at: t.status === "success" ? new Date().toISOString() : null,
          gateway_response: t.status === "success" ? "Approved" : t.status === "failed" ? "Declined" : null,
        },
      });
    }
    if (req.method === "POST" && url.pathname === "/refund") {
      const body = await read(req);
      if (options.refuseRefunds) return send(400, { status: false, message: "Refund not allowed" });
      refunds.push(String(body.transaction));
      return send(200, { status: true, message: "Refund queued", data: {} });
    }
    send(404, { status: false, message: "Not found" });
  };

  return {
    txns,
    refunds,
    options,
    /** The guest pays (optionally a different amount, to test the amount check). */
    pay(reference: string, paidAmount?: number) {
      const t = txns.get(reference)!;
      t.status = "success";
      if (paidAmount !== undefined) t.paidAmount = paidAmount;
    },
    fail(reference: string) {
      txns.get(reference)!.status = "failed";
    },
    start: () =>
      new Promise<void>((resolve) => {
        server = createServer((req, res) =>
          handler(req, (status, body) => {
            res.writeHead(status, { "content-type": "application/json" });
            res.end(JSON.stringify(body));
          }),
        );
        server.listen(port, "127.0.0.1", resolve);
      }),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
```

### 12b. The payment tests (new file)

`backend/tests/payments.test.ts`. Each registration sends its own `x-real-ip`, because the page allows 10 sign-ups per IP per 10 minutes.

```ts
/**
 * Paid tickets end to end, against a stand-in Paystack (fake-paystack.ts):
 * connecting an account, the fee, holding a place, paying, the webhook, and
 * every way a payment can fail to become a place (and get refunded).
 */
import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailOutbox, orders, paymentAccounts, registrations } from "../src/db/schema/index.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import * as pages from "../src/services/pages.ts";
import * as payments from "../src/services/payments.ts";
import { feeForGuest, paystackFee } from "../src/shared/paystack-fee.ts";
import { fakePaystack, GOOD_KEY } from "./fake-paystack.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  register: handle(endpoints.registerOnPage, ({ params, body }) => pages.registerOnPage(params.workspace, params.event, body)),
  settings: handle(endpoints.getPaymentSettings, ({ ctx }) => payments.getPaymentSettings(ctx)),
  connect: handle(endpoints.connectPaystack, ({ ctx, body }) => payments.connectPaystack(ctx, body)),
  disconnect: handle(endpoints.disconnectPaystack, ({ ctx }) => payments.disconnectPaystack(ctx)),
  eventPayments: handle(endpoints.eventPayments, ({ ctx, params }) => payments.eventPayments(ctx, params.id)),
  webhook: handle(endpoints.paystackWebhook, async ({ params, request: r }) =>
    payments.paystackWebhook(params.workspaceId, await r.text(), r.headers.get("x-paystack-signature")),
  ),
};

const call = (route: Route, params: Record<string, string> = {}, init: Parameters<typeof request>[1] = {}) =>
  route(request("/x", init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

const paystack = fakePaystack();
let organiser: string;
let doorStaff: string;
let workspaceId: string;
let eventId: string;
let ticket: Record<string, string>;
const where = { workspace: "pay-house", event: "paid-night" };
let ip = 0;

const register = (n: string, ticketName = "Standard", extra: object = {}) =>
  call(routes.register, where, {
    method: "POST",
    headers: { "x-real-ip": `10.1.0.${++ip}` },
    body: { ticketTypeId: ticket[ticketName], name: `Buyer ${n}`, email: `buyer-${n}@example.test`, ...extra },
  }).then(json);
const orderOf = async (email: string) => (await db.select().from(orders).where(eq(orders.email, email)))[0]!;

beforeAll(async () => {
  await paystack.start();
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  workspaceId = await createWorkspace(o.cookie, "Pay House", "pay-house");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const created = await json(
    await routes.createEvent(
      request("/events", {
        method: "POST",
        cookie: organiser,
        body: {
          title: "Paid Night",
          category: "party",
          format: "in_person",
          summary: "Music.",
          description: "All night.",
          startsLocal: "2030-06-01T20:00",
          endsLocal: "2030-06-02T02:00",
          timezone: "Africa/Lagos",
          venueName: "The Club",
          city: "Lagos",
          currency: "NGN",
          absorbFees: false,
          registrationForm: { phone: false, company: false },
          tickets: [
            { name: "Standard", priceMinor: 2_500_000, capacity: 2 },
            { name: "VIP", priceMinor: 6_000_000, capacity: 10 },
          ],
        },
      }),
    ),
  );
  eventId = created.body.id;
  ticket = Object.fromEntries((created.body.tickets as { id: string; name: string }[]).map((t) => [t.name, t.id]));
  expect((await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
});

afterAll(() => paystack.stop());

describe("Paystack's fee", () => {
  it("matches Paystack's NGN pricing (1.5% + ₦100, ₦100 waived under ₦2,500, capped at ₦2,000)", () => {
    expect(paystackFee(100_000)).toBe(1_500); // ₦1,000 → ₦15
    expect(paystackFee(2_500_000)).toBe(47_500); // ₦25,000 → ₦475
    expect(paystackFee(50_000_000)).toBe(200_000); // capped at ₦2,000
  });

  it("adds just enough for the organiser to receive the full price", () => {
    for (const price of [50_000, 100_000, 240_000, 250_000, 2_500_000, 12_000_000, 20_000_000]) {
      const fee = feeForGuest(price, "NGN", false);
      expect(price + fee - paystackFee(price + fee)).toBeGreaterThanOrEqual(price);
      expect(price + fee - 1 - paystackFee(price + fee - 1)).toBeLessThan(price);
    }
    expect(feeForGuest(2_500_000, "NGN", true)).toBe(0); // absorbed
    expect(feeForGuest(2_500_000, "USD", false)).toBe(0); // only NGN pricing is known
    expect(feeForGuest(0, "NGN", false)).toBe(0);
  });
});

describe("connecting Paystack", () => {
  it("refuses keys that aren't secret keys, or that Paystack rejects", async () => {
    const wrong = await call(routes.connect, {}, { method: "PUT", cookie: organiser, body: { secretKey: "pk_test_123" } });
    expect(wrong.status).toBe(400);
    const rejected = await json(
      await call(routes.connect, {}, { method: "PUT", cookie: organiser, body: { secretKey: `sk_test_${"z".repeat(40)}` } }),
    );
    expect(rejected.status).toBe(422);
    expect(rejected.body.error.code).toBe("paystack_key_rejected");
  });

  it("lets only organisers connect", async () => {
    const res = await call(routes.connect, {}, { method: "PUT", cookie: doorStaff, body: { secretKey: GOOD_KEY } });
    expect(res.status).toBe(403);
  });

  it("checks the key, stores it encrypted and never shows it again", async () => {
    const { status, body } = await json(await call(routes.connect, {}, { method: "PUT", cookie: organiser, body: { secretKey: GOOD_KEY } }));
    expect(status).toBe(200);
    expect(body.paystack).toMatchObject({ mode: "test", keyLast4: GOOD_KEY.slice(-4), currencies: ["NGN"] });
    expect(body.paystack.webhookUrl).toBe(`http://localhost:3000/api/v1/webhooks/paystack/${workspaceId}`);
    const [row] = await db.select().from(paymentAccounts).where(eq(paymentAccounts.workspaceId, workspaceId));
    expect(row!.secretKey).not.toContain(GOOD_KEY.slice(8));
    expect(row!.secretKey.startsWith("v1.")).toBe(true);
    const seen = await json(await call(routes.settings, {}, { cookie: doorStaff }));
    expect(JSON.stringify(seen.body)).not.toContain(GOOD_KEY);
  });

  it("opens paid tickets on the page, with the fee shown", async () => {
    const page = await pages.publicPage("pay-house", "paid-night");
    expect(page.payments).toBe(true);
    expect(page.tickets[0]).toMatchObject({ name: "Standard", priceMinor: 2_500_000, feeMinor: feeForGuest(2_500_000, "NGN", false) });
  });
});

describe("paying for a ticket", () => {
  let reference: string;

  it("holds a place and sends the guest to Paystack", async () => {
    const { status, body } = await register("1");
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "payment_required", ticketPath: null });
    const order = await orderOf("buyer-1@example.test");
    reference = order.reference;
    expect(body.paymentUrl).toBe(`https://checkout.paystack.test/${reference}`);
    expect(order).toMatchObject({ status: "pending", priceMinor: 2_500_000, amountMinor: 2_500_000 + order.feeMinor, currency: "NGN" });
    expect(paystack.txns.get(reference)!.amount).toBe(order.amountMinor);
    // The place is held: one of two left. Nobody is a guest or contact yet.
    expect((await pages.publicPage("pay-house", "paid-night")).tickets[0]!.left).toBe(1);
    expect(await db.select().from(contacts).where(eq(contacts.email, "buyer-1@example.test"))).toHaveLength(0);
  });

  it("waits while the payment isn't finished", async () => {
    const outcome = await payments.completeOrder(reference);
    expect(outcome).toMatchObject({ status: "pending", continueUrl: `https://checkout.paystack.test/${reference}` });
  });

  it("registers the guest once Paystack confirms, exactly once", async () => {
    paystack.pay(reference);
    const outcome = await payments.completeOrder(reference);
    expect(outcome?.status).toBe("paid");
    const again = await payments.completeOrder(reference);
    expect(again).toEqual(outcome);

    // The webhook for the same payment changes nothing.
    const raw = JSON.stringify({ event: "charge.success", data: { reference } });
    const signature = createHmac("sha512", GOOD_KEY).update(raw).digest("hex");
    const hook = await routes.webhook(
      new Request("http://localhost:3000/x", { method: "POST", body: raw, headers: { "x-paystack-signature": signature } }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(hook.status).toBe(200);

    const regs = await db
      .select({ source: registrations.source, code: registrations.ticketCode })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .where(eq(contacts.email, "buyer-1@example.test"));
    expect(regs).toEqual([{ source: "page", code: (outcome as { ticketPath: string }).ticketPath.slice(3) }]);
    const order = await orderOf("buyer-1@example.test");
    expect(order.status).toBe("paid");
    const mail = await db.select().from(emailOutbox).where(and(eq(emailOutbox.to, "buyer-1@example.test"), eq(emailOutbox.kind, "ticket")));
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).toContain(`reference ${reference}`);
  });

  it("refuses webhooks that aren't signed with the account's key", async () => {
    const raw = JSON.stringify({ event: "charge.success", data: { reference } });
    const res = await routes.webhook(
      new Request("http://localhost:3000/x", { method: "POST", body: raw, headers: { "x-paystack-signature": "0".repeat(128) } }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(res.status).toBe(401);
  });

  it("never charges someone who already has a place", async () => {
    const { body } = await register("1");
    expect(body.status).toBe("already_registered");
    expect(await db.select().from(orders).where(eq(orders.email, "buyer-1@example.test"))).toHaveLength(1);
  });

  it("counts places held by people paying, for guests and for the team", async () => {
    expect((await register("2")).body.status).toBe("payment_required"); // the last place, held
    const third = await register("3");
    expect(third.body.error.code).toBe("sold_out");
    const byHand = await json(
      await call(routes.addGuest, { id: eventId }, {
        method: "POST",
        cookie: organiser,
        body: { name: "Late Friend", email: "late@example.test", ticketTypeId: ticket.Standard, source: "manual" },
      }),
    );
    expect(byHand.status).toBe(422);
    expect(byHand.body.error.message).toContain("held for people paying now");
  });

  it("refunds a payment that arrives after the hold ran out and the place was given away", async () => {
    const order = await orderOf("buyer-2@example.test");
    await db.update(orders).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(orders.id, order.id));
    const added = await call(routes.addGuest, { id: eventId }, {
      method: "POST",
      cookie: organiser,
      body: { name: "Late Friend", email: "late@example.test", ticketTypeId: ticket.Standard, source: "manual" },
    });
    expect(added.status).toBe(201);
    paystack.pay(order.reference);
    const outcome = await payments.completeOrder(order.reference);
    expect(outcome).toMatchObject({ status: "refunded" });
    expect(paystack.refunds).toContain(order.reference);
    expect((await orderOf("buyer-2@example.test")).status).toBe("refunded");
    const mail = await db.select().from(emailOutbox).where(and(eq(emailOutbox.to, "buyer-2@example.test"), eq(emailOutbox.kind, "refund")));
    expect(mail[0]!.text).toContain("sold out");
  });

  it("marks a refund Paystack refuses, so the organiser can refund by hand", async () => {
    expect((await register("4", "VIP")).body.status).toBe("payment_required");
    const order = await orderOf("buyer-4@example.test");
    paystack.pay(order.reference, order.amountMinor - 100); // paid the wrong amount
    paystack.options.refuseRefunds = true;
    expect(await payments.completeOrder(order.reference)).toMatchObject({ status: "refund_failed" });
    paystack.options.refuseRefunds = false;
    const summary = await json(await call(routes.eventPayments, { id: eventId }, { cookie: doorStaff }));
    expect(summary.body).toMatchObject({ currency: "NGN", paid: 1, refunded: 1, refundFailed: 1 });
    expect(summary.body.collectedMinor).toBe((await orderOf("buyer-1@example.test")).amountMinor);
  });

  it("records a declined payment and frees the place", async () => {
    expect((await register("5", "VIP")).body.status).toBe("payment_required");
    const order = await orderOf("buyer-5@example.test");
    paystack.fail(order.reference);
    expect(await payments.completeOrder(order.reference)).toMatchObject({ status: "failed" });
    expect((await orderOf("buyer-5@example.test")).status).toBe("failed");
  });

  it("frees the place when Paystack won't start the checkout", async () => {
    paystack.options.failInitialize = true;
    const res = await register("6", "VIP");
    paystack.options.failInitialize = false;
    expect(res.status).toBe(502);
    expect((await orderOf("buyer-6@example.test")).status).toBe("failed");
  });
});

describe("disconnecting", () => {
  it("stops paid tickets being sold at once", async () => {
    expect((await call(routes.disconnect, {}, { method: "DELETE", cookie: organiser })).status).toBe(200);
    expect((await pages.publicPage("pay-house", "paid-night")).payments).toBe(false);
    const res = await register("7", "VIP");
    expect(res.body.error.code).toBe("payment_not_available");
  });
});
```

Run them:

```bash
cd backend
npx vitest run tests/payments.test.ts
npm test
```

Expected: 17 payment tests, and **154** in all.

## Step 13: Screens

### 13a. The guest's form

In `frontend/src/components/page/event-page.tsx`:
- `blockedBecause(t, timeZone, payments)` returns "Not sold online yet" for a paid ticket only when `payments` is false;
- `RegisterPanel` takes `payments`. For a paid ticket it shows a small table (ticket, payment fee, total), the button reads `Pay ₦…`, and the note says the place is held while they pay;
- when the answer has a `paymentUrl`, the browser goes there with `window.location.assign(paymentUrl)`. That is a full page change, not `router.push`, because Paystack is another website.

In `frontend/src/app/e/[workspace]/[event]/page.tsx`, pass `payments={page.payments}` to `RegisterPanel`.

### 13b. The return page (new file)

`frontend/src/app/pay/[reference]/page.tsx`. Paystack sends the guest to `APP_URL/pay/<reference>` (the `callback_url` we gave it). The page calls `completeOrder` on the server: paid → straight to the ticket; otherwise a card that says what happened. It is safe to reload.

```tsx
/**
 * Where Paystack sends a guest after paying: /pay/<reference>.
 * It asks Paystack (through completeOrder) whether the payment went through and,
 * if so, opens the guest's ticket. Otherwise it says what happened and what to do.
 * Safe to reload: completeOrder registers the guest only once.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { completeOrder } from "@iventis/backend/services/payments";

export const metadata: Metadata = {
  title: { absolute: "Your payment · Iventis" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = { params: Promise<{ reference: string }> };

export default function PaymentReturn({ params }: Params) {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <Suspense fallback={<Checking />}>
        <Outcome params={params} />
      </Suspense>
    </main>
  );
}

function Checking() {
  return (
    <Card icon="fa-spinner-third fa-spin text-brand-600" title="Checking your payment…">
      This takes a few seconds.
    </Card>
  );
}

function Card({ icon, title, children, actions }: { icon: string; title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div role="status" className="w-full max-w-md rounded-[28px] bg-white p-8 text-center ring-1 ring-forest-900/10">
      <i className={`fa-regular ${icon} text-4xl`} />
      <h1 className="mt-4 font-display text-2xl font-bold text-forest-900">{title}</h1>
      <p className="mt-2 text-ink-500">{children}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

const button = "inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold";

async function Outcome({ params }: Params) {
  const { reference } = await params;
  if (!/^iv-[a-f0-9]{32}$/.test(reference)) notFound();
  const outcome = await completeOrder(reference);
  if (!outcome) notFound();
  if (outcome.status === "paid") redirect(outcome.ticketPath);

  const back = (
    <Link href={outcome.eventPath} className={`${button} bg-white text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30`}>
      Back to the event
    </Link>
  );
  if (outcome.status === "pending") {
    return (
      <Card
        icon="fa-hourglass-half text-gold-500"
        title="Your payment isn't finished"
        actions={
          <>
            {outcome.continueUrl && (
              <a href={outcome.continueUrl} className={`${button} bg-forest-900 text-white hover:bg-forest-800`}>
                Finish paying
              </a>
            )}
            {back}
          </>
        }
      >
        {outcome.continueUrl
          ? "You haven't been charged yet. Your place is still held: finish paying to get your ticket."
          : "You haven't been charged. The place we held for you has been released; you can start again from the event page."}
      </Card>
    );
  }
  return (
    <Card
      icon={outcome.status === "failed" ? "fa-circle-xmark text-[#B42318]" : "fa-rotate-left text-gold-500"}
      title={outcome.status === "failed" ? "The payment didn't go through" : "We couldn't give you a place"}
      actions={back}
    >
      {outcome.message}
    </Card>
  );
}
```

### 13c. Settings › Payments & tools

`frontend/src/components/app/settings.tsx` gains `PaymentSettings`: the Paystack card (Not connected / Test mode / Live, key ending, currencies, webhook URL with Copy, Connect / Replace key / Disconnect; read-only for anyone who isn't an organiser). The key field is `type="password"` with `autoComplete="off"`. Stripe, Google Calendar and WhatsApp now say "Coming later" instead of a fake "Connected".

In `frontend/src/app/(app)/settings/page.tsx`, the static Integrations section is replaced by:

```tsx
<Suspense fallback={<div aria-hidden="true" className="h-[300px] animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10" />}>
  <LivePayments />
</Suspense>
```

with

```tsx
async function LivePayments() {
  const ctx = await requireWorkspace();
  const settings = await getPaymentSettings(ctx);
  return <PaymentSettings initial={settings} canEdit={can(ctx.workspace.roles, { organization: ["update"] })} />;
}
```

### 13d. The organiser's event page

`frontend/src/app/(app)/events/[id]/page.tsx` loads `eventPayments(ctx, event.id)` with the other data. Under "Ticket revenue" it shows "₦… paid online · N orders" (and "· N refunded"). When `refundFailed > 0` it shows a red note asking the organiser to refund by hand in Paystack.

### 13e. The builder's fee switch

The switch is now called **Absorb payment fees**: "On: guests pay the ticket price only. Off: Paystack's fee is added at checkout (NGN)."

## Step 14: Connect Paystack for real (optional)

1. Sign up at paystack.com (test mode needs no business documents).
2. Paystack › Settings › API Keys & Webhooks: copy the **Test Secret Key**.
3. In Iventis, Settings › Payments & tools › Connect Paystack, paste it, Connect.
4. Copy the webhook URL shown and paste it into Paystack's **Test Webhook URL**. Paystack can't reach `localhost`; to receive webhooks locally use a tunnel (for example `ngrok http 3000`) and put the tunnel address in `APP_URL`. Without a webhook, payments are still completed when the guest comes back to `/pay/…`.
5. Open a paid event's page, pick a ticket, Pay. On Paystack's page use test card `4084 0840 8408 4081`, any future expiry, CVV `408`, PIN `0000`, OTP `123456`.

## Verify the whole guide

- [ ] `npx tsc --noEmit -p backend`, `npm run typecheck`, `npm run lint` and `npm test` (154 tests) pass
- [ ] `npm run build` lists `/pay/[reference]`, `/api/v1/workspaces/current/payments`, `/api/v1/workspaces/current/payments/paystack`, `/api/v1/events/[id]/payments` and `/api/v1/webhooks/paystack/[workspaceId]`
- [ ] Logged out, the summit's page shows Standard and VIP as "Not sold online yet" (nobody has connected Paystack in the demo data)
- [ ] As Amara, Settings › Payments & tools › Connect Paystack with a test key → "Test mode", "Key ending …", the webhook URL. Reload: still connected. The database holds `v1.…`, never the key.
- [ ] As Tunde, the same section says "Only organisers can connect or change payments".
- [ ] Logged out, Founders Supper Club at 390 px: Dinner seat ₦45,000, Payment fee ₦786.81, Total ₦45,786.81, button "Pay ₦45,786.81"
- [ ] Pressing Pay goes to Paystack. "Only 6 left" becomes 5 for everyone while you pay.
- [ ] Paying opens your ticket; `/dev/outbox` has the ticket email with "Paid: ₦45,786.81 (reference iv-…)."
- [ ] Reloading `/pay/<reference>` opens the same ticket (no second guest)
- [ ] The event page shows "₦45,786.81 paid online · 1 order" under Ticket revenue
- [ ] A declined test card → "The payment didn't go through"; the place is free again
- [ ] Disconnect → the page says "Not sold online yet" again
- [ ] Your push's GitHub Actions run is green

## Troubleshooting

- **"Connecting accounts isn't set up on this server yet." (500 `encryption_not_configured`):** `ENCRYPTION_KEY` isn't in the root `.env`, or the server was started before you added it. Add it (Step 1a) and restart.
- **422 `paystack_key_rejected`:** Paystack refused the key. Copy the *secret* key (`sk_…`), not the public one (`pk_…`), and check test vs live.
- **400 when connecting:** the key doesn't look like `sk_test_…` / `sk_live_…`.
- **Tests fail with `ECONNREFUSED 127.0.0.1:4599`:** the stand-in wasn't started. The test file starts it in `beforeAll`; if a previous run crashed and left port 4599 in use, close that process.
- **Every webhook answers 401:** the signature is made with the secret key of the account connected *now*. After replacing the key, webhooks for older payments fail; the return page still completes them.
- **The guest paid but has no ticket:** open `/pay/<reference>` (it's in Paystack's dashboard as the reference). It asks Paystack again and finishes the order.
- **"Not sold online yet" although Paystack is connected:** the event's currency isn't one the Paystack account takes (Settings shows the account's currencies).
- **Organiser sees "payments need refunding by hand":** Paystack refused an automatic refund (for example, the balance was too low). Refund it in Paystack › Transactions; the order's reference is in the guest's email.

## Versions used

No new packages: Paystack is called with `fetch`, and encryption and signatures use Node's built-in `crypto`.
