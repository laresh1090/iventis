# 24. Ivy's AI waterfall: many providers, one call, never a made-up number

**Goal:** the part of Ivy that talks to AI models. After this guide, any code in Iventis can write

```ts
const result = await runTask("event_brief", { title, facts });
```

and get an answer from whichever of the team's AI keys can answer right now. Behind that one call:

- **Ten providers** (D-64): Claude, OpenAI, Gemini, Grok, Groq, Mistral, Cerebras, OpenRouter, GitHub Models, SambaNova. Iventis holds the keys, encrypted. Organisers never bring or see a key.
- **A waterfall:** free-tier keys are tried first, paid keys last. The first good answer wins. A key that is rate limited is **benched** (tried last) for as long as the provider asked, and is never dropped.
- **A time budget:** the whole walk must finish in, say, 25 seconds, and part of that time is **kept back for the paid key**, so slow free keys can't use it all.
- **Checked answers:** a JSON answer that can't be read, or has the wrong shape, gets **one repair try** ("your reply couldn't be used because…") on the same key, then the next key is tried.
- **Prompts as task files:** the words sent to the AI live in small markdown documents (`backend/src/ai/tasks/`), not inside code.
- **A ledger:** every task Ivy ran is one row in `ai_calls`, with every attempt, the tokens and the cost.
- **Money controls:** a free monthly allowance per workspace, then the paid plan (D-65); a daily cap on what paid keys may spend, with an email to the team at 80%; an off switch.
- **The team's tool:** `npm run ai:keys -- …` adds, orders, tests and removes keys, and shows usage.

The first real use is **Ivy's read**: at the top of an event's Ivy section, a headline and two or three sentences ("**Plan food and seats for 325, not 412.** 412 people hold a place, but your past events say 301 to 325 will come. Put 2 people on the door until 09:30…") with a button that opens the card to look at first.

**The rule (D-66, D-75, D-76): our maths, AI's words.** The insight engine (guide 23) works out every number. The AI only puts them into sentences. A **number guard** checks every number in the AI's answer against the facts it was given, and throws away any answer with a number Iventis didn't work out (the AI's own sum, a rounded figure, an invented one).

**How it works, in one picture:**

```
event page                          any later feature (slices 18–20)
  <IvyBrief> (Suspense)                    │
  services/ivy-words.ts eventBrief()       │
     facts from the insights               │
     number guard ─────────────┐           │
        ▼                      ▼           ▼
backend/src/ai/run.ts   runTask(key, vars, { workspaceId, check })
  1. checks: paused? any key? per-minute limit + monthly allowance (metered tasks)
  2. cache: same task + same words answered recently? return it
  3. order keys: free → paid → benched; task's preferred providers first; then position
  4. walk: per-key timeout, total budget, paid reserve
        │ adapters.ts generate()
        ├── anthropic: official SDK  @anthropic-ai/sdk
        ├── gemini:    REST generateContent
        └── openai:    REST chat/completions (8 providers)
  5. read the answer: JSON? right shape (tasks.ts)? caller's check? else one repair try
  6. write ai_calls (+ ai_cache); bench or clear the key; spend warning
        │
        ▼
answer { output, provider, model, cached }   or   IvyUnavailable (503) / ivy_allowance_used (422) / rate_limited (429)
```

**Time:** two days.

**Before you start:** guide 14 (Paystack) is done: it made `lib/secrets.ts` (encryption) and the `ENCRYPTION_KEY` setting. Guide 22 made `TEAM_ALERT_EMAIL`. Guide 23 (the insight engine) is done.

**Decisions:** D-76 (new): how the waterfall orders, benches and times keys; the allowance sizes (30 a month free, 1,000 paid); the number guard. It settles the details D-64 and D-65 left open.

**Words used in this guide:**

- **Provider**: a company that runs AI models (Groq, Google, Anthropic…).
- **Key** (credential): one API key for one provider and one model, a row in `ai_credentials`. The same provider can have several keys (two free Groq accounts, say).
- **Tier**: `free` (a provider's free tier: costs nothing, but has low limits and may be slow) or `paid` (costs money per token, reliable).
- **Task**: one kind of thing Ivy asks an AI, e.g. `event_brief`. Defined in a task file.
- **Metered task**: one an organiser asked for (writing a description, later). It counts towards the workspace's monthly allowance. Ivy's read is **not** metered: nobody asked for it, and it is cached.
- **Bench**: a key that was rate limited or rejected gets a `benched_until` time. Until then it is tried after every other key, not removed.
- **Tokens**: the units providers count text in (roughly ¾ of a word). Cost = tokens × price.

---

## Part A: install the Claude SDK

Claude is called through Anthropic's official TypeScript SDK, not hand-written HTTP: the SDK knows the API's exact shapes and its typed errors. The other providers have no SDK we want to depend on; they are plain `fetch` calls.

```bash
npm install @anthropic-ai/sdk --workspace backend
```

This adds `"@anthropic-ai/sdk": "^1.25.0"` to `backend/package.json` and updates `package-lock.json`. Nothing else needs installing.

Two things to know about this SDK version (both matter in Part D and the tests):

- It sends the key as an `Authorization: Bearer …` header (older versions used `x-api-key`). Anthropic accepts both.
- Its errors are classes: `Anthropic.RateLimitError` (429), `Anthropic.AuthenticationError` (401), `Anthropic.PermissionDeniedError` (403), `Anthropic.APIConnectionTimeoutError`, `Anthropic.APIConnectionError`, and the parent `Anthropic.APIError` with `.status` and `.headers` (a `Headers` object). We check these classes instead of reading error messages.

---

## Part B: the tables

### B1. The schema file

Create `backend/src/db/schema/ai.ts`. Read the comment at the top first: it explains all five tables.

```ts
// backend/src/db/schema/ai.ts
/**
 * Ivy's AI waterfall (backend/src/ai, D-64, D-65, D-76).
 *
 * Iventis holds the AI providers' keys itself (organisers never bring one):
 *
 *   ai_credentials  one row per provider key, in the order Ivy tries them.
 *                   Free-tier keys are tried before paid ones. The key is
 *                   stored encrypted (lib/secrets.ts); only its last 4
 *                   characters are ever shown again. A key that was rate
 *                   limited is "benched" until benched_until: still tried,
 *                   but after every other key.
 *   ai_calls        one row per task Ivy ran (successful or not): which key
 *                   answered, tokens, cost, time and every attempt on the way.
 *                   It is the usage ledger: a workspace's monthly allowance and
 *                   the day's paid spend are both counted from it.
 *   ai_cache        answers kept for a while, so the same question with the
 *                   same facts isn't paid for twice.
 *   ai_controls     one row ("global"): the off switch and the daily cap on
 *                   paid spend.
 *   workspace_ai    which Ivy plan a workspace is on (free or paid) and an
 *                   optional custom monthly limit. No row = free plan.
 */
import { boolean, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const aiCredentials = pgTable(
  "ai_credentials",
  {
    id: text().primaryKey(), // aik_...
    provider: text().notNull(), // a key of PROVIDERS in src/ai/providers.ts
    model: text().notNull(), // the provider's model id, exactly as the provider spells it
    label: text(), // a note for the team, e.g. "Groq free account 2"
    tier: text().notNull(), // free | paid
    position: integer().notNull(), // order within its tier, 1 = first
    secret: text().notNull(), // encrypted, "v1.<iv>.<tag>.<data>"
    keyLast4: text().notNull(),
    baseUrl: text(), // null = the provider's usual address
    timeoutMs: integer().notNull().default(20000),
    // Price in US cents per million tokens, to work out spend (0 on free tiers)
    priceInCents: integer().notNull().default(0),
    priceOutCents: integer().notNull().default(0),
    enabled: boolean().notNull().default(true),
    benchedUntil: timestamp({ withTimezone: true, precision: 3 }),
    benchReason: text(), // rate_limit | key_rejected
    lastOkAt: timestamp({ withTimezone: true, precision: 3 }),
    lastError: text(),
    lastErrorAt: timestamp({ withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [index().on(t.tier, t.position)],
);

/** One step of the waterfall: one key tried once. Kept on ai_calls.attempts. */
export type AiAttempt = {
  credentialId: string;
  provider: string;
  model: string;
  tier: "free" | "paid";
  /** ok, or why it failed: rate_limit, key_rejected, timeout, refused, bad_output, bad_request, server, network, empty, cut_short, skipped_budget, skipped_time */
  outcome: string;
  ms: number;
  error?: string;
  repaired?: boolean;
};

export const aiCalls = pgTable(
  "ai_calls",
  {
    id: text().primaryKey(), // aic_...
    workspaceId: text().references(() => workspace.id, { onDelete: "set null" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    task: text().notNull(),
    // ok | unavailable (every key failed) | over_budget (paid keys stopped for the day and the free ones failed)
    status: text().notNull(),
    // Counts towards the workspace's monthly allowance (only when status is ok)
    metered: boolean().notNull(),
    credentialId: text().references(() => aiCredentials.id, { onDelete: "set null" }),
    provider: text(),
    model: text(),
    tier: text(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    costMicroUsd: integer().notNull().default(0), // millionths of a US dollar
    ms: integer().notNull(),
    attempts: jsonb().$type<AiAttempt[]>().notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index().on(t.workspaceId, t.createdAt), index().on(t.createdAt)],
);

export const aiCache = pgTable(
  "ai_cache",
  {
    key: text().primaryKey(), // sha256 of task, task version and the facts
    task: text().notNull(),
    output: jsonb().notNull(),
    provider: text().notNull(),
    model: text().notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index().on(t.expiresAt)],
);

export const aiControls = pgTable("ai_controls", {
  id: text().primaryKey(), // always "global"
  paused: boolean().notNull().default(false),
  pausedReason: text(),
  // Most the paid keys may spend in one day (UTC), in millionths of a US dollar. null = no cap.
  dailyPaidCapMicroUsd: integer(),
  // The day (YYYY-MM-DD, UTC) the team was last warned that spend passed 80% of the cap
  alertedOn: text(),
  ...timestamps,
});

export const workspaceAi = pgTable("workspace_ai", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  plan: text().notNull().default("free"), // free | paid
  monthlyLimit: integer(), // null = the plan's usual limit (src/ai/allowance.ts)
  ...timestamps,
});
```

Things to notice:

- **The key is never stored in plain text.** `secret` holds `encryptSecret(key)` (guide 14). A copy of the database alone can't be used to call providers. `key_last4` is kept so the team can tell keys apart.
- **`position` is per tier.** Free keys are numbered 1, 2, 3… and paid keys 1, 2, 3… separately, because free keys are always tried before paid ones anyway.
- **Prices are whole US cents per million tokens** (`price_in_cents`, `price_out_cents`). For example, a model priced at $3 per million input tokens and $15 per million output tokens is `300` and `1500`. Free keys are `0`.
- **Cost is stored in millionths of a dollar** (`cost_micro_usd`), as a whole number. One call costing $0.0006 is `600`. Whole numbers add up exactly; decimals in floating point don't.
- **`ai_calls.attempts`** is a JSON list with one entry per key tried (`AiAttempt`). The `outcome` values are listed in the type's comment. This is how the team answers "why did that call take 9 seconds?" later.
- **`workspace_id` on `ai_calls` is `set null` on delete**, not cascade: deleting a workspace must not change what the paid keys spent that day.
- **`ai_controls` has exactly one row** with id `"global"`. No row means "not paused, no cap".
- **`workspace_ai`**: no row means the free plan with the usual limit.

### B2. Register it, add id prefixes, and make the migration

Add one line to the end of `backend/src/db/schema/index.ts`:

```ts
export * from "./ai.ts";
```

In `backend/src/lib/id.ts`, add `"aik"` (AI key) and `"aic"` (AI call) to `IdPrefix`:

```ts
export type IdPrefix = "evt" | "tkt" | "agd" | "spk" | "con" | "reg" | "scn" | "fil" | "ord" | "ext" | "lst" | "lac" | "rec" | "pat" | "own" | "pck" | "pcr" | "aik" | "aic";
```

Generate the migration and apply it:

```bash
cd backend
npx drizzle-kit generate --name ai_waterfall
npm run db:migrate
```

drizzle-kit writes `src/db/migrations/0012_ai_waterfall.sql`. It should look like this (if yours differs, your schema file differs from B1):

```sql
-- backend/src/db/migrations/0012_ai_waterfall.sql
CREATE TABLE "ai_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"task" text NOT NULL,
	"output" jsonb NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_calls" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"user_id" text,
	"task" text NOT NULL,
	"status" text NOT NULL,
	"metered" boolean NOT NULL,
	"credential_id" text,
	"provider" text,
	"model" text,
	"tier" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" integer DEFAULT 0 NOT NULL,
	"ms" integer NOT NULL,
	"attempts" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_controls" (
	"id" text PRIMARY KEY NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"paused_reason" text,
	"daily_paid_cap_micro_usd" integer,
	"alerted_on" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"label" text,
	"tier" text NOT NULL,
	"position" integer NOT NULL,
	"secret" text NOT NULL,
	"key_last4" text NOT NULL,
	"base_url" text,
	"timeout_ms" integer DEFAULT 20000 NOT NULL,
	"price_in_cents" integer DEFAULT 0 NOT NULL,
	"price_out_cents" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"benched_until" timestamp (3) with time zone,
	"bench_reason" text,
	"last_ok_at" timestamp (3) with time zone,
	"last_error" text,
	"last_error_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_ai" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"plan" text DEFAULT 'free' NOT NULL,
	"monthly_limit" integer,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_credential_id_ai_credentials_id_fk" FOREIGN KEY ("credential_id") REFERENCES "public"."ai_credentials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_ai" ADD CONSTRAINT "workspace_ai_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_cache_expires_at_index" ON "ai_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ai_calls_workspace_id_created_at_index" ON "ai_calls" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_calls_created_at_index" ON "ai_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_credentials_tier_position_index" ON "ai_credentials" USING btree ("tier","position");
```

The test database gets it automatically the next time the tests run (`tests/global-setup.ts` migrates it).

### B3. A new email kind

The spend warning (Part F) is an email to the team. In `backend/src/email/index.ts`, add `"ai_spend"` to `EmailKind`, and update the comment above it:

```ts
/** pack_check, ai_spend: warnings to the Iventis team (TEAM_ALERT_EMAIL), not to organisers. */
export type EmailKind = "magic_link" | "reset_password" | "invitation" | "ticket" | "refund" | "pack_check" | "ai_spend";
```

---

## Part C: the providers and their failures

### C1. The list of providers: `providers.ts`

Create the folder `backend/src/ai/`. The first file lists the ten providers and which **adapter** (way of calling) each uses.

```ts
// backend/src/ai/providers.ts
/**
 * The ten AI providers Ivy can use (D-64), and which adapter talks to each.
 *
 * Three adapters cover all ten:
 *   anthropic  Claude, through Anthropic's official SDK (@anthropic-ai/sdk)
 *   gemini     Google's Gemini REST API
 *   openai     the "chat completions" shape that OpenAI made and eight
 *              providers copy: OpenAI itself, Grok (xAI), Groq, Mistral,
 *              Cerebras, OpenRouter, GitHub Models and SambaNova
 *
 * Adding an eleventh provider that speaks the OpenAI shape is one entry here,
 * no new code. Models are not listed: the team types the model id when adding
 * a key (`npm run ai:keys -- add`), exactly as the provider spells it, so a
 * new model never needs a code change.
 */
export type AdapterKind = "anthropic" | "gemini" | "openai";

export type ProviderInfo = {
  name: string;
  adapter: AdapterKind;
  /** The provider's usual API address; a key may override it (ai_credentials.base_url). */
  baseUrl: string;
  /** openai adapter only: the provider accepts response_format {type: "json_object"}. */
  jsonMode?: boolean;
  /** openai adapter only: the request field that caps the reply's length. */
  maxTokensField?: "max_tokens" | "max_completion_tokens";
  /** Extra headers the provider asks for. */
  headers?: Record<string, string>;
  /** Where the team gets a key (for the build guide and `ai:keys providers`). */
  keysAt: string;
};

export const PROVIDERS = {
  anthropic: { name: "Claude (Anthropic)", adapter: "anthropic", baseUrl: "https://api.anthropic.com", keysAt: "https://platform.claude.com/settings/keys" },
  openai: { name: "OpenAI", adapter: "openai", baseUrl: "https://api.openai.com/v1", jsonMode: true, maxTokensField: "max_completion_tokens", keysAt: "https://platform.openai.com/api-keys" },
  gemini: { name: "Google Gemini", adapter: "gemini", baseUrl: "https://generativelanguage.googleapis.com", keysAt: "https://aistudio.google.com/apikey" },
  xai: { name: "Grok (xAI)", adapter: "openai", baseUrl: "https://api.x.ai/v1", jsonMode: true, keysAt: "https://console.x.ai" },
  groq: { name: "Groq", adapter: "openai", baseUrl: "https://api.groq.com/openai/v1", jsonMode: true, keysAt: "https://console.groq.com/keys" },
  mistral: { name: "Mistral", adapter: "openai", baseUrl: "https://api.mistral.ai/v1", jsonMode: true, keysAt: "https://console.mistral.ai/api-keys" },
  cerebras: { name: "Cerebras", adapter: "openai", baseUrl: "https://api.cerebras.ai/v1", jsonMode: true, keysAt: "https://cloud.cerebras.ai" },
  openrouter: {
    name: "OpenRouter",
    adapter: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    jsonMode: false, // depends on the model behind it, so we ask for JSON in the prompt only
    headers: { "X-Title": "Iventis" },
    keysAt: "https://openrouter.ai/keys",
  },
  github: { name: "GitHub Models", adapter: "openai", baseUrl: "https://models.github.ai/inference", jsonMode: true, keysAt: "https://github.com/settings/tokens" },
  sambanova: { name: "SambaNova", adapter: "openai", baseUrl: "https://api.sambanova.ai/v1", jsonMode: false, keysAt: "https://cloud.sambanova.ai/apis" },
} satisfies Record<string, ProviderInfo>;

export type ProviderId = keyof typeof PROVIDERS;

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export function isProvider(id: string): id is ProviderId {
  return Object.hasOwn(PROVIDERS, id);
}

export function providerInfo(id: string): ProviderInfo {
  if (!isProvider(id)) throw new Error(`Unknown AI provider "${id}"`);
  return PROVIDERS[id];
}
```

Why only three adapters for ten providers: eight providers copy OpenAI's "chat completions" API (`POST {base}/chat/completions`, `Authorization: Bearer`, `messages`, `choices[0].message.content`). They differ in small ways, which the entry records:

- `jsonMode`: whether the provider accepts `response_format: {type: "json_object"}` (forces a JSON reply). OpenRouter passes requests to many models, some of which reject it, and SambaNova doesn't support it everywhere, so for those two we ask for JSON in the prompt only.
- `maxTokensField`: OpenAI's newer models want `max_completion_tokens`; the others take `max_tokens`.
- `headers`: OpenRouter asks apps to name themselves with `X-Title`.

**Models are not listed in code.** The team types the model id when adding a key, exactly as the provider's documentation spells it (for Claude, e.g. `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`; for the others, check the provider's model list page). A new model never needs a code change.

