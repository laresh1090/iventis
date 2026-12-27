# 26. Plan with Ivy and Write with Ivy

**Goal:** two ways Ivy helps an organiser fill in an event.

1. **Plan with Ivy**, a gold card at the top of a **new** event's builder. The organiser writes the event in their own words:

   > Design Meetup #15 on Friday 22 January, 6:30pm to 9pm at CcHub, Yaba. Free. Two short talks on research ops for product designers, then networking.

   and presses **Draft my event**. A few seconds later the card shows a draft: title, summary, when (Fri 22 Jan 2027, 18:30–21:00), where (CcHub, Lagos), tickets (General · Free · 380 places), an agenda, and **Ivy's notes** ("Places: 380, like your past events. Add your speakers when you have them."). **Use this draft** saves it and reopens the builder with every field filled in. **Change my brief** goes back to the text.

2. **Write with Ivy**, two buttons in the builder: one above the summary, one in the description's toolbar. Each writes that field from what is already in the form, and types it in.

**Why it's Ivy and not a template (D-66, D-78):** the gaps in a brief are filled from **the organiser's own past events**: their usual venue, start time, ticket names, prices and number of places. Never from a guess. And everything that costs money if wrong is **checked in code** before the organiser sees it:

| In the draft | Must be |
|---|---|
| a ticket's price or number of places | a number written in the brief or in the past events |
| start and end time | a time written in the brief or the past events (6:30pm = 18:30) |
| the date | today or later; the weekday and month the brief names; a day written in the brief, or a relative day ("next Friday") |
| agenda times | the only numbers Ivy may propose: in order, inside the event's hours |
| the words (title, summary, description, notes, tags) | only numbers from the above (the number guard, guide 24) |
| the whole draft | valid for the event form's own schema |

