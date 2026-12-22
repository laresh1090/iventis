/**
 * Shapes of the dashboard data (GET /dashboard). Browser-safe.
 *
 * Every number is for the caller's workspace. Days are counted in the
 * workspace's time zone (see services/dashboard.ts), so "today" on the chart
 * is the organiser's today, not the server's.
 */
import { z } from "zod";
import { GUEST_SOURCES, type GuestSource } from "./guest.ts";
import { eventSchema, eventSummarySchema } from "./event.ts";

/** The date ranges the dashboard offers, in days. */
export const DASHBOARD_RANGES = [7, 14, 30] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const dashboardQuery = z.object({
  range: z.coerce
    .number()
    .refine((n): n is DashboardRange => (DASHBOARD_RANGES as readonly number[]).includes(n), "Use 7, 14 or 30.")
    .default(14)
    .describe("How many days the registration numbers cover: 7, 14 or 30."),
});

const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

export const ACTIVITY_KINDS = ["registered", "cancelled", "checked_in", "published", "joined"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const dashboardSchema = z.object({
  now: z.iso.datetime().describe("The server's time when the numbers were taken."),
  timezone: z.string().describe("Days are counted in this time zone (the workspace's latest event's)."),
  range: z.number(),
  registrations: z.object({
    total: z.number().describe("Guests who signed up in the range (and haven't cancelled)."),
    previous: z.number().describe("The same, for the range before it."),
    changePct: z.number().nullable().describe("Change against the previous range; null when that was 0."),
    sinceMonday: z.number(),
  }),
  upcoming: z.object({
    count: z.number().describe("Published events that haven't ended."),
    nextStartsAt: z.iso.datetime().nullable(),
  }),
  checkins: z.object({
    total: z.number().describe("Guests checked in during the range."),
    turnout: z.object({ pct: z.number(), events: z.number() }).nullable(),
  }),
  contacts: z
    .object({ total: z.number(), newThisMonth: z.number() })
    .nullable()
    .describe("Null for roles that can't read contacts (door staff)."),
  nextEvent: eventSchema.nullable().describe("The next published event that hasn't ended."),
  perDay: z.array(z.object({ day: z.string().describe("YYYY-MM-DD"), count: z.number() })),
  sources: z.array(z.object({ source: z.enum(sourceKeys), count: z.number() })),
  comingUp: z.array(eventSummarySchema).describe("Up to 4: upcoming published events by date, then drafts."),
  activity: z.array(
    z.object({
      kind: z.enum(ACTIVITY_KINDS),
      at: z.iso.datetime(),
      name: z.string().nullable().describe("The guest (registered, cancelled) or team member (joined)."),
      event: z.string().nullable(),
      source: z.enum(sourceKeys).nullable(),
      count: z.number().nullable().describe("checked_in: how many arrived that day."),
      role: z.string().nullable().describe("joined: their role."),
    }),
  ),
});
export type DashboardDto = z.infer<typeof dashboardSchema>;
export type ActivityItem = DashboardDto["activity"][number];