### C2. Sorting failures into kinds: `errors.ts`

Every provider fails differently. The waterfall only needs to know a few **kinds** of failure, because each kind leads to a different action:

| Kind | Examples | What the waterfall does |
|---|---|---|
| `rate_limit` | HTTP 429, 529, "quota", "resource exhausted", "over capacity" | next key; bench this one for as long as the provider asked (else 15 minutes) |
| `key_rejected` | HTTP 401, 403, 402 (no credit) | next key; bench this one for 1 hour |
| `timeout`, `network`, `server` (5xx) | slow, unreachable, the provider's own error | next key |
| `bad_request` | HTTP 400 (often: wrong model id for this provider) | next key |
| `refused` | the model's safety system declined | next key |
| `empty`, `cut_short` | no text, or stopped at the length cap | next key |

```ts
// backend/src/ai/errors.ts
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
```

Things to notice:

- **The message is checked as well as the status.** Some providers report "you exceeded your quota" with HTTP 400 or 403. Treating that as a bad request would mean we never bench the key and keep hitting it. The word list is Portify's, plus "tokens per minute" and "overloaded".
- **`retryAfterFrom` reads three places**, because providers say "wait" in three ways: the standard `Retry-After` header (seconds or a date), Gemini's `RetryInfo` detail inside the error body (`"retryDelay": "41s"`), and words in the message (Groq: "Please try again in 7.66s"). Units ms, s, m, h are understood.
- **`IvyUnavailable` is an `AppError`** (guide 05) with status 503 and code `ivy_unavailable`. Callers never see one provider's error message, which could contain details about our accounts. The four reasons each have a message an organiser can read. `over_budget` is a separate reason on purpose: "every provider is down" and "we stopped spending for today" are different problems for the team.

---

## Part D: the adapters

One function, `generate(key, request)`, picks the adapter from the provider and returns `{ text, inputTokens, outputTokens }` or throws a `ProviderError`.

```ts
// backend/src/ai/adapters.ts
/**
 * Adapters: one function per API shape, each turning Ivy's request into the
 * provider's own call and the provider's answer back into one shape.
 *
 * In:  system text, prompt text, whether JSON is wanted (and its schema),
 *      a cap on the reply's length, a time limit.
 * Out: the reply's text and the tokens used, or a ProviderError of a kind the
 *      waterfall understands (errors.ts).
 *
 * Adapters never retry: the waterfall decides what happens after a failure
 * (next key, bench this one). So the Claude SDK runs with maxRetries: 0.
 */
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError, classifyHttp, retryAfterFrom } from "./errors.ts";
import { providerInfo, type ProviderInfo } from "./providers.ts";

export type GenerateRequest = {
  system: string;
  prompt: string;
  /** Ask for one JSON object back. */
  json: boolean;
  /** The JSON Schema of that object (Claude uses it for structured output; others get it in the prompt). */
  schema?: Record<string, unknown>;
  maxTokens: number;
  /** low | medium | high: how hard models that think should think (Claude only). */
  effort: "low" | "medium" | "high";
  timeoutMs: number;
};

export type GenerateResult = { text: string; inputTokens: number; outputTokens: number };

export type KeyForCall = { provider: string; model: string; apiKey: string; baseUrl: string | null };

export async function generate(key: KeyForCall, req: GenerateRequest): Promise<GenerateResult> {
  const info = providerInfo(key.provider);
  const baseUrl = (key.baseUrl ?? info.baseUrl).replace(/\/+$/, "");
  if (info.adapter === "anthropic") return claude(key, baseUrl, req);
  if (info.adapter === "gemini") return gemini(key, baseUrl, req);
  return openaiShape(key, info, baseUrl, req);
}

// ---------------------------------------------------------------------------
// Claude, through the official SDK
// ---------------------------------------------------------------------------

/** Claude models that take output_config.effort (older ones reject it). */
const TAKES_EFFORT = /^claude-(opus|sonnet|haiku|fable|mythos)-5|^claude-opus-4-[5-8]|^claude-sonnet-4-6/;
/** Claude models with the server-side fallback for refusals (the API re-runs a declined request on a suitable model). */
const HAS_FALLBACKS = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-1|fable-5-2)$/;

async function claude(key: KeyForCall, baseUrl: string, req: GenerateRequest): Promise<GenerateResult> {
  const client = new Anthropic({ apiKey: key.apiKey, baseURL: baseUrl, maxRetries: 0, timeout: req.timeoutMs });
  const outputConfig: Anthropic.Beta.BetaOutputConfig = {};
  if (TAKES_EFFORT.test(key.model)) outputConfig.effort = req.effort;
  if (req.json && req.schema) outputConfig.format = { type: "json_schema", schema: forStructuredOutput(req.schema) };
  const fallback = HAS_FALLBACKS.test(key.model);

  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await client.beta.messages.create({
      model: key.model,
      max_tokens: req.maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.prompt }],
      ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
  } catch (error) {
    throw fromClaudeError(error);
  }

  // Check why it stopped before reading the content.
  if (message.stop_reason === "refusal") throw new ProviderError("refused", "Claude declined to answer.");
  if (message.stop_reason === "max_tokens") throw new ProviderError("cut_short", "The reply reached the length cap.");
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  if (!text.trim()) throw new ProviderError("empty", "Claude answered with no text.");
  return { text, inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
}

/**
 * Structured output accepts the core of JSON Schema but not limits such as
 * maxLength or minimum. Those are taken out here; the waterfall still checks
 * them on the answer (tasks.ts checkShape), as it does for every provider.
 */
const UNSUPPORTED = new Set(["maxLength", "minLength", "maximum", "minimum", "exclusiveMaximum", "exclusiveMinimum", "multipleOf", "maxItems", "pattern", "format"]);
function forStructuredOutput(schema: unknown): Record<string, unknown> {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (node && typeof node === "object") {
      return Object.fromEntries(Object.entries(node).filter(([k]) => !UNSUPPORTED.has(k)).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v as object).map(([pk, pv]) => [pk, strip(pv)])) : strip(v)]));
    }
    return node;
  };
  return strip(schema) as Record<string, unknown>;
}

function fromClaudeError(error: unknown): ProviderError {
  // Most specific first: the timeout class is a kind of connection error.
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError("timeout", "Claude took too long.");
  if (error instanceof Anthropic.APIConnectionError) return new ProviderError("network", `Couldn't reach Claude: ${error.message}`);
  if (error instanceof Anthropic.RateLimitError) {
    return new ProviderError("rate_limit", error.message.slice(0, 300), {
      status: 429,
      retryAfterSeconds: retryAfterFrom(error.headers, undefined, error.message),
    });
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError("key_rejected", error.message.slice(0, 300), { status: error.status });
  }
  if (error instanceof Anthropic.APIError && typeof error.status === "number") {
    return classifyHttp(error.status, error.message, retryAfterFrom(error.headers, undefined, error.message));
  }
  return new ProviderError("network", error instanceof Error ? error.message : String(error));
}

// ---------------------------------------------------------------------------
// The REST adapters share one way of calling and reading errors
// ---------------------------------------------------------------------------

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") throw new ProviderError("timeout", "The provider took too long.");
    throw new ProviderError("network", `Couldn't reach the provider: ${(error as Error).message}`);
  }
  const raw = await res.text();
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }
  if (!res.ok) {
    const message = errorMessage(parsed) ?? (raw.slice(0, 300) || `HTTP ${res.status}`);
    throw classifyHttp(res.status, message, retryAfterFrom(res.headers, parsed, message));
  }
  if (parsed === undefined) throw new ProviderError("server", "The provider's answer wasn't JSON.");
  return parsed;
}

/** The message inside the usual error shapes: {error: {message}}, {error: "..."}, {message}, or a list of those. */
function errorMessage(body: unknown): string | undefined {
  const first = Array.isArray(body) ? body[0] : body;
  const b = first as { error?: unknown; message?: unknown } | undefined;
  if (!b) return undefined;
  if (typeof b.error === "string") return b.error;
  const inner = b.error as { message?: unknown; status?: unknown } | undefined;
  if (inner && typeof inner.message === "string") return typeof inner.status === "string" ? `${inner.status}: ${inner.message}` : inner.message;
  if (typeof b.message === "string") return b.message;
  return undefined;
}

/** For providers without a schema setting: the schema goes at the end of the prompt. */
function withSchemaInPrompt(req: GenerateRequest): string {
  if (!req.json) return req.prompt;
  const schema = req.schema ? `\n\nReply with ONLY one JSON object matching this JSON Schema, and nothing else:\n${JSON.stringify(req.schema)}` : "\n\nReply with ONLY one JSON object, and nothing else.";
  return req.prompt + schema;
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

async function gemini(key: KeyForCall, baseUrl: string, req: GenerateRequest): Promise<GenerateResult> {
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: "user", parts: [{ text: withSchemaInPrompt(req) }] }],
    generationConfig: {
      // Gemini's thinking models spend part of this cap on thinking, so leave room.
      maxOutputTokens: req.maxTokens * 4,
      ...(req.json ? { responseMimeType: "application/json" } : {}),
    },
  };
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(key.model)}:generateContent`;
  const data = (await postJson(url, { "x-goog-api-key": key.apiKey }, body, req.timeoutMs)) as GeminiResponse;

  if (data.promptFeedback?.blockReason) throw new ProviderError("refused", `Gemini blocked the request (${data.promptFeedback.blockReason}).`);
  const candidate = data.candidates?.[0];
  const finish = candidate?.finishReason;
  if (finish && ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(finish)) {
    throw new ProviderError("refused", `Gemini stopped (${finish}).`);
  }
  if (finish === "MAX_TOKENS") throw new ProviderError("cut_short", "The reply reached the length cap.");
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  if (!text.trim()) throw new ProviderError("empty", "Gemini answered with no text.");
  const usage = data.usageMetadata ?? {};
  return {
    text,
    inputTokens: usage.promptTokenCount ?? 0,
    outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  };
}

// ---------------------------------------------------------------------------
// The OpenAI shape (OpenAI, Grok, Groq, Mistral, Cerebras, OpenRouter, GitHub Models, SambaNova)
// ---------------------------------------------------------------------------

type ChatResponse = {
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

async function openaiShape(key: KeyForCall, info: ProviderInfo, baseUrl: string, req: GenerateRequest): Promise<GenerateResult> {
  const body: Record<string, unknown> = {
    model: key.model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: withSchemaInPrompt(req) },
    ],
    [info.maxTokensField ?? "max_tokens"]: req.maxTokens,
  };
  if (req.json && info.jsonMode) body.response_format = { type: "json_object" };

  const data = (await postJson(
    `${baseUrl}/chat/completions`,
    { authorization: `Bearer ${key.apiKey}`, ...(info.headers ?? {}) },
    body,
    req.timeoutMs,
  )) as ChatResponse;

  const choice = data.choices?.[0];
  if (choice?.message?.refusal) throw new ProviderError("refused", `The model declined: ${choice.message.refusal.slice(0, 200)}`);
  if (choice?.finish_reason === "content_filter") throw new ProviderError("refused", "The provider's filter stopped the reply.");
  if (choice?.finish_reason === "length") throw new ProviderError("cut_short", "The reply reached the length cap.");
  const text = choice?.message?.content ?? "";
  if (!text.trim()) throw new ProviderError("empty", "The model answered with no text.");
  return { text, inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 };
}
```

### D1. Claude (the SDK)

- `new Anthropic({ apiKey, baseURL, maxRetries: 0, timeout })`. **`maxRetries: 0`** because the SDK normally retries twice by itself; in a waterfall the next key is a better retry than waiting on this one. `timeout` is in **milliseconds** in the TypeScript SDK.
- We use `client.beta.messages.create` because two of the settings are beta features:
  - `fallbacks: "default"` with the beta `server-side-fallback-2026-07-01`: on Claude's newest models, if the safety system declines a request, Anthropic's API re-runs it on a suitable model within the same call. Only sent for models that support it (`HAS_FALLBACKS`).
  - `output_config.format = {type: "json_schema", schema}`: **structured output**. Claude's reply is then guaranteed to match the schema's structure.
- `output_config.effort` (`low`, `medium`, `high`) controls how much the newer Claude models think before answering. Ivy's tasks are short, so task files say `low`. Older models reject `effort`, so it is only sent to models matching `TAKES_EFFORT`. There is no `thinking` setting: the current Claude models decide for themselves, and the newest ones reject an attempt to turn thinking off.
- **Structured output doesn't accept every JSON Schema keyword.** `forStructuredOutput` removes limits such as `maxLength` and `minimum` before sending. The limits still apply: `checkShape` (Part E) checks them on the answer.
- **Check `stop_reason` before reading the content:** `refusal` (declined), `max_tokens` (cut short). Then join the `text` blocks.
- `fromClaudeError` checks the SDK's error classes, **most specific first**: `APIConnectionTimeoutError` is a kind of `APIConnectionError`, so it must be checked before it.

### D2. Gemini

- `POST {base}/v1beta/models/{model}:generateContent`, key in the `x-goog-api-key` header (not in the address, so it never lands in a log line).
- `systemInstruction` holds the system text; `generationConfig.responseMimeType = "application/json"` asks for JSON.
- `maxOutputTokens` is **4 ×** the task's cap: Gemini's thinking models spend part of the output allowance on thinking, and a cap that is too tight returns `MAX_TOKENS` with no text.
- A blocked prompt (`promptFeedback.blockReason`) or a safety stop (`finishReason` SAFETY and friends) is `refused`. Parts marked `thought: true` are left out of the text.

### D3. The OpenAI shape

- `POST {base}/chat/completions`, `Authorization: Bearer {key}`, a `system` and a `user` message.
- `response_format` only for providers with `jsonMode`. For all providers, `withSchemaInPrompt` appends the schema to the prompt ("Reply with ONLY one JSON object matching this JSON Schema…"), so models without a JSON switch still know the shape.
- `message.refusal` or `finish_reason: "content_filter"` is `refused`; `finish_reason: "length"` is `cut_short`.

### D4. Shared: `postJson`

- `AbortSignal.timeout(timeoutMs)` stops the request when the key's time is up. The error is named `TimeoutError` (or `AbortError` in some versions); both become `timeout`.
- The body is read as text first, then parsed. A failing provider sometimes answers with an HTML page; reading text first means we can still put the first 300 characters in the error.
- `errorMessage` understands the usual error shapes: `{error: {message}}` (OpenAI and copies), `{error: {status, message}}` (Gemini: "RESOURCE_EXHAUSTED: Quota exceeded"), `{error: "…"}`, `{message}` and a list of those.

---

## Part E: tasks

### E1. The task format and its parser: `tasks.ts`