A draft that breaks a rule goes back to the model with the reason (the waterfall's one repair), then to the next key.

**How it fits together:**

```
builder (new event)
  <PlanWithIvy>  components/app/ivy-plan.tsx
     POST /api/v1/ivy/plan { brief }
        services/ivy-plan.ts planEvent()
           historyLines(): the last 8 past events, as plain lines
           runTask("event_plan", { today, workspace, currency, timezone, history, brief }, { check: checkPlan })
           toFields(): the draft → EventFieldsInput (the same shape POST /events takes)
        ◄── { fields, notes, basis: { pastEvents }, allowance }
     "Use this draft" → builder.applyPlan(fields)
        POST /events (or PATCH the draft the page already saved) → full page load of /events/{id}/edit

builder (any event)
  "Write with Ivy" → POST /api/v1/ivy/write { target: summary | description, event: the form as it is now }
        writeCopy(): detailLines() → runTask("write_copy", …, { check: length + number guard })
        ◄── { text, allowance }   → typed into the field → the builder's autosave
```

**Time:** one day.

**Before you start:** guides 24 (the waterfall) and 25 (Ask Ivy) are done.

**Decisions:** D-78 (new).

**Not in this guide (and why):**

- **Per-platform versions of the text.** Iventis's own limits (title 75, summary 140) already equal the strictest site pack's limits (`limits` in `backend/site-packs/*.json`), so every platform's text fits today. When a pack with tighter limits arrives, `listingSource` (guide 15) is where a platform's own version would be swapped in.
- **Run of show, checklist, budget.** They need somewhere to live; the agenda is the run of the event for now. Emails are Phase 3.

---

## Part A: two task files

### A1. `event_plan`

Create `backend/src/ai/tasks/event-plan.ts`:

```ts
// backend/src/ai/tasks/event-plan.ts
/**
 * event_plan: "Plan with Ivy" on the new-event page. The organiser describes
 * the event in their own words (the brief); Ivy turns it into a draft of the
 * builder's fields, filling gaps from the organiser's own past events, never
 * from guesses. services/ivy-plan.ts checks every number, price, time and date
 * against the brief and the history before the organiser sees the draft.
 */
export default `---
key: event_plan
version: 1
mode: json
effort: medium
max_tokens: 2500
metered: true
cache_hours: 0
budget_seconds: 40
required_keys: title, summary, description, category, format, date, start_time, end_time, venue_name, address, city, tags, agenda, tickets, notes
---
## System
You are Ivy, the assistant inside Iventis, an app event organisers in Nigeria use to plan events, list them on other platforms, sell tickets and check people in. Here you turn an organiser's description of an event (the brief) into a first draft of the event, which they will check and edit before anything is published.

Where things come from:
- The brief comes first. Everything the organiser wrote wins.
- Where the brief is silent, use the organiser's own past events (given below): their usual venue, start time, ticket names, prices and number of places for this kind of event. Say so in "notes" ("Price: free, like your last three meetups").
- Where neither has it, leave the field empty ("" or an empty list) and add a note asking for it. Never guess a price, a number of places, a date, a time or a venue.

Rules you never break:
- Every number you write (prices, places, times, dates) must come from the brief or the past events exactly. Never add, subtract, round, average or convert amounts. The only times you may propose yourself are the agenda's times, and they must sit between the start and end times.
- "date" is YYYY-MM-DD. Work it out only from what the brief says ("Friday 15 January", "next Saturday"), on or after today. If the brief gives no date, leave it "".
- "start_time" and "end_time" are 24-hour HH:MM ("6:30pm" is "18:30").
- "title": at most 75 characters, the event's real name, no emoji.
- "summary": one or two lines, at most 140 characters, that make the right people want to come.
- "description": 80 to 200 words of plain English for the event page: what happens, who it is for, what guests get. Short paragraphs separated by a blank line. No hype words ("amazing", "unmissable"), no exclamation marks, no emoji, no markdown.
- "category": one of conference, meetup, workshop, concert, party, panel, or "" if none fits.
- "format": in_person, online or hybrid.
- "tags": up to 6 short lowercase topic words.
- "agenda": the run of the event, 3 to 8 items in order, each a time and a short title ("Doors open and networking"). Empty if there is no start time.
- "tickets": each with "name", "price" (the amount as written in the brief or past events, digits only, "0" for free) and "capacity" (digits only, or "" for no limit). Empty if the brief and the past events say nothing about tickets.
- "notes": 1 to 5 short sentences: what you took from past events, and what the organiser still needs to decide.

## Prompt
Today is {{today}}. The workspace is "{{workspace}}". Prices are in {{currency}}. Times are local ({{timezone}}).

The organiser's past events:
{{history}}

The organiser's brief:
"""
{{brief}}
"""

Write the draft.

## Schema
\`\`\`json
{
  "type": "object",
  "properties": {
    "title": { "type": "string", "maxLength": 75 },
    "summary": { "type": "string", "maxLength": 140 },
    "description": { "type": "string", "maxLength": 2000 },
    "category": { "type": "string", "enum": ["", "conference", "meetup", "workshop", "concert", "party", "panel"] },
    "format": { "type": "string", "enum": ["in_person", "online", "hybrid"] },
    "date": { "type": "string" },
    "start_time": { "type": "string" },
    "end_time": { "type": "string" },
    "venue_name": { "type": "string" },
    "address": { "type": "string" },
    "city": { "type": "string" },
    "tags": { "type": "array", "items": { "type": "string" } },
    "agenda": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": { "time": { "type": "string" }, "title": { "type": "string" } },
        "required": ["time", "title"],
        "additionalProperties": false
      }
    },
    "tickets": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": { "name": { "type": "string" }, "price": { "type": "string" }, "capacity": { "type": "string" } },
        "required": ["name", "price", "capacity"],
        "additionalProperties": false
      }
    },
    "notes": { "type": "array", "items": { "type": "string" } }
  },
  "required": ["title", "summary", "description", "category", "format", "date", "start_time", "end_time", "venue_name", "address", "city", "tags", "agenda", "tickets", "notes"],
  "additionalProperties": false
}
\`\`\`
`;
```

Points to notice:

- `effort: medium` and `max_tokens: 2500`: a plan is the biggest thing Ivy writes, and it's worth a little more thought. `budget_seconds: 40` for the same reason.
- `metered: true`: the organiser asked for it, so it counts towards the monthly allowance (guide 24, Part F).
- **"Where things come from"** is the heart of the prompt: brief → past events (say so in notes) → empty + a note. The model is told *never* to guess a price, a number of places, a date, a time or a venue. The checks in Part C enforce it.
- Prices are asked for **as written** (`"price": "5000"`), as strings, not as kobo. Converting to the smallest unit is our job (`toFields`), not the model's: "our maths".
- Every field is in `required` with `additionalProperties: false` (strict structured output, as in guide 25).

### A2. `write_copy`

Create `backend/src/ai/tasks/write-copy.ts`:

```ts
// backend/src/ai/tasks/write-copy.ts
/**
 * write_copy: the builder's "Write with Ivy". Writes an event's summary or
 * description from what the organiser has already filled in. Every number in
 * the text must be in the event's details (services/ivy-plan.ts checks).
 */
export default `---
key: write_copy
version: 1
mode: json
effort: low
max_tokens: 900
metered: true
cache_hours: 0
budget_seconds: 25
required_keys: text
---
## System
You are Ivy, the assistant inside Iventis, an app event organisers in Nigeria use to run their events. You write the words on an organiser's event page from the details they have filled in.

Rules you never break:
- Use only the details you are given. Never invent a speaker, a sponsor, a prize, a perk or a number.
- Every number you write must appear in the details exactly as written there. Never add, subtract, round or convert.
- Plain English for the people who would come: what happens, who it is for, what they get. No hype words ("amazing", "unmissable"), no exclamation marks, no emoji, no markdown, no hashtags.
- If the organiser already wrote something, keep what they meant and make it clearer; don't change the facts.

## Prompt
The event's details:
{{details}}

What the organiser has written so far for the {{target}}:
"""
{{current}}
"""

Write the {{target}}: {{shape}}
Reply as {"text": "..."}.

## Schema
\`\`\`json
{
  "type": "object",
  "properties": { "text": { "type": "string", "maxLength": 2000 } },
  "required": ["text"],
  "additionalProperties": false
}
\`\`\`
`;
```

`{{target}}` is `summary` or `description`; `{{shape}}` says how long (Part C); `{{current}}` is what the organiser already wrote, so Ivy improves it instead of starting over.

Register both in `backend/src/ai/tasks.ts`:

```ts
import eventPlanTask from "./tasks/event-plan.ts";
import writeCopyTask from "./tasks/write-copy.ts";
// …
const SOURCES = [pingTask, eventBriefTask, askStepTask, eventPlanTask, writeCopyTask];
```

---

## Part B: request and answer shapes

Append to `backend/src/schemas/ivy.ts` (and import `eventFieldsSchema` from `./event.ts` at the top):

```ts
// backend/src/schemas/ivy.ts (part)
// ---- Plan with Ivy and Write with Ivy (services/ivy-plan.ts, guide 26) ----

export const planEventSchema = z.object({
  brief: z
    .string()
    .trim()
    .min(20, "Tell Ivy a little more: what, when, where and for whom.")
    .max(3000, "Keep the brief to 3,000 characters or fewer.")
    .describe("The event in the organiser's own words."),
});
export type PlanEventInput = z.infer<typeof planEventSchema>;

export const eventPlanResultSchema = z.object({
  fields: eventFieldsSchema.describe("A draft of the builder's fields, checked like any event input. Nothing is saved until the organiser applies it (POST /events or PATCH /events/{id})."),
  notes: z.array(z.string()).describe("What Ivy took from past events, and what the organiser still has to decide."),
  basis: z.object({ pastEvents: z.number().int() }).describe("How many past events Ivy looked at."),
  allowance: z.object({ left: z.number().int(), limit: z.number().int() }),
});
export type EventPlanResult = z.infer<typeof eventPlanResultSchema>;

export const writeCopySchema = z.object({
  target: z.enum(["summary", "description"]),
  event: eventFieldsSchema.describe("The builder's fields as they are now (saved or not)."),
});
export type WriteCopyInput = z.infer<typeof writeCopySchema>;

export const writeCopyResultSchema = z.object({
  text: z.string(),
  allowance: z.object({ left: z.number().int(), limit: z.number().int() }),
});
export type WriteCopyResult = z.infer<typeof writeCopyResultSchema>;
```

The plan's `fields` **is** `eventFieldsSchema`, the same schema `POST /events` validates. So a plan that passes can always be saved, and the frontend needs no new types.

---

## Part C: the service `ivy-plan.ts`

Create `backend/src/services/ivy-plan.ts`:

```ts
// backend/src/services/ivy-plan.ts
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
```

Read it in this order.

### C1. Small helpers

- `localToday(now, tz)`: today's date where the organiser is. `Intl.DateTimeFormat("en-CA")` formats as `YYYY-MM-DD`, which compares correctly as a string (`"2027-01-15" < "2027-01-22"`).
- `dayWords("2027-01-22")` → `"Friday 22 January 2027"` (`short` → `"Fri 22 Jan 2027"`). Noon UTC is used so the weekday never shifts with time zones.
- `timesIn(text)` finds every clock time and returns 24-hour `HH:MM`: `6pm` → `18:00`, `6:30 pm` → `18:30`, `9.15PM` → `21:15`, `12am` → `00:00`, `18:30` → `18:30`, `noon` → `12:00`. Numbers that aren't times ("room 4", "2026") are ignored. The first regex reads am/pm times; the second reads 24-hour times not followed by am/pm.

### C2. `checkDate`

The model turns "Friday 22 January" into `2027-01-22`. That is arithmetic, so we check it:

1. the right shape, a real date;
2. not before today;
3. if the brief names exactly one weekday, the date falls on it;
4. if the brief names exactly one month, the date is in it;
5. the day is written in the brief ("22", "22nd"), **or** the brief is relative ("next Friday", "tomorrow", "this weekend"). With neither, there is no date, so `date` must be `""`.

### C3. `historyLines`

The workspace's last 8 past events (`eventBoard`, then `getEvent` for tickets), one line each:

```
- "Design Meetup #13" (meetup, in person): Mon 16 Nov 2026, 18:30–21:00, CcHub, Yaba, Lagos; 120 signed up, 80 came; tickets: "General" free, 380 places.
```

Titles, dates, venues, ticket tiers and counts. **No guest's name or email.**

### C4. `checkPlan`

The rules in the table at the top, in code. It returns the first problem as a sentence the model can act on ("ticket "General": the price 2000 isn't in the brief or the past events; never make one up"), or `null`. Three details:

- Ticket numbers are compared with `numbersIn` (guide 24), which removes thousands commas, so `"₦15,000"` and `15000` match.
- The words' allowed numbers include the draft's own **checked** date, times and agenda times, so "from 18:30" in the description passes.
- At the end, the draft is converted (`toFields`) and validated with `eventFieldsSchema`, so an empty ticket name or a 76-character title is caught here, with the schema's own message.

### C5. `toFields`

The draft → `EventFieldsInput`: `startsLocal = date + "T" + start_time` (the date alone at 00:00 if there's no time; `null` without a date), venue and address dropped for online events, tags lower-cased and de-duplicated (at most 6), prices converted to the smallest unit (`₦15,000` → `1500000`), an empty capacity → `null` (no limit). Currency and time zone come from the workspace, never from the model.

### C6. `planEvent` and `writeCopy`

`planEvent` gathers the workspace, today, the history, `allowed` (brief + history + today) and `times` (from the brief and history), runs `event_plan` with `checkPlan`, converts the result, and returns it with the notes, `basis.pastEvents` and the allowance left.

`writeCopy` turns the form into plain lines (`detailLines`: title, kind, format, when, where, topics, agenda, tickets with `money()`, speakers, summary), runs `write_copy`, and checks the text: not empty, at most 140 characters for a summary (2,000 for a description), and the number guard against the details and what the organiser already wrote.

---

## Part D: endpoints and routes

Append to `backend/src/api/endpoints/ivy.ts` (and add the four schemas to its import):

```ts
// backend/src/api/endpoints/ivy.ts (part)
export const planEvent = defineEndpoint({
  id: "ivy.plan",
  method: "POST",
  path: "/ivy/plan",
  summary: "Plan an event with Ivy",
  description:
    "Turns the organiser's description of an event into a draft of the builder's fields: from the brief first, then the " +
    "workspace's own past events (venue, times, ticket names, prices, places), never from guesses. Every price, number of " +
    "places, time and date is checked against the brief and the past events; only the agenda's times are Ivy's own, inside " +
    "the event's hours. Nothing is saved: apply the fields with POST /events or PATCH /events/{id}. Counts once towards the " +
    "monthly Ivy allowance. Errors: ivy_unavailable (503), ivy_allowance_used (422), rate_limited (429).",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["write"] },
  body: planEventSchema,
  response: eventPlanResultSchema,
  successStatus: 200,
});

