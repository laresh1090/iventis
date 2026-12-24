/**
 * Plan with Ivy and Write with Ivy (D-78, guide 26).
 *
 *   POST /ivy/plan   the organiser's brief → a draft of the builder's fields,
 *                    filled from the brief first and the organiser's own past
 *                    events second. Nothing is saved: the builder applies it
 *                    through the ordinary event endpoints.
 *   POST /ivy/write  the builder's fields → a summary or a description.
 *
 * Our maths, the AI's words (D-66): every price, number of places, time and
 * date in a plan must come from the brief or the past events, and the date is
 * checked against the weekday and month the brief names. The only numbers Ivy
 * may propose itself are the agenda's times, inside the event's hours. A draft
 * that breaks a rule goes back to the model once with the reason (the
 * waterfall's repair), then to the next key.
 */
import type { WorkspaceContext } from "../api/context.ts";
import { runTask } from "../ai/run.ts";
import { allowanceFor } from "../ai/allowance.ts";
import { EVENT_CATEGORIES, eventFieldsSchema, type EventFieldsInput, type EventSummaryDto } from "../schemas/event.ts";
import type { EventPlanResult, PlanEventInput, WriteCopyInput, WriteCopyResult } from "../schemas/ivy.ts";
import { eventBoard, getEvent } from "./events.ts";
import { money, numbersIn } from "./ivy-words.ts";
import { getById as getWorkspace } from "./workspaces.ts";

/** How many past events the planner reads. */
export const HISTORY_EVENTS = 8;

/** What the model sends back for event_plan (all fields always present). */
export type PlanDraft = {
  title: string;
  summary: string;
  description: string;
  category: string;
  format: "in_person" | "online" | "hybrid";
  date: string;
  start_time: string;
  end_time: string;
  venue_name: string;
  address: string;
  city: string;
  tags: string[];
  agenda: { time: string; title: string }[];
  tickets: { name: string; price: string; capacity: string }[];
  notes: string[];
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Friday 15 January 2027" (short: "Fri 15 Jan 2027") for a YYYY-MM-DD date. */
function dayWords(date: string, short = false): string {
  const d = new Date(`${date}T12:00:00Z`);
  const w = cap(WEEKDAYS[d.getUTCDay()]!);
  const m = cap(MONTHS[d.getUTCMonth()]!);
  return short ? `${w.slice(0, 3)} ${d.getUTCDate()} ${m.slice(0, 3)} ${d.getUTCFullYear()}` : `${w} ${d.getUTCDate()} ${m} ${d.getUTCFullYear()}`;
}

/** Today's date (YYYY-MM-DD) where the organiser is. */
export function localToday(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Every clock time written in the text, as 24-hour HH:MM: "6:30pm" → 18:30,
 * "6pm" → 18:00, "6.30 pm" → 18:30, "18:30" → 18:30, "noon" → 12:00.
 */
export function timesIn(text: string): Set<string> {
  const out = new Set<string>();
  const pad = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  for (const m of text.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\.?(?![a-z])/gi)) {
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h < 1 || h > 12 || min > 59) continue;
    const pm = m[3]!.toLowerCase() === "p";
    if (pm && h !== 12) h += 12;
    if (!pm && h === 12) h = 0;
    out.add(pad(h, min));
  }
  for (const m of text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/gi)) out.add(pad(Number(m[1]), Number(m[2])));
  if (/\bnoon\b|\bmidday\b/i.test(text)) out.add("12:00");
  return out;
}