```ts
// backend/src/ai/tasks.ts
/**
 * Tasks: everything Ivy asks an AI is a "task", written as a small markdown
 * document (one per file in src/ai/tasks/). Code only ever says
 * runTask("event_brief", vars); the words sent to the AI live in the task file,
 * so they can be read and improved without touching code.
 *
 * A task file looks like this:
 *
 *   ---
 *   key: event_brief          the name code uses
 *   version: 1                raise it when the words change: cached answers of the old version are not reused
 *   mode: json                json (one JSON object back) or text
 *   effort: low               low | medium | high: how hard thinking models should think
 *   max_tokens: 500           cap on the reply's length
 *   metered: false            true = counts towards the workspace's monthly allowance
 *   cache_hours: 12           keep the answer for the same facts this long (0 = never)
 *   sensitive: false          true = paid keys only (free tiers may train on what they're sent)
 *   budget_seconds: 30        the whole waterfall must finish within this
 *   prefer: gemini, groq      try these providers first within each tier (optional)
 *   required_keys: a, b       json mode: the answer must have these keys
 *   ---
 *   ## System
 *   Who the AI is and the rules it must follow.
 *   ## Prompt
 *   The request, with {{name}} where a value goes in.
 *   ## Schema
 *   ```json
 *   { the JSON Schema of the answer (json mode) }
 *   ```
 *
 * The files are .ts files that export the markdown as a string (not .md
 * files read from disk), so Next.js bundles them with the code and nothing
 * has to be found on disk at run time.
 */
import pingTask from "./tasks/ping.ts";
import eventBriefTask from "./tasks/event-brief.ts";
import askStepTask from "./tasks/ask-step.ts";

export type TaskDef = {
  key: string;
  version: number;
  mode: "json" | "text";
  effort: "low" | "medium" | "high";
  maxTokens: number;
  metered: boolean;
  cacheHours: number;
  sensitive: boolean;
  budgetMs: number;
  prefer: string[];
  requiredKeys: string[];
  system: string;
  prompt: string;
  schema: Record<string, unknown> | undefined;
  /** The {{names}} the prompt and system text use. */
  vars: string[];
};

export function parseTask(source: string): TaskDef {
  const front = source.match(/^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!front) throw new Error("A task must start with a --- front matter block.");
  const meta = new Map<string, string>();
  for (const line of front[1]!.split(/\r?\n/)) {
    const m = line.match(/^([a-z_]+):\s*(.*?)\s*$/);
    if (m) meta.set(m[1]!, m[2]!);
  }
  const sections = new Map<string, string>();
  const parts = front[2]!.split(/^## +/m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf("\n");
    sections.set(part.slice(0, nl).trim().toLowerCase(), part.slice(nl + 1).trim());
  }

  const key = meta.get("key");
  if (!key) throw new Error("A task needs a key.");
  const fail = (msg: string) => new Error(`Task "${key}": ${msg}`);
  const mode = meta.get("mode") ?? "text";
  if (mode !== "json" && mode !== "text") throw fail(`mode must be json or text, not "${mode}".`);
  const effort = meta.get("effort") ?? "low";
  if (effort !== "low" && effort !== "medium" && effort !== "high") throw fail(`effort must be low, medium or high.`);
  const num = (name: string, fallback: number) => {
    const raw = meta.get(name);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw fail(`${name} must be a number.`);
    return n;
  };
  const bool = (name: string) => meta.get(name) === "true";
  const list = (name: string) => (meta.get(name) ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const system = sections.get("system");
  const prompt = sections.get("prompt");
  if (!system || !prompt) throw fail("needs a ## System and a ## Prompt section.");

  let schema: Record<string, unknown> | undefined;
  const schemaText = sections.get("schema");
  if (schemaText) {
    const json = schemaText.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    try {
      schema = JSON.parse(json);
    } catch {
      throw fail("the ## Schema section isn't valid JSON.");
    }
  }
  if (mode === "json" && !schema) throw fail("json mode needs a ## Schema section.");

  const vars = [...new Set([...`${system}\n${prompt}`.matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g)].map((m) => m[1]!))];
  return {
    key,
    version: num("version", 1),
    mode,
    effort,
    maxTokens: num("max_tokens", 800),
    metered: bool("metered"),
    cacheHours: num("cache_hours", 0),
    sensitive: bool("sensitive"),
    budgetMs: num("budget_seconds", 30) * 1000,
    prefer: list("prefer"),
    requiredKeys: list("required_keys"),
    system,
    prompt,
    schema,
    vars,
  };
}

/** Puts the values into {{name}} places. Strings go in as they are; anything else as JSON. */
export function fill(text: string, vars: Record<string, unknown>): string {
  return text.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_, name: string) => {
    const v = vars[name];
    return typeof v === "string" ? v : JSON.stringify(v, null, 2);
  });
}

const SOURCES = [pingTask, eventBriefTask, askStepTask];
const TASKS = new Map(SOURCES.map((s) => parseTask(s)).map((t) => [t.key, t]));

/** Adds a task at run time. For tests; real tasks are files in src/ai/tasks/ listed in SOURCES. */
export function registerTask(source: string): TaskDef {
  const task = parseTask(source);
  TASKS.set(task.key, task);
  return task;
}

export function getTask(key: string): TaskDef {
  const task = TASKS.get(key);
  if (!task) throw new Error(`Unknown AI task "${key}"`);
  return task;
}

export function taskKeys(): string[] {
  return [...TASKS.keys()];
}

/**
 * Reads the JSON object out of a reply. Models sometimes wrap it in ```json
 * fences or add a sentence before it, so take the outermost {...}.
 */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object in the reply");
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Checks a parsed answer against the task: an object, every required key
 * present, and each property of the schema of the right JSON type (strings
 * are strings, enums hold an allowed value...). Returns what's wrong, or null.
 */
export function checkShape(task: TaskDef, value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "the answer isn't a JSON object";
  const obj = value as Record<string, unknown>;
  for (const k of task.requiredKeys) if (!(k in obj)) return `"${k}" is missing`;
  const props = (task.schema?.properties ?? {}) as Record<string, { type?: string; enum?: unknown[]; maxLength?: number }>;
  for (const [k, spec] of Object.entries(props)) {
    if (!(k in obj)) continue;
    const v = obj[k];
    const type = Array.isArray(v) ? "array" : v === null ? "null" : typeof v === "number" && Number.isInteger(v) && spec.type === "integer" ? "integer" : typeof v;
    if (spec.type && spec.type !== type) return `"${k}" should be ${spec.type}, not ${type}`;
    if (spec.enum && !spec.enum.includes(v)) return `"${k}" must be one of ${spec.enum.join(", ")}`;
    if (spec.maxLength && typeof v === "string" && v.length > spec.maxLength) return `"${k}" is longer than ${spec.maxLength} characters`;
  }
  return null;
}
```

Why `.ts` files and not `.md` files: the backend runs inside the Next.js app (guide 03). Next.js bundles the code it imports, but a `.md` file read with `fs.readFileSync` at run time is not part of the bundle and isn't found after `next build`. A `.ts` file that exports the markdown as a string is bundled like any other code. The content is still plain markdown, readable on GitHub and editable by someone who doesn't write TypeScript.

How the parser works:

1. The front matter is the block between the first two `---` lines. Each line is `name: value`.
2. The rest is split on lines starting with `## `. Each section's title (lower-cased) becomes its name: `system`, `prompt`, `schema`.
3. The `## Schema` section's code fence is removed and the rest parsed as JSON. A json-mode task without a schema is refused when the app starts (an error in a task file is found at once, not in front of an organiser).
4. `vars` lists every `{{name}}` used, so `runTask` can refuse a call that forgets one.

`fill` puts values into `{{name}}` places: strings as they are, anything else as formatted JSON.

`extractJson` takes the outermost `{…}` of a reply, after removing a ```` ```json ```` fence if there is one. Models often add "Sure! Here it is:" around the JSON even when told not to.

`checkShape` is a small check of the answer against the task's schema: an object, required keys present, each property of the right type, enum values allowed, `maxLength` kept. It is deliberately simple (top-level properties only): Ivy's answers are flat objects. Its messages are written to be read by the model in the repair prompt ("\"focus\" must be one of headcount, pace, …").

`registerTask` exists for the tests, which add made-up tasks (a metered one, a cached one, a sensitive one). Real tasks are always files listed in `SOURCES`.

### E2. The `ping` task

Used by `ai:keys test` to check a key answers at all and can return JSON.

```ts
// backend/src/ai/tasks/ping.ts
/**
 * ping: the smallest possible task, used by `npm run ai:keys -- test` to check
 * that a key and model answer at all and can return JSON.
 */
export default `---
key: ping
version: 1
mode: json
effort: low
max_tokens: 50
metered: false
cache_hours: 0
budget_seconds: 30
required_keys: ok
---
## System
You check that a connection works. Reply with JSON only.

## Prompt
Reply with {"ok": true}.

## Schema
\`\`\`json
{
  "type": "object",
  "properties": { "ok": { "type": "boolean" } },
  "required": ["ok"],
  "additionalProperties": false
}
\`\`\`
`;
```

### E3. The `event_brief` task

```ts
// backend/src/ai/tasks/event-brief.ts
/**
 * event_brief: "Ivy's read" at the top of an event's Ivy section. The insight
 * engine (src/insights) has already worked out every number; this task only
 * puts the most useful ones into two or three plain sentences (D-66: our maths,
 * the AI's words). services/ivy-words.ts checks every number in the answer
 * against the facts, and throws the answer away if one was made up.
 */
export default `---
key: event_brief
version: 1
mode: json
effort: low
max_tokens: 400
metered: false
cache_hours: 12
budget_seconds: 25
required_keys: headline, body, focus
---
## System
You are Ivy, the assistant inside Iventis, an app event organisers in Nigeria use to run their events. You write short, plain notes that tell an organiser what matters most about their event right now and what to do about it.

Rules you never break:
- Use only the facts you are given. Never add a fact, a reason or a guess of your own.
- Every number you write must appear in the facts exactly as written there (the same digits, the same ₦ amounts, the same times). Never add, subtract, round or convert a number. If you want to compare two numbers, name both instead of working out the difference.
- Write for a busy organiser: plain English, short sentences, no jargon, no exclamation marks, no emoji, no hype words such as "amazing" or "exciting".
- Say what to do, not only what is true. The most useful action comes first.
- If a fact says there isn't enough history for something, leave that thing out rather than mention it.

## Prompt
Here are the facts Iventis worked out for the event "{{title}}":

{{facts}}

Write Ivy's read of this event:
- "headline": at most 9 words, the single most useful thing to know or do now.
- "body": 2 or 3 sentences, at most 60 words in all, with the action first.
- "focus": which part of the facts the organiser should open first: headcount, pace, door, radar, tickets or notes.

## Schema
\`\`\`json
{
  "type": "object",
  "properties": {
    "headline": { "type": "string", "maxLength": 80 },
    "body": { "type": "string", "maxLength": 420 },
    "focus": { "type": "string", "enum": ["headcount", "pace", "door", "radar", "tickets", "notes"] }
  },
  "required": ["headline", "body", "focus"],
  "additionalProperties": false
}
\`\`\`
`;
```

How the words were chosen:

- **Rules first, then the request.** Models follow rules best when the rules come before the material.
- "Every number you write must appear in the facts exactly as written" and "If you want to compare two numbers, name both instead of working out the difference": without these, models write "about 87 people won't come" (412 − 325). That sum is right here, but the number guard can't tell a right sum from a wrong one, and we promised organisers every number is ours. So we forbid sums, and the guard enforces it.
- "If a fact says there isn't enough history for something, leave that thing out": the facts only contain insights that are ready (Part G), so this is a second safety line.
- `cache_hours: 12`: the facts change slowly (sign-ups, days left), so the same facts are written up at most twice a day. When a fact changes (a new sign-up), the words differ, the cache key differs, and Ivy writes again.
- `budget_seconds: 25`: the read is streamed into the page (Part J), so it can take a while without holding anything up; but there is no point waiting longer than an organiser keeps a page open.

---

## Part F: allowance and spend: `allowance.ts`

```ts
// backend/src/ai/allowance.ts
/**
 * How much Ivy each workspace may use (D-65), and the controls on what the
 * paid keys may spend.
 *
 * Allowance: tasks marked "metered: true" (things an organiser asks Ivy to
 * do, such as writing a description) count towards a monthly allowance.
 * Ivy's own short notes (event_brief) are not metered: they are cached and
 * nobody asked for them, so they shouldn't use up someone's allowance.
 *   free plan  FREE_MONTHLY tasks a month
 *   paid plan  PAID_MONTHLY tasks a month (fair use)
 * A workspace_ai row can give one workspace a custom limit. Months are
 * calendar months in UTC. Only answers that worked are counted.
 *
 * Spend: each answer's cost is worked out from the key's price and the
 * tokens used. When today's spend on paid keys (UTC day) reaches the cap in
 * ai_controls, paid keys are skipped for the rest of the day; at 80% the
 * team gets one email that day (TEAM_ALERT_EMAIL).
 */
import { and, count, eq, gte, sum } from "drizzle-orm";
import { db } from "../db/client.ts";
import { aiCalls, aiControls, workspaceAi } from "../db/schema/index.ts";
import { env } from "../env.ts";
import { sendEmail } from "../email/index.ts";

export const FREE_MONTHLY = 30;
export const PAID_MONTHLY = 1000;
export const ALERT_AT = 0.8;

export type Allowance = {
  plan: "free" | "paid";
  limit: number;
  used: number;
  left: number;
  /** When the count starts again: the first moment of next month (UTC). */
  resetsAt: Date;
};

export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function dayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function allowanceFor(workspaceId: string, now = new Date()): Promise<Allowance> {
  const [row] = await db.select().from(workspaceAi).where(eq(workspaceAi.workspaceId, workspaceId));
  const plan = row?.plan === "paid" ? "paid" : "free";
  const limit = row?.monthlyLimit ?? (plan === "paid" ? PAID_MONTHLY : FREE_MONTHLY);
  const from = monthStart(now);
  const [{ n }] = (await db
    .select({ n: count() })
    .from(aiCalls)
    .where(and(eq(aiCalls.workspaceId, workspaceId), eq(aiCalls.metered, true), eq(aiCalls.status, "ok"), gte(aiCalls.createdAt, from)))) as [{ n: number }];
  const used = Number(n);
  return {
    plan,
    limit,
    used,
    left: Math.max(0, limit - used),
    resetsAt: new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1)),
  };
}

export type Controls = { paused: boolean; pausedReason: string | null; dailyPaidCapMicroUsd: number | null; alertedOn: string | null };

export async function getControls(): Promise<Controls> {
  const [row] = await db.select().from(aiControls).where(eq(aiControls.id, "global"));
  return row ?? { paused: false, pausedReason: null, dailyPaidCapMicroUsd: null, alertedOn: null };
}

export async function setControls(change: Partial<Omit<Controls, "alertedOn">>): Promise<Controls> {
  await db
    .insert(aiControls)
    .values({ id: "global", ...change })
    .onConflictDoUpdate({ target: aiControls.id, set: change });
  return getControls();
}

/** What paid keys have cost today (UTC), in millionths of a US dollar. */
export async function paidSpendToday(now = new Date()): Promise<number> {
  const [row] = await db
    .select({ total: sum(aiCalls.costMicroUsd) })
    .from(aiCalls)
    .where(and(eq(aiCalls.tier, "paid"), gte(aiCalls.createdAt, dayStart(now))));
  return Number(row?.total ?? 0);
}

/** Cost of one answer: prices are US cents per million tokens; the result is millionths of a dollar. */
export function costMicroUsd(inputTokens: number, outputTokens: number, priceInCents: number, priceOutCents: number): number {
  // tokens × cents ÷ 1,000,000 tokens = cents; × 10,000 = millionths of a dollar
  return Math.round((inputTokens * priceInCents + outputTokens * priceOutCents) / 100);
}

/** After a paid answer: the first time today's spend passes 80% of the cap, email the team once. */
export async function warnIfNearCap(now = new Date()): Promise<boolean> {
  const controls = await getControls();
  const cap = controls.dailyPaidCapMicroUsd;
  const today = dayStart(now).toISOString().slice(0, 10);
  if (!cap || controls.alertedOn === today) return false;
  const spent = await paidSpendToday(now);
  if (spent < cap * ALERT_AT) return false;
  await db.update(aiControls).set({ alertedOn: today }).where(eq(aiControls.id, "global"));
  const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
  if (!env.TEAM_ALERT_EMAIL) {
    console.warn(`[ai] Paid AI spend is ${dollars(spent)} of today's ${dollars(cap)} cap, but TEAM_ALERT_EMAIL isn't set: nobody was emailed.`);
    return false;
  }
  await sendEmail({
    kind: "ai_spend",
    to: env.TEAM_ALERT_EMAIL,
    subject: `Ivy has used ${Math.round((spent / cap) * 100)}% of today's paid AI cap`,
    text: [
      `Paid AI keys have cost ${dollars(spent)} today (UTC), against a daily cap of ${dollars(cap)}.`,
      "When the cap is reached, Ivy stops using paid keys until midnight UTC and relies on the free ones. Nothing else changes for organisers.",
      "To raise the cap: npm run ai:keys -- cap <dollars>. To see which keys answered: npm run ai:keys -- usage.",
    ].join("\n\n"),
  });
  return true;
}
```

Things to notice:

- **The allowance is counted from `ai_calls`**: rows of this workspace, `metered = true`, `status = 'ok'`, since the first of this month (UTC). There is no separate counter to keep in step. Failed calls never count: the organiser got nothing.
- Two requests at the same moment could both see "1 left" and both run. That is accepted: going one over a monthly allowance costs a few cents, and a lock on every Ivy call would cost more.
- **Sizes (D-76):** free 30 a month, paid 1,000 a month (fair use). The team can give one workspace a custom number (`ai:keys plan`). The paid plan's price and billing come with the billing work; for now the plan is set by the team.
- **`costMicroUsd`**: prices are cents per million tokens. `tokens × cents` is "cent-tokens"; ÷ 1,000,000 gives cents; × 10,000 gives millionths of a dollar. Together: ÷ 100. Example in the tests: 100 input tokens at 300 and 20 output tokens at 1500 → (30,000 + 30,000) ÷ 100 = 600, i.e. $0.0006.
- **`warnIfNearCap`** runs after each paid answer. It emails once per UTC day (it saves the day in `ai_controls.alerted_on` before sending). Without `TEAM_ALERT_EMAIL` it logs a warning instead, like the nightly checks (guide 22).

---

## Part G: the waterfall: `run.ts`

This is the heart of the guide. Read the comment at the top, then the code from `runTask` down.

```ts
// backend/src/ai/run.ts
/**
 * The waterfall: runTask(key, vars) is the only way Iventis asks an AI
 * anything.
 *
 *   1. Checks: is Ivy paused? Is any key set up? For metered tasks, is the
 *      workspace within its per-minute limit and monthly allowance?
 *   2. Cache: the same task with the same words was answered recently, so
 *      return that answer.
 *   3. Order the keys: free keys first, then paid; a benched key (one that was
 *      rate limited) after every key that isn't, but never dropped. Within a
 *      group: the task's preferred providers, then the key's position.
 *   4. Walk the keys. The first good answer wins. Each key gets its own time
 *      limit, but the whole walk must finish within the task's budget, and
 *      when there are paid keys some of the budget is kept back for them
 *      (the "paid reserve"), so slow free keys can't use all the time and
 *      leave the reliable paid key none.
 *   5. A JSON answer that can't be read, or has the wrong shape, gets one
 *      repair try on the same key ("your reply couldn't be used because...").
 *   6. Every attempt is written down (ai_calls.attempts), with tokens and cost.
 *
 * Callers only handle AppErrors: IvyUnavailable (503) when no key could
 * answer, ivy_allowance_used (422) and rate_limited (429).
 */
import { createHash } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { aiCache, aiCalls, aiCredentials, type AiAttempt } from "../db/schema/index.ts";
import { AppError, errors } from "../api/errors.ts";
import { consume } from "../api/rate-limit.ts";
import { decryptSecret } from "../lib/secrets.ts";
import { newId } from "../lib/id.ts";
import { generate } from "./adapters.ts";
import { allowanceFor, costMicroUsd, getControls, paidSpendToday, warnIfNearCap } from "./allowance.ts";
import { IvyUnavailable, ProviderError } from "./errors.ts";
import { checkShape, extractJson, fill, getTask, type TaskDef } from "./tasks.ts";