export const writeCopy = defineEndpoint({
  id: "ivy.write",
  method: "POST",
  path: "/ivy/write",
  summary: "Write an event's summary or description with Ivy",
  description:
    "Writes the summary (at most 140 characters) or the description from the builder's fields as they are now. The text may " +
    "contain only numbers that are in those fields. Nothing is saved. Counts once towards the monthly Ivy allowance.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["write"] },
  body: writeCopySchema,
  response: writeCopyResultSchema,
  successStatus: 200,
});
```

Both need `event:write` (owners and editors). Register them in `backend/src/api/endpoints/index.ts` after `ivyAct`:

```ts
  planEvent: ivy.planEvent,
  writeCopy: ivy.writeCopy,
```

The routes:

```ts
// frontend/src/app/api/v1/ivy/plan/route.ts
/** POST /api/v1/ivy/plan: Plan with Ivy, a brief into a draft event (backend/src/services/ivy-plan.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { planEvent } from "@iventis/backend/services/ivy-plan";

export const POST = handle(endpoints.planEvent, ({ ctx, body }) => planEvent(ctx, body));
```

```ts
// frontend/src/app/api/v1/ivy/write/route.ts
/** POST /api/v1/ivy/write: Write with Ivy, a summary or description (backend/src/services/ivy-plan.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { writeCopy } from "@iventis/backend/services/ivy-plan";

export const POST = handle(endpoints.writeCopy, ({ ctx, body }) => writeCopy(ctx, body));
```

---

## Part E: the Plan with Ivy card

Create `frontend/src/components/app/ivy-plan.tsx`:

```tsx
// frontend/src/components/app/ivy-plan.tsx
"use client";

/**
 * Plan with Ivy: the card at the top of a new event's builder. The organiser
 * describes the event in their own words; POST /ivy/plan returns a checked
 * draft of the builder's fields, shown here first. "Apply" hands the fields to
 * the builder, which saves them through the ordinary event endpoints and
 * reopens with them filled in. Nothing is saved before that click.
 */
