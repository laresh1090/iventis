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