/** Metered tasks one workspace may start per minute. */
export const PER_MINUTE = 10;
/** A rate-limited key with no "retry after" is benched this long. */
export const DEFAULT_BENCH_SECONDS = 15 * 60;
/** A key the provider rejected (wrong, revoked, out of credit) is benched this long. */
export const REJECTED_BENCH_SECONDS = 60 * 60;
/** A key isn't started with less time than this left. */
export const MIN_ATTEMPT_MS = 1500;

type Credential = typeof aiCredentials.$inferSelect;

export type RunOptions = {
  workspaceId?: string | null;
  userId?: string | null;
  now?: Date;
  /**
   * An extra check on the answer, after its shape is right: return what's
   * wrong, or null. A failed check counts as a bad answer (the key gets its
   * one repair try, then the next key is tried).
   */
  check?: (output: unknown) => string | null;
  /** Use only this key and skip the cache (`ai:keys test`). */
  onlyCredentialId?: string;
  /** Overrides the task's time budget (tests). */
  budgetMs?: number;
  /**
   * Overrides the task's "metered". Ask Ivy runs several steps for one
   * question and meters only the first, so one question is one request.
   */
  metered?: boolean;
};

export type RunResult<T> = {
  output: T;
  provider: string;
  model: string;
  cached: boolean;
  callId: string | null;
  attempts: AiAttempt[];
};

export async function runTask<T = unknown>(key: string, vars: Record<string, unknown>, opts: RunOptions = {}): Promise<RunResult<T>> {
  const task = getTask(key);
  const missing = task.vars.filter((v) => vars[v] === undefined);
  if (missing.length) throw new Error(`Task "${key}" needs ${missing.join(", ")}`);
  const now = opts.now ?? new Date();

  // 1. Checks
  const controls = await getControls();
  if (controls.paused && !opts.onlyCredentialId) throw new IvyUnavailable("paused");

  const keys = opts.onlyCredentialId
    ? await db.select().from(aiCredentials).where(eq(aiCredentials.id, opts.onlyCredentialId))
    : await db.select().from(aiCredentials).where(eq(aiCredentials.enabled, true));
  const usable = task.sensitive ? keys.filter((k) => k.tier === "paid") : keys;
  if (usable.length === 0) throw new IvyUnavailable("not_configured");

  const metered = (opts.metered ?? task.metered) && !!opts.workspaceId && !opts.onlyCredentialId;
  if (metered) {
    const limit = await consume(`ivy:${opts.workspaceId}`, { max: PER_MINUTE, window: 60 });
    if (!limit.allowed) throw errors.rateLimited(limit.resetSeconds);
    const allowance = await allowanceFor(opts.workspaceId!, now);
    if (allowance.left <= 0) {
      throw new AppError(422, "ivy_allowance_used", `You've used this month's ${allowance.limit} Ivy requests. They start again on ${allowance.resetsAt.toISOString().slice(0, 10)}.`, {
        limit: allowance.limit,
        resetsAt: allowance.resetsAt.toISOString(),
      });
    }
  }

  const system = fill(task.system, vars);
  const prompt = fill(task.prompt, vars);

  // 2. Cache
  const cacheKey = createHash("sha256").update(`${task.key}\n${task.version}\n${system}\n${prompt}`).digest("hex");
  if (task.cacheHours > 0 && !opts.onlyCredentialId) {
    const [hit] = await db.select().from(aiCache).where(and(eq(aiCache.key, cacheKey), gt(aiCache.expiresAt, now)));
    if (hit) return { output: hit.output as T, provider: hit.provider, model: hit.model, cached: true, callId: null, attempts: [] };
  }

  // 3. Order
  const ordered = orderKeys(usable, task.prefer, now);
  const cap = controls.dailyPaidCapMicroUsd;
  const paidStopped = cap !== null && !opts.onlyCredentialId && (await paidSpendToday(now)) >= cap;
  // Paid keys not tried yet: while there are any, part of the budget is kept for them.
  const paidLeft = new Set(paidStopped ? [] : ordered.filter((k) => k.tier === "paid"));
  const budgetMs = opts.budgetMs ?? task.budgetMs;
  const reserveMs = () => (paidLeft.size ? Math.min(Math.max(...[...paidLeft].map((k) => k.timeoutMs)), budgetMs / 2) : 0);

  // 4. Walk
  const started = Date.now();
  const deadline = started + budgetMs;
  const attempts: AiAttempt[] = [];
  for (const cred of ordered) {
    const base = { credentialId: cred.id, provider: cred.provider, model: cred.model, tier: cred.tier as "free" | "paid" };
    if (cred.tier === "paid" && paidStopped) {
      attempts.push({ ...base, outcome: "skipped_budget", ms: 0 });
      continue;
    }
    paidLeft.delete(cred);
    const available = deadline - Date.now() - (cred.tier === "free" ? reserveMs() : 0);
    if (available < MIN_ATTEMPT_MS) {
      attempts.push({ ...base, outcome: "skipped_time", ms: 0 });
      continue;
    }
    const timeoutMs = Math.min(cred.timeoutMs, available);
    const t0 = Date.now();
    try {
      const answer = await askOnce(task, cred, system, prompt, timeoutMs, deadline, opts.check);
      const ms = Date.now() - t0;
      attempts.push({ ...base, outcome: "ok", ms, ...(answer.repaired ? { repaired: true } : {}) });
      return await succeed<T>(task, cred, answer, attempts, { cacheKey, metered, opts, now, totalMs: Date.now() - started });
    } catch (error) {
      const ms = Date.now() - t0;
      const failure = error instanceof ProviderError ? error : null;
      const outcome = error instanceof BadOutput ? "bad_output" : (failure?.kind ?? "server");
      const message = error instanceof Error ? error.message : String(error);
      attempts.push({ ...base, outcome, ms, error: message.slice(0, 300) });
      await noteFailure(cred, outcome, message, failure?.retryAfterSeconds, now);
    }
  }

  // 6. Nobody answered
  const overBudget = paidStopped && ordered.some((k) => k.tier === "paid");
  await db.insert(aiCalls).values({
    id: newId("aic"),
    workspaceId: opts.workspaceId ?? null,
    userId: opts.userId ?? null,
    task: task.key,
    status: overBudget ? "over_budget" : "unavailable",
    metered,
    ms: Date.now() - started,
    attempts,
  });
  throw new IvyUnavailable(overBudget ? "over_budget" : "all_failed", attempts);
}

/**
 * The order keys are tried in: free before paid, rate-limited ("benched")
 * keys after all others; within a group, the task's preferred providers
 * first, then the team's chosen position.
 */
export function orderKeys<K extends Pick<Credential, "tier" | "position" | "provider" | "benchedUntil">>(keys: K[], prefer: string[], now: Date): K[] {
  const group = (k: K) => (k.benchedUntil && k.benchedUntil > now ? 2 : 0) + (k.tier === "paid" ? 1 : 0);
  const preferRank = (k: K) => {
    const i = prefer.indexOf(k.provider);
    return i === -1 ? prefer.length : i;
  };
  return [...keys].sort((a, b) => group(a) - group(b) || preferRank(a) - preferRank(b) || a.position - b.position);
}

class BadOutput extends Error {}

type Answer = { output: unknown; inputTokens: number; outputTokens: number; repaired: boolean };

/** One key: ask, check the answer, and if it can't be used, ask once more saying why. */
async function askOnce(
  task: TaskDef,
  cred: Credential,
  system: string,
  prompt: string,
  timeoutMs: number,
  deadline: number,
  check: RunOptions["check"],
): Promise<Answer> {
  const key = { provider: cred.provider, model: cred.model, apiKey: decryptSecret(cred.secret), baseUrl: cred.baseUrl };
  const request = { system, json: task.mode === "json", schema: task.schema, maxTokens: task.maxTokens, effort: task.effort };

  const first = await generate(key, { ...request, prompt, timeoutMs });
  let inputTokens = first.inputTokens;
  let outputTokens = first.outputTokens;
  let problem = readAnswer(task, first.text, check);
  if (problem.ok) return { output: problem.value, inputTokens, outputTokens, repaired: false };

  // 5. One repair try, if there's time
  const left = Math.min(cred.timeoutMs, deadline - Date.now());
  if (left < MIN_ATTEMPT_MS) throw new BadOutput(problem.why);
  const repairPrompt = `${prompt}\n\nYour previous reply could not be used because ${problem.why}. Here it is:\n${first.text.slice(0, 2000)}\n\nReply again, following every rule${task.mode === "json" ? ", with ONLY the corrected JSON object" : ""}.`;
  const second = await generate(key, { ...request, prompt: repairPrompt, timeoutMs: left });
  inputTokens += second.inputTokens;
  outputTokens += second.outputTokens;
  problem = readAnswer(task, second.text, check);
  if (problem.ok) return { output: problem.value, inputTokens, outputTokens, repaired: true };
  throw new BadOutput(problem.why);
}

function readAnswer(task: TaskDef, text: string, check: RunOptions["check"]): { ok: true; value: unknown } | { ok: false; why: string } {
  let value: unknown = text.trim();
  if (task.mode === "json") {
    try {
      value = extractJson(text);
    } catch {
      return { ok: false, why: "it wasn't a valid JSON object" };
    }
    const shape = checkShape(task, value);
    if (shape) return { ok: false, why: shape };
  }
  const extra = check?.(value);
  if (extra) return { ok: false, why: extra };
  return { ok: true, value };
}

async function succeed<T>(
  task: TaskDef,
  cred: Credential,
  answer: Answer,
  attempts: AiAttempt[],
  ctx: { cacheKey: string; metered: boolean; opts: RunOptions; now: Date; totalMs: number },
): Promise<RunResult<T>> {
  const callId = newId("aic");
  await db.insert(aiCalls).values({
    id: callId,
    workspaceId: ctx.opts.workspaceId ?? null,
    userId: ctx.opts.userId ?? null,
    task: task.key,
    status: "ok",
    metered: ctx.metered,
    credentialId: cred.id,
    provider: cred.provider,
    model: cred.model,
    tier: cred.tier,
    inputTokens: answer.inputTokens,
    outputTokens: answer.outputTokens,
    costMicroUsd: costMicroUsd(answer.inputTokens, answer.outputTokens, cred.priceInCents, cred.priceOutCents),
    ms: ctx.totalMs,
    attempts,
  });
  // A key that answers is no longer benched.
  await db.update(aiCredentials).set({ lastOkAt: ctx.now, benchedUntil: null, benchReason: null }).where(eq(aiCredentials.id, cred.id));

  if (task.cacheHours > 0 && !ctx.opts.onlyCredentialId) {
    const expiresAt = new Date(ctx.now.getTime() + task.cacheHours * 3600_000);
    await db
      .insert(aiCache)
      .values({ key: ctx.cacheKey, task: task.key, output: answer.output, provider: cred.provider, model: cred.model, expiresAt })
      .onConflictDoUpdate({ target: aiCache.key, set: { output: answer.output, provider: cred.provider, model: cred.model, createdAt: ctx.now, expiresAt } });
    // Now and then, clear out old answers so the table stays small.
    if (Math.random() < 0.01) db.execute(sql`delete from ai_cache where expires_at < now()`).catch(() => {});
  }
  if (cred.tier === "paid") await warnIfNearCap(ctx.now).catch((e) => console.error("[ai] spend warning failed:", e));

  return { output: answer.output as T, provider: cred.provider, model: cred.model, cached: false, callId, attempts };
}

/** Remembers the failure on the key, and benches it when it was rate limited or rejected. */
async function noteFailure(cred: Credential, outcome: string, message: string, retryAfterSeconds: number | undefined, now: Date) {
  let benchedUntil: Date | undefined;
  if (outcome === "rate_limit") {
    const seconds = Math.min(24 * 3600, Math.max(5, retryAfterSeconds ?? DEFAULT_BENCH_SECONDS));
    benchedUntil = new Date(now.getTime() + seconds * 1000);
  } else if (outcome === "key_rejected") {
    benchedUntil = new Date(now.getTime() + REJECTED_BENCH_SECONDS * 1000);
  }
  await db
    .update(aiCredentials)
    .set({
      lastError: `${outcome}: ${message}`.slice(0, 500),
      lastErrorAt: now,
      ...(benchedUntil ? { benchedUntil, benchReason: outcome } : {}),
    })
    .where(eq(aiCredentials.id, cred.id));
  if (benchedUntil) {
    console.warn(`[ai] ${cred.provider}/${cred.model} (${cred.id}) benched until ${benchedUntil.toISOString()}: ${outcome}`);
  }
}

/** Is any key set up and Ivy not paused? ("configured" is not "working": a configured key can still fail.) */
export async function ivyConfigured(): Promise<boolean> {
  const controls = await getControls();
  if (controls.paused) return false;
  const [row] = await db.select({ id: aiCredentials.id }).from(aiCredentials).where(eq(aiCredentials.enabled, true)).limit(1);
  return !!row;
}
```

Walk through it with an example: free keys Groq (#1) and Gemini (#2), a paid Claude key with a 20-second timeout, a task with a 25-second budget.

1. **Checks.** Not paused; three enabled keys; `event_brief` is not metered, so no allowance check.
2. **Cache.** The key is a SHA-256 of task, version, filled system text and filled prompt. Not found.
3. **Order.** `orderKeys` sorts by group (0 free, 1 paid, 2 benched free, 3 benched paid), then preferred providers, then position: Groq, Gemini, Claude.
4. **Reserve.** Untried paid keys: Claude. `reserveMs = min(20,000, 25,000 / 2) = 12,500`.
5. **Groq.** Available time = 25,000 − 0 − 12,500 = 12,500 ms. Groq answers 429 "Please try again in 7.66s" after 200 ms. Attempt `rate_limit`; Groq is benched for 7.66 s (raised to the 5-second minimum if smaller).
6. **Gemini.** Available ≈ 12,300 ms. It answers JSON whose headline has a number that isn't in the facts. The number guard (`check`) says so; one repair try: the same prompt plus "Your previous reply could not be used because it contains numbers that are not in the facts (87)…". The repair answer passes. Attempt `ok`, `repaired: true`.
7. **Success.** One `ai_calls` row (both tries' tokens added up), Gemini's key `last_ok_at` set and bench cleared, the answer cached for 12 hours.

If Gemini had also failed, Claude would have started with all the time left (≈ 12 s); the reserve stops applying once the paid key is being tried (`paidLeft.delete(cred)` happens before the time is worked out).

Things to notice:

- **Why the reserve.** Free tiers are often slow when busy. Without a reserve, two slow free keys could use the whole budget and the reliable paid key would never be asked. With it, organisers get an answer, and we only pay when the free keys didn't manage.
- **Why benched keys are tried last but not removed.** If every key is benched (a busy hour), trying them anyway is better than answering "unavailable" without asking anyone. A bench that has ended no longer counts: no clean-up job is needed.
- **`MIN_ATTEMPT_MS` (1.5 s).** Starting a call with less time than that left only wastes a request against the provider's limits. Such keys get the attempt `skipped_time`.
- **The repair uses the same key** and only if time is left. Its prompt shows the model its own reply and says what was wrong; that fixes most mistakes in one go.
- **`sensitive: true` tasks only use paid keys.** Free tiers may keep what they are sent to improve their models. No task is sensitive yet; slice 18 (Ask Ivy, which sees guest names) will be.
- **`onlyCredentialId`** is for `ai:keys test`: one key, no cache, works while paused, not metered.
- **`ivyConfigured()`** answers "is any key set up and Ivy not paused?", which is not the same as "is it working". Later features use it to decide whether to show an Ivy button at all.

---

## Part H: managing keys

### H1. `keys.ts`

```ts
// backend/src/ai/keys.ts
/**
 * Managing the AI keys (used by scripts/ai-keys.ts, the team's command-line
 * tool; there is no web page for it: organisers never see or bring keys).
 *
 * Keys are stored encrypted. listKeys() never returns a key, only its last 4
 * characters.
 */
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { aiCalls, aiCredentials } from "../db/schema/index.ts";
import { encryptSecret } from "../lib/secrets.ts";
import { newId } from "../lib/id.ts";
import { isProvider, PROVIDER_IDS } from "./providers.ts";
import { runTask } from "./run.ts";

export type NewKey = {
  provider: string;
  model: string;
  apiKey: string;
  tier: "free" | "paid";
  label?: string | null;
  baseUrl?: string | null;
  timeoutMs?: number;
  priceInCents?: number;
  priceOutCents?: number;
};

export async function addKey(input: NewKey) {
  if (!isProvider(input.provider)) throw new Error(`Unknown provider "${input.provider}". Use one of: ${PROVIDER_IDS.join(", ")}`);
  if (input.tier !== "free" && input.tier !== "paid") throw new Error('tier must be "free" or "paid"');
  const apiKey = input.apiKey.trim();
  if (apiKey.length < 8) throw new Error("That key is too short to be real.");
  if (!input.model.trim()) throw new Error("A model id is needed (as the provider spells it).");
  if (input.baseUrl && !/^https?:\/\//.test(input.baseUrl)) throw new Error("base url must start with http:// or https://");

  // New keys go to the end of their tier.
  const [last] = await db
    .select({ position: aiCredentials.position })
    .from(aiCredentials)
    .where(eq(aiCredentials.tier, input.tier))
    .orderBy(desc(aiCredentials.position))
    .limit(1);
  const row = {
    id: newId("aik"),
    provider: input.provider,
    model: input.model.trim(),
    label: input.label ?? null,
    tier: input.tier,
    position: (last?.position ?? 0) + 1,
    secret: encryptSecret(apiKey),
    keyLast4: apiKey.slice(-4),
    baseUrl: input.baseUrl ?? null,
    timeoutMs: input.timeoutMs ?? 20000,
    priceInCents: input.priceInCents ?? 0,
    priceOutCents: input.priceOutCents ?? 0,
  };
  await db.insert(aiCredentials).values(row);
  return row.id;
}

export async function listKeys() {
  const rows = await db.select().from(aiCredentials).orderBy(asc(aiCredentials.tier), asc(aiCredentials.position));
  // "free" sorts before "paid" alphabetically, which is also the order they're tried in.
  return rows.map(({ secret: _secret, ...rest }) => rest);
}

/** Moves a key to a new position within its tier; the others shift to make room. */
export async function moveKey(id: string, position: number) {
  const [key] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, id));
  if (!key) throw new Error(`No key ${id}`);
  const same = await db.select().from(aiCredentials).where(eq(aiCredentials.tier, key.tier)).orderBy(asc(aiCredentials.position));
  const others = same.filter((k) => k.id !== id);
  const at = Math.max(0, Math.min(others.length, position - 1));
  const order = [...others.slice(0, at), key, ...others.slice(at)];
  await db.transaction(async (tx) => {
    for (const [i, k] of order.entries()) await tx.update(aiCredentials).set({ position: i + 1 }).where(eq(aiCredentials.id, k.id));
  });
}