/** Why the date can't be used, or null. The model turns "Friday 15 January" into a date; we check its sums. */
export function checkDate(date: string, brief: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return `"date" must be YYYY-MM-DD or ""`;
  if (date < today) return `"date" ${date} is before today (${today})`;
  const d = new Date(`${date}T12:00:00Z`);
  const text = brief.toLowerCase();
  const day = d.getUTCDate();
  const named = WEEKDAYS.filter((w) => new RegExp(`\\b${w}s?\\b|\\b${w.slice(0, 3)}\\b`).test(text));
  if (named.length === 1 && named[0] !== WEEKDAYS[d.getUTCDay()]) return `"date" ${date} is a ${WEEKDAYS[d.getUTCDay()]}, but the brief says ${named[0]}`;
  const month = MONTHS.filter((m) => new RegExp(`\\b${m}\\b|\\b${m.slice(0, 3)}\\b`).test(text));
  if (month.length === 1 && month[0] !== MONTHS[d.getUTCMonth()]) return `"date" ${date} is in ${MONTHS[d.getUTCMonth()]}, but the brief says ${month[0]}`;
  const dayWritten = numbersIn(brief).some((n) => n === String(day)) || new RegExp(`\\b${day}(st|nd|rd|th)\\b`).test(text);
  const relative = named.length > 0 || /\b(today|tomorrow|tonight|next week|this weekend|next weekend)\b/.test(text) || brief.includes(date);
  if (!dayWritten && !relative) return `the brief gives no date, so "date" must be ""`;
  return null;
}

/** The organiser's past events, as plain lines the planner may copy from. */
async function historyLines(ctx: WorkspaceContext): Promise<{ text: string; count: number }> {
  const board = (await eventBoard(ctx)).events as EventSummaryDto[];
  const past = board.filter((e) => e.phase === "past").slice(0, HISTORY_EVENTS);
  const lines: string[] = [];
  for (const s of past) {
    const e = await getEvent(ctx, s.id);
    const when = e.startsLocal ? `${dayWords(e.startsLocal.slice(0, 10), true)}, ${e.startsLocal.slice(11, 16)}${e.endsLocal ? `–${e.endsLocal.slice(11, 16)}` : ""}` : "no date";
    const where = e.format === "online" ? "online" : [e.venueName, e.city].filter(Boolean).join(", ") || "no venue";
    const tickets = e.tickets
      .filter((t) => !t.hidden)
      .map((t) => `"${t.name}" ${t.priceMinor > 0 ? money(t.priceMinor, e.currency) : "free"}${t.capacity !== null ? `, ${t.capacity} places` : ""}`)
      .join("; ");
    lines.push(
      `- "${e.title}" (${e.category ?? "no category"}, ${e.format.replace("_", " ")}): ${when}, ${where}; ${e.registered} signed up, ${e.checkedIn} came${tickets ? `; tickets: ${tickets}` : ""}.`,
    );
  }
  return { text: lines.join("\n") || "None yet: this is the organiser's first event in Iventis.", count: past.length };
}

/** Amount as written ("5000", "5,000", "₦5,000") → its number, or null. */
const amount = (s: string): number | null => {
  const n = numbersIn(s)[0];
  return n === undefined ? null : Number(n);
};

/**
 * Why a draft can't be used (sent back to the model), or null. Exported for the tests.
 * `allowed` is the text whose numbers the draft may use (the brief, the history, today).
 */
