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