export async function setEnabled(id: string, enabled: boolean) {
  const done = await db.update(aiCredentials).set({ enabled }).where(eq(aiCredentials.id, id)).returning({ id: aiCredentials.id });
  if (!done.length) throw new Error(`No key ${id}`);
}

/** Takes a key off the bench now (e.g. after topping up credit). */
export async function unbench(id: string) {
  await db.update(aiCredentials).set({ benchedUntil: null, benchReason: null }).where(eq(aiCredentials.id, id));
}

export async function removeKey(id: string) {
  const done = await db.delete(aiCredentials).where(eq(aiCredentials.id, id)).returning({ id: aiCredentials.id });
  if (!done.length) throw new Error(`No key ${id}`);
}

/** Asks one key the "ping" task. Works even when Ivy is paused or the key is disabled. */
export async function testKey(id: string): Promise<{ ok: boolean; ms: number; detail: string }> {
  const t0 = Date.now();
  try {
    const result = await runTask("ping", {}, { onlyCredentialId: id });
    return { ok: true, ms: Date.now() - t0, detail: `answered ${JSON.stringify(result.output)}${result.attempts[0]?.repaired ? " (after one repair)" : ""}` };
  } catch (error) {
    const attempt = (error as { attempts?: { outcome: string; error?: string }[] }).attempts?.[0];
    return { ok: false, ms: Date.now() - t0, detail: attempt ? `${attempt.outcome}: ${attempt.error ?? ""}` : (error as Error).message };
  }
}

/** Per key, since a given time: answers, failures, tokens and cost. */
export async function usageSince(from: Date) {
  const rows = await db
    .select({
      provider: aiCalls.provider,
      model: aiCalls.model,
      tier: aiCalls.tier,
      status: aiCalls.status,
      calls: sql<number>`count(*)::int`,
      inputTokens: sql<number>`coalesce(sum(${aiCalls.inputTokens}), 0)::int`,
      outputTokens: sql<number>`coalesce(sum(${aiCalls.outputTokens}), 0)::int`,
      costMicroUsd: sql<number>`coalesce(sum(${aiCalls.costMicroUsd}), 0)::int`,
      avgMs: sql<number>`coalesce(avg(${aiCalls.ms}), 0)::int`,
    })
    .from(aiCalls)
    .where(and(gte(aiCalls.createdAt, from)))
    .groupBy(aiCalls.provider, aiCalls.model, aiCalls.tier, aiCalls.status);
  return rows;
}
```

- `addKey` checks the provider, tier, model and address before saving, and puts the new key at the end of its tier.
- `listKeys` removes `secret` from every row. Nothing that lists keys can leak one.
- `moveKey` renumbers the whole tier in one transaction, so positions stay 1, 2, 3… with no gaps or duplicates.
- `testKey` runs `ping` on one key. A key that answers comes off the bench (Part G, step 7), which is how the team clears a key after topping up its credit.

### H2. The team's command: `scripts/ai-keys.ts`

```ts
// backend/scripts/ai-keys.ts
/**
 * The team's tool for Ivy's AI keys. Run from backend/:
 *
 *   npm run ai:keys -- providers                     the ten providers and where to get keys
 *   npm run ai:keys -- list                          keys in the order Ivy tries them
 *   npm run ai:keys -- add <provider> <model> <free|paid> [--label "..."] [--timeout 20] [--price-in 25] [--price-out 125] [--base-url https://...]
 *                                                    the key itself is asked for (typed or piped in), never put on the command line
 *   npm run ai:keys -- test <id|all>                 ask the key(s) a tiny question
 *   npm run ai:keys -- move <id> <position>          change the order within the key's tier
 *   npm run ai:keys -- disable <id> | enable <id> | unbench <id> | remove <id>
 *   npm run ai:keys -- pause [reason] | resume       the off switch for all of Ivy's writing
 *   npm run ai:keys -- cap <dollars|none>            most the paid keys may spend per day (UTC)
 *   npm run ai:keys -- plan <workspace-slug> <free|paid> [monthly-limit]
 *   npm run ai:keys -- usage [days]                  answers, failures, tokens and cost per key
 *
 * Prices are US cents per million tokens (input and output), from the
 * provider's price page; free-tier keys are 0.
 */
import { createInterface } from "node:readline/promises";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.ts";
import { workspace, workspaceAi } from "../src/db/schema/index.ts";
import { PROVIDERS, PROVIDER_IDS } from "../src/ai/providers.ts";
import { addKey, listKeys, moveKey, removeKey, setEnabled, testKey, unbench, usageSince } from "../src/ai/keys.ts";
import { getControls, paidSpendToday, setControls, FREE_MONTHLY, PAID_MONTHLY } from "../src/ai/allowance.ts";

const [command, ...rest] = process.argv.slice(2);

function flag(name: string): string | undefined {
  const i = rest.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const value = rest[i + 1];
  rest.splice(i, 2);
  return value;
}

async function readKey(): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    return data.trim();
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Paste the API key and press Enter: ");
  rl.close();
  return answer.trim();
}

const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(4)}`;

async function main() {
  switch (command) {
    case "providers": {
      for (const id of PROVIDER_IDS) console.log(`${id.padEnd(11)} ${PROVIDERS[id].name.padEnd(20)} keys: ${PROVIDERS[id].keysAt}`);
      return;
    }
    case "list": {
      const keys = await listKeys();
      const controls = await getControls();
      if (controls.paused) console.log(`IVY IS PAUSED${controls.pausedReason ? `: ${controls.pausedReason}` : ""}\n`);
      if (!keys.length) return console.log("No keys yet. Add one with: npm run ai:keys -- add <provider> <model> <free|paid>");
      const now = new Date();
      for (const k of keys) {
        const bench = k.benchedUntil && k.benchedUntil > now ? ` BENCHED until ${k.benchedUntil.toISOString().slice(11, 16)} UTC (${k.benchReason})` : "";
        console.log(
          `${k.tier} #${k.position}  ${k.id}  ${k.provider}/${k.model}  …${k.keyLast4}  ${k.timeoutMs / 1000}s${k.enabled ? "" : "  DISABLED"}${bench}${k.label ? `  "${k.label}"` : ""}`,
        );
        if (k.lastErrorAt) console.log(`        last error ${k.lastErrorAt.toISOString().slice(0, 16)}: ${k.lastError}`);
      }
      const cap = controls.dailyPaidCapMicroUsd;
      console.log(`\nPaid spend today: ${dollars(await paidSpendToday())}${cap ? ` of a ${dollars(cap)} cap` : " (no cap)"}`);
      return;
    }
    case "add": {
      const label = flag("label");
      const timeout = flag("timeout");
      const priceIn = flag("price-in");
      const priceOut = flag("price-out");
      const baseUrl = flag("base-url");
      const [provider, model, tier] = rest;
      if (!provider || !model || !tier) throw new Error("Usage: add <provider> <model> <free|paid> [--label ...] [--timeout seconds] [--price-in cents] [--price-out cents] [--base-url url]");
      const apiKey = await readKey();
      const id = await addKey({
        provider,
        model,
        tier: tier as "free" | "paid",
        apiKey,
        label: label ?? null,
        baseUrl: baseUrl ?? null,
        timeoutMs: timeout ? Number(timeout) * 1000 : undefined,
        priceInCents: priceIn ? Number(priceIn) : undefined,
        priceOutCents: priceOut ? Number(priceOut) : undefined,
      });
      console.log(`Added ${id}. Testing it...`);
      const result = await testKey(id);
      console.log(result.ok ? `Works (${result.ms} ms): ${result.detail}` : `Didn't work: ${result.detail}\nThe key is saved; fix and test again, or remove it.`);
      return;
    }
    case "test": {
      const target = rest[0];
      if (!target) throw new Error("Usage: test <id|all>");
      const ids = target === "all" ? (await listKeys()).map((k) => k.id) : [target];
      for (const id of ids) {
        const r = await testKey(id);
        console.log(`${id}  ${r.ok ? "OK  " : "FAIL"}  ${r.ms} ms  ${r.detail}`);
      }
      return;
    }
    case "move":
      await moveKey(rest[0]!, Number(rest[1]));
      return console.log("Moved.");
    case "disable":
      await setEnabled(rest[0]!, false);
      return console.log("Disabled: Ivy won't use it until you enable it again.");
    case "enable":
      await setEnabled(rest[0]!, true);
      return console.log("Enabled.");
    case "unbench":
      await unbench(rest[0]!);
      return console.log("Off the bench.");
    case "remove":
      await removeKey(rest[0]!);
      return console.log("Removed.");
    case "pause":
      await setControls({ paused: true, pausedReason: rest.join(" ") || null });
      return console.log("Ivy's writing is paused. Organisers still see all of Ivy's numbers, just not the written notes; nothing else changes.");
    case "resume":
      await setControls({ paused: false, pausedReason: null });
      return console.log("Ivy's writing is back on.");
    case "cap": {
      const v = rest[0];
      if (!v) throw new Error("Usage: cap <dollars|none>");
      await setControls({ dailyPaidCapMicroUsd: v === "none" ? null : Math.round(Number(v) * 1_000_000) });
      return console.log(v === "none" ? "No daily cap on paid keys." : `Paid keys may spend up to $${Number(v).toFixed(2)} a day (UTC).`);
    }
    case "plan": {
      const [slug, plan, limit] = rest;
      if (!slug || (plan !== "free" && plan !== "paid")) throw new Error("Usage: plan <workspace-slug> <free|paid> [monthly-limit]");
      const [ws] = await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.slug, slug));
      if (!ws) throw new Error(`No workspace with the slug "${slug}"`);
      const monthlyLimit = limit ? Number(limit) : null;
      await db
        .insert(workspaceAi)
        .values({ workspaceId: ws.id, plan, monthlyLimit })
        .onConflictDoUpdate({ target: workspaceAi.workspaceId, set: { plan, monthlyLimit } });
      return console.log(`${slug} is on the ${plan} plan: ${monthlyLimit ?? (plan === "paid" ? PAID_MONTHLY : FREE_MONTHLY)} Ivy requests a month.`);
    }
    case "usage": {
      const days = Number(rest[0] ?? 7);
      const rows = await usageSince(new Date(Date.now() - days * 86400_000));
      if (!rows.length) return console.log(`Nothing in the last ${days} days.`);
      for (const r of rows) {
        console.log(
          `${(r.provider ?? "(none answered)").padEnd(11)} ${(r.model ?? "").padEnd(28)} ${(r.tier ?? "").padEnd(5)} ${r.status.padEnd(12)} ${String(r.calls).padStart(5)} calls  ${r.inputTokens + r.outputTokens} tokens  ${dollars(r.costMicroUsd)}  avg ${r.avgMs} ms`,
        );
      }
      return;
    }
    default:
      console.log("Commands: providers, list, add, test, move, disable, enable, unbench, remove, pause, resume, cap, plan, usage (see the top of scripts/ai-keys.ts)");
  }
}

// Close the database connections, then let Node leave by itself once the last socket has
// closed: calling process.exit() while one is still closing crashes Node on Windows.
let code = 0;
try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  code = 1;
}
await pool.end();
process.exitCode = code;
```

Add it to `backend/package.json`'s scripts:

```json
"ai:keys": "node --env-file-if-exists=../.env scripts/ai-keys.ts"
```

Things to notice:

- **The key is never put on the command line.** A command line is saved in the shell's history and is visible to other programs on the machine. `add` asks for the key (paste and Enter), or reads it from a pipe (`printf '%s' "$KEY" | npm run ai:keys -- add …`).
- **`pool.end()` before `process.exit`.** On Windows, exiting while database connections are still open can crash Node with `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` after the work is done. The other scripts (guide 15) end the same way.
- `add` tests the key straight away, so a typo in the model id shows up at once.

---

## Part I: Ivy's read and the API

### I1. Facts, the number guard and the brief: `services/ivy-words.ts`

```ts
// backend/src/services/ivy-words.ts
/**
 * Ivy's words: the AI writes, Iventis does the maths (D-66).
 *
 * eventBrief() turns an event's insights (services/insights.ts) into a short
 * list of facts, already worked out and written the way an organiser reads
 * them (₦15,000, 09:30, 86%), and asks the AI (task event_brief) for a
 * headline and two or three sentences.
 *
 * The number guard: every number in the AI's answer must be one of the
 * numbers in the facts. An answer with a number that isn't there (a sum the
 * model did itself, a rounded figure, a made-up one) is rejected; the
 * waterfall asks once more and then moves to the next key. So Ivy never
 * shows an organiser a number Iventis didn't work out.
 *
 * Ivy's read is optional: if AI isn't set up or every key fails, the event
 * page simply shows the insight cards without it.
 */
import type { WorkspaceContext } from "../api/context.ts";
import { IvyUnavailable } from "../ai/errors.ts";
import { runTask } from "../ai/run.ts";
import { allowanceFor } from "../ai/allowance.ts";
import type { EventInsightsDto, IvyBriefDto } from "../schemas/insights.ts";
import { eventInsights } from "./insights.ts";
import { findEventRow } from "./events.ts";

export type IvyBrief = IvyBriefDto;
type Focus = Extract<IvyBriefDto, { status: "ready" }>["focus"];

const SYMBOL: Record<string, string> = { NGN: "₦", USD: "$", GBP: "£", EUR: "€", GHS: "GH₵", KES: "KSh" };

export function money(minor: number, currency: string): string {
  const major = minor / 100;
  const amount = major.toLocaleString("en-US", { maximumFractionDigits: Number.isInteger(major) ? 0 : 2 });
  return SYMBOL[currency] ? `${SYMBOL[currency]}${amount}` : `${currency} ${amount}`;
}

