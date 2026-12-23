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
