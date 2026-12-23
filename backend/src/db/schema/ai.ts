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