/** The insights as plain facts, only the parts that are ready. Numbers are written exactly as Ivy may repeat them. */
export function factsFromInsights(ins: EventInsightsDto): string[] {
  const facts: string[] = [];
  const h = ins.headcount;
  if (h.status === "ready") {
    facts.push(
      `headcount: ${h.registered} people hold a place; from past events, expect ${h.low} to ${h.high} to come (most likely ${h.expected}). Plan food and seats for ${h.planFor}. Expected show rate ${h.showRate}%.`,
    );
    if (h.lastEvent) facts.push(`headcount: at the last event, "${h.lastEvent.title}", ${h.lastEvent.showRate}% of those registered came.`);
  }
  const p = ins.pace;
  if (p.status === "ready") {
    const verdict = { behind: "behind", on_track: "on track", ahead: "ahead" }[p.verdict];
    facts.push(
      `pace: ${p.daysLeft} days before the event, ${p.signups} have signed up. "${p.compared.title}" had ${p.compared.atThisPoint} at this point and ended with ${p.compared.final}, so this event is ${verdict} (${p.compared.changePct}% compared with it). Expected final sign-ups: ${p.projectedLow} to ${p.projectedHigh}.${p.capacity ? ` Capacity is ${p.capacity}.` : ""}`,
    );
    if (p.page) facts.push(`pace: the event page had ${p.page.visits} visits and ${p.page.signups} sign-ups (${p.page.rate}% of visits).${p.page.comparedRate !== null ? ` The compared event's page converted ${p.page.comparedRate}%.` : ""}`);
    for (const d of p.differences) facts.push(`pace: the ${d.what} is ${d.now} now; it was ${d.then} at "${p.compared.title}".`);
  } else if (p.status === "too_early") {
    facts.push(`pace: ${p.daysLeft} days before the event it is too early to compare sign-ups.`);
  }
  const d = ins.door;
  if (d.status === "ready") {
    facts.push(
      `door: expect ${d.expectedArrivals} arrivals; most arrive between ${d.rush.from} and ${d.rush.to}. Have ${d.peakStaff} people checking in at the peak${d.oneEnoughFrom ? `; one is enough from ${d.oneEnoughFrom}` : ""}.${d.startFirstTalkAt ? ` Guests usually arrive ${d.medianLateMinutes} minutes late, so start the first talk at ${d.startFirstTalkAt}.` : ""}`,
    );
  }
  const r = ins.radar;
  if (r && r.status === "ready") {
    const parts = [`${r.regulars.count} regulars (came at least twice) have not registered yet`, `${r.doubtful.count} people registered have signed up before but never came`];
    if (r.quiet) parts.push(`${r.quiet.count} past guests have missed the last 3 events`);
    if (r.similar) parts.push(`${r.similar.count} people came once to a similar event`);
    facts.push(`radar: ${parts.join("; ")}.`);
  }
  const t = ins.tickets;
  for (const f of t.findings.filter((x) => x.thisEvent).slice(0, 3)) {
    facts.push(
      f.kind === "sold_fast"
        ? `tickets: the ${f.tier} ticket (${money(f.priceMinor, f.currency)}) sold all ${f.capacity} places${f.hours !== null ? ` in ${f.hours} hours` : ""}.`
        : `tickets: the ${f.tier} ticket (${money(f.priceMinor, f.currency)}) has sold ${f.sold} of ${f.capacity}.`,
    );
  }
  for (const f of t.findings.filter((x) => !x.thisEvent && x.kind === "sold_fast").slice(0, 1)) {
    facts.push(`tickets: at "${f.eventTitle}", the ${f.tier} ticket (${money(f.priceMinor, f.currency)}) sold all ${f.capacity} places${f.hours !== null ? ` in ${f.hours} hours` : ""}.`);
  }
  if (t.payday && t.nextPayday && t.payday.lift >= 1.2) {
    facts.push(`tickets: past paid sign-ups bunch around payday (the 25th to the 3rd); the next payday before this event is ${t.nextPayday}.`);
  }
  for (const n of ins.notes) facts.push(`notes: ${n.title}. ${n.detail}`);
  return facts;
}

/** Numbers as they appear in text: 1,786 / 86.4 / 09:30 / 2027-03-27 are each one number. */
export function numbersIn(text: string): string[] {
  return [...text.matchAll(/\d+(?:[.,:-]\d+)*/g)].map((m) => m[0].replace(/,(?=\d{3}\b)/g, ""));
}

/** The number guard: returns what's wrong with the answer, or null when every number in it comes from the facts. */
export function checkNumbers(facts: string, answer: { headline?: unknown; body?: unknown }): string | null {
  const allowed = new Set(numbersIn(facts));
  const made = numbersIn(`${answer.headline ?? ""} ${answer.body ?? ""}`).filter((n) => !allowed.has(n));
  if (made.length) return `it contains numbers that are not in the facts (${[...new Set(made)].join(", ")}); copy numbers from the facts exactly and never work out new ones`;
  return null;
}

/**
 * GET /events/{id}/insights/brief. Pass the insights when the caller already
 * has them (the event page does), so they aren't worked out twice.
 */
export async function eventBrief(ctx: WorkspaceContext, idOrSlug: string, given?: EventInsightsDto): Promise<IvyBrief> {
  const row = await findEventRow(ctx, idOrSlug);
  const ins = given ?? (await eventInsights(ctx, row.id));
  const facts = factsFromInsights(ins);
  if (facts.length < 2) {
    return { status: "unavailable", reason: "not_enough", message: "Ivy will write a read of this event once there's more to go on." };
  }
  const factsText = facts.map((f) => `- ${f}`).join("\n");
  try {
    const result = await runTask<{ headline: string; body: string; focus: Focus }>(
      "event_brief",
      { title: row.title, facts: factsText },
      { workspaceId: ctx.workspace.id, userId: ctx.user.id, check: (out) => checkNumbers(factsText, out as { headline?: unknown; body?: unknown }) },
    );
    return { status: "ready", ...result.output, cached: result.cached };
  } catch (error) {
    if (error instanceof IvyUnavailable) return { status: "unavailable", reason: error.reason, message: error.message };
    throw error;
  }
}

/** GET /ivy/allowance: this month's Ivy requests for the workspace. */
export async function ivyAllowance(ctx: WorkspaceContext) {
  const a = await allowanceFor(ctx.workspace.id);
  return { plan: a.plan, limit: a.limit, used: a.used, left: a.left, resetsAt: a.resetsAt.toISOString() };
}
```

**`factsFromInsights`** turns the insights (guide 23) into short sentences, one per line, each starting with the card it belongs to (`headcount:`, `pace:`…). Only insights that are ready are included. Every number is written **the way an organiser reads it**: ₦15,000 (not 1500000 kobo), 09:30, 75.7%. The AI copies them as they are; it never has to convert anything.

**`numbersIn`** finds numbers in text. Digits joined by `.`, `,`, `:` or `-` count as **one** number: `1,786`, `86.4`, `09:30`, `2027-03-27`. Thousands commas are removed (`1,786` → `1786`), so "1786" in the facts matches "1,786" in the answer.

**`checkNumbers`** (the number guard): every number in the answer's headline and body must also be in the facts. Its message is addressed to the model, because it becomes the repair prompt.

What the guard does **not** catch: numbers written as words ("two people"). The prompt asks for digits, and a word number can only be one the model copied (it is told not to work any out). Accepted.

**`eventBrief`**:

- Loads the event (for its title; this also checks the caller may see it), uses the insights the page already has (`given`) or works them out.
- With fewer than 2 facts there is nothing worth writing: `unavailable` / `not_enough`, and **no AI call**.
- Turns `IvyUnavailable` into a normal answer (`status: "unavailable"`) instead of an error. The brief is optional: a page must never fail because AI did.

### I2. Response shapes

Add to the end of `backend/src/schemas/insights.ts`:

```ts
// backend/src/schemas/insights.ts (part)
/** Ivy's read: a headline and 2 or 3 sentences written by AI from the numbers above (D-66, D-76). */
export const ivyBriefSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    headline: z.string(),
    body: z.string(),
    focus: z.enum(["headcount", "pace", "door", "radar", "tickets", "notes"]).describe("The insight to open first."),
    cached: z.boolean().describe("True when the same facts were written up in the last 12 hours and that answer was reused."),
  }),
  z.object({
    status: z.literal("unavailable"),
    reason: z.enum(["not_enough", "not_configured", "paused", "all_failed", "over_budget"]),
    message: z.string(),
  }),
]);
export type IvyBriefDto = z.infer<typeof ivyBriefSchema>;

export const ivyAllowanceSchema = z.object({
  plan: z.enum(["free", "paid"]),
  limit: z.number().int(),
  used: z.number().int(),
  left: z.number().int(),
  resetsAt: z.iso.datetime(),
});
```

### I3. Endpoints and routes

Add to the end of `backend/src/api/endpoints/insights.ts` (and add `ivyAllowanceSchema, ivyBriefSchema` to its import from `../../schemas/insights.ts`):

```ts
// backend/src/api/endpoints/insights.ts (part)
export const getEventBrief = defineEndpoint({
  id: "insights.brief",
  method: "GET",
  path: "/events/{id}/insights/brief",
  summary: "Ivy's read of one event",
  description:
    "A headline and two or three sentences on what matters most about the event now, and which insight to open first. " +
    "Iventis works out every number (GET /events/{id}/insights) and an AI model only writes them up: any answer with a number " +
    "that isn't in Iventis's facts is thrown away. The same facts are written up at most once every 12 hours. " +
    "Does not count towards the workspace's Ivy allowance. When AI isn't available the status is \"unavailable\" with the reason; " +
    "the insights themselves are unaffected.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: ivyBriefSchema,
});

export const getIvyAllowance = defineEndpoint({
  id: "ivy.allowance",
  method: "GET",
  path: "/ivy/allowance",
  summary: "This month's Ivy requests",
  description:
    "How many Ivy requests (things an organiser asks Ivy to write or do) the workspace may make this calendar month (UTC), " +
    "how many it has made, and when the count starts again. Free plan: 30 a month; paid plan: 1,000.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"] },
  response: ivyAllowanceSchema,
});
```

Register them in `backend/src/api/endpoints/index.ts`: import `getEventBrief` and `getIvyAllowance` from `./insights.ts`, and add both to the `endpoints` object after `getWorkspaceInsights`.

Routes in the frontend:

```ts
// frontend/src/app/api/v1/events/[id]/insights/brief/route.ts
/** GET /api/v1/events/{id}/insights/brief: Ivy's read of one event (backend/src/services/ivy-words.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventBrief } from "@iventis/backend/services/ivy-words";

export const GET = handle(endpoints.getEventBrief, ({ ctx, params }) => eventBrief(ctx, params.id));
```

```ts
// frontend/src/app/api/v1/ivy/allowance/route.ts
/** GET /api/v1/ivy/allowance: this month's Ivy requests for the workspace (backend/src/ai/allowance.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { ivyAllowance } from "@iventis/backend/services/ivy-words";

export const GET = handle(endpoints.getIvyAllowance, ({ ctx }) => ivyAllowance(ctx));
```

| Endpoint | Who | Answer |
|---|---|---|
| `GET /api/v1/events/{id}/insights/brief` | event:read + guest:read | `{status: "ready", headline, body, focus, cached}` or `{status: "unavailable", reason, message}` |
| `GET /api/v1/ivy/allowance` | event:read | `{plan, limit, used, left, resetsAt}` |

Both appear in the API documentation (`/api/v1/openapi.json`) under the tag **Ivy**.

---

## Part J: what the organiser sees

### J1. The read: `components/app/ivy-brief.tsx`

```tsx
// frontend/src/components/app/ivy-brief.tsx
/**
 * Ivy's written read of an event: a headline and two or three sentences an AI
 * wrote from the insight engine's numbers (GET /events/{id}/insights/brief,
 * backend/src/services/ivy-words.ts, guide 24).
 *
 * An async server component, streamed in under a Suspense boundary: the
 * cards below never wait for it. When AI isn't set up, is paused, or there's
 * too little to say, it renders nothing (the cards are complete without it).
 * When every key failed or the day's budget ran out, one quiet line says so.
 */
import { eventBrief } from "@iventis/backend/services/ivy-words";
import type { EventInsightsDto } from "@iventis/backend/schemas/insights";
import type { WorkspaceContext } from "@iventis/backend/api";

const FOCUS: Record<string, { label: string; anchor: string }> = {
  headcount: { label: "True headcount", anchor: "ivy-headcount" },
  pace: { label: "Pace check", anchor: "ivy-pace" },
  door: { label: "Door plan", anchor: "ivy-door" },
  radar: { label: "Guest radar", anchor: "ivy-radar" },
  tickets: { label: "Ticket coach", anchor: "ivy-tickets" },
  notes: { label: "Date notes", anchor: "ivy-notes" },
};

