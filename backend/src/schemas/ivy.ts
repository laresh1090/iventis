/**
 * Ask Ivy's request and answer shapes (services/ivy-ask.ts, guide 25).
 */
import { z } from "zod";
import { eventFieldsSchema } from "./event.ts";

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

/** Guest radar's groups (before an event) and the debrief's (after one). */
export const IVY_GROUPS = ["regulars", "quiet", "similar", "doubtful", "came", "no_show"] as const;
export type IvyGroup = (typeof IVY_GROUPS)[number];

export const ivyActSchema = z.object({
  kind: z.literal("tag_people"),
  eventId: z.string().max(60),
  group: z.enum(IVY_GROUPS).describe("regulars, quiet, similar, doubtful: the event's Guest radar; came, no_show: who came and who didn't (after the event)."),
  tag: z.string().trim().min(1).max(30),
});
export type IvyActInput = z.infer<typeof ivyActSchema>;

export const ivyActResultSchema = z.object({
  updated: z.number().int(),
  tag: z.string(),
  href: z.string().describe("Contacts, searched for the tag."),
});
export type IvyActResult = z.infer<typeof ivyActResultSchema>;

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

// ---- Ivy watches and the debrief (services/ivy-watch.ts, services/ivy-debrief.ts, guide 27) ----

const nudgeActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open"), label: z.string(), href: z.string() }),
  z.object({
    kind: z.literal("tag_people"),
    label: z.string(),
    eventId: z.string(),
    group: z.enum(["regulars", "quiet", "similar", "doubtful"]),
    tag: z.string(),
    count: z.number().int().describe("People in the group at the last look. POST /ivy/act works the group out again."),
  }),
]);

export const nudgeSchema = z.object({
  id: z.string(),
  kind: z.enum(["refund_by_hand", "not_published", "pace_behind", "tickets_low", "doors_soon", "page_leaky", "doubtful", "debrief_ready", "listing_drift"]),
  eventId: z.string().nullable(),
  score: z.number().int().describe("0-100: how much it matters now. The list is sorted by it."),
  title: z.string(),
  body: z.string(),
  action: nudgeActionSchema.describe("The one thing Ivy offers to do. Nothing happens until the organiser clicks."),
  firstSeenAt: z.iso.datetime(),
});
export type NudgeDto = z.infer<typeof nudgeSchema>;

export const nudgesQuerySchema = z.object({
  eventId: z.string().max(60).optional().describe("Only the nudges about this event."),
});

export const nudgesResultSchema = z.object({
  lookedAt: z.iso.datetime().nullable().describe("When Ivy last looked at the workspace."),
  events: z.number().int().describe("Upcoming events Ivy looked at."),
  nudges: z.array(nudgeSchema),
});
export type NudgesResult = z.infer<typeof nudgesResultSchema>;

export const debriefSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    eventId: z.string(),
    title: z.string(),
    format: z.string(),
    startsAt: z.iso.datetime(),
    turnout: z.object({
      registered: z.number().int().describe("Held a place when the event ended (not walk-ins)."),
      came: z.number().int().describe("Of those, checked in."),
      walkIns: z.number().int(),
      cancelled: z.number().int(),
      showRate: z.number(),
      noShows: z.number().int().describe("0 when nobody was checked in (no door record)."),
    }),
    forecast: z
      .object({ low: z.number().int(), high: z.number().int(), expected: z.number().int(), verdict: z.enum(["inside", "above", "below"]) })
      .nullable()
      .describe("What True headcount forecast at the start, worked out as it would have been then."),
    arrivals: z
      .object({
        total: z.number().int(),
        slots: z.array(z.object({ label: z.string(), fromMinutes: z.number().int(), count: z.number().int() })).describe("15-minute bars from 30 minutes before the start to 90 after; earlier and later arrivals are in the first and last bar."),
        medianLateMinutes: z.number().int(),
        byStartShare: z.number(),
        busiest: z.object({ from: z.string(), to: z.string(), count: z.number().int() }).describe("The 10 minutes with the most check-ins."),
        scanners: z.number().int().describe("Team members who checked people in."),
      })
      .nullable(),
    channels: z.array(z.object({ channel: z.string(), label: z.string(), signups: z.number().int(), came: z.number().int(), showRate: z.number() })),
    previous: z.object({ id: z.string(), title: z.string(), registered: z.number().int(), came: z.number().int(), showRate: z.number() }).nullable(),
    money: z
      .object({
        currency: z.string(),
        paidMinor: z.number().int().describe("Ticket prices paid on the event page (what the organiser receives before Paystack's fee when guests pay the fee)."),
        paidTickets: z.number().int(),
        refunded: z.number().int(),
        refundFailed: z.number().int(),
      })
      .nullable()
      .describe("Null when the event took no payments on its page."),
    tags: z.object({ came: z.string(), noShow: z.string() }).describe("The contact tags the debrief's two buttons add."),
  }),
  z.object({ status: z.literal("not_applicable"), reason: z.string() }),
]);
export type DebriefDto = z.infer<typeof debriefSchema>;

export const debriefWordsSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    changes: z.array(z.object({ title: z.string(), detail: z.string() })).describe("Three changes for next time, written by AI from the debrief's numbers."),
    writtenAt: z.iso.datetime(),
  }),
  z.object({
    status: z.literal("unavailable"),
    reason: z.enum(["not_enough", "not_configured", "paused", "all_failed", "over_budget"]),
    message: z.string(),
  }),
]);
export type DebriefWordsDto = z.infer<typeof debriefWordsSchema>;
