# 25. Ask Ivy: a chat that answers from the organiser's own events

**Goal:** the **Ask Ivy** button in the app's top bar opens a chat panel. The organiser asks a question in plain words ("How is this event doing?", "Who should I invite to the summit?", "Which channel brings people who actually come?") and Ivy answers in a few sentences **using only numbers Iventis worked out**. Under each answer:

- **"Looked at: …"**: the receipts. Which of Iventis's tools Ivy used (for example "Design Meetup #14: Ivy's numbers · Design Meetup #14: Guest radar, regulars").
- **Cards**: up to three. An **open** card is a link to the right page or card ("Open the Door plan"). A **tag** card offers an action: "Tag 58 people "Invite"". **Nothing changes until the organiser clicks it.** When they do, the 58 people get that tag in Contacts, and a button opens Contacts filtered to them.

**Why this is not "just another AI chat" (D-66, D-77):** a general chat assistant has never seen the organiser's events and will happily invent a show rate. Ask Ivy:

1. can only look at the organiser's own data, through **our tools**, run by **our code**, with the organiser's **own permissions**;
2. can only write numbers that our tools gave it (the **number guard** from guide 24 checks every answer);
3. shows what it looked at;
4. turns the answer into the next click, and never acts on its own.

**How one question is answered, in one picture:**

```
browser: <AskIvy> panel (components/app/ask-ivy.tsx)
   POST /api/v1/ivy/ask  { question, history (last 10), eventId? }
        │
backend/src/services/ivy-ask.ts  askIvy()
   page = "The organiser is looking at the event …" (if eventId)
   results = []
   repeat (at most 4 tools + 1 answer):
       runTask("ask_step", { today, workspace, page, history, question, results, steps })
           │  through the waterfall (guide 24), with a check:
           │  checkStep(): a real tool? not asked before? answer on the last step?
           │               an answer passes the number guard?
           ▼
       { type: "tool", tool: "event_facts", event: "Design Meetup #14", … }
           → Iventis runs the tool itself → result text added to results
       { type: "answer", text: "…", cards: [ … ] }
           → stop
   checkedCards(): the event exists, the section exists, the role allows it, the group has people
   ◄── { answer, cards, used, allowance: { left, limit } }

organiser clicks "Tag 58 people"
   POST /api/v1/ivy/act { kind: "tag_people", eventId, group, tag }
   ivyAct(): radarGroupIds() → tagContacts() → { updated, tag, href: "/contacts?q=Invite" }
```

**Time:** one and a half days.

**Before you start:** guides 23 (the insight engine) and 24 (the AI waterfall) are done. Guide 10 (Contacts) made `tagContacts`.

**Decisions:** D-77 (new): the tool loop, the four tools, the cards, one question = one metered request, no transcript on the server.

**Words used in this guide:**

- **Tool**: a function in our code that reads the organiser's data and returns it as short lines of text for the AI. The AI can ask for a tool by name; it can't run anything itself.
- **Step**: one call to the AI. Each step either asks for one tool or gives the answer.
- **Card**: something under an answer the organiser can click. The AI suggests cards; our code checks them first.
- **Metered**: counts towards the workspace's monthly Ivy allowance (guide 24, Part F).

---

## Part A: a few small changes to existing code

Four existing files need a small change each.

### A1. The radar can list everyone

Guest radar (guide 23) lists at most 25 people per group (`LIST`), because that's all the page shows. The tag action needs **everyone** in the group. Add a `limit` parameter that defaults to `LIST`:

```ts
// backend/src/insights/radar.ts (part)
export type Contact = { name: string; email: string; unsubscribed: boolean };

/** `limit`: how many people each group lists (the count is always complete). Ask Ivy's tag action asks for everyone. */
export function guestRadar(event: HistoryEvent, all: HistoryEvent[], contacts: Map<string, Contact>, now: Date, limit = LIST): GuestRadar {
  if (hasEnded(event, now)) return { status: "not_applicable", reason: "This event is over." };
```

and use it where each group is built:

```ts
    return { count: people.length, people: people.slice(0, limit) };
```

### A2. One radar group's contact ids

In `backend/src/services/insights.ts`, after `workspaceInsights`, add a type for the group names and a function that returns the contact ids of everyone in one group. It loads the history exactly like `eventInsights` does, and asks the radar for everyone (`Number.MAX_SAFE_INTEGER`):

```ts
// backend/src/services/insights.ts (part)
export type RadarGroupName = "regulars" | "quiet" | "similar" | "doubtful";

/**
 * Everyone in one Guest radar group (not only the first 25 the page shows),
 * for Ask Ivy's "tag these people" action. Needs contact:read (checked by the caller's endpoint).
 */
export async function radarGroupIds(ctx: WorkspaceContext, idOrSlug: string, group: RadarGroupName, now = new Date()): Promise<string[]> {
  const row = await findEventRow(ctx, idOrSlug);
  const all = await loadHistory(ctx.workspace.id, now, [row.id]);
  const event = all.find((e) => e.id === row.id)!;
  const people = await loadContacts(ctx.workspace.id, [...new Set(all.flatMap((e) => e.guests.map((g) => g.contactId)))]);
  const radar = guestRadar(event, all, people, now, Number.MAX_SAFE_INTEGER);
  if (radar.status !== "ready") return [];
  return (radar[group]?.people ?? []).map((p) => p.contactId);
}

```

Also add `guestRadar` to the imports at the top of the file, from `../insights/radar.ts`.

### A3. Contacts can be searched by tag