export async function IvyBrief({ ctx, eventId, insights }: { ctx: WorkspaceContext; eventId: string; insights: EventInsightsDto }) {
  const brief = await eventBrief(ctx, eventId, insights);
  if (brief.status !== "ready") {
    if (brief.reason !== "all_failed" && brief.reason !== "over_budget") return null;
    return (
      <p className="mt-4 flex items-center gap-2 text-sm text-ink-500">
        <i className="fa-regular fa-pen-slash text-ink-300" />
        {brief.message} The numbers below are complete without it.
      </p>
    );
  }
  const focus = FOCUS[brief.focus] ?? FOCUS.headcount!;
  return (
    <article className="relative mt-4 overflow-hidden rounded-[28px] bg-gold-100 p-6 ring-1 ring-gold-300 sm:p-7">
      <i aria-hidden="true" className="fa-solid fa-sparkles pointer-events-none absolute -right-3 -top-4 text-[110px] text-gold-300/50" />
      <div className="relative flex flex-wrap items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-forest-900 text-gold-400">
          <i className="fa-solid fa-sparkles" />
        </span>
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold-700">Ivy&apos;s read</p>
          <h3 className="mt-1 font-display text-2xl font-bold leading-tight text-forest-900">{brief.headline}</h3>
          <p className="mt-2 max-w-3xl leading-relaxed text-forest-900/85">{brief.body}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a
              href={`#${focus.anchor}`}
              className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-800"
            >
              Open {focus.label}
              <i className="fa-solid fa-arrow-down text-xs" />
            </a>
            <p className="text-xs text-ink-500" data-tip="Iventis works out every number from your past events. AI only puts them into words, and any sentence with a number Iventis didn't work out is thrown away." tabIndex={0}>
              <i className="fa-regular fa-shield-check mr-1 text-brand-600" />
              Written by AI from the numbers below. Every number is checked against them.
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

export function IvyBriefLoading() {
  return <div aria-hidden="true" className="mt-4 h-[168px] animate-pulse rounded-[28px] bg-gold-100/70" />;
}
```

Design choices:

- **Gold card** (`bg-gold-100`, `ring-gold-300`): the headcount card is dark forest, the other cards white. Gold is Ivy's colour (the sparkles icon in the heading), and sets the written read apart from the numbers.
- **Headline in the display font**, the body at most three lines wide (`max-w-3xl`) so it reads as a note, not a paragraph.
- **One action:** "Open True headcount ↓" jumps to the card the AI says to look at first.
- **Honest label:** "Written by AI from the numbers below. Every number is checked against them." with a tooltip (`data-tip`, guide 23's shared `Tooltip`) that explains the guard.
- When Ivy isn't set up, is paused, or has too little to say: **nothing** (the cards are complete without it). When every key failed or the day's budget ran out: one quiet line, so the organiser isn't left wondering why the read is missing.

### J2. Anchors on the cards and a slot for the read: `ivy-insights.tsx`

Three changes in `frontend/src/components/app/ivy-insights.tsx`:

1. Before `Card`, a map from card title to anchor id, and the `id` (plus `scroll-mt-40`, so the sticky tabs don't cover the card's top after the jump) on the card's `<article>`:

```tsx
// frontend/src/components/app/ivy-insights.tsx (part)
/** Each card's anchor, so Ivy's read can point at the one to open first. */
const CARD_ID: Record<string, string> = {
  "True headcount": "ivy-headcount",
  "Pace check": "ivy-pace",
  "Door plan": "ivy-door",
  "Guest radar": "ivy-radar",
  "Ticket coach": "ivy-tickets",
};

function Card({ title, icon, children, dark = false }: { title: string; icon: string; children: ReactNode; dark?: boolean }) {
  return (
    <article id={CARD_ID[title]} className={`flex scroll-mt-40 flex-col rounded-[28px] p-6 sm:p-7 ${dark ? "bg-forest-900 text-white" : "bg-white ring-1 ring-forest-900/10"}`}>
      <h3 className={`flex items-center gap-2 text-sm font-semibold ${dark ? "text-white/70" : "text-ink-500"}`}>
        <i className={`fa-regular ${icon} ${dark ? "text-gold-400" : "text-brand-600"}`} />
        {title}
      </h3>
      {children}
    </article>
  );
}

```

2. `IvyInsights` takes a `brief` prop and shows it under the heading:

```tsx
export function IvyInsights({ insights: i, currency, brief }: Props & { brief?: ReactNode }) {
  …
      {brief}
      {i.notes.length > 0 && (
        <ul id="ivy-notes" className="mt-4 flex scroll-mt-40 flex-wrap gap-2">
```

3. The file's top comment mentions that the read is the only part AI writes.

### J3. On the event page

In `frontend/src/app/(app)/events/[id]/page.tsx`:

- import `type ReactNode` from `react` (next to `Suspense`) and `IvyBrief, IvyBriefLoading` from `@/components/app/ivy-brief`;
- in `EventDetail` (the async part that has `ctx`), pass the read to `Detail`, wrapped in `Suspense`:

```tsx
// frontend/src/app/(app)/events/[id]/page.tsx (part)
      insights={insights}
      brief={
        // Ivy's written read (guide 24): streamed in, so the cards never wait for it.
        insights && (
          <Suspense fallback={<IvyBriefLoading />}>
            <IvyBrief ctx={ctx} eventId={event.id} insights={insights} />
          </Suspense>
        )
      }
      can={can}
    />
```

- add `brief: ReactNode` to `DetailProps`, take `brief` in `Detail`'s parameters, and pass `brief={brief}` to `<IvyInsights>`.

Why built in `EventDetail` and not in `Detail`: `Detail` is a plain (not async) component that receives everything as props; only `EventDetail` has the logged-in context. Why `Suspense`: the AI can take seconds. Next.js sends the page with the grey placeholder (`IvyBriefLoading`) at once and streams the read in when it is ready; nothing else on the page waits.

---

## Part K: tests

### K1. A stand-in for the providers: `tests/fake-ai.ts`

Tests must never call real providers (cost, speed, flakiness, keys in CI). Like the fake Paystack (guide 14), a small server answers the three API shapes. Each made-up key gets a **script**: the replies it gives in order (the last repeats). A reply is the model's text, or a failure (status, headers, body, delay, refusal, cut short).

```ts
// backend/tests/fake-ai.ts
/**
 * A stand-in for the AI providers, for tests only. One small server answers
 * the three API shapes Ivy's adapters speak:
 *
 *   POST /anthropic/v1/messages                          Claude (the SDK adds /v1/messages)
 *   POST /gemini/v1beta/models/<model>:generateContent   Gemini
 *   POST /openai/chat/completions                        the OpenAI shape
 *
 * Tests give each made-up API key a script: a list of replies used one after
 * another (the last one repeats). A reply is the model's text, or a failure:
 * an HTTP status (with headers or a body), a refusal, a delay. Every request
 * is recorded, so tests can check what was sent.
 *
 * Keys in tests point at it with base_url, e.g. http://127.0.0.1:4610/openai.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";

export type FakeReply = {
  /** The model's text (the default is {"ok": true}). */
  text?: string;
  status?: number;
  headers?: Record<string, string>;
  /** Raw error body for a failing status. */
  body?: unknown;
  delayMs?: number;
  refusal?: boolean;
  /** Stopped at the length cap. */
  cutShort?: boolean;
  inputTokens?: number;
  outputTokens?: number;
};

export type FakeRequest = { shape: "anthropic" | "gemini" | "openai"; path: string; key: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> };

export const FAKE_AI_PORT = 4610; // 4599 is the fake Paystack, 4600 the practice platform
export const fakeUrl = (shape: "anthropic" | "gemini" | "openai") => `http://127.0.0.1:${FAKE_AI_PORT}/${shape}`;

export function fakeAi(port = FAKE_AI_PORT) {
  const scripts = new Map<string, FakeReply[]>();
  const used = new Map<string, number>();
  const requests: FakeRequest[] = [];
  let server: Server;

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    });

  function nextReply(key: string): FakeReply {
    const script = scripts.get(key) ?? [{}];
    const i = used.get(key) ?? 0;
    used.set(key, i + 1);
    return script[Math.min(i, script.length - 1)]!;
  }

  function success(shape: FakeRequest["shape"], reply: FakeReply, model: string) {
    const text = reply.text ?? '{"ok": true}';
    const input = reply.inputTokens ?? 100;
    const output = reply.outputTokens ?? 20;
    if (shape === "anthropic") {
      return {
        id: "msg_fake",
        type: "message",
        role: "assistant",
        model,
        content: reply.refusal ? [] : [{ type: "text", text }],
        stop_reason: reply.refusal ? "refusal" : reply.cutShort ? "max_tokens" : "end_turn",
        stop_sequence: null,
        stop_details: reply.refusal ? { type: "refusal", category: null, explanation: null } : null,
        usage: { input_tokens: input, output_tokens: output },
      };
    }
    if (shape === "gemini") {
      return reply.refusal
        ? { promptFeedback: { blockReason: "SAFETY" } }
        : {
            candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: reply.cutShort ? "MAX_TOKENS" : "STOP" }],
            usageMetadata: { promptTokenCount: input, candidatesTokenCount: output },
          };
    }
    return {
      id: "chatcmpl-fake",
      object: "chat.completion",
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: reply.refusal ? null : text, refusal: reply.refusal ? "I can't help with that." : null },
          finish_reason: reply.cutShort ? "length" : "stop",
        },
      ],
      usage: { prompt_tokens: input, completion_tokens: output },
    };
  }

  async function handle(req: IncomingMessage): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
    const url = new URL(req.url ?? "/", "http://x");
    const body = await read(req);
    let shape: FakeRequest["shape"];
    let key: string;
    let model = String(body.model ?? "");
    if (url.pathname === "/anthropic/v1/messages") {
      shape = "anthropic";
      // The SDK sends the key as x-api-key or as "Authorization: Bearer", depending on its version.
      key = String(req.headers["x-api-key"] ?? String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
    } else if (url.pathname.startsWith("/gemini/v1beta/models/")) {
      shape = "gemini";
      key = String(req.headers["x-goog-api-key"] ?? "");
      model = decodeURIComponent(url.pathname.split("/models/")[1]!.split(":")[0]!);
    } else if (url.pathname === "/openai/chat/completions") {
      shape = "openai";
      key = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
    } else {
      return { status: 404, headers: {}, body: { error: { message: "Not found" } } };
    }
    requests.push({ shape, path: url.pathname, key, headers: req.headers, body });
    const reply = nextReply(key);
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
    if (reply.status && reply.status >= 400) {
      const message = reply.status === 429 ? "Rate limit reached. Please try again later." : `Error ${reply.status}`;
      const errorBody =
        reply.body ??
        (shape === "anthropic"
          ? { type: "error", error: { type: reply.status === 429 ? "rate_limit_error" : "api_error", message } }
          : { error: { message, code: reply.status } });
      return { status: reply.status, headers: reply.headers ?? {}, body: errorBody };
    }
    return { status: 200, headers: reply.headers ?? {}, body: success(shape, reply, model) };
  }

  return {
    requests,
    /** Sets what a key answers, in order; the last reply repeats. */
    script(key: string, replies: FakeReply[]) {
      scripts.set(key, replies);
      used.set(key, 0);
    },
    /** Forgets every script and request. */
    reset() {
      scripts.clear();
      used.clear();
      requests.length = 0;
    },
    callsFor(key: string) {
      return requests.filter((r) => r.key === key);
    },
    start: () =>
      new Promise<void>((resolve) => {
        server = createServer((req, res) => {
          handle(req)
            .then(({ status, headers, body }) => {
              res.writeHead(status, { "content-type": "application/json", ...headers });
              res.end(JSON.stringify(body));
            })
            .catch((e) => {
              res.writeHead(500);
              res.end(String(e));
            });
        }).listen(port, "127.0.0.1", () => resolve());
      }),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
```

It listens on **4610**: 4599 is the fake Paystack and 4600 is the extension's practice platform (guide 16), which may be running while you test.

Tests point keys at it with `baseUrl`, e.g. `http://127.0.0.1:4610/openai`. The Claude SDK adds `/v1/messages` to its `baseURL` itself, so Claude keys use `http://127.0.0.1:4610/anthropic`.

### K2. The tests: `tests/ai.test.ts`

```ts
// backend/tests/ai.test.ts
/**
 * Ivy's AI waterfall (src/ai) against a stand-in provider server
 * (fake-ai.ts): the order keys are tried in, benching, the paid reserve,
 * repair, the number guard, caching, the allowance, the off switch and the
 * daily cap; then the three adapters' requests, and the endpoints.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import { db } from "../src/db/client.ts";
import { aiCache, aiCalls, aiControls, aiCredentials, workspaceAi } from "../src/db/schema/index.ts";
import { classifyHttp, IvyUnavailable, retryAfterFrom } from "../src/ai/errors.ts";
import { addKey, listKeys, moveKey, testKey } from "../src/ai/keys.ts";
import { allowanceFor, costMicroUsd, FREE_MONTHLY, setControls } from "../src/ai/allowance.ts";
import { orderKeys, runTask } from "../src/ai/run.ts";
import { checkShape, extractJson, getTask, parseTask, registerTask } from "../src/ai/tasks.ts";
import * as events from "../src/services/events.ts";
import { checkNumbers, eventBrief, factsFromInsights, ivyAllowance, numbersIn } from "../src/services/ivy-words.ts";
import { eventInsights } from "../src/services/insights.ts";
import type { EventInsightsDto } from "../src/schemas/insights.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { createWorkspace, request, resetDatabase, signUp } from "./helpers.ts";

const ai = fakeAi();

/** Adds a key pointing at the fake server. The key string picks the fake's script. */
const key = (apiKey: string, tier: "free" | "paid", extra: Partial<Parameters<typeof addKey>[0]> = {}) => {
  const provider = extra.provider ?? "groq";
  const shape = provider === "anthropic" ? "anthropic" : provider === "gemini" ? "gemini" : "openai";
  return addKey({ provider, model: "test-model", apiKey, tier, baseUrl: fakeUrl(shape), ...extra });
};
const calls = () => db.select().from(aiCalls);

// A metered task and a cached one, only for these tests.
registerTask(`---
key: test_metered
mode: text
max_tokens: 50
metered: true
---
## System
Test.
## Prompt
Say {{word}}.
`);
registerTask(`---
key: test_cached
version: 3
mode: text
max_tokens: 50
cache_hours: 1
---
## System
Test.
## Prompt
Say {{word}}.
`);

let workspaceId: string;
let userId: string;
let cookie: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Ada Organiser", "ada@example.test");
  cookie = o.cookie;
  userId = o.id;
  workspaceId = await createWorkspace(o.cookie, "Ada Events", "ada-events");
});
afterAll(() => ai.stop());

beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.delete(aiCache);
  await db.delete(aiCredentials);
  await db.delete(aiControls);
  await db.delete(workspaceAi);
});

describe("task files", () => {
  it("reads the front matter, sections and schema", () => {
    const brief = getTask("event_brief");
    expect(brief).toMatchObject({ mode: "json", effort: "low", maxTokens: 400, metered: false, cacheHours: 12, budgetMs: 25_000 });
    expect(brief.requiredKeys).toEqual(["headline", "body", "focus"]);
    expect(brief.vars.sort()).toEqual(["facts", "title"]);
    expect((brief.schema as { required: string[] }).required).toEqual(["headline", "body", "focus"]);
  });

  it("refuses a task without the sections it needs", () => {
    expect(() => parseTask("---\nkey: x\n---\n## Prompt\nhi")).toThrow(/## System/);
    expect(() => parseTask("---\nkey: x\nmode: json\n---\n## System\na\n## Prompt\nb")).toThrow(/Schema/);
    expect(() => parseTask("## System\na")).toThrow(/front matter/);
  });

  it("reads JSON out of fenced or chatty replies and checks its shape", () => {
    expect(extractJson('Sure! ```json\n{"ok": true}\n``` hope that helps')).toEqual({ ok: true });
    expect(extractJson('Here you go: {"a": {"b": 1}} done')).toEqual({ a: { b: 1 } });
    expect(() => extractJson("no json here")).toThrow();
    const brief = getTask("event_brief");
    expect(checkShape(brief, { headline: "a", body: "b", focus: "door" })).toBeNull();
    expect(checkShape(brief, { headline: "a", body: "b" })).toMatch(/focus/);
    expect(checkShape(brief, { headline: "a", body: "b", focus: "weather" })).toMatch(/one of/);
    expect(checkShape(brief, { headline: "x".repeat(81), body: "b", focus: "door" })).toMatch(/longer than 80/);
    expect(checkShape(brief, { headline: 3, body: "b", focus: "door" })).toMatch(/should be string/);
  });
});

describe("reading failures", () => {
  it("sorts HTTP failures into kinds", () => {
    expect(classifyHttp(429, "slow down").kind).toBe("rate_limit");
    expect(classifyHttp(400, "You exceeded your current quota").kind).toBe("rate_limit");
    expect(classifyHttp(503, "The model is overloaded").kind).toBe("rate_limit");
    expect(classifyHttp(401, "bad key").kind).toBe("key_rejected");
    expect(classifyHttp(402, "no credit").kind).toBe("key_rejected");
    expect(classifyHttp(500, "oops").kind).toBe("server");
    expect(classifyHttp(400, "model not found").kind).toBe("bad_request");
  });

  it("finds how long to wait wherever the provider said it", () => {
    const now = Date.parse("2026-12-23T10:00:00Z");
    expect(retryAfterFrom(new Headers({ "retry-after": "30" }), undefined, "")).toBe(30);
    expect(retryAfterFrom(new Headers({ "retry-after": "Wed, 23 Dec 2026 10:01:00 GMT" }), undefined, "", now)).toBe(60);
    const gemini = { error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "41s" }] } };
    expect(retryAfterFrom(undefined, gemini, "")).toBe(41);
    expect(retryAfterFrom(undefined, undefined, "Rate limit reached. Please try again in 7.66s.")).toBeCloseTo(7.66);
    expect(retryAfterFrom(undefined, undefined, "please retry in 2m")).toBe(120);
    expect(retryAfterFrom(undefined, undefined, "try again in 450ms")).toBeCloseTo(0.45);
    expect(retryAfterFrom(undefined, undefined, "nothing")).toBeUndefined();
  });
});

describe("the order keys are tried in", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const later = new Date("2026-12-23T11:00:00Z");
  const k = (id: string, tier: string, position: number, provider = "groq", benchedUntil: Date | null = null) => ({ id, tier, position, provider, benchedUntil });

  it("puts free before paid and benched keys last, without dropping any", () => {
    const keys = [k("paid1", "paid", 1), k("free2", "free", 2), k("free1", "free", 1, "groq", later), k("paid2", "paid", 2, "groq", later)];
    expect(orderKeys(keys, [], now).map((x) => x.id)).toEqual(["free2", "paid1", "free1", "paid2"]);
    // A bench that has ended no longer counts.
    expect(orderKeys(keys, [], new Date("2026-12-23T12:00:00Z")).map((x) => x.id)).toEqual(["free1", "free2", "paid1", "paid2"]);
  });

  it("tries the task's preferred providers first within a group", () => {
    const keys = [k("a", "free", 1, "groq"), k("b", "free", 2, "gemini"), k("c", "free", 3, "mistral")];
    expect(orderKeys(keys, ["gemini", "mistral"], now).map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});

describe("the waterfall", () => {
  it("says AI isn't set up when there are no keys", async () => {
    await expect(runTask("ping", {})).rejects.toMatchObject({ status: 503, code: "ivy_unavailable", reason: "not_configured" });
  });

  it("moves past a rate-limited key, benches it for as long as asked, and tries it last next time", async () => {
    const first = await key("free-limited", "free");
    await key("free-good", "free");
    ai.script("free-limited", [{ status: 429, headers: { "retry-after": "30" } }]);

    const result = await runTask("ping", {});
    expect(result.output).toEqual({ ok: true });
    expect(result.attempts.map((a) => a.outcome)).toEqual(["rate_limit", "ok"]);

    const [benched] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, first));
    expect(benched!.benchReason).toBe("rate_limit");
    const seconds = (benched!.benchedUntil!.getTime() - Date.now()) / 1000;
    expect(seconds).toBeGreaterThan(20);
    expect(seconds).toBeLessThanOrEqual(31);

    const [row] = await calls();
    expect(row).toMatchObject({ status: "ok", provider: "groq", tier: "free", inputTokens: 100, outputTokens: 20, metered: false });

    // Next time the benched key is asked last, so the good one answers at once.
    ai.reset();
    const again = await runTask("ping", {});
    expect(again.attempts.map((a) => a.outcome)).toEqual(["ok"]);
    expect(ai.callsFor("free-limited")).toHaveLength(0);
  });

  it("benches a rejected key for an hour, and a key that answers again comes off the bench", async () => {
    const bad = await key("free-rejected", "free");
    await key("free-good", "free");
    ai.script("free-rejected", [{ status: 401 }, {}]);
    await runTask("ping", {});
    const [row] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, bad));
    expect(row!.benchReason).toBe("key_rejected");
    expect((row!.benchedUntil!.getTime() - Date.now()) / 60_000).toBeGreaterThan(55);

    // Fixed (e.g. credit topped up): the team tests it, it answers, the bench is cleared.
    const test = await testKey(bad);
    expect(test.ok).toBe(true);
    const [after] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, bad));
    expect(after!.benchedUntil).toBeNull();
  });

  it("gives a reply that isn't valid JSON one repair try on the same key", async () => {
    await key("free-sloppy", "free");
    ai.script("free-sloppy", [{ text: "Sure thing, the connection works." }, { text: '```json\n{"ok": true}\n```' }]);
    const result = await runTask("ping", {});
    expect(result.attempts).toMatchObject([{ outcome: "ok", repaired: true }]);
    const repair = ai.callsFor("free-sloppy")[1]!.body as { messages: { content: string }[] };
    expect(repair.messages[1]!.content).toMatch(/could not be used because it wasn't a valid JSON object/);
    const [row] = await calls();
    expect(row!.inputTokens).toBe(200); // both tries are counted
  });

  it("moves on after a key fails its repair, a refusal, an empty or a cut-short reply", async () => {
    await key("free-hopeless", "free");
    await key("free-refuses", "free");
    await key("free-empty", "free");
    await key("free-cut", "free");
    await key("paid-good", "paid", { priceInCents: 300, priceOutCents: 1500 });
    ai.script("free-hopeless", [{ text: "no" }]);
    ai.script("free-refuses", [{ refusal: true }]);
    ai.script("free-empty", [{ text: "   " }]);
    ai.script("free-cut", [{ cutShort: true }]);
    const result = await runTask("ping", {});
    expect(result.attempts.map((a) => a.outcome)).toEqual(["bad_output", "refused", "empty", "cut_short", "ok"]);
    const [row] = await calls();
    // 100 × 300 + 20 × 1500 = 60,000 cent-tokens ÷ 100 = 600 millionths of a dollar
    expect(row).toMatchObject({ tier: "paid", costMicroUsd: 600 });
    expect(costMicroUsd(100, 20, 300, 1500)).toBe(600);
  });

  it("keeps time back for the paid key, so a slow free key can't use it all", async () => {
    await key("free-slow", "free", { timeoutMs: 20_000 });
    await key("paid-fast", "paid", { timeoutMs: 2_000 });
    ai.script("free-slow", [{ delayMs: 5_000 }]);
    const t0 = Date.now();
    const result = await runTask("ping", {}, { budgetMs: 4_000 });
    const took = Date.now() - t0;
    expect(result.attempts.map((a) => a.outcome)).toEqual(["timeout", "ok"]);
    // The free key got 4s − 2s reserve = 2s, not its own 20s.
    expect(result.attempts[0]!.ms).toBeLessThan(2_600);
    expect(took).toBeLessThan(4_000);
  });

  it("when every key fails: one 'unavailable' row with every attempt, and a 503 for the caller", async () => {
    await key("free-down", "free");
    await key("paid-down", "paid");
    ai.script("free-down", [{ status: 500 }]);
    ai.script("paid-down", [{ status: 503 }]);
    const error = (await runTask("ping", {}).catch((e) => e)) as IvyUnavailable;
    expect(error).toBeInstanceOf(IvyUnavailable);
    expect(error.reason).toBe("all_failed");
    const [row] = await calls();
    expect(row).toMatchObject({ status: "unavailable", provider: null });
    expect(row!.attempts.map((a) => a.outcome)).toEqual(["server", "server"]);
  });

  it("the off switch stops everything except a key test", async () => {
    const id = await key("free-good", "free");
    await setControls({ paused: true, pausedReason: "provider incident" });
    await expect(runTask("ping", {})).rejects.toMatchObject({ reason: "paused" });
    expect((await testKey(id)).ok).toBe(true);
  });

  it("stops paid keys for the day at the cap, and says so instead of 'providers down'", async () => {
    await key("free-down", "free");
    await key("paid-good", "paid", { priceInCents: 300, priceOutCents: 1500 });
    ai.script("free-down", [{ status: 500 }]);
    await setControls({ dailyPaidCapMicroUsd: 1000 });
    await runTask("ping", {}); // 600 spent
    await runTask("ping", {}); // 1,200 spent: over the cap
    const error = (await runTask("ping", {}).catch((e) => e)) as IvyUnavailable;
    expect(error.reason).toBe("over_budget");
    expect(error.attempts.map((a) => a.outcome)).toEqual(["server", "skipped_budget"]);
    expect(ai.callsFor("paid-good")).toHaveLength(2);
  });

  it("only sensitive tasks are kept off free keys", async () => {
    registerTask(`---\nkey: test_sensitive\nmode: text\nsensitive: true\n---\n## System\nT.\n## Prompt\nHi.\n`);
    await key("free-good", "free");
    await expect(runTask("test_sensitive", {})).rejects.toMatchObject({ reason: "not_configured" });
    await key("paid-good", "paid");
    const result = await runTask("test_sensitive", {});
    expect(result.attempts.map((a) => a.credentialId)).toHaveLength(1);
    expect(ai.callsFor("free-good")).toHaveLength(0);
  });

  it("reuses a cached answer for the same words, and asks again for new words", async () => {
    await key("free-good", "free");
    ai.script("free-good", [{ text: "Hello" }]);
    const a = await runTask("test_cached", { word: "hello" });
    const b = await runTask("test_cached", { word: "hello" });
    expect([a.cached, b.cached]).toEqual([false, true]);
    expect(b.output).toBe("Hello");
    await runTask("test_cached", { word: "goodbye" });
    expect(ai.requests).toHaveLength(2);
  });

  it("counts metered tasks against the monthly allowance", async () => {
    await key("free-good", "free");
    ai.script("free-good", [{ text: "Hi" }]);
    await db.insert(workspaceAi).values({ workspaceId, plan: "free", monthlyLimit: 2 });
    const opts = { workspaceId, userId };
    await runTask("test_metered", { word: "a" }, opts);
    await runTask("test_metered", { word: "b" }, opts);
    await expect(runTask("test_metered", { word: "c" }, opts)).rejects.toMatchObject({ status: 422, code: "ivy_allowance_used" });
    // Unmetered tasks and failed answers don't count.
    await runTask("test_cached", { word: "z" }, opts);
    expect((await allowanceFor(workspaceId)).used).toBe(2);
    await db.delete(workspaceAi);
    expect(await allowanceFor(workspaceId)).toMatchObject({ plan: "free", limit: FREE_MONTHLY, used: 2, left: FREE_MONTHLY - 2 });
  });
});