export function checkPlan(p: PlanDraft, ctx: { brief: string; allowed: string; today: string; times: Set<string> }): string | null {
  if (!p.title.trim()) return `"title" is empty`;
  if (p.title.length > 75) return `"title" is longer than 75 characters`;
  if (p.summary.length > 140) return `"summary" is longer than 140 characters`;
  if (p.category && !(p.category in EVENT_CATEGORIES)) return `"category" must be one of ${Object.keys(EVENT_CATEGORIES).join(", ")} or ""`;
  if (!Array.isArray(p.tags) || !Array.isArray(p.agenda) || !Array.isArray(p.tickets) || !Array.isArray(p.notes)) return "tags, agenda, tickets and notes must be lists";

  if (p.date) {
    const why = checkDate(p.date, ctx.brief, ctx.today);
    if (why) return why;
  }
  for (const [k, t] of [["start_time", p.start_time], ["end_time", p.end_time]] as const) {
    if (!t) continue;
    if (!HHMM.test(t)) return `"${k}" must be HH:MM (24-hour) or ""`;
    if (!ctx.times.has(t)) return `"${k}" ${t} isn't a time in the brief or the past events; leave it "" and ask in "notes"`;
  }
  if (p.start_time && p.end_time && p.end_time <= p.start_time) return `"end_time" must be after "start_time"`;

  // Agenda times are Ivy's own proposal, but inside the event's hours and in order.
  let last = "";
  for (const a of p.agenda) {
    if (typeof a?.title !== "string" || !a.title.trim()) return "every agenda item needs a title";
    if (!HHMM.test(a.time ?? "")) return `agenda time "${a.time}" must be HH:MM`;
    if (p.start_time && a.time < p.start_time) return `agenda time ${a.time} is before the start (${p.start_time})`;
    if (p.end_time && a.time > p.end_time) return `agenda time ${a.time} is after the end (${p.end_time})`;
    if (a.time < last) return "the agenda must be in time order";
    last = a.time;
  }

  const allowedNumbers = new Set(numbersIn(ctx.allowed));
  for (const t of p.tickets) {
    if (typeof t?.name !== "string" || !t.name.trim()) return "every ticket needs a name";
    for (const [k, v] of [["price", t.price], ["capacity", t.capacity]] as const) {
      if (k === "capacity" && v === "") continue;
      const n = numbersIn(v ?? "");
      if (n.length !== 1) return `ticket "${t.name}": "${k}" must be one amount in digits${k === "capacity" ? ' or ""' : ""}`;
      if (n[0] !== "0" && !allowedNumbers.has(n[0]!)) return `ticket "${t.name}": the ${k} ${n[0]} isn't in the brief or the past events; never make one up`;
    }
  }

  // The words may use the brief's and history's numbers, the checked date and times, and the agenda's times.
  const words = [p.title, p.summary, p.description, ...p.notes, ...p.tags].join("\n");
  const own = [p.date, p.date.slice(8).replace(/^0/, ""), p.start_time, p.end_time, ...p.agenda.map((a) => a.time), ...[...ctx.times]].join(" ");
  const ok = new Set([...allowedNumbers, ...numbersIn(own)]);
  const made = numbersIn(words).filter((n) => !ok.has(n));
  if (made.length) return `the words contain numbers that are not in the brief or the past events (${[...new Set(made)].join(", ")}); copy numbers exactly and never work out new ones`;

  const fields = toFields(p, "NGN", "Africa/Lagos");
  const parsed = eventFieldsSchema.safeParse(fields);
  if (!parsed.success) return `the draft doesn't fit the event form: ${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}`;
  return null;
}

/** The draft as the builder's fields (the same shape POST /events takes). */
export function toFields(p: PlanDraft, currency: string, timezone: string): EventFieldsInput {
  const at = (time: string) => (p.date && time ? `${p.date}T${time}` : null);
  const tags = [...new Set(p.tags.map((t) => t.trim().toLowerCase().slice(0, 30)).filter(Boolean))].slice(0, 6);
  return {
    title: p.title.trim(),
    summary: p.summary.trim() || null,
    description: p.description.trim() || null,
    category: (p.category || null) as EventFieldsInput["category"],
    format: p.format,
    startsLocal: at(p.start_time) ?? (p.date ? `${p.date}T00:00` : null),
    endsLocal: at(p.end_time),
    timezone,
    venueName: p.format === "online" ? null : p.venue_name.trim() || null,
    address: p.format === "online" ? null : p.address.trim() || null,
    city: p.city.trim() || null,
    tags,
    currency: currency as EventFieldsInput["currency"],
    agenda: p.agenda.slice(0, 20).map((a) => ({ time: a.time, title: a.title.trim().slice(0, 200) })),
    tickets: p.tickets.slice(0, 6).map((t) => {
      const price = amount(t.price) ?? 0;
      const capacity = t.capacity === "" ? null : amount(t.capacity);
      return { name: t.name.trim().slice(0, 80), priceMinor: Math.round(price * 100), capacity: capacity && capacity > 0 ? Math.round(capacity) : null };
    }),
  };
}