After the tag action, Ivy links to `/contacts?q=<the tag>`. Today `q` only matches name, email and company. In `backend/src/services/contacts.ts`, inside `filtersWhere`, make `q` also match a tag written in full (capitals don't matter):

```ts
// backend/src/services/contacts.ts (part)
    eq(contacts.workspaceId, ctx.workspace.id),
    f.ids ? inArray(contacts.id, f.ids) : undefined,
    pattern
      ? or(
          ilike(contacts.name, pattern),
          ilike(contacts.email, pattern),
          ilike(contacts.company, pattern),
          // A tag, written in full (any capitals): /contacts?q=Summit invite lists everyone Ask Ivy tagged.
          sql`exists (select 1 from unnest(${contacts.tags}) t where lower(t) = lower(${f.q}))`,
        )
      : undefined,
    f.source ? eq(contacts.firstSource, f.source) : undefined,
```

`unnest(tags)` turns the contact's tag array into rows; `exists (…)` is true when one of them equals the search. `sql` is already imported in that file.

### A4. A caller can say whether a run is metered

Ask Ivy runs several steps for one question. Only the first should count towards the allowance. In `backend/src/ai/run.ts`, add `metered` to `RunOptions`:

```ts
// backend/src/ai/run.ts (part)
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
```

and use it in place of the task's own setting:

```ts
  const metered = (opts.metered ?? task.metered) && !!opts.workspaceId && !opts.onlyCredentialId;
```

`??` means "the caller's value if it gave one, else the task's".

---

## Part B: the task file `ask_step`

The words sent to the AI live in a task file (guide 24, Part E). Create `backend/src/ai/tasks/ask-step.ts`:

```ts
// backend/src/ai/tasks/ask-step.ts
/**
 * ask_step: one step of Ask Ivy (services/ivy-ask.ts). The model either asks
 * for one of Iventis's tools (and gets its result in the next step), or
 * answers. Iventis runs the tools itself, with the organiser's own
 * permissions; the model never touches the database. The answer passes the
 * number guard against the tools' results, and any card it offers is checked
 * before the organiser sees it.
 */
export default `---
key: ask_step
version: 1
mode: json
effort: low
max_tokens: 700
metered: false
cache_hours: 0
budget_seconds: 25
required_keys: type, tool, event, group, text, cards
---
## System
You are Ivy, the assistant inside Iventis, an app event organisers in Nigeria use to plan events, list them on other platforms, sell tickets and check people in. You answer the organiser's questions about their own events, using only what Iventis's tools tell you.

Each time, reply with ONE JSON object: either ask for one tool, or answer.

The tools (ask for one with "type": "tool"):
- "events": the workspace's events: title, date, whether upcoming, draft or past, sign-ups, places and check-ins. Use it to find an event or compare events.
- "event_facts": everything Iventis has worked out about ONE event ("event": its title or id): sign-ups by source, ticket tiers sold, the expected headcount, pace against past events, the door plan, who to invite (counts), ticket advice and date notes.
- "channels": which channels (the event page, Eventbrite, Luma, ...) bring people who actually come, across past events.
- "people": how many people are in one Guest radar group for ONE event ("event", and "group": regulars, quiet, similar or doubtful). It gives counts, never names.

Rules you never break:
- Use only facts from the tools' results and the conversation. Never guess, never use general knowledge about events in place of the organiser's own numbers. If the tools don't have it, say so plainly and say what Ivy can tell them instead.
- Every number in your answer must appear in the tools' results or the conversation exactly as written there. Never add, subtract, round, average or convert numbers. To compare, name both numbers.
- Ask for a tool only when you need it, and never for the same tool with the same event twice. When you have enough, answer.
- Answers are short: at most 120 words, plain English, no jargon, no emoji, no exclamation marks, no markdown headings or tables. The most useful thing comes first. Name events by their title.
- You cannot change anything yourself. You may offer cards the organiser can click:
  - "open": a link to a page. "section" is one of: event (the event's page), ivy, headcount, pace, door, radar, tickets, guests, listings (those need "event"), analytics or contacts (no event).
  - "tag_people": offers to tag everyone in a Guest radar group for an event (needs "event", "group" and a short "tag" of at most 30 characters, such as "Summit invite"), so the organiser can find or email them later. Offer it only after the "people" tool showed the group has people in it.
  Offer at most 3 cards, only ones that help with the question.
- If the question has nothing to do with the organiser's events, say in one sentence what Ivy can help with.

The JSON fields (all are always present):
- "type": "tool" or "answer"
- "tool": the tool's name, or "" when answering
- "event": the event's title or id for event_facts and people, else ""
- "group": the radar group for people, else ""
- "text": your answer, or "" when asking for a tool
- "cards": a list of cards (empty when asking for a tool). Each card has "kind", "event", "section", "group" and "tag"; use "" for the ones a card doesn't need.

## Prompt
Today is {{today}}. The workspace is "{{workspace}}".
{{page}}

The conversation so far:
{{history}}

The organiser asks: {{question}}

What the tools have told you so far:
{{results}}

{{steps}}

## Schema
\`\`\`json
{
  "type": "object",
  "properties": {
    "type": { "type": "string", "enum": ["tool", "answer"] },
    "tool": { "type": "string", "enum": ["", "events", "event_facts", "channels", "people"] },
    "event": { "type": "string" },
    "group": { "type": "string", "enum": ["", "regulars", "quiet", "similar", "doubtful"] },
    "text": { "type": "string", "maxLength": 1200 },
    "cards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": { "type": "string", "enum": ["open", "tag_people"] },
          "event": { "type": "string" },
          "section": { "type": "string", "enum": ["", "event", "ivy", "headcount", "pace", "door", "radar", "tickets", "guests", "listings", "analytics", "contacts"] },
          "group": { "type": "string", "enum": ["", "regulars", "quiet", "similar", "doubtful"] },
          "tag": { "type": "string" }
        },
        "required": ["kind", "event", "section", "group", "tag"],
        "additionalProperties": false
      }
    }
  },
  "required": ["type", "tool", "event", "group", "text", "cards"],
  "additionalProperties": false
}
\`\`\`
`;
```

Read it carefully; every line is there for a reason:

- **Front matter.** `mode: json` (the answer is one JSON object), `effort: low` (each step is a small decision; Claude models think less and answer faster), `max_tokens: 700`, `metered: false` (the service meters the first step itself, Part A4), `cache_hours: 0` (a chat is never cached: the same words may need a fresh answer after a new sign-up), `budget_seconds: 25` per step.
- **`required_keys`** lists every field. All six are **always present** (empty strings and an empty list when unused), because strict structured output (Claude, OpenAI) needs every property to be required. It also makes our check simple.
- **The tools** are described in the system prompt in the organiser's words, not as code.
- **"Every number must appear … exactly as written"** tells the model what the number guard will enforce. The guard is the real protection; this line just means fewer repairs.
- **Cards** are described as fields, not as URLs. The model never writes a link: it writes `"section": "door"` and our code builds `/events/evt_…#ivy-door`. A model can't invent a page.
- **The schema** has `"additionalProperties": false` and enums, so models with structured output can only produce this shape. The other models get the schema in the prompt (guide 24, Part D) and our check (`checkShape`) catches mistakes.
- **The prompt** fills `{{today}}`, `{{workspace}}`, `{{page}}`, `{{history}}`, `{{question}}`, `{{results}}` and `{{steps}}`. `{{steps}}` tells the model how many tools it has left, and on the last step "answer now".

Register the task in `backend/src/ai/tasks.ts` by adding it to `SOURCES`:

```ts
import askStepTask from "./tasks/ask-step.ts";
// …
const SOURCES = [pingTask, eventBriefTask, askStepTask];
```

---

## Part C: the request and answer shapes

Create `backend/src/schemas/ivy.ts`:

```ts
// backend/src/schemas/ivy.ts
/**
 * Ask Ivy's request and answer shapes (services/ivy-ask.ts, guide 25).
 */
import { z } from "zod";

export const askIvySchema = z.object({
  question: z.string().trim().min(2, "Ask Ivy a question.").max(600, "Keep questions to 600 characters or fewer."),
  history: z
    .array(z.object({ role: z.enum(["user", "ivy"]), text: z.string().max(2000) }))
    .max(10)
    .default([])
    .describe("The last few messages of this conversation, oldest first. Iventis keeps no copy of the conversation."),
  eventId: z.string().max(60).optional().describe("The event the organiser is looking at, if any: \"this event\" means it."),
});
export type AskIvyInput = z.infer<typeof askIvySchema>;

export const ivyCardSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("open"),
    label: z.string(),
    href: z.string().describe("A page in the app, e.g. /events/evt_…#ivy-door"),
    eventTitle: z.string().optional(),
  }),
  z.object({
    kind: z.literal("tag_people"),
    label: z.string(),
    eventId: z.string(),
    eventTitle: z.string(),
    group: z.enum(["regulars", "quiet", "similar", "doubtful"]),
    groupLabel: z.string(),
    tag: z.string(),
    count: z.number().int().describe("People in the group now. Nothing is tagged until the organiser confirms (POST /ivy/act)."),
  }),
]);
export type IvyCard = z.infer<typeof ivyCardSchema>;

export const askIvyResultSchema = z.object({
  answer: z.string(),
  cards: z.array(ivyCardSchema).describe("Links and offers. Ivy never changes anything until the organiser clicks."),
  used: z.array(z.object({ tool: z.string(), label: z.string() })).describe("What Ivy looked at to answer."),
  allowance: z.object({ left: z.number().int(), limit: z.number().int() }),
});
export type AskIvyResult = z.infer<typeof askIvyResultSchema>;

export const ivyActSchema = z.object({
  kind: z.literal("tag_people"),
  eventId: z.string().max(60),
  group: z.enum(["regulars", "quiet", "similar", "doubtful"]),
  tag: z.string().trim().min(1).max(30),
});
export type IvyActInput = z.infer<typeof ivyActSchema>;

export const ivyActResultSchema = z.object({
  updated: z.number().int(),
  tag: z.string(),
  href: z.string().describe("Contacts, searched for the tag."),
});
export type IvyActResult = z.infer<typeof ivyActResultSchema>;
```

- `askIvySchema`: the question (2–600 characters), up to 10 earlier messages (`role` is `user` or `ivy`), and the event the organiser is looking at, if any.
- `ivyCardSchema` is a **discriminated union**: zod looks at `kind` to know which of the two shapes it is. The frontend can then write `card.kind === "open" ? … : …` and TypeScript knows the fields.
- `askIvyResultSchema`: the answer, the cards, `used` (the receipts) and the allowance left.
- `ivyActSchema`: the only action for now, `tag_people`.

Also export the allowance's type in `backend/src/schemas/insights.ts`, under `ivyAllowanceSchema`:

```ts
export type IvyAllowanceDto = z.infer<typeof ivyAllowanceSchema>;
```

---

## Part D: the service `ivy-ask.ts`

Create `backend/src/services/ivy-ask.ts`:

```ts
// backend/src/services/ivy-ask.ts
/**
 * Ask Ivy (the header button): a chat about the organiser's own events.
 *
 *   POST /ivy/ask   a question (with the last few messages, and the event the
 *                   organiser is looking at) → Ivy's answer, the cards it
 *                   offers, and what it looked at.
 *   POST /ivy/act   the organiser clicked a card that changes something
 *                   (tag a Guest radar group in Contacts).
 *
 * How one question is answered (D-77):
 *   1. The AI (task ask_step, through the waterfall) either asks for one of
 *      Iventis's tools, or answers.
 *   2. Iventis runs the tool itself, with the organiser's own permissions, and
 *      adds the result to the next step. At most MAX_TOOL_STEPS tools per question.
 *   3. The answer must pass the number guard: every number in it must be in
 *      the tools' results or the conversation. Otherwise the waterfall asks
 *      once more, then the next key.
 *   4. Cards are checked: the event must exist, the section must make sense,
 *      a tag card needs contact:write and a group with people in it. Cards
 *      that fail are dropped, never shown.
 *
 * What the AI is sent: event titles, dates and Iventis's numbers. Never a
 * guest's name, email or phone: the "people" tool gives counts, and the tag
 * card's action collects the people on our side when the organiser clicks.
 * That is why free-tier keys may answer Ask Ivy (D-76's "sensitive" is not
 * needed).
 *
 * A question counts once towards the workspace's monthly allowance (only the
 * first step is metered), however many steps it takes.
 */
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { can } from "../auth/permissions.ts";
import { runTask } from "../ai/run.ts";
import { allowanceFor } from "../ai/allowance.ts";
import { cleanTags } from "../schemas/contact.ts";
import { GUEST_SOURCES } from "../schemas/guest.ts";
import type { EventSummaryDto } from "../schemas/event.ts";
import type { AskIvyInput, AskIvyResult, IvyActInput, IvyCard } from "../schemas/ivy.ts";
import { eventBoard, getEvent } from "./events.ts";
import { guestsBySource } from "./guests.ts";
import { eventInsights, radarGroupIds, workspaceInsights, type RadarGroupName } from "./insights.ts";
import { checkNumbers, factsFromInsights, money } from "./ivy-words.ts";
import { tagContacts } from "./contacts.ts";
import { getById as getWorkspace } from "./workspaces.ts";

export const MAX_TOOL_STEPS = 4;

type Step = {
  type: "tool" | "answer";
  tool: "" | "events" | "event_facts" | "channels" | "people";
  event: string;
  group: "" | RadarGroupName;
  text: string;
  cards: { kind: "open" | "tag_people"; event: string; section: string; group: string; tag: string }[];
};

const GROUP_LABEL: Record<RadarGroupName, string> = {
  regulars: "regulars (came to 2 or more past events) who haven't signed up for this event",
  quiet: "past regulars who missed the last 3 events",
  similar: "people who came once to an event of the same kind",
  doubtful: "people signed up for this event who signed up before and never came",
};
const GROUP_SHORT: Record<RadarGroupName, string> = { regulars: "regulars", quiet: "gone quiet", similar: "came to one like this", doubtful: "may not come" };

const CHANNEL: Record<string, string> = {
  page: "your event page",
  own_form: "your own form",
  manual: "added by hand",
  import: "imported",
  walk_in: "walk-ins",
  eventbrite: "Eventbrite",
  luma: "Luma",
  meetup: "Meetup",
  practice: "the practice platform",
};
const channelName = (id: string) => CHANNEL[id] ?? (GUEST_SOURCES as Record<string, string>)[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

const SECTIONS: Record<string, { label: string; anchor?: string; needsEvent: boolean }> = {
  event: { label: "Open the event", needsEvent: true },
  ivy: { label: "Open Ivy's read", anchor: "ivy", needsEvent: true },
  headcount: { label: "Open True headcount", anchor: "ivy-headcount", needsEvent: true },
  pace: { label: "Open Pace check", anchor: "ivy-pace", needsEvent: true },
  door: { label: "Open the Door plan", anchor: "ivy-door", needsEvent: true },
  radar: { label: "Open Guest radar", anchor: "ivy-radar", needsEvent: true },
  tickets: { label: "Open Ticket coach", anchor: "ivy-tickets", needsEvent: true },
  guests: { label: "Open the guest list", anchor: "guests", needsEvent: true },
  listings: { label: "Open listings", anchor: "listings", needsEvent: true },
  analytics: { label: "Open Analytics", needsEvent: false },
  contacts: { label: "Open Contacts", needsEvent: false },
};

/** "Sat 9 Jan 2027, 09:00" in the event's own time zone. */
function when(iso: string | null, timeZone: string): string {
  if (!iso) return "no date yet";
  return new Date(iso).toLocaleString("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const PHASE: Record<string, string> = { live: "upcoming", draft: "draft (not published)", past: "past", archived: "archived" };

export async function askIvy(ctx: WorkspaceContext, input: AskIvyInput, now = new Date()): Promise<AskIvyResult> {
  const ws = await getWorkspace(ctx.workspace.id);
  const tz = ws?.timezone ?? "Africa/Lagos";
  let board: EventSummaryDto[] | null = null;
  const events = async () => (board ??= (await eventBoard(ctx)).events);

  /** An event by id, slug or title (exact, then the one title that contains the words). */
  async function findEvent(ref: string): Promise<EventSummaryDto | string> {
    const all = await events();
    const r = ref.trim().toLowerCase();
    const exact = all.find((e) => e.id === ref.trim() || e.slug === r || e.title.toLowerCase() === r);
    if (exact) return exact;
    const near = all.filter((e) => e.title.toLowerCase().includes(r) || r.includes(e.title.toLowerCase()));
    if (near.length === 1) return near[0]!;
    if (near.length > 1) return `More than one event matches "${ref}": ${near.slice(0, 6).map((e) => `"${e.title}"`).join(", ")}. Ask again with the full title.`;
    return `No event matches "${ref}". Ask for the "events" tool to see their titles.`;
  }

  // The tools. Each returns plain text for the AI and a short label for the organiser's "Looked at".
  const tools = {
    async events() {
      const all = await events();
      const live = all.filter((e) => e.phase === "live");
      const drafts = all.filter((e) => e.phase === "draft").slice(0, 10);
      const past = all.filter((e) => e.phase === "past").slice(0, 12);
      const line = (e: EventSummaryDto) =>
        `- "${e.title}" (id ${e.id}): ${PHASE[e.phase]}, ${when(e.startsAt, e.timezone)}, ${e.format.replace("_", " ")}; ${e.registered} signed up${e.capacity !== null ? ` of ${e.capacity} places` : ", no limit on places"}${e.phase === "past" ? `, ${e.checkedIn} checked in at the door` : ""}.`;
      const text = [...live, ...drafts, ...past].map(line).join("\n") || "The workspace has no events yet.";
      return { text, label: "Your events" };
    },

    async event_facts(ref: string) {
      const found = await findEvent(ref);
      if (typeof found === "string") return { text: found, label: null };
      const [full, sources] = await Promise.all([getEvent(ctx, found.id), guestsBySource(ctx, found.id)]);
      const lines = [
        `"${full.title}" (id ${full.id}): ${PHASE[full.phase]}, ${when(full.startsAt, full.timezone)}, ${full.format.replace("_", " ")}${full.venueName ? ` at ${full.venueName}` : ""}${full.city ? `, ${full.city}` : ""}.`,
        `sign-ups: ${full.registered} hold a place${full.capacity !== null ? ` of ${full.capacity}` : ""}; ${full.checkedIn} checked in so far.`,
      ];
      const bySource = Object.entries(sources).filter(([, n]) => n && n > 0);
      if (bySource.length) lines.push(`sign-ups by where they came from: ${bySource.map(([s, n]) => `${channelName(s)} ${n}`).join(", ")}.`);
      for (const t of full.tickets.filter((x) => !x.hidden)) {
        lines.push(`ticket "${t.name}": ${t.priceMinor > 0 ? money(t.priceMinor, full.currency) : "free"}, ${t.sold} taken${t.capacity !== null ? ` of ${t.capacity}` : ""}, ${t.saleState.replace("_", " ")}.`);
      }
      if (full.phase !== "past" && full.phase !== "archived") {
        lines.push(...factsFromInsights(await eventInsights(ctx, full.id, now)));
      }
      return { text: lines.map((l) => `- ${l}`).join("\n"), label: `${full.title}: Ivy's numbers` };
    },

    async channels() {
      const { channels } = await workspaceInsights(ctx, now);
      if (channels.status !== "ready") return { text: `Not enough history yet: ${channels.reason}`, label: "Channel truth" };
      const lines = channels.channels.map(
        (c) => `- ${channelName(c.channel)}: ${c.signupShare}% of sign-ups, ${c.cameShare}% of the people who came; ${c.showRate}% of its sign-ups came (${c.signups} signed up, ${c.came} came)${c.small ? "; few sign-ups, so treat it with care" : ""}.`,
      );
      lines.push(`- across all channels, ${channels.overallShowRate}% of sign-ups came, over ${channels.basis.events.length} past events.`);
      if (channels.best) lines.push(`- the channel whose sign-ups come most: ${channelName(channels.best)}.`);
      if (channels.leaky) lines.push(`- the channel that loses most between sign-up and the door: ${channelName(channels.leaky.channel)} (${channels.leaky.signupShare}% of sign-ups, ${channels.leaky.cameShare}% of those who came).`);
      return { text: lines.join("\n"), label: "Channel truth" };
    },

    async people(ref: string, group: RadarGroupName) {
      if (!can(ctx.workspace.roles, { contact: ["read"] })) return { text: "This person's role can't see contacts, so Guest radar isn't available.", label: null };
      const found = await findEvent(ref);
      if (typeof found === "string") return { text: found, label: null };
      const { radar } = await eventInsights(ctx, found.id, now);
      if (!radar || radar.status !== "ready") return { text: `Guest radar isn't ready for "${found.title}": ${radar && "reason" in radar ? radar.reason : "not available"}`, label: null };
      const g = radar[group];
      if (!g) return { text: `"${found.title}": the ${group} group needs more past events.`, label: null };
      return { text: `- "${found.title}": ${g.count} ${GROUP_LABEL[group]}.`, label: `${found.title}: Guest radar, ${GROUP_SHORT[group]}` };
    },
  };

  // What the AI is told about the conversation and the page.
  let page = "";
  if (input.eventId) {
    const found = await findEvent(input.eventId);
    if (typeof found !== "string") page = `The organiser is looking at the event "${found.title}" (id ${found.id}): questions about "this event" mean that one.`;
  }
  const history = input.history.map((m) => `${m.role === "user" ? "Organiser" : "Ivy"}: ${m.text}`).join("\n") || "(this is the first question)";
  const today = new Date(now).toLocaleDateString("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const results: string[] = [];
  const used: { tool: string; label: string }[] = [];
  const asked = new Set<string>();
  let answer: Step | null = null;

  for (let step = 0; step <= MAX_TOOL_STEPS && !answer; step++) {
    const last = step === MAX_TOOL_STEPS;
    const allowed = [today, page, history, input.question, ...results].join("\n");
    const result = await runTask<Step>(
      "ask_step",
      {
        today,
        workspace: ws?.name ?? "your workspace",
        page,
        history,
        question: input.question,
        results: results.join("\n\n") || "(nothing yet)",
        steps: last ? "You have used every tool you may: answer now, with what you have." : `You may ask for ${MAX_TOOL_STEPS - step} more tool${MAX_TOOL_STEPS - step === 1 ? "" : "s"} at most.`,
      },
      {
        workspaceId: ctx.workspace.id,
        userId: ctx.user.id,
        metered: step === 0,
        check: (out) => checkStep(out as Step, { last, asked, allowed }),
      },
    );
    const s = result.output;
    if (s.type === "answer") {
      answer = s;
      break;
    }
    asked.add(`${s.tool}|${s.event.toLowerCase()}|${s.group}`);
    const ran =
      s.tool === "events"
        ? await tools.events()
        : s.tool === "event_facts"
          ? await tools.event_facts(s.event)
          : s.tool === "channels"
            ? await tools.channels()
            : await tools.people(s.event, (s.group || "regulars") as RadarGroupName);
    results.push(`[${s.tool}${s.event ? ` "${s.event}"` : ""}${s.group ? ` ${s.group}` : ""}]\n${ran.text}`);
    if (ran.label && !used.some((u) => u.label === ran.label)) used.push({ tool: s.tool, label: ran.label });
  }

  const cards = answer ? await checkedCards(answer.cards) : [];
  const allowance = await allowanceFor(ctx.workspace.id, now);
  return {
    answer: answer?.text.trim() ?? "",
    cards,
    used,
    allowance: { left: allowance.left, limit: allowance.limit },
  };

  /** Cards the organiser may see: the event exists, the section fits, a tag card is allowed and has people. */
  async function checkedCards(raw: Step["cards"]): Promise<IvyCard[]> {
    const out: IvyCard[] = [];
    for (const c of raw.slice(0, 3)) {
      if (c.kind === "open") {
        const section = SECTIONS[c.section];
        if (!section) continue;
        if (!section.needsEvent) {
          if (c.section === "contacts" && !can(ctx.workspace.roles, { contact: ["read"] })) continue;
          out.push({ kind: "open", label: section.label, href: `/${c.section}` });
          continue;
        }
        const found = await findEvent(c.event);
        if (typeof found === "string") continue;
        out.push({ kind: "open", label: section.label, href: `/events/${found.id}${section.anchor ? `#${section.anchor}` : ""}`, eventTitle: found.title });
      } else if (c.kind === "tag_people") {
        if (!can(ctx.workspace.roles, { contact: ["write"] })) continue;
        const group = c.group as RadarGroupName;
        if (!GROUP_SHORT[group]) continue;
        const found = await findEvent(c.event);
        if (typeof found === "string") continue;
        const [tag] = cleanTags([c.tag.slice(0, 30)]);
        if (!tag) continue;
        const { radar } = await eventInsights(ctx, found.id, now);
        const count = radar?.status === "ready" ? (radar[group]?.count ?? 0) : 0;
        if (count === 0) continue;
        out.push({ kind: "tag_people", label: `Tag ${count} ${count === 1 ? "person" : "people"} "${tag}"`, eventId: found.id, eventTitle: found.title, group, groupLabel: GROUP_SHORT[group], tag, count });
      }
    }
    // The same card twice is shown once.
    return out.filter((c, i) => out.findIndex((o) => JSON.stringify(o) === JSON.stringify(c)) === i);
  }
}

/** What's wrong with one step's answer, in words the model can act on; null when it can be used. */
export function checkStep(s: Step, ctx: { last: boolean; asked: Set<string>; allowed: string }): string | null {
  if (s.type === "tool") {
    if (ctx.last) return "you may not ask for more tools: answer now with what you have";
    if (!s.tool) return '"tool" is empty: name the tool you want, or answer';
    if ((s.tool === "event_facts" || s.tool === "people") && !s.event.trim()) return `the ${s.tool} tool needs "event"`;
    if (s.tool === "people" && !s.group) return 'the people tool needs "group"';
    if (ctx.asked.has(`${s.tool}|${s.event.toLowerCase()}|${s.group}`)) return "you already have that tool's result above: use it and answer";
    return null;
  }
  if (!s.text.trim()) return '"text" is empty: write the answer';
  return checkNumbers(ctx.allowed, { body: s.text });
}

/** POST /ivy/act: the organiser clicked "Tag N people" on one of Ivy's cards. */
export async function ivyAct(ctx: WorkspaceContext, input: IvyActInput) {
  const ids = await radarGroupIds(ctx, input.eventId, input.group);
  if (ids.length === 0) throw errors.businessRule("ivy_group_empty", "Nobody is in that group any more.");
  const [tag] = cleanTags([input.tag]);
  const { updated } = await tagContacts(ctx, { ids, add: [tag!] });
  return { updated, tag: tag!, href: `/contacts?q=${encodeURIComponent(tag!)}` };
}
```

Walk through it top to bottom.

### D1. The tools

`askIvy` starts by building `tools`, four small functions. Each returns `{ text, label }`: `text` goes to the AI; `label` (or `null` when nothing useful was found) goes into "Looked at".

- **`findEvent(ref)`** turns what the model wrote ("Design Meetup #14", "meetup #4", an id or a slug) into one event. It tries, in order: an exact id or slug, an exact title (ignoring capitals), then a title that **contains** the words, if exactly one does. When none or several match, it returns a **sentence** ("More than one event matches …: "A", "B". Ask again with the full title."), and that sentence becomes the tool's result. The model reads it and can try again. Nothing throws.
- **`events`** uses `eventBoard` (the Events page's data): live events, up to 10 drafts, up to 12 past ones. Each line has the title, the id, the date in the event's own time zone (`when()`), sign-ups, places and check-ins.
- **`event_facts`** reads the event (`getEvent`), sign-ups per source (`guestsBySource`), every ticket tier, and, for events that haven't ended, the insight engine's facts through `factsFromInsights` (guide 24): the same lines Ivy's read uses, so the number guard knows them.
- **`channels`** is Channel truth (`workspaceInsights`).
- **`people`** first checks `contact:read` (door staff can ask Ivy, but can't see contacts). Then it gives **one count**: "- "Design Meetup #14": 58 regulars (came to 2 or more past events) who haven't signed up for this event." **No names.** This is why `ask_step` doesn't have to be a sensitive task (D-76): nothing personal ever goes to an AI provider.

### D2. The page and the conversation

If the request has `eventId`, the event is looked up and `page` says "The organiser is looking at the event "…" (id …): questions about "this event" mean that one." `history` is the last messages as "Organiser: …" / "Ivy: …" lines.

### D3. The loop

```ts
for (let step = 0; step <= MAX_TOOL_STEPS && !answer; step++) {
```

runs at most 5 times: 4 tool steps and 1 answer. Each time:

1. `allowed` is all the text whose numbers the answer may use: today's date, the page, the history, the question and every result so far.
2. `runTask("ask_step", …)` goes through the waterfall with `metered: step === 0` and `check: (out) => checkStep(out, …)`. If `checkStep` returns a sentence, the waterfall sends the model one repair ("your reply couldn't be used because …"), then tries the next key (guide 24, Part G).
3. If the step is an answer, stop. Otherwise remember the request in `asked` (tool, event, group), run the tool, add its result under a header like `[event_facts "Design Meetup #14"]`, and add its label to `used`.

### D4. `checkStep`

It is exported, so the tests can call it directly. It returns `null` (fine) or the reason a step can't be used:

- a tool step on the last step → "you may not ask for more tools: answer now, with what you have";
- an unknown tool, or `event_facts`/`people` without an event, or `people` without a group;
- the same tool with the same event and group asked before;
- an empty answer;
- an answer with a number not in `allowed` → the number guard's own sentence (from `checkNumbers`, guide 24).

### D5. Checked cards

`checkedCards` turns the model's card suggestions into cards the organiser may see, and **drops** anything else:

- At most 3, duplicates removed.
- `open` with an event: the event must exist, and the section must be one in the `SECTIONS` table near the top of the file. Each entry has the button's label and the anchor on the event page: `door` → `#ivy-door` and the other Ivy cards (anchors from guide 24), `ivy` → `#ivy` (the Ivy section), `guests` → `#guests`, `listings` → `#listings`, `event` → the top of the page.
- `open` without an event: only `analytics` and `contacts`.
- `tag_people`: needs `contact:write`, a group, a tag that's still there after `cleanTags` (guide 10's tag cleaner: trimmed, at most 30 characters), and **at least one person** in the group right now (`radarGroupIds`). The card carries the count, so the button can say "Tag 58 people".

### D6. The action

`ivyAct` is what the tag button calls. It doesn't trust anything the browser remembered: it works out the group again (`radarGroupIds`), refuses an empty group (`ivy_group_empty`, 422: "Nobody is in that group any more."), and tags them with `tagContacts` (the same function the Contacts page uses for bulk tagging). The result links to `/contacts?q=<tag>` (Part A3 makes that search work).

---

## Part E: the endpoints and routes

Create `backend/src/api/endpoints/ivy.ts`:

```ts
// backend/src/api/endpoints/ivy.ts
import { askIvyResultSchema, askIvySchema, ivyActResultSchema, ivyActSchema } from "../../schemas/ivy.ts";
import { defineEndpoint } from "../endpoint.ts";

export const askIvy = defineEndpoint({
  id: "ivy.ask",
  method: "POST",
  path: "/ivy/ask",
  summary: "Ask Ivy a question",
  description:
    "Ivy answers a question about the workspace's own events. An AI model chooses which of Iventis's tools to look at " +
    "(the events, one event's numbers, Channel truth, Guest radar counts), Iventis runs them with the caller's permissions, " +
    "and the answer may contain only numbers those tools gave. No guest's name or email is sent to the AI. " +
    "Cards are links, or offers the organiser must confirm (POST /ivy/act): Ivy never changes anything by itself. " +
    "One question counts once towards the workspace's monthly Ivy allowance. Errors: ivy_unavailable (503) when no AI key " +
    "could answer, ivy_allowance_used (422), rate_limited (429).",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  body: askIvySchema,
  response: askIvyResultSchema,
  successStatus: 200,
});

export const ivyAct = defineEndpoint({
  id: "ivy.act",
  method: "POST",
  path: "/ivy/act",
  summary: "Do what an Ivy card offered",
  description:
    "Runs an action from one of Ivy's cards after the organiser confirmed it. tag_people: adds the tag to everyone now in " +
    "the event's Guest radar group (worked out again at this moment, not taken from the card), and returns the Contacts " +
    "page searched for that tag.",
  tag: "Ivy",
  access: "workspace",
  permission: { contact: ["read", "write"] },
  body: ivyActSchema,
  response: ivyActResultSchema,
  successStatus: 200,
});
```

- `askIvy` needs `event:read` and `guest:read`. Every role has those, door staff included. `successStatus: 200`, because a POST that creates nothing shouldn't answer 201.
- `ivyAct` needs `contact:read` and `contact:write`.

Register them in `backend/src/api/endpoints/index.ts`:

```ts
import * as ivy from "./ivy.ts";
// … inside `endpoints`, after getIvyAllowance:
  askIvy: ivy.askIvy,
  ivyAct: ivy.ivyAct,
```

The two Next.js routes:

```ts
// frontend/src/app/api/v1/ivy/ask/route.ts
/** POST /api/v1/ivy/ask: Ask Ivy a question (backend/src/services/ivy-ask.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { askIvy } from "@iventis/backend/services/ivy-ask";

export const POST = handle(endpoints.askIvy, ({ ctx, body }) => askIvy(ctx, body));
```

```ts
// frontend/src/app/api/v1/ivy/act/route.ts
/** POST /api/v1/ivy/act: do what an Ivy card offered, after the organiser confirmed (backend/src/services/ivy-ask.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { ivyAct } from "@iventis/backend/services/ivy-ask";

export const POST = handle(endpoints.ivyAct, ({ ctx, body }) => ivyAct(ctx, body));
```

---

## Part F: what the organiser sees: the chat panel

Create `frontend/src/components/app/ask-ivy.tsx`:

```tsx
// frontend/src/components/app/ask-ivy.tsx
"use client";

/**
 * Ask Ivy: the chat panel opened from the top bar (AppShell). Questions go to
 * POST /ivy/ask with the last few messages and, on an event page, the event's
 * id; answers show what Ivy looked at and offer cards. An "open" card is a
 * link; a "tag_people" card changes nothing until the organiser confirms it
 * (POST /ivy/act). The conversation lives in this tab only (sessionStorage).
 */
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { IvyAllowanceDto } from "@iventis/backend/schemas/insights";
import type { AskIvyResult, IvyActResult, IvyCard } from "@iventis/backend/schemas/ivy";
import { api, ApiError } from "@/lib/api";

type Message =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "ivy";
      text: string;
      cards: IvyCard[];
      used: AskIvyResult["used"];
    }
  | { id: string; role: "problem"; text: string };

const STORE = "iv-ask-ivy";
const HISTORY = 10; // the API takes the last 10 messages

/** The event in the address bar, if the organiser is on one of its pages. */
function eventInView(): string | undefined {
  const m = /^\/events\/([^/?#]+)/.exec(window.location.pathname);
  return m && m[1] !== "new" ? decodeURIComponent(m[1]!) : undefined;
}

const SUGGEST_EVENT = ["How is this event doing?", "How many people will really come?", "Who should I invite to this one?", "When will people arrive at the door?"];
const SUGGEST_ANY = ["Which of my events needs attention?", "Which channel brings guests who actually come?", "How did my last event go?"];

const newId = () => Math.random().toString(36).slice(2, 10);

export function AskIvy() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowance, setAllowance] = useState<{
    left: number;
    limit: number;
  } | null>(null);
  const [onEvent, setOnEvent] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const restored = useRef(false);
  const [mounted, setMounted] = useState(false); // the panel exists from the first open on

  /** Opens the panel; the first time, brings back this tab's conversation. */
  function openPanel() {
    if (!restored.current) {
      restored.current = true;
      try {
        const saved = sessionStorage.getItem(STORE);
        if (saved) setMessages(JSON.parse(saved) as Message[]);
      } catch {
        /* an unreadable copy is simply forgotten */
      }
    }
    setOnEvent(eventInView() !== undefined);
    setMounted(true);
    requestAnimationFrame(() => setOpen(true)); // one frame closed first, so it slides in
  }

  // The conversation survives page changes and reloads in this tab.
  useEffect(() => {
    if (!restored.current) return; // don't overwrite the saved copy before it's read
    try {
      sessionStorage.setItem(STORE, JSON.stringify(messages));
    } catch {
      /* storage full or blocked: the chat still works */
    }
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    api<IvyAllowanceDto>("/ivy/allowance").then(
      (a) => setAllowance({ left: a.left, limit: a.limit }),
      () => undefined,
    );
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Braces matter: Chrome's scrollIntoView now returns a promise, and a value returned
  // from an effect is called by React as its clean-up ("h is not a function").
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (q.length < 2 || busy) return;
    const history = messages
      .filter((m): m is Extract<Message, { role: "user" | "ivy" }> => m.role !== "problem")
      .slice(-HISTORY)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 2000) }));
    setMessages((ms) => [...ms, { id: newId(), role: "user", text: q }]);
    setDraft("");
    setBusy(true);
    try {
      const r = await api<AskIvyResult>("/ivy/ask", {
        method: "POST",
        body: { question: q, history, eventId: eventInView() },
      });
      setMessages((ms) => [
        ...ms,
        {
          id: newId(),
          role: "ivy",
          text: r.answer,
          cards: r.cards,
          used: r.used,
        },
      ]);
      setAllowance(r.allowance);
    } catch (err) {
      const text = err instanceof ApiError ? err.message : "Ivy couldn't answer just now. Please try again.";
      setMessages((ms) => [...ms, { id: newId(), role: "problem", text }]);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(draft);
  }

  const suggestions = onEvent ? SUGGEST_EVENT : SUGGEST_ANY;

  return (
    <>
      <button
        type="button"
        data-ask-ivy=""
        onClick={openPanel}
        className="hidden items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 sm:inline-flex"
      >
        <i className="fa-solid fa-sparkles text-gold-500" />
        Ask Ivy
      </button>
      <button type="button" aria-label="Ask Ivy" onClick={openPanel} className="grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/5 sm:hidden">
        <i className="fa-solid fa-sparkles text-gold-500" />
      </button>

      {/* On <body>: the top bar's backdrop blur would otherwise trap a fixed panel inside it. */}
      {mounted &&
        createPortal(
          <>
            <div onClick={() => setOpen(false)} className={`fixed inset-0 z-[55] bg-forest-950/50 backdrop-blur-sm ${open ? "" : "hidden"}`} />
            <aside
              id="ask-ivy"
              aria-label="Ask Ivy"
              aria-hidden={!open}
              data-open={String(open)}
              className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md translate-x-full flex-col bg-white shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0"
            >
              <header className="flex items-center gap-3 border-b border-forest-900/10 px-5 py-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold-100 text-gold-700">
                  <i className="fa-solid fa-sparkles" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-lg font-bold leading-tight text-forest-900">Ask Ivy</p>
                  <p className="truncate text-xs text-ink-500">Answers from your own events, worked out by Iventis.</p>
                </div>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    disabled={busy}
                    className="rounded-full px-3 py-1.5 text-xs font-semibold text-ink-500 hover:bg-paper hover:text-forest-900 disabled:opacity-50"
                  >
                    New chat
                  </button>
                )}
                <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 hover:bg-ink-100">
                  <i className="fa-regular fa-xmark" />
                </button>
              </header>

              <div className="iv-scroll flex-1 space-y-4 overflow-y-auto px-5 py-5" aria-live="polite">
                {messages.length === 0 && (
                  <div className="rounded-2xl bg-paper p-5">
                    <p className="font-display text-xl font-bold leading-tight text-forest-900">What would you like to know?</p>
                    <p className="mt-2 text-sm leading-relaxed text-ink-500">Ivy reads your events, guests and past turnout, then answers in plain words. It never changes anything until you click.</p>
                  </div>
                )}
                {messages.map((m) => (
                  <Bubble key={m.id} m={m} onNavigate={() => setOpen(false)} />
                ))}
                {busy && (
                  <div className="flex items-center gap-2 text-sm text-ink-500">
                    <i className="fa-solid fa-sparkles animate-pulse text-gold-500" />
                    Ivy is looking at your numbers…
                  </div>
                )}
                <div ref={end} />
              </div>

              <div className="border-t border-forest-900/10 px-5 pb-5 pt-3">
                {!busy && (
                  <div className="iv-scroll -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void ask(s)}
                        className="shrink-0 rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                <form onSubmit={submit} className="flex items-end gap-2">
                  <label className="flex-1">
                    <span className="sr-only">Your question</span>
                    <textarea
                      ref={input}
                      rows={2}
                      maxLength={600}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void ask(draft);
                        }
                      }}
                      placeholder={onEvent ? "Ask about this event…" : "Ask about your events…"}
                      className="block w-full resize-none rounded-2xl bg-paper px-4 py-3 text-sm text-forest-900 outline-none ring-1 ring-forest-900/10 placeholder:text-ink-300 focus:ring-2 focus:ring-gold-400"
                    />
                  </label>
                  <button
                    type="submit"
                    aria-label="Ask"
                    disabled={busy || draft.trim().length < 2}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400 transition hover:bg-forest-800 disabled:opacity-40"
                  >
                    <i className="fa-solid fa-arrow-up" />
                  </button>
                </form>
                {allowance && (
                  <p className="mt-2 text-[11px] text-ink-500">
                    {allowance.left} of {allowance.limit} questions left this month · Written by AI from Iventis&rsquo; numbers
                  </p>
                )}
              </div>
            </aside>
          </>,
          document.body,
        )}
    </>
  );
}

function Bubble({ m, onNavigate }: { m: Message; onNavigate: () => void }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-forest-900 px-4 py-2.5 text-sm text-white">{m.text}</p>
      </div>
    );
  }
  if (m.role === "problem") {
    return (
      <p className="flex gap-2 rounded-2xl bg-gold-100 px-4 py-3 text-sm text-forest-900">
        <i className="fa-regular fa-circle-exclamation mt-0.5 text-gold-700" />
        <span>{m.text}</span>
      </p>
    );
  }
  return (
    <div className="max-w-[92%] space-y-2">
      <div className="rounded-2xl rounded-bl-md bg-paper px-4 py-3">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-forest-900">{m.text}</p>
        {m.used.length > 0 && (
          <p className="mt-2 text-[11px] text-ink-500">
            <i className="fa-regular fa-magnifying-glass-chart mr-1" />
            Looked at: {m.used.map((u) => u.label).join(" · ")}
          </p>
        )}
      </div>
      {m.cards.map((c, i) => (c.kind === "open" ? <OpenCard key={i} card={c} onNavigate={onNavigate} /> : <TagCard key={i} card={c} onNavigate={onNavigate} />))}
    </div>
  );
}

function OpenCard({ card, onNavigate }: { card: Extract<IvyCard, { kind: "open" }>; onNavigate: () => void }) {
  return (
    <Link href={card.href} onClick={onNavigate} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
      <i className="fa-regular fa-arrow-up-right-from-square text-gold-700" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-forest-900">{card.label}</span>
        {card.eventTitle && <span className="block truncate text-xs text-ink-500">{card.eventTitle}</span>}
      </span>
    </Link>
  );
}

/** Tags a radar group in Contacts: only on the organiser's click. */
function TagCard({ card, onNavigate }: { card: Extract<IvyCard, { kind: "tag_people" }>; onNavigate: () => void }) {
  const [state, setState] = useState<{
    step: "offer" | "working" | "done" | "failed";
    result?: IvyActResult;
    message?: string;
  }>({ step: "offer" });
  async function confirm() {
    setState({ step: "working" });
    try {
      const result = await api<IvyActResult>("/ivy/act", {
        method: "POST",
        body: {
          kind: "tag_people",
          eventId: card.eventId,
          group: card.group,
          tag: card.tag,
        },
      });
      setState({ step: "done", result });
    } catch (err) {
      setState({
        step: "failed",
        message: err instanceof ApiError ? err.message : "That didn't work. Please try again.",
      });
    }
  }
  return (
    <div className="rounded-2xl bg-white p-4 text-sm ring-1 ring-gold-300">
      <p className="flex items-center gap-2 font-semibold text-forest-900">
        <i className="fa-regular fa-tags text-gold-700" />
        {state.step === "done" ? `Tagged ${state.result!.updated} people "${state.result!.tag}"` : card.label}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-ink-500">
        {state.step === "done" ? "They're in Contacts under that tag, ready for your invite." : `Your ${card.groupLabel} for ${card.eventTitle}. Nothing changes until you confirm.`}
      </p>
      {state.step === "failed" && <p className="mt-2 text-xs text-gold-700">{state.message}</p>}
      <div className="mt-3 flex items-center gap-2">
        {state.step === "done" ? (
          <Link href={state.result!.href} onClick={onNavigate} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
            Open in Contacts
            <i className="fa-regular fa-arrow-right text-gold-400" />
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={state.step === "working"}
            className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800 disabled:opacity-50"
          >
            <i className="fa-regular fa-check text-gold-400" />
            {state.step === "working" ? "Tagging…" : `Tag ${card.count} people`}
          </button>
        )}
      </div>
    </div>
  );
}
```

How it's built:

- **Two buttons.** "✦ Ask Ivy" in the top bar on tablets and up; a ✦ icon button on phones (`sm:hidden`). Both call `openPanel`.
- **The panel is rendered into `document.body` with `createPortal`.** This matters. The top bar has `backdrop-blur-xl`, and in CSS an element with a `backdrop-filter` becomes the box that `position: fixed` children are measured against. Rendered inside the top bar, the "full height" panel would be only 72 px tall. A portal puts it directly in `<body>`, where `fixed inset-y-0 right-0` means the whole window.
- **It exists from the first open on (`mounted`).** A portal needs `document`, which doesn't exist while the server renders the page. `openPanel` sets `mounted` first, then opens the panel one frame later (`requestAnimationFrame`), so it slides in instead of appearing.
- **The conversation lives in this tab** (`sessionStorage`, key `iv-ask-ivy`), so it survives moving between pages and reloading, and disappears when the tab closes. The server keeps no transcript (D-77). It's read in `openPanel` the first time, not in an effect: React's lint rule `react-hooks/set-state-in-effect` doesn't allow setting state directly inside an effect, and the `restored` flag stops the save effect from overwriting the copy before it's read.
- **Which event?** `eventInView()` reads the address bar when a question is sent: on `/events/evt_…` (but not `/events/new`) the event's id goes with the question, and the suggestions talk about "this event".
- **Suggestions** are buttons that ask a ready-made question: four about the event on an event page, three general ones elsewhere.
- **Sending** (`ask`): the question is shown at once; the last 10 messages (not error messages) go with it; while waiting, "Ivy is looking at your numbers…". The answer comes back as a bubble with "Looked at: …" and its cards. An error (503 Ivy unavailable, 422 allowance used, 429 too many questions a minute, offline) is shown as a gold note with the server's own message: those messages were written for organisers (guide 24).
- **Enter** sends; **Shift+Enter** is a new line; **Escape** closes the panel; clicking the dimmed page closes it too.
- **The allowance line** at the bottom: "25 of 30 questions left this month · Written by AI from Iventis' numbers". It's loaded from `GET /ivy/allowance` when the panel opens, and updated by each answer.
- **`OpenCard`** is a `Link` that also closes the panel.
- **`TagCard`** has four states: offer → working → done (or failed). Only "Tag 58 people" calls `POST /ivy/act`. When done, it says "Tagged 58 people "Invite"" with an **Open in Contacts** button.
- **The scroll effect has braces on purpose:**

  ```tsx
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);
  ```

  In current Chrome, `scrollIntoView` **returns a promise**. Written as `useEffect(() => end.current?.scrollIntoView(…))`, the arrow returns that promise, React keeps it as the effect's clean-up and later calls it: "TypeError: h is not a function", and the whole page shows "This page couldn't load". With braces, the effect returns nothing.

Colours: the panel is white; Ivy's bubbles are `paper`, the organiser's are `forest-900`; Ivy's accent is gold (`gold-100` circle, `gold-500`/`gold-700` icons). The gold scale has no 600 step: use 500 or 700.

Use it in the top bar. In `frontend/src/components/app/AppShell.tsx`, import it:

```tsx
import { AskIvy } from "@/components/app/ask-ivy";
```

and replace the old, do-nothing "Ask Ivy" `<button>` (between the search button and the bell) with:

```tsx
<AskIvy />
```

---

## Part G: tests

Create `backend/tests/ivy-ask.test.ts`. It uses the fake AI server from guide 24 (`tests/fake-ai.ts`): each test **scripts** the model's replies in order, then checks what Iventis did with them and what it sent.

```ts
// backend/tests/ivy-ask.test.ts
/**
 * Ask Ivy (services/ivy-ask.ts) against the stand-in provider (fake-ai.ts):
 * the tool loop, the number guard on answers, checked cards, metering once
 * per question, no guest names sent to the AI, permissions, and the tag action.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { aiCalls, aiCredentials, contacts } from "../src/db/schema/index.ts";
import { addKey } from "../src/ai/keys.ts";
import { checkStep } from "../src/services/ivy-ask.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import * as ivyAsk from "../src/services/ivy-ask.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const routes = {
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
  ask: handle(endpoints.askIvy, ({ ctx, body }) => ivyAsk.askIvy(ctx, body)),
  act: handle(endpoints.ivyAct, ({ ctx, body }) => ivyAsk.ivyAct(ctx, body)),
};
const call = (route: Route, cookie: string, body?: unknown, params: Record<string, string> = {}) =>
  route(request("/x", { method: "POST", cookie, body }), { params: Promise.resolve(params) }).then(async (r) => ({ status: r.status, body: await r.json() }));

const ai = fakeAi();
const step = (s: Partial<{ type: string; tool: string; event: string; group: string; text: string; cards: unknown[] }>) => ({
  text: JSON.stringify({ type: "tool", tool: "", event: "", group: "", text: "", cards: [], ...s }),
});
const prompts = () => ai.callsFor("ivy-test-key").map((r) => (r.body.messages as { content: string }[])[1]!.content);

let organiser: string;
let door: string;
let editor: string;
let next: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Ada Organiser", "ada@ask.test");
  const ws = await createWorkspace(o.cookie, "Ada Events", "ada-ask");
  organiser = o.cookie;
  const d = await signUp("Door Person", "door@ask.test");
  await addMember(ws, d.id, "door_staff");
  door = await signIn("door@ask.test");
  const ed = await signUp("Edi Editor", "editor@ask.test");
  await addMember(ws, ed.id, "editor");
  editor = await signIn("editor@ask.test");

  const post = (route: Route, params: Record<string, string>, body?: unknown) =>
    route(request("/x", { method: "POST", cookie: organiser, body }), { params: Promise.resolve(params) }).then((r) => r.json());
  const make = async (title: string, startsLocal: string, n: number) => {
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
      tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
    });
    await post(routes.publish, { id: e.id });
    for (let i = 0; i < n; i++) await post(routes.add, { id: e.id }, { email: `chiamaka${i}@ask.test`, name: `Chiamaka Obi ${i}`, source: i % 3 ? "manual" : "eventbrite" });
    return e.id as string;
  };
  const pastIds = [await make("Lagos Design Meetup #1", "2026-09-10T18:00", 30), await make("Lagos Design Meetup #2", "2026-10-10T18:00", 30), await make("Lagos Design Meetup #3", "2026-11-10T18:00", 30)];
  next = await make("Lagos Design Meetup #4", "2030-01-10T18:00", 12);
  for (const id of pastIds) {
    await db.execute(sql`update registrations r set created_at = e.starts_at - interval '9 days' from events e where e.id = r.event_id and r.event_id = ${id}`);
    await db.execute(sql`
      update registrations r set checked_in_at = e.starts_at + interval '25 minutes', checked_in_by = (select id from "user" where email = 'ada@ask.test')
      from events e where e.id = r.event_id and r.event_id = ${id} and abs(hashtext(r.id)) % 3 <> 0`);
  }
  await addKey({ provider: "groq", model: "test-model", apiKey: "ivy-test-key", tier: "free", baseUrl: fakeUrl("openai") });
});
afterAll(() => ai.stop());
beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.update(aiCredentials).set({ benchedUntil: null });
});

describe("one question", () => {
  it("looks at the tools it asks for, answers with their numbers, and offers checked cards", async () => {
    ai.script("ivy-test-key", [
      step({ tool: "events" }),
      step({ tool: "event_facts", event: "Lagos Design Meetup #4" }),
      step({
        type: "answer",
        text: "Lagos Design Meetup #4 has 12 sign-ups of 300 places.",
        cards: [
          { kind: "open", event: "Lagos Design Meetup #4", section: "door", group: "", tag: "" },
          { kind: "open", event: "Abuja Gala", section: "event", group: "", tag: "" }, // no such event: dropped
          { kind: "open", event: "", section: "analytics", group: "", tag: "" },
        ],
      }),
    ]);
    const { status, body } = await call(routes.ask, organiser, { question: "How is my next meetup doing?" });
    expect(status).toBe(200);
    expect(body.answer).toBe("Lagos Design Meetup #4 has 12 sign-ups of 300 places.");
    expect(body.used.map((u: { label: string }) => u.label)).toEqual(["Your events", "Lagos Design Meetup #4: Ivy's numbers"]);
    expect(body.cards).toEqual([
      { kind: "open", label: "Open the Door plan", href: `/events/${next}#ivy-door`, eventTitle: "Lagos Design Meetup #4" },
      { kind: "open", label: "Open Analytics", href: "/analytics" },
    ]);

    // The second step saw the events list, the third the event's facts.
    const sent = prompts();
    expect(sent[1]).toContain(`"Lagos Design Meetup #4" (id ${next}): upcoming`);
    expect(sent[2]).toContain("sign-ups: 12 hold a place of 300");
    expect(sent[2]).toContain("headcount: 12 people hold a place");
    expect(sent[2]).toContain("You may ask for 2 more tools at most.");

    // Three steps, one question: only the first is metered.
    const rows = await db.select().from(aiCalls);
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.metered)).toHaveLength(1);
    expect(body.allowance).toEqual({ left: 29, limit: 30 });
  });

  it("sends the AI counts and titles, never a guest's name or email", async () => {
    ai.script("ivy-test-key", [
      step({ tool: "event_facts", event: "meetup #4" }),
      step({ tool: "people", event: "Lagos Design Meetup #4", group: "regulars" }),
      step({ type: "answer", text: "Invite your regulars." }),
    ]);
    await call(routes.ask, organiser, { question: "Who should I invite to this one?", eventId: next });
    const everything = JSON.stringify(ai.requests.map((r) => r.body));
    expect(everything).not.toMatch(/Chiamaka|chiamaka\d+@ask\.test/);
    expect(prompts()[0]).toContain(`The organiser is looking at the event "Lagos Design Meetup #4"`);
    expect(prompts()[2]).toMatch(/- "Lagos Design Meetup #4": \d+ regulars \(came to 2 or more past events\)/);
  });

  it("rejects an answer with a number the tools didn't give, and asks once more", async () => {
    ai.script("ivy-test-key", [
      step({ tool: "event_facts", event: "Lagos Design Meetup #4" }),
      step({ type: "answer", text: "About 288 places are still free." }), // 300 − 12, worked out by the model
      step({ type: "answer", text: "12 of the 300 places are taken." }),
    ]);
    const { body } = await call(routes.ask, organiser, { question: "How many places are left?" });
    expect(body.answer).toBe("12 of the 300 places are taken.");
    expect(prompts()[2]).toMatch(/numbers that are not in the facts \(288\)/);
  });

  it("won't fetch the same thing twice, and makes the model answer after the last tool", async () => {
    expect(checkStep({ type: "tool", tool: "channels", event: "", group: "", text: "", cards: [] }, { last: false, asked: new Set(["channels||"]), allowed: "" })).toMatch(/already have/);
    expect(checkStep({ type: "tool", tool: "events", event: "", group: "", text: "", cards: [] }, { last: true, asked: new Set(), allowed: "" })).toMatch(/answer now/);
    expect(checkStep({ type: "tool", tool: "people", event: "x", group: "", text: "", cards: [] }, { last: false, asked: new Set(), allowed: "" })).toMatch(/group/);
    expect(checkStep({ type: "answer", tool: "", event: "", group: "", text: " ", cards: [] }, { last: false, asked: new Set(), allowed: "" })).toMatch(/empty/);

    ai.script("ivy-test-key", [
      step({ tool: "event_facts", event: "Meetup A" }),
      step({ tool: "event_facts", event: "Meetup B" }),
      step({ tool: "event_facts", event: "Meetup C" }),
      step({ tool: "event_facts", event: "Meetup D" }),
      step({ tool: "events" }), // a 5th tool: refused, repaired below
      step({ type: "answer", text: "I couldn't find those events." }),
    ]);
    const { body } = await call(routes.ask, organiser, { question: "Compare meetups A, B, C and D" });
    expect(body.answer).toBe("I couldn't find those events.");
    const sent = prompts();
    expect(sent[1]).toContain('No event matches "Meetup A"');
    expect(sent[4]).toContain("answer now, with what you have");
    expect(sent[5]).toMatch(/could not be used because you may not ask for more tools/);
  });

  it("explains a missing tool result instead of failing, e.g. a title that matches several events", async () => {
    ai.script("ivy-test-key", [step({ tool: "event_facts", event: "Lagos Design Meetup" }), step({ type: "answer", text: "Which meetup do you mean?" })]);
    await call(routes.ask, organiser, { question: "How did the design meetup go?" });
    expect(prompts()[1]).toContain('More than one event matches "Lagos Design Meetup"');
  });

  it("tells the organiser when Ivy can't answer, without counting the question", async () => {
    ai.script("ivy-test-key", [{ status: 500 }]);
    const { status, body } = await call(routes.ask, organiser, { question: "How is my next meetup doing?" });
    expect(status).toBe(503);
    expect(body.error.code).toBe("ivy_unavailable");
    const rows = await db.select().from(aiCalls);
    expect(rows.every((r) => r.status !== "ok")).toBe(true);
  });
});

