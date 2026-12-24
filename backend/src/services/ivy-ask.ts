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