/** POST /ivy/plan */
export async function planEvent(ctx: WorkspaceContext, input: PlanEventInput, now = new Date()): Promise<EventPlanResult> {
  const ws = await getWorkspace(ctx.workspace.id);
  const timezone = ws?.timezone ?? "Africa/Lagos";
  const currency = ws?.currency ?? "NGN";
  const today = localToday(now, timezone);
  const todayWords = `${dayWords(today)} (${today})`;
  const history = await historyLines(ctx);
  const allowed = [input.brief, history.text, today].join("\n");
  const times = new Set([...timesIn(input.brief), ...timesIn(history.text)]);

  const result = await runTask<PlanDraft>(
    "event_plan",
    { today: todayWords, workspace: ws?.name ?? "your workspace", currency, timezone, history: history.text, brief: input.brief },
    { workspaceId: ctx.workspace.id, userId: ctx.user.id, check: (out) => checkPlan(out as PlanDraft, { brief: input.brief, allowed, today, times }) },
  );
  const fields = eventFieldsSchema.parse(toFields(result.output, currency, timezone));
  const notes = result.output.notes.map((n) => n.trim()).filter(Boolean).slice(0, 5);
  const allowance = await allowanceFor(ctx.workspace.id, now);
  return { fields, notes, basis: { pastEvents: history.count }, allowance: { left: allowance.left, limit: allowance.limit } };
}

const SHAPE = {
  summary: "one or two lines, at most 140 characters, that make the right people want to come.",
  description: "80 to 200 words for the event page: what happens, who it is for, what guests get. Short paragraphs separated by a blank line.",
};

/** The builder's fields as plain lines for write_copy (only what's filled in). */
export function detailLines(e: EventFieldsInput): string {
  const lines: string[] = [];
  if (e.title) lines.push(`Title: ${e.title}`);
  if (e.category) lines.push(`Kind of event: ${EVENT_CATEGORIES[e.category]}`);
  if (e.format) lines.push(`Format: ${e.format.replace("_", " ")}`);
  if (e.startsLocal) {
    lines.push(`When: ${dayWords(e.startsLocal.slice(0, 10))}, ${e.startsLocal.slice(11, 16)}${e.endsLocal ? ` to ${e.endsLocal.slice(11, 16)}` : ""}`);
  }
  const where = [e.venueName, e.address, e.city].filter(Boolean).join(", ");
  if (where) lines.push(`Where: ${where}`);
  if (e.tags?.length) lines.push(`Topics: ${e.tags.join(", ")}`);
  if (e.agenda?.length) lines.push(`Agenda:\n${e.agenda.map((a) => `  ${a.time ? `${a.time} ` : ""}${a.title}`).join("\n")}`);
  if (e.tickets?.length) {
    lines.push(
      `Tickets:\n${e.tickets.map((t) => `  ${t.name}: ${t.priceMinor > 0 ? money(t.priceMinor, e.currency ?? "NGN") : "free"}${t.capacity ? `, ${t.capacity} places` : ""}`).join("\n")}`,
    );
  }
  if (e.speakers?.length) lines.push(`Speakers:\n${e.speakers.map((s) => `  ${s.name}${s.role ? `, ${s.role}` : ""}`).join("\n")}`);
  if (e.summary) lines.push(`Summary: ${e.summary}`);
  return lines.join("\n");
}

/** POST /ivy/write */
export async function writeCopy(ctx: WorkspaceContext, input: WriteCopyInput, now = new Date()): Promise<WriteCopyResult> {
  const details = detailLines(input.event);
  const current = (input.target === "summary" ? input.event.summary : input.event.description) ?? "";
  const facts = `${details}\n${current}`;
  const max = input.target === "summary" ? 140 : 2000;
  const result = await runTask<{ text: string }>(
    "write_copy",
    { details: details || "Only a title so far.", target: input.target, current: current || "(nothing yet)", shape: SHAPE[input.target] },
    {
      workspaceId: ctx.workspace.id,
      userId: ctx.user.id,
      check: (out) => {
        const text = String((out as { text?: unknown }).text ?? "").trim();
        if (!text) return `"text" is empty`;
        if (text.length > max) return `"text" is longer than ${max} characters`;
        const ok = new Set([...numbersIn(facts), ...numbersIn([...timesIn(facts)].join(" "))]);
        const made = numbersIn(text).filter((n) => !ok.has(n));
        if (made.length) return `it contains numbers that are not in the details (${[...new Set(made)].join(", ")}); copy numbers exactly and never work out new ones`;
        return null;
      },
    },
  );
  const allowance = await allowanceFor(ctx.workspace.id, now);
  return { text: result.output.text.trim(), allowance: { left: allowance.left, limit: allowance.limit } };
}