import { useState } from "react";
import { CURRENCIES, type EventFieldsInput } from "@iventis/backend/schemas/event";
import type { EventPlanResult } from "@iventis/backend/schemas/ivy";
import { api, ApiError } from "@/lib/api";

const EXAMPLE =
  "Lagos Design Meetup #4 on Friday 15 January, 6pm to 9pm at CcHub, Yaba. Free. Two short talks on research ops, then networking. For designers and researchers.";

/** "Fri 15 Jan 2027, 18:00–21:00" from the draft's local times. */
function when(f: EventFieldsInput): string {
  if (!f.startsLocal) return "No date yet";
  const d = new Date(`${f.startsLocal.slice(0, 10)}T12:00:00Z`);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const start = f.startsLocal.slice(11, 16);
  return `${day}${start !== "00:00" ? `, ${start}` : ""}${f.endsLocal ? `–${f.endsLocal.slice(11, 16)}` : ""}`;
}

function price(minor: number, currency: string): string {
  if (minor === 0) return "Free";
  const symbol = CURRENCIES[currency as keyof typeof CURRENCIES] ?? `${currency} `;
  return `${symbol}${(minor / 100).toLocaleString("en-NG")}`;
}

export function PlanWithIvy({ onApply }: { onApply: (fields: EventFieldsInput) => Promise<string | null> }) {
  const [brief, setBrief] = useState("");
  const [state, setState] = useState<"idle" | "drafting" | "applying">("idle");
  const [plan, setPlan] = useState<EventPlanResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);

  async function draft() {
    if (brief.trim().length < 20 || state !== "idle") return;
    setState("drafting");
    setProblem(null);
    try {
      setPlan(await api<EventPlanResult>("/ivy/plan", { method: "POST", body: { brief } }));
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Ivy couldn't draft this just now. Please try again.");
    } finally {
      setState("idle");
    }
  }

  async function apply() {
    if (!plan) return;
    setState("applying");
    setProblem(null);
    const failed = await onApply(plan.fields);
    if (failed) {
      setProblem(failed);
      setState("idle");
    }
    // On success the builder reopens with the event filled in.
  }

  if (closed) return null;
  const f = plan?.fields;
  const currency = f?.currency ?? "NGN";

  return (
    <section
      id="plan-with-ivy"
      aria-label="Plan with Ivy"
      // Typing the brief isn't editing the event: keep these keystrokes from the builder's
      // form, which saves a draft on every input and change event it hears.
      onInput={(e) => e.stopPropagation()}
      onChange={(e) => e.stopPropagation()}
      className="rounded-[28px] bg-gradient-to-br from-gold-100 to-white p-6 ring-1 ring-gold-300 sm:p-8">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400">
          <i className="fa-solid fa-sparkles" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold text-forest-900">Plan with Ivy</h2>
          <p className="text-sm text-ink-500">Describe the event in your own words. Ivy drafts it from what you write and from your past events, and never guesses a price, a date or a number of places.</p>
        </div>
        <button type="button" onClick={() => setClosed(true)} aria-label="Hide Plan with Ivy" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-white">
          <i className="fa-regular fa-xmark" />
        </button>
      </div>

      {!plan ? (
        // No <form> here: this card sits inside the builder's form, and a form inside a form
        // would submit the builder (its submit is "Publish & sync").
        <div className="mt-5">
          <label htmlFor="ivy-brief" className="sr-only">
            Your event, in your own words
          </label>
          <textarea
            id="ivy-brief"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void draft();
              }
            }}
            rows={4}
            maxLength={3000}
            placeholder={EXAMPLE}
            className="block w-full resize-y rounded-xl border border-gold-300 bg-white px-4 py-3 text-forest-900 outline-none placeholder:text-ink-300 focus:border-gold-500 focus:ring-4 focus:ring-gold-400/20"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void draft()} disabled={state !== "idle" || brief.trim().length < 20} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-800 disabled:opacity-50">
              <i className={`fa-solid fa-sparkles text-gold-400 ${state === "drafting" ? "animate-pulse" : ""}`} />
              {state === "drafting" ? "Ivy is drafting…" : "Draft my event"}
            </button>
            <p className="text-xs text-ink-500">What, when, where, for whom, and the price if you know it. Ctrl+Enter drafts it.</p>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div className="rounded-2xl bg-white p-5 ring-1 ring-forest-900/10">
            <p className="font-display text-xl font-bold leading-tight text-forest-900">{f!.title}</p>
            {f!.summary && <p className="mt-1 text-sm text-ink-500">{f!.summary}</p>}
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">When</dt>
                <dd className="text-forest-900">{when(f!)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Where</dt>
                <dd className="text-forest-900">{f!.format === "online" ? "Online" : [f!.venueName, f!.city].filter(Boolean).join(", ") || "Not decided"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Tickets</dt>
                <dd className="text-forest-900">
                  {f!.tickets?.length
                    ? f!.tickets.map((t) => `${t.name} · ${price(t.priceMinor, currency)}${t.capacity ? ` · ${t.capacity} places` : ""}`).join("; ")
                    : "Not decided"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Agenda</dt>
                <dd className="text-forest-900">
                  {f!.agenda?.length ? (
                    <ol className="space-y-0.5">
                      {f!.agenda.map((a, i) => (
                        <li key={i}>
                          <span className="tabular-nums text-ink-500">{a.time}</span> {a.title}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    "None yet"
                  )}
                </dd>
              </div>
            </dl>
          </div>
          {plan.notes.length > 0 && (
            <div className="rounded-2xl bg-white/70 p-4 text-sm ring-1 ring-gold-300">
              <p className="font-semibold text-forest-900">Ivy&rsquo;s notes</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-forest-900/85">
                {plan.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void apply()} disabled={state !== "idle"} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-800 disabled:opacity-50">
              <i className="fa-regular fa-check text-gold-400" />
              {state === "applying" ? "Filling in…" : "Use this draft"}
            </button>
            <button type="button" onClick={() => setPlan(null)} disabled={state !== "idle"} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30 disabled:opacity-50">
              <i className="fa-regular fa-pen" />
              Change my brief
            </button>
            <p className="text-xs text-ink-500">
              From your brief{plan.basis.pastEvents > 0 ? ` and ${plan.basis.pastEvents} past event${plan.basis.pastEvents === 1 ? "" : "s"}` : ""} · {plan.allowance.left} of {plan.allowance.limit} Ivy requests left this month
            </p>
          </div>
        </div>
      )}
      {problem && (
        <p className="mt-3 flex gap-2 rounded-xl bg-white px-4 py-3 text-sm text-forest-900 ring-1 ring-gold-300">
          <i className="fa-regular fa-circle-exclamation mt-0.5 text-gold-700" />
          {problem}
        </p>
      )}
    </section>
  );
}
```

How it's built:

- **Two views:** the brief (a textarea with a realistic example as placeholder, and **Draft my event**), then the draft (a white summary card, Ivy's notes, and the buttons in one row: **Use this draft**, **Change my brief**, and a line "From your brief and 6 past events · 29 of 30 Ivy requests left this month").
- **No `<form>` inside.** The card sits inside the builder's `<form>`. A form inside a form isn't valid HTML, and its submit button would submit the builder, whose submit is "Publish & sync". So the button is `type="button"` with `onClick`, and **Ctrl+Enter** drafts from the textarea.
- **Its keystrokes stop at the card** (`onInput` and `onChange` call `e.stopPropagation()`). The builder's form saves a draft on every `input` and `change` event it hears (React fires `onChange` on every keystroke in a text box). Without this, typing a brief would create an "Untitled event" draft.
- `when()` and `price()` format the draft for reading; the real values are the fields themselves.
- The × hides the card for this visit.
- Colours: a gold-to-white gradient with a `gold-300` ring (Ivy's colours), the button `forest-900` with a gold icon, as everywhere else.

---

## Part F: the builder

In `frontend/src/components/app/EventBuilder.tsx`:

### F1. Imports and state

```tsx
import { api, ApiError, apiError, upload } from "@/lib/api";
import { PlanWithIvy } from "@/components/app/ivy-plan";
import type { WriteCopyResult } from "@iventis/backend/schemas/ivy";
```

Delete the old `IVY_TEXT` constant (the scripted demo text). Replace the `ivyBusy` state with:

```tsx
const [ivyBusy, setIvyBusy] = useState<"summary" | "description" | null>(null);
const [ivyProblem, setIvyProblem] = useState<{ target: "summary" | "description"; message: string } | null>(null);
```

### F2. `ivyWrite` and `applyPlan`

Replace the old `ivyWrite` with these two functions:

```tsx
// frontend/src/components/app/EventBuilder.tsx (part)
  /**
   * "Write with Ivy": POST /ivy/write with the form as it is now, then types
   * the answer in. The text may only use numbers that are in the form.
   */
  async function ivyWrite(target: "summary" | "description") {
    const form = formRef.current;
    if (!form || ivyBusy) return;
    setIvyBusy(target);
    setIvyProblem(null);
    let text: string;
    try {
      text = (await api<WriteCopyResult>("/ivy/write", { method: "POST", body: { target, event: collect(form, latest.current) } })).text;
    } catch (err) {
      setIvyProblem({ target, message: err instanceof ApiError ? err.message : "Ivy couldn't write this just now. Please try again." });
      setIvyBusy(null);
      return;
    }
    const box = form.querySelector<HTMLTextAreaElement>("#description");
    const show = (part: string) => (target === "summary" ? setSummary(part) : box && (box.value = part));
    const step = Math.max(1, Math.ceil(text.length / 120)); // about two seconds, however long
    let i = 0;
    const type = () => {
      i = Math.min(text.length, i + step);
      show(text.slice(0, i));
      if (i < text.length) setTimeout(type, 16);
      else {
        setIvyBusy(null);
        bump(); // saves the draft
      }
    };
    type();
  }

  /**
   * Plan with Ivy's "Use this draft": waits for any save in flight, saves the
   * plan's fields (a new draft, or the draft this page already made), then
   * reopens the builder on it. Returns a message when that fails.
   */
  async function applyPlan(fields: EventFieldsInput): Promise<string | null> {
    await chain.current.catch(() => undefined);
    const headers = { "Content-Type": "application/json" };
    const body = JSON.stringify({ ...fields, cover: latest.current.cover });
    const res = eventId.current
      ? await fetch(`/api/v1/events/${eventId.current}`, { method: "PATCH", headers, body })
      : await fetch("/api/v1/events", { method: "POST", headers, body });
    if (!res.ok) return errorMessage(res);
    const saved = (await res.json()) as EventDto;
    // A full page load, not router.push: the builder already rewrote the address with
    // history.replaceState when it first saved, so the router would treat this as the same
    // page and keep this builder, whose next save would put its old rows back over the plan.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/events/${saved.id}/edit`);
    return null;
  }
```

- `ivyWrite` sends `collect(form, latest.current)`, the same function the autosave uses, so Ivy sees exactly what the organiser sees, saved or not. The answer is typed in over about two seconds (`step` grows with the text's length). The summary is React state (`setSummary`); the description is an uncontrolled textarea, so its `value` is set directly. `bump()` at the end lets the autosave save it.
- `applyPlan` waits for a save in flight (`chain.current`), then creates the event (`POST`) or updates the draft the page already saved (`PATCH`; the builder saves a draft as soon as you type in its fields). It keeps the cover picked on the page. Then it **loads the edit page in full** with `window.location.assign`, not `router.push`. When the builder first saves, it rewrites the address with `history.replaceState`, so Next.js's router would think it is already on that page and keep this builder. Its next autosave would then write its old default rows (an "Early bird" ticket, a "Keynote") back over the plan. The lint rule against `location.assign` is switched off for that one line, with the reason in a comment.

### F3. The buttons

The summary's button becomes:

```tsx
<button type="button" data-ivy-write="summary" onClick={() => void ivyWrite("summary")} disabled={ivyBusy !== null} …>
  <i className={`fa-solid fa-sparkles text-gold-400 ${ivyBusy === "summary" ? "animate-pulse" : ""}`} />
  {ivyBusy === "summary" ? "Writing…" : "Write with Ivy"}
</button>
```

The description's toolbar gets the same button (`data-ivy-write="description"`, `ml-auto` to sit on the right). Under each field:

```tsx
{ivyProblem?.target === "summary" && <IvyProblem message={ivyProblem.message} />}
```

and at the end of the file:

```tsx
// frontend/src/components/app/EventBuilder.tsx (part)
/** Why Write with Ivy couldn't write (allowance used, Ivy unavailable, offline). */
function IvyProblem({ message }: { message: string }) {
  return (
    <p className="mt-2 flex gap-2 rounded-xl bg-gold-100 px-3 py-2 text-xs text-forest-900">
      <i className="fa-regular fa-circle-exclamation mt-0.5 text-gold-700" />
      {message}
    </p>
  );
}
```

### F4. The card

Above the Basics section:

```tsx
{/* Plan with Ivy: new events only (components/app/ivy-plan.tsx) */}
{!initial && <PlanWithIvy onApply={applyPlan} />}
```

`initial` is the saved event when editing, so the card only shows on **/events/new**. A plan can never replace tickets that already have sales.

---

## Part G: tests

Create `backend/tests/ivy-plan.test.ts`:

```ts
// backend/tests/ivy-plan.test.ts
/**
 * Plan with Ivy and Write with Ivy (services/ivy-plan.ts) against the
 * stand-in provider (fake-ai.ts): the draft's numbers, times and date are
 * checked against the brief and the organiser's past events, the draft becomes
 * ordinary event fields, and Write with Ivy keeps to the event's details.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { aiCalls, aiCredentials } from "../src/db/schema/index.ts";
import { addKey } from "../src/ai/keys.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import { checkDate, checkPlan, detailLines, timesIn, toFields, type PlanDraft } from "../src/services/ivy-plan.ts";
import * as ivyPlan from "../src/services/ivy-plan.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const routes = {
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
  plan: handle(endpoints.planEvent, ({ ctx, body }) => ivyPlan.planEvent(ctx, body)),
  write: handle(endpoints.writeCopy, ({ ctx, body }) => ivyPlan.writeCopy(ctx, body)),
};
const call = (route: Route, cookie: string, body?: unknown) =>
  route(request("/x", { method: "POST", cookie, body }), { params: Promise.resolve({}) }).then(async (r) => ({ status: r.status, body: await r.json() }));

const KEY = "ivy-plan-test-key";
const ai = fakeAi();
const prompts = () => ai.callsFor(KEY).map((r) => (r.body.messages as { content: string }[])[1]!.content);

const DRAFT: PlanDraft = {
  title: "Lagos Design Meetup #4",
  summary: "An evening of talks on research ops and good conversation with Lagos designers.",
  description: "Designers, researchers and product people meet at CcHub for short talks on research operations.\n\nCome for the talks, stay for the conversation.",
  category: "meetup",
  format: "in_person",
  date: "2027-01-15",
  start_time: "18:00",
  end_time: "21:00",
  venue_name: "CcHub",
  address: "",
  city: "Lagos",
  tags: ["design", "research"],
  agenda: [
    { time: "18:00", title: "Doors open and networking" },
    { time: "18:45", title: "Talks: research ops in practice" },
    { time: "20:00", title: "Open conversation" },
  ],
  tickets: [{ name: "General", price: "0", capacity: "300" }],
  notes: ["Places: 300, like your last three meetups.", "Add the speakers when you have them."],
};
const reply = (d: Partial<PlanDraft>) => ({ text: JSON.stringify({ ...DRAFT, ...d }) });
const BRIEF = "Lagos Design Meetup #4 on Friday 15 January at 6pm until 9pm, at CcHub in Lagos. Free. Talks on research ops for designers and researchers.";

let organiser: string;
let door: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Ada Organiser", "ada@plan.test");
  const ws = await createWorkspace(o.cookie, "Ada Events", "ada-plan");
  organiser = o.cookie;
  const d = await signUp("Door Person", "door@plan.test");
  await addMember(ws, d.id, "door_staff");
  door = await signIn("door@plan.test");

  const post = (route: Route, params: Record<string, string>, body?: unknown) =>
    route(request("/x", { method: "POST", cookie: organiser, body }), { params: Promise.resolve(params) }).then((r) => r.json());
  for (const [title, startsLocal] of [["Lagos Design Meetup #1", "2026-09-10T18:00"], ["Lagos Design Meetup #2", "2026-10-09T18:00"], ["Lagos Design Meetup #3", "2026-11-13T18:00"]] as const) {
    const e = await post(routes.create, {}, {
      title,
      category: "meetup",
      format: "in_person",
      summary: "Talks and people.",
      description: "Talks, demos and good conversation.",
      timezone: "Africa/Lagos",
      venueName: "CcHub",
      city: "Lagos",
      startsLocal,
      endsLocal: startsLocal.replace("18:00", "21:00"),
      tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
    });
    await post(routes.publish, { id: e.id });
    for (let i = 0; i < 5; i++) await post(routes.add, { id: e.id }, { email: `tobi${i}@plan.test`, name: `Tobi Adeyemi ${i}`, source: "manual" });
  }
  await addKey({ provider: "groq", model: "test-model", apiKey: KEY, tier: "free", baseUrl: fakeUrl("openai") });
});
afterAll(() => ai.stop());
beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.update(aiCredentials).set({ benchedUntil: null });
});

describe("reading times and dates", () => {
  it("reads clock times the way organisers write them", () => {
    expect([...timesIn("Doors 6pm, talks from 6:30 pm, close 9.15PM")]).toEqual(["18:00", "18:30", "21:15"]);
    expect(timesIn("starts 18:30").has("18:30")).toBe(true);
    expect(timesIn("at 12pm").has("12:00")).toBe(true);
    expect(timesIn("at 12am").has("00:00")).toBe(true);
    expect(timesIn("room 4, 2026 edition").size).toBe(0);
  });

  it("checks the model's date against what the brief says", () => {
    const today = "2026-12-24";
    expect(checkDate("2027-01-15", "Friday 15 January", today)).toBeNull(); // a Friday
    expect(checkDate("2027-01-16", "Friday 15 January", today)).toMatch(/saturday, but the brief says friday/);
    expect(checkDate("2027-02-15", "15 January", today)).toMatch(/february, but the brief says january/);
    expect(checkDate("2026-12-01", "1 December", today)).toMatch(/before today/);
    expect(checkDate("2027-01-15", "a meetup soon", today)).toMatch(/no date/);
    expect(checkDate("2027-01-01", "next Friday", today)).toBeNull(); // worked out from a weekday: allowed, and a Friday
    expect(checkDate("15/01/2027", "15 January", today)).toMatch(/YYYY-MM-DD/);
  });
});

describe("the plan's rules", () => {
  const ctx = { brief: BRIEF, allowed: `${BRIEF}\n- "Meetup" … 300 places`, today: "2026-12-24", times: timesIn(BRIEF) };
  it("accepts a draft whose numbers all come from the brief or the history", () => {
    expect(checkPlan(DRAFT, ctx)).toBeNull();
  });
  it("refuses made-up prices, places, times and words", () => {
    expect(checkPlan({ ...DRAFT, tickets: [{ name: "General", price: "5000", capacity: "300" }] }, ctx)).toMatch(/price 5000 isn't in the brief/);
    expect(checkPlan({ ...DRAFT, tickets: [{ name: "General", price: "0", capacity: "250" }] }, ctx)).toMatch(/capacity 250/);
    expect(checkPlan({ ...DRAFT, start_time: "17:30" }, ctx)).toMatch(/17:30 isn't a time in the brief/);
    expect(checkPlan({ ...DRAFT, agenda: [{ time: "22:00", title: "After party" }] }, ctx)).toMatch(/after the end/);
    expect(checkPlan({ ...DRAFT, agenda: [{ time: "19:00", title: "Talks" }, { time: "18:30", title: "Doors" }] }, ctx)).toMatch(/time order/);
    expect(checkPlan({ ...DRAFT, summary: "Join 200 designers for talks." }, ctx)).toMatch(/numbers that are not in the brief or the past events \(200\)/);
    expect(checkPlan({ ...DRAFT, category: "festival" }, ctx)).toMatch(/category/);
  });
  it("turns the draft into the event form's fields", () => {
    const f = toFields(DRAFT, "NGN", "Africa/Lagos");
    expect(f).toMatchObject({
      title: "Lagos Design Meetup #4",
      startsLocal: "2027-01-15T18:00",
      endsLocal: "2027-01-15T21:00",
      venueName: "CcHub",
      tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
      agenda: [{ time: "18:00", title: "Doors open and networking" }, expect.anything(), expect.anything()],
    });
    expect(toFields({ ...DRAFT, tickets: [{ name: "VIP", price: "₦15,000", capacity: "" }] }, "NGN", "Africa/Lagos").tickets).toEqual([{ name: "VIP", priceMinor: 1_500_000, capacity: null }]);
  });
});

describe("POST /ivy/plan", () => {
  it("drafts from the brief and the organiser's past events, after a repair", async () => {
    ai.script(KEY, [reply({ tickets: [{ name: "General", price: "2000", capacity: "300" }] }), reply({})]);
    const { status, body } = await call(routes.plan, organiser, { brief: BRIEF });
    expect(status).toBe(200);
    expect(body.fields).toMatchObject({ title: "Lagos Design Meetup #4", startsLocal: "2027-01-15T18:00", currency: "NGN", timezone: "Africa/Lagos", tickets: [{ priceMinor: 0, capacity: 300 }] });
    expect(body.notes).toContain("Places: 300, like your last three meetups.");
    expect(body.basis).toEqual({ pastEvents: 3 });
    expect(body.allowance).toEqual({ left: 29, limit: 30 });

    const sent = prompts();
    expect(sent[0]).toContain(`- "Lagos Design Meetup #3" (meetup, in person): Fri 13 Nov 2026, 18:00–21:00, CcHub, Lagos; 5 signed up, 0 came; tickets: "General" free, 300 places.`);
    expect(sent[0]).toContain(BRIEF);
    expect(sent[1]).toMatch(/price 2000 isn't in the brief or the past events/);
    expect(JSON.stringify(ai.requests.map((r) => r.body))).not.toMatch(/Tobi|tobi\d@plan\.test/);
  });

  it("sends back a date on the wrong weekday", async () => {
    ai.script(KEY, [reply({ date: "2027-01-16" }), reply({})]);
    const { body } = await call(routes.plan, organiser, { brief: BRIEF });
    expect(body.fields.startsLocal).toBe("2027-01-15T18:00");
    expect(prompts()[1]).toMatch(/is a saturday, but the brief says friday/);
  });

  it("lets editors plan, not door staff, and wants a real brief", async () => {
    expect((await call(routes.plan, door, { brief: BRIEF })).status).toBe(403);
    expect((await call(routes.plan, organiser, { brief: "a party" })).status).toBe(400);
  });
});

describe("POST /ivy/write", () => {
  const event = {
    title: "Lagos Design Meetup #4",
    category: "meetup",
    format: "in_person",
    startsLocal: "2027-01-15T18:00",
    venueName: "CcHub",
    city: "Lagos",
    tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
    agenda: [{ time: "18:45", title: "Talks: research ops in practice" }],
  };

  it("writes from the details, with only their numbers", async () => {
    expect(detailLines(event as never)).toContain("When: Friday 15 January 2027, 18:00");
    ai.script(KEY, [{ text: JSON.stringify({ text: "Join 200 designers at CcHub." }) }, { text: JSON.stringify({ text: "Talks on research ops and good conversation at CcHub, Lagos, from 18:00." }) }]);
    const { status, body } = await call(routes.write, organiser, { target: "summary", event });
    expect(status).toBe(200);
    expect(body.text).toBe("Talks on research ops and good conversation at CcHub, Lagos, from 18:00.");
    expect(prompts()[1]).toMatch(/numbers that are not in the details \(200\)/);
  });

  it("keeps a summary to 140 characters", async () => {
    ai.script(KEY, [{ text: JSON.stringify({ text: "x".repeat(141) }) }, { text: JSON.stringify({ text: "Short and clear." }) }]);
    const { body } = await call(routes.write, organiser, { target: "summary", event });
    expect(body.text).toBe("Short and clear.");
    expect(prompts()[1]).toMatch(/longer than 140/);
  });
});
```

| Test | Proves |
|---|---|
| reads clock times… | `timesIn` for 6pm, 6:30 pm, 9.15PM, 12pm, 12am, 18:30, and no false times |
| checks the model's date… | weekday, month, past, no date, relative day, wrong format |
| accepts a draft… / refuses made-up… | every rule of `checkPlan`, one by one |
| turns the draft into the event form's fields | dates, kobo, no-limit capacity |
| drafts from the brief and the organiser's past events… | the history line the model sees; a made-up price is repaired; fields, notes, basis, allowance; no guest names sent |
| sends back a date on the wrong weekday | the weekday check through the whole request |
| lets editors plan, not door staff… | 403 and 400 |
| writes from the details… / keeps a summary to 140 | the number guard and the length check |

```bash
cd backend
npx vitest run tests/ivy-plan.test.ts   # 10 passed
npx vitest run                          # 274 passed (23 files)
npx tsc --noEmit
```

---

## Part H: run it

With at least one AI key (guide 24, Part L1), or the local stand-in (guide 25, Part H2):

```bash
cd frontend
npx tsc --noEmit && npx eslint src && npx next build && npx next start -p 3000
```

1. Log in as `amara@demo.iventis.test` and click **Create event**.
2. In **Plan with Ivy**, write: "Design Meetup #15 on Friday 22 January, 6:30pm to 9pm at CcHub, Yaba. Free. Two short talks on research ops for product designers, then networking." The address must still be `/events/new` (typing the brief saves nothing).
3. **Draft my event**: expect Fri 22 Jan, 18:30–21:00, CcHub, a free ticket with the places from your past meetups, an agenda inside those hours, and notes.
4. **Use this draft**: the page reloads as `/events/evt_…/edit` with the fields filled, **only** the plan's ticket and agenda rows, and no Plan card.
5. Press **Write with Ivy** in the description's toolbar, then above the summary. Each is typed in; the live preview on the right updates; the draft saves itself.
6. Without any key, Write with Ivy leaves the text alone and shows "Ivy's writing isn't set up on this server yet."

Afterwards, delete the test drafts from the Events page, and remove any stand-in key.

---

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| **Draft my event** reloads the page | The card has a `<form>` inside the builder's form | Use a `type="button"` with `onClick` (Part E) |
| Typing the brief turns the address into `/events/evt_…/edit` | The builder heard the brief's input/change events and saved a draft | `onInput`/`onChange` with `stopPropagation()` on the card (Part E) |
| After **Use this draft**, old rows ("Early bird", "Keynote") are back next to the plan's | `router.push` kept the old builder, which saved its rows again | Load the page in full with `window.location.assign` (Part F2) |
| Keys show `bad_output: … isn't a time in the brief or the past events` | The model guessed a start time | Normal: it's repaired. If the brief has no time, the draft leaves it empty with a note |
| `"date" … is a saturday, but the brief says friday` | The model's date sum was wrong | Repaired automatically; if every key does it, write the date in full in the brief |
| The plan has no tickets | The brief says nothing about price, and there are no past events | Add "Free" or a price to the brief, or fill tickets in the builder |
| Write with Ivy: "Ivy has done as much writing as it can today" / allowance used | The daily paid cap or the monthly allowance (guide 24) | Wait, or raise them with `npm run ai:keys` |

## Checklist

- [ ] `backend/src/ai/tasks/event-plan.ts` and `write-copy.ts`, registered in `SOURCES`
- [ ] Plan and write schemas in `backend/src/schemas/ivy.ts`
- [ ] `backend/src/services/ivy-plan.ts`
- [ ] `planEvent` and `writeCopy` endpoints, registered; two routes under `frontend/src/app/api/v1/ivy/`
- [ ] `backend/tests/ivy-plan.test.ts`: 10 passed; whole suite passes; `tsc` clean
- [ ] `frontend/src/components/app/ivy-plan.tsx`; builder: real `ivyWrite`, `applyPlan`, both buttons, `IvyProblem`, the card on new events
- [ ] Frontend `tsc`, `eslint`, `next build` clean
- [ ] Planned, applied and wrote an event in the browser; typing the brief saved nothing; test drafts and any stand-in key removed