describe("the adapters' requests", () => {
  it("Claude: through the SDK, with structured output (limits taken out), effort and the refusal fallback", async () => {
    await key("claude-key", "paid", { provider: "anthropic", model: "claude-opus-5-5" });
    ai.script("claude-key", [{ text: '{"headline": "Order food for 325", "body": "Plan for 325.", "focus": "headcount"}' }]);
    await runTask("event_brief", { title: "Lagos Product Summit", facts: "- headcount: plan for 325." });
    const [req] = ai.callsFor("claude-key");
    expect(req!.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(req!.body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 400, fallbacks: "default", output_config: { effort: "low" } });
    const schema = (req!.body.output_config as { format: { type: string; schema: { properties: Record<string, object> } } }).format;
    expect(schema.type).toBe("json_schema");
    expect(schema.schema.properties.headline).toEqual({ type: "string" }); // maxLength taken out
    expect(req!.body.system).toMatch(/You are Ivy/);
  });

  it("Claude: a refusal or an older model's settings are handled", async () => {
    await key("claude-refuses", "paid", { provider: "anthropic", model: "claude-opus-5-5" });
    await key("claude-old", "paid", { provider: "anthropic", model: "claude-haiku-4-5" });
    ai.script("claude-refuses", [{ refusal: true }]);
    const result = await runTask("ping", {});
    expect(result.attempts.map((a) => a.outcome)).toEqual(["refused", "ok"]);
    const old = ai.callsFor("claude-old")[0]!.body;
    expect(old.output_config).toMatchObject({ format: { type: "json_schema" } });
    expect((old.output_config as { effort?: string }).effort).toBeUndefined();
    expect(old.fallbacks).toBeUndefined();
  });

  it("Gemini: JSON mime type and room for thinking; RetryInfo benches the key", async () => {
    const id = await key("gemini-key", "free", { provider: "gemini", model: "gemini-test" });
    await key("free-good", "free");
    ai.script("gemini-key", [
      { status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "40s" }] } } },
    ]);
    await runTask("ping", {});
    const [req] = ai.callsFor("gemini-key");
    expect(req!.path).toBe("/gemini/v1beta/models/gemini-test:generateContent");
    expect(req!.body).toMatchObject({ generationConfig: { responseMimeType: "application/json", maxOutputTokens: 200 } });
    const [row] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, id));
    const seconds = (row!.benchedUntil!.getTime() - Date.now()) / 1000;
    expect(seconds).toBeGreaterThan(30);
    expect(seconds).toBeLessThanOrEqual(41);
  });

  it("the OpenAI shape: each provider's own settings", async () => {
    await key("openai-key", "free", { provider: "openai" });
    await key("openrouter-key", "free", { provider: "openrouter" });
    ai.script("openai-key", [{ status: 400, body: { error: { message: "model not found" } } }]);
    await runTask("ping", {});
    const openai = ai.callsFor("openai-key")[0]!.body;
    expect(openai).toMatchObject({ max_completion_tokens: 50, response_format: { type: "json_object" } });
    const openrouter = ai.callsFor("openrouter-key")[0]!;
    expect(openrouter.body.response_format).toBeUndefined();
    expect(openrouter.body.max_tokens).toBe(50);
    expect(openrouter.headers["x-title"]).toBe("Iventis");
    expect((openrouter.body.messages as { content: string }[])[1]!.content).toMatch(/matching this JSON Schema/);
  });
});

describe("managing keys", () => {
  it("never lists the key itself, and moves keys within their tier", async () => {
    const a = await key("sk-first-key-0001", "free");
    const b = await key("sk-second-key-0002", "free");
    const c = await key("sk-third-key-0003", "free");
    await key("sk-paid-key-0004", "paid");
    await moveKey(c, 1);
    const list = await listKeys();
    expect(list.map((k) => [k.tier, k.position, k.id])).toEqual([
      ["free", 1, c],
      ["free", 2, a],
      ["free", 3, b],
      ["paid", 1, list[3]!.id],
    ]);
    expect(list[0]).not.toHaveProperty("secret");
    expect(list[0]!.keyLast4).toBe("0003");
    const [stored] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, a));
    expect(stored!.secret).toMatch(/^v1\./);
    expect(stored!.secret).not.toContain("sk-first-key");
  });

  it("refuses an unknown provider or a missing model", async () => {
    await expect(addKey({ provider: "chatbot", model: "x", apiKey: "12345678", tier: "free" })).rejects.toThrow(/Unknown provider/);
    await expect(addKey({ provider: "groq", model: " ", apiKey: "12345678", tier: "free" })).rejects.toThrow(/model/);
  });
});

describe("Ivy's read (event_brief) and the number guard", () => {
  const insights: EventInsightsDto = {
    computedAt: "2026-12-23T10:00:00.000Z",
    headcount: {
      status: "ready",
      registered: 412,
      expected: 312,
      low: 301,
      high: 325,
      planFor: 325,
      showRate: 75.7,
      segments: [],
      lastEvent: { id: "evt_1", title: "Product Breakfast: Pricing in Naira", showRate: 78.2 },
      basis: { events: [], guests: 0 },
    },
    pace: { status: "not_enough", have: 1, need: 2, reason: "x" },
    door: {
      status: "ready",
      expectedArrivals: 312,
      rush: { from: "08:58", to: "09:38", fromMinutes: -2, toMinutes: 38, share: 70 },
      medianLateMinutes: 16,
      perMinute: 4,
      assumed: false,
      peakStaff: 2,
      oneEnoughFrom: "09:30",
      startFirstTalkAt: "09:20",
      slots: [],
      basis: { events: [], guests: 0, arrivals: 0 },
    },
    radar: null,
    tickets: { status: "ready", findings: [], fees: [], currency: "NGN", payday: null, nextPayday: null, pastEvents: 3 },
    notes: [],
  };

  it("writes the facts with the numbers as Ivy may repeat them", () => {
    const facts = factsFromInsights(insights);
    expect(facts[0]).toContain("412 people hold a place");
    expect(facts[0]).toContain("Plan food and seats for 325");
    expect(facts.some((f) => f.startsWith("door:") && f.includes("start the first talk at 09:20"))).toBe(true);
    expect(facts.some((f) => f.startsWith("pace:"))).toBe(false); // not enough history: left out
  });

  it("accepts numbers from the facts and rejects any it made up", () => {
    const facts = factsFromInsights(insights).join("\n");
    expect(numbersIn("1,786 guests at 09:30 on 2027-03-27, 86.4%")).toEqual(["1786", "09:30", "2027-03-27", "86.4"]);
    expect(checkNumbers(facts, { headline: "Plan for 325, not 412", body: "Two at the door until 09:30." })).toBeNull();
    expect(checkNumbers(facts, { headline: "Expect about 300", body: "" })).toMatch(/300/);
    expect(checkNumbers(facts, { headline: "87 people won't come", body: "" })).toMatch(/87/); // 412 − 325, worked out by the model
  });

  it("asks again when a number was made up, and caches the good answer", async () => {
    const [o] = await Promise.all([signUp("Bisi Organiser", "bisi@example.test")]);
    const ws = await createWorkspace(o.cookie, "Bisi Events", "bisi-events");
    const ctx = { user: { id: o.id }, workspace: { id: ws, roles: ["organiser"] } } as unknown as WorkspaceContext;
    const ev = await events.createEvent(ctx, { title: "Lagos Product Summit", format: "in_person" } as Parameters<typeof events.createEvent>[1]);

    await key("free-writer", "free");
    ai.script("free-writer", [
      { text: '{"headline": "About 87 people won\'t come", "body": "Plan for 325.", "focus": "headcount"}' },
      { text: '{"headline": "Plan food and seats for 325", "body": "412 hold a place but expect 301 to 325. Put 2 people on the door until 09:30.", "focus": "headcount"}' },
    ]);
    const brief = await eventBrief(ctx, ev.id, insights);
    expect(brief).toEqual({
      status: "ready",
      headline: "Plan food and seats for 325",
      body: "412 hold a place but expect 301 to 325. Put 2 people on the door until 09:30.",
      focus: "headcount",
      cached: false,
    });
    const repair = (ai.callsFor("free-writer")[1]!.body.messages as { content: string }[])[1]!.content;
    expect(repair).toMatch(/numbers that are not in the facts \(87\)/);
    expect((await eventBrief(ctx, ev.id, insights)).status === "ready" && (await eventBrief(ctx, ev.id, insights))).toMatchObject({ cached: true });
    expect(ai.requests).toHaveLength(2);
  });

  it("without keys, or with too little to say, the brief is 'unavailable' and the page carries on", async () => {
    const o = await signUp("Chidi Organiser", "chidi@example.test");
    const ws = await createWorkspace(o.cookie, "Chidi Events", "chidi-events");
    const ctx = { user: { id: o.id }, workspace: { id: ws, roles: ["organiser"] } } as unknown as WorkspaceContext;
    const ev = await events.createEvent(ctx, { title: "Abuja Founders Dinner", format: "in_person" } as Parameters<typeof events.createEvent>[1]);
    expect(await eventBrief(ctx, ev.id, insights)).toMatchObject({ status: "unavailable", reason: "not_configured" });
    const fresh = await eventInsights(ctx, ev.id);
    expect(await eventBrief(ctx, ev.id, fresh)).toMatchObject({ status: "unavailable", reason: "not_enough" });
  });
});

describe("endpoints", () => {
  const routes = {
    createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
    brief: handle(endpoints.getEventBrief, ({ ctx, params }) => eventBrief(ctx, params.id)),
    allowance: handle(endpoints.getIvyAllowance, ({ ctx }) => ivyAllowance(ctx)),
  };
  type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
  const call = (route: Route, params: Record<string, string> = {}, init: Parameters<typeof request>[1] = {}) =>
    route(request("/x", init), { params: Promise.resolve(params) }).then(async (res) => ({ status: res.status, body: await res.json() }));

  it("GET /events/{id}/insights/brief and GET /ivy/allowance", async () => {
    const created = await call(routes.createEvent, {}, { method: "POST", cookie, body: { title: "Ada's Design Meetup", format: "in_person" } });
    expect(created.status).toBe(201);
    const brief = await call(routes.brief, { id: created.body.id }, { cookie });
    expect(brief).toMatchObject({ status: 200, body: { status: "unavailable", reason: "not_enough" } });
    const allowance = await call(routes.allowance, {}, { cookie });
    expect(allowance).toMatchObject({ status: 200, body: { plan: "free", limit: FREE_MONTHLY, used: 0, left: FREE_MONTHLY } });
    expect(await call(routes.allowance, {}, {})).toMatchObject({ status: 401 });
  });
});
```

What they prove, in groups:

- **task files**: parsing, refusals, JSON extraction, shape checks;
- **reading failures**: kinds, and "wait" read from header, date, Gemini detail and words;
- **order**: free → paid → benched, ended benches, preferred providers;
- **the waterfall**: not configured; rate limit → bench for the asked time → tried last next time; rejected key → 1 hour bench → cleared by a passing test; one repair try (tokens of both counted); bad output, refusal, empty, cut short → next key, cost of the paid answer; **the paid reserve** (a 5-second free key is cut at 2 s so the paid key answers within a 4-second budget); all failed → one row, 503; off switch; daily cap → `over_budget` with `skipped_budget`; sensitive tasks; cache; allowance;
- **adapters' requests**: Claude (fallback beta, effort, structured output without `maxLength`; an older model without effort or fallbacks; refusal → next key), Gemini (address, JSON mime type, 4 × cap, RetryInfo bench), OpenAI shape (`max_completion_tokens` and `response_format` for OpenAI; neither for OpenRouter, which gets the schema in the prompt and its `X-Title`);
- **keys**: listing never includes the key; stored encrypted; moving renumbers;
- **Ivy's read**: facts, the number guard (including the model's own sum 412 − 325 = 87 being rejected), a made-up number → repair → good answer → cached; unavailable without keys or with too little to say;
- **endpoints**: brief and allowance, and 401 without a login.

Run them:

```bash
cd backend
npx vitest run tests/ai.test.ts
npx vitest run
npx tsc --noEmit
```

Expect `tests/ai.test.ts` 30 passed, and the whole suite 255 passed in 21 files.

---

## Part L: run it

### L1. Add real keys

Get keys from the providers' pages (`npm run ai:keys -- providers` prints where). A sensible start: two or three free tiers (Groq, Gemini, Cerebras or Mistral), then one paid key last (Claude).

```bash
cd backend
npm run ai:keys -- providers
npm run ai:keys -- add groq <model-id> free --label "Groq free"
npm run ai:keys -- add gemini <model-id> free --label "Gemini free"
npm run ai:keys -- add anthropic claude-opus-5-5 paid --price-in 400 --price-out 2000 --timeout 30
npm run ai:keys -- cap 5           # paid keys may spend up to $5 a day
npm run ai:keys -- list
```

Each `add` asks for the key, saves it encrypted and tests it. `list` shows the order Ivy uses: free #1, free #2, paid #1.

### L2. Look at it

```bash
cd frontend
npx tsc --noEmit && npx eslint src
npx next build
npx next start -p 3000
```

Log in as `amara@demo.iventis.test` (password `iventis-demo-2026`) and open **Lagos Product Summit 2026**. Above the Ivy cards, after a moment, a gold card: a headline such as "Plan food and seats for 325, not 412", two or three sentences using only the numbers in the cards below, and "Open True headcount ↓".

Then:

```bash
npm run ai:keys -- usage 1
```

shows which key answered, how many tokens, the cost and the average time. Reload the event page: the read comes back at once (cached), and `usage` doesn't change.

### L3. Without keys

Without any key, the gold card simply isn't there and the cards look exactly as in guide 23. To see it without real keys, run a local stand-in that speaks the OpenAI shape (any small HTTP server returning `{"choices": [{"message": {"content": "<the JSON>"}}]}`) and add a key pointing at it with `--base-url http://127.0.0.1:<port>`. **Remove it afterwards** (`npm run ai:keys -- remove <id>`).

---

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| No gold card at all | No key, Ivy paused, or the event has fewer than 2 ready insights | `npm run ai:keys -- list`; check the cards below have numbers |
| "Ivy can't write right now…" under the heading | Every key failed | `npm run ai:keys -- list` shows each key's last error; `npm run ai:keys -- test all` |
| A key keeps showing `bad_request` | Usually the model id is wrong for that provider | Check the provider's model list; remove and add the key with the right id |
| `key_rejected` | Wrong or revoked key, or no credit left | Fix it at the provider, then `npm run ai:keys -- test <id>` (a pass clears the bench) |
| Every free key is `BENCHED` | Their free limits are used up for now | Nothing: they come back by themselves; add more free keys if it happens daily |
| `bad_output: it contains numbers that are not in the facts` in a key's last error | That model keeps doing sums | Normal now and then (the next key answers). If it's every time, move that key down or remove it |
| "Ivy has done as much writing as it can today" | Paid spend reached the daily cap and the free keys failed | `npm run ai:keys -- cap <higher>` or wait for midnight UTC |
| `Connecting accounts isn't set up on this server yet` when adding a key | `ENCRYPTION_KEY` is missing from `.env` | Set it (guide 14) |
| `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` after a script | A script called `process.exit()` while a database or provider connection was still closing (Windows) | End scripts with `await pool.end()` and then `process.exitCode = code` (not `process.exit`): Node leaves by itself once the last socket has closed |
| Tests fail with `EADDRINUSE 127.0.0.1:4610` | Something else uses the fake's port | Stop it, or change `FAKE_AI_PORT` in `tests/fake-ai.ts` |
| A Claude test sees the default reply `{"ok": true}` instead of its script | The fake didn't recognise the key header | The fake reads `x-api-key` and `Authorization: Bearer`; newer SDKs may change again |

## Checklist

- [ ] `@anthropic-ai/sdk` in `backend/package.json`
- [ ] `schema/ai.ts` registered; id prefixes `aik`, `aic`; migration `0012_ai_waterfall.sql` applied; email kind `ai_spend`
- [ ] `backend/src/ai/`: providers, errors, adapters, tasks (+ `tasks/ping.ts`, `tasks/event-brief.ts`), allowance, run, keys
- [ ] `scripts/ai-keys.ts` and the `ai:keys` script
- [ ] `services/ivy-words.ts`; schemas `ivyBriefSchema`, `ivyAllowanceSchema`; endpoints `getEventBrief`, `getIvyAllowance` registered; both routes
- [ ] `tests/fake-ai.ts` and `tests/ai.test.ts`: 30 passed; whole suite passes; `tsc` clean
- [ ] `components/app/ivy-brief.tsx`; card anchors and `brief` slot in `ivy-insights.tsx`; event page passes the read in `Suspense`
- [ ] Frontend `tsc`, `eslint`, `next build` clean
- [ ] Saw the gold read on the summit (with real keys or a stand-in) and removed any stand-in key
