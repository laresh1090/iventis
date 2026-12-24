/**
 * What the insight endpoints return (backend/src/insights, D-75). Every
 * insight is one of: "ready" with its numbers and what they were based on,
 * "not_enough" history (with how many events it has and needs), or
 * "not_applicable" to this event (online, over, no date).
 */
import { z } from "zod";

const notEnough = z.object({
  status: z.literal("not_enough"),
  have: z.number().int(),
  need: z.number().int(),
  reason: z.string(),
});
const notApplicable = z.object({ status: z.literal("not_applicable"), reason: z.string() });

const basisEvent = z.object({ id: z.string(), title: z.string(), startsAt: z.iso.datetime(), guests: z.number().int(), came: z.number().int() });
const basis = z.object({ events: z.array(basisEvent), guests: z.number().int() }).describe("The past events the numbers come from.");

export const headcountSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    registered: z.number().int(),
    expected: z.number().int(),
    low: z.number().int(),
    high: z.number().int(),
    planFor: z.number().int().describe("The top of the range: what to order food, chairs and drinks for."),
    showRate: z.number().describe("expected ÷ registered, in %"),
    segments: z.array(
      z.object({
        segment: z.enum(["free_early", "free_late", "paid_early", "paid_late"]),
        label: z.string(),
        guests: z.number().int(),
        showRate: z.number(),
      }),
    ),
    lastEvent: z.object({ id: z.string(), title: z.string(), showRate: z.number() }).nullable(),
    basis,
  }),
  notEnough,
  notApplicable,
]);

export const paceSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    daysLeft: z.number().int(),
    signups: z.number().int(),
    verdict: z.enum(["behind", "on_track", "ahead"]),
    compared: z.object({ id: z.string(), title: z.string(), atThisPoint: z.number().int(), final: z.number().int(), changePct: z.number() }),
    projected: z.number().int(),
    projectedLow: z.number().int(),
    projectedHigh: z.number().int(),
    capacity: z.number().int().nullable(),
    page: z
      .object({ visits: z.number().int(), signups: z.number().int(), rate: z.number(), comparedRate: z.number().nullable() })
      .nullable(),
    differences: z.array(z.object({ what: z.enum(["price", "day", "time"]), now: z.string(), then: z.string() })),
    basis: z.object({
      events: z.array(z.object({ id: z.string(), title: z.string(), startsAt: z.iso.datetime(), atThisPoint: z.number().int(), final: z.number().int() })),
    }),
  }),
  notEnough,
  notApplicable,
  z.object({ status: z.literal("too_early"), daysLeft: z.number().int(), reason: z.string() }),
]);

export const doorPlanSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    expectedArrivals: z.number().int(),
    rush: z.object({ from: z.string(), to: z.string(), fromMinutes: z.number().int(), toMinutes: z.number().int(), share: z.number() }),
    medianLateMinutes: z.number().int(),
    perMinute: z.number().describe("Check-ins one person at the door manages per minute."),
    assumed: z.boolean().describe("True when no past event showed the door's speed, so 4 a minute is assumed."),
    peakStaff: z.number().int(),
    oneEnoughFrom: z.string().nullable(),
    startFirstTalkAt: z.string().nullable(),
    slots: z.array(z.object({ at: z.string(), minutes: z.number().int(), arrivals: z.number().int(), staff: z.number().int() })),
    basis: basis.extend({ arrivals: z.number().int() }),
  }),
  notEnough,
  notApplicable,
]);

const radarPerson = z.object({
  contactId: z.string(),
  name: z.string(),
  email: z.string(),
  came: z.number().int(),
  signedUp: z.number().int(),
  lastCameAt: z.iso.datetime().nullable(),
});
const radarGroup = z.object({ count: z.number().int(), people: z.array(radarPerson).describe("The first 25.") });

export const radarSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    regulars: radarGroup,
    quiet: radarGroup.nullable(),
    similar: radarGroup.nullable(),
    doubtful: radarGroup,
    events: z.number().int(),
  }),
  notEnough,
  notApplicable,
]);

export const ticketCoachSchema = z.object({
  status: z.literal("ready"),
  findings: z.array(
    z.object({
      kind: z.enum(["sold_fast", "slow"]),
      eventId: z.string(),
      eventTitle: z.string(),
      thisEvent: z.boolean(),
      tier: z.string(),
      priceMinor: z.number().int(),
      currency: z.string(),
      capacity: z.number().int(),
      sold: z.number().int(),
      hours: z.number().int().nullable(),
    }),
  ),
  fees: z.array(
    z.object({
      tier: z.string(),
      priceMinor: z.number().int(),
      feeMinor: z.number().int(),
      whoPays: z.enum(["guest", "organiser"]),
      guestPaysMinor: z.number().int(),
      organiserGetsMinor: z.number().int(),
    }),
  ),
  currency: z.string(),
  payday: z.object({ share: z.number(), lift: z.number(), paidSignups: z.number().int() }).nullable(),
  nextPayday: z.iso.date().nullable(),
  pastEvents: z.number().int(),
});

export const localNoteSchema = z.object({
  kind: z.enum(["holiday", "long_weekend", "rainy_season", "payday", "december", "friday_traffic"]),
  title: z.string(),
  detail: z.string(),
});

export const eventInsightsSchema = z.object({
  computedAt: z.iso.datetime(),
  headcount: headcountSchema,
  pace: paceSchema,
  door: doorPlanSchema,
  radar: radarSchema.nullable().describe("Null when the caller may not see contacts."),
  tickets: ticketCoachSchema,
  notes: z.array(localNoteSchema),
});
export type EventInsightsDto = z.infer<typeof eventInsightsSchema>;

export const channelTruthSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    channels: z.array(
      z.object({
        channel: z.string().describe("page, eventbrite, luma, manual, import, … (a page visit by ?src=eventbrite counts for eventbrite)"),
        signups: z.number().int(),
        came: z.number().int(),
        signupShare: z.number(),
        cameShare: z.number(),
        showRate: z.number(),
        small: z.boolean(),
      }),
    ),
    overallShowRate: z.number(),
    best: z.string().nullable(),
    leaky: z.object({ channel: z.string(), signupShare: z.number(), cameShare: z.number() }).nullable(),
    basis,
  }),
  notEnough,
]);

export const workspaceInsightsSchema = z.object({
  computedAt: z.iso.datetime(),
  channels: channelTruthSchema,
});
export type WorkspaceInsightsDto = z.infer<typeof workspaceInsightsSchema>;

/** Ivy's read: a headline and 2 or 3 sentences written by AI from the numbers above (D-66, D-76). */
export const ivyBriefSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    headline: z.string(),
    body: z.string(),
    focus: z.enum(["headcount", "pace", "door", "radar", "tickets", "notes"]).describe("The insight to open first."),
    cached: z.boolean().describe("True when the same facts were written up in the last 12 hours and that answer was reused."),
  }),
  z.object({
    status: z.literal("unavailable"),
    reason: z.enum(["not_enough", "not_configured", "paused", "all_failed", "over_budget"]),
    message: z.string(),
  }),
]);
export type IvyBriefDto = z.infer<typeof ivyBriefSchema>;

export const ivyAllowanceSchema = z.object({
  plan: z.enum(["free", "paid"]),
  limit: z.number().int(),
  used: z.number().int(),
  left: z.number().int(),
  resetsAt: z.iso.datetime(),
});
export type IvyAllowanceDto = z.infer<typeof ivyAllowanceSchema>;