describe("cards that change something", () => {
  it("offers to tag a radar group only with people in it, and tags them when confirmed", async () => {
    const card = { kind: "tag_people", event: "Lagos Design Meetup #4", section: "", group: "regulars", tag: "Meetup #4 invite" };
    ai.script("ivy-test-key", [
      step({ tool: "people", event: "Lagos Design Meetup #4", group: "regulars" }),
      step({ type: "answer", text: "Invite your regulars.", cards: [card, { ...card, group: "quiet" }] }), // quiet: needs 4 past events, dropped
    ]);
    const { body } = await call(routes.ask, organiser, { question: "Who should I invite?" });
    expect(body.cards).toHaveLength(1);
    const offer = body.cards[0];
    expect(offer).toMatchObject({ kind: "tag_people", eventId: next, group: "regulars", tag: "Meetup #4 invite", groupLabel: "regulars" });
    expect(offer.count).toBeGreaterThan(0);
    expect(offer.label).toBe(`Tag ${offer.count} people "Meetup #4 invite"`);

    // Nothing was tagged by the answer itself.
    const tagged = () => db.select({ id: contacts.id }).from(contacts).where(sql`'Meetup #4 invite' = any(${contacts.tags})`);
    expect(await tagged()).toHaveLength(0);

    const done = await call(routes.act, organiser, { kind: "tag_people", eventId: next, group: "regulars", tag: "Meetup #4 invite" });
    expect(done).toMatchObject({ status: 200, body: { updated: offer.count, tag: "Meetup #4 invite", href: "/contacts?q=Meetup%20%234%20invite" } });
    expect(await tagged()).toHaveLength(offer.count);
    // Regulars are people who haven't signed up for this event: none of its 12 guests.
    const [someone] = await db.select().from(contacts).where(eq(contacts.email, "chiamaka0@ask.test"));
    expect(someone!.tags).not.toContain("Meetup #4 invite");
  });

  it("keeps each role to what it may do", async () => {
    const card = { kind: "tag_people", event: "Lagos Design Meetup #4", section: "", group: "regulars", tag: "Invite" };
    // Door staff can ask, but the people tool and tag cards need contacts.
    ai.script("ivy-test-key", [step({ tool: "people", event: "Lagos Design Meetup #4", group: "regulars" }), step({ type: "answer", text: "Guest radar isn't available to you.", cards: [card] })]);
    const asked = await call(routes.ask, door, { question: "Who should I invite?" });
    expect(asked.status).toBe(200);
    expect(asked.body.cards).toEqual([]);
    expect(prompts()[1]).toContain("can't see contacts");
    expect((await call(routes.act, door, { kind: "tag_people", eventId: next, group: "regulars", tag: "Invite" })).status).toBe(403);
    // Editors may tag (contact:write).
    expect((await call(routes.act, editor, { kind: "tag_people", eventId: next, group: "regulars", tag: "Invite" })).status).toBe(200);
  });

  it("checks the question itself", async () => {
    expect((await call(routes.ask, organiser, { question: "" })).status).toBe(400);
    expect((await call(routes.ask, organiser, { question: "x".repeat(601) })).status).toBe(400);
    expect((await call(routes.ask, "", { question: "Hello there" })).status).toBe(401);
  });
});
```

What the tests prove:

| Test | Proves |
|---|---|
| looks at the tools it asks for… | the loop runs tools in order; results reach the next step; "Looked at" labels; an unknown event's card is dropped; `open` cards get real links; 3 steps → 3 ledger rows, only 1 metered; allowance 29 of 30 |
| never a guest's name or email | nothing sent to any AI contains a guest's name or email; the page sentence; `people` gives a count |
| rejects an answer with a number… | "About 288 places are still free" (300 − 12, the model's own sum) is refused with the guard's reason, and the second answer is used |
| won't fetch the same thing twice… | `checkStep`'s rules directly; and a model asking for a 5th tool is told to answer |
| explains a missing tool result… | a title matching several events gives a sentence, not an error |
| tells the organiser when Ivy can't answer… | a provider failure is a 503 `ivy_unavailable`, and no successful (counted) row is written |
| offers to tag a radar group… | the card only appears for a group with people; the answer itself tags no one; `/ivy/act` tags exactly the group, and none of this event's own guests |
| keeps each role to what it may do | door staff can ask but get no people tool and no tag card, and `/ivy/act` is 403; editors may tag |
| checks the question itself | empty, too long, signed out |

The key added for the fake must be **at least 8 characters** (`addKey` refuses shorter keys as "too short to be real"); the tests use `ivy-test-key`.

Run:

```bash
cd backend
npx vitest run tests/ivy-ask.test.ts      # 9 passed
npx vitest run                            # whole suite: 264 passed (22 files)
npx tsc --noEmit
```

---

## Part H: run it

### H1. With real keys

Add at least one key (guide 24, Part L1). Then build and start:

```bash
cd frontend
npx tsc --noEmit && npx eslint src
npx next build
npx next start -p 3000
```

Log in as `amara@demo.iventis.test` (password `iventis-demo-2026`), open **Design Meetup #14** and click **Ask Ivy**. Click the suggestion **"Who should I invite to this one?"**. Expect, after a few seconds:

- an answer that names a number of regulars and the expected headcount, with "Looked at: Design Meetup #14: Ivy's numbers · Design Meetup #14: Guest radar, regulars";
- an "Open …" card and a **Tag N people** card.

Click **Tag N people**: it changes to "Tagged N people …" with **Open in Contacts**. Click that: Contacts opens with the tag in the search box and "Showing … of N".

`npm run ai:keys -- usage 1` shows one row per step; only the first step of each question counted towards the allowance.

### H2. Without real keys: a local stand-in

To see it without any provider, run a small local server that speaks the OpenAI shape and plays the model: for an `ask_step` prompt it asks for `event_facts` (or `events`), then `people` for an invite question, then answers by **copying lines from the tool results** (so the number guard passes honestly); for anything else it answers `{"ok": true}` (the key test). Add it as a free key on stdin:

```bash
cd backend
echo "standin-local-key" | node --env-file-if-exists=../.env scripts/ai-keys.ts add groq stand-in free --label Stand-in --base-url http://127.0.0.1:4620
```

After looking, **remove the key** (`npm run ai:keys -- remove <id>`), take off any tag you added from Contacts, and delete the stand-in's rows (`delete from ai_calls; delete from ai_cache;` on the dev database only).

---

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| "Ivy's writing isn't set up on this server yet." in the chat | No AI keys | Add one (guide 24, Part L1) |
| The panel is a thin strip at the top of the window | It's rendered inside the top bar (backdrop blur traps `fixed`) | Render it with `createPortal(…, document.body)` (Part F) |
| "This page couldn't load" after an answer; console: `h is not a function` | An effect returns `scrollIntoView(…)`'s promise | Give the effect braces (Part F) |
| Lint: `Avoid calling setState() directly within an effect` | Reading sessionStorage into state inside `useEffect` | Read it in `openPanel` (Part F) |
| Every answer is "Ivy can't answer right now" and keys show `bad_output: … numbers that are not in the facts` | The model keeps doing sums | Normal now and then. If constant for one key, move it down or remove it |
| Keys show `bad_output: you already have that result` | The model loops on one tool | It is repaired once, then the next key answers. Low-effort small models do this most |
| The tag card never appears | The role can't write contacts, the group is empty, or the radar needs more past events | Check as an owner or editor on an event with 3+ past events |
| `/contacts?q=Invite` shows nobody | Part A3 is missing | Add the tag condition to `filtersWhere` |
| Answers ignore "this event" | `eventId` isn't sent | `eventInView()` reads `/events/<id>`; it skips `/events/new` |
| Tests: `That key is too short to be real` | The fake's key is under 8 characters | Use `ivy-test-key` |
| `npm run ai:keys -- add …` exits with `command failed` | npm on Windows mangles `--label "two words"` | Use one word, or run `node --env-file-if-exists=../.env scripts/ai-keys.ts …` directly. Check `list` for a key it saved before failing |

## Checklist

- [ ] `guestRadar(…, limit)`, `RadarGroupName` and `radarGroupIds`, tag search in `filtersWhere`, `metered` option in `runTask`
- [ ] `backend/src/ai/tasks/ask-step.ts`, registered in `SOURCES`
- [ ] `backend/src/schemas/ivy.ts`; `IvyAllowanceDto` exported
- [ ] `backend/src/services/ivy-ask.ts`
- [ ] `backend/src/api/endpoints/ivy.ts`, registered; both routes under `frontend/src/app/api/v1/ivy/`
- [ ] `backend/tests/ivy-ask.test.ts`: 9 passed; whole suite passes; `tsc` clean
- [ ] `frontend/src/components/app/ask-ivy.tsx`; `<AskIvy />` in `AppShell.tsx`
- [ ] Frontend `tsc`, `eslint`, `next build` clean
- [ ] Asked a question, saw "Looked at" and the cards, tagged a group and found it in Contacts; removed any stand-in key and test tag
