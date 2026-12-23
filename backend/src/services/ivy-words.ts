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
