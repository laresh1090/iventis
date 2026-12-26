/**
 * Ivy's insight engine (backend/src/insights): each insight on a made-up
 * history where the right answer is known, then the two endpoints end to end
 * (who sees what, and an event from another workspace).
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import {
  DAY,
  MINUTE,
  channelTruth,
  doorPlan,
  guestRadar,
  localNotes,
  paceCheck,
  ticketCoach,
  trueHeadcount,
  type Contact,
  type HistoryEvent,
  type HistoryGuest,
} from "../src/insights/index.ts";
import { easterSunday, MOON_HOLIDAYS, nigerianHolidays } from "../src/insights/calendar.ts";
import { seriesOf } from "../src/insights/pace.ts";
import { feeForGuest } from "../src/shared/paystack-fee.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import * as insights from "../src/services/insights.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

// ------------------------------------------------------------ a made-up history

const NOW = new Date("2026-12-23T12:00:00Z");
const at = (daysFromNow: number, hour = 18) => new Date(Date.UTC(2026, 11, 23 + daysFromNow, hour - 1)); // Lagos = UTC+1

let seq = 0;
type GuestSpec = {
  n: number;
  came?: number; // how many of the n were checked in
  price?: number;
  source?: string;
  channel?: string | null;
  daysBefore?: number; // signed up this many days before the start
  arrive?: (i: number) => number; // minutes after the start
  by?: string | null;
  contact?: (i: number) => string;
  ticketTypeId?: string | null;
  cancelled?: number; // how many of the n cancelled (taken from the end)
};

function guests(startsAt: Date, spec: GuestSpec): HistoryGuest[] {
  return Array.from({ length: spec.n }, (_, i) => {
    const cancelled = i >= spec.n - (spec.cancelled ?? 0);
    const cameIn = !cancelled && i < (spec.came ?? 0);
    return {
      contactId: spec.contact ? spec.contact(i) : `con_${++seq}`,
      registeredAt: new Date(startsAt.getTime() - (spec.daysBefore ?? 10) * DAY),
      status: cancelled ? "cancelled" : "registered",
      cancelledAt: cancelled ? new Date(startsAt.getTime() - DAY) : null,
      checkedInAt: cameIn ? new Date(startsAt.getTime() + (spec.arrive ? spec.arrive(i) : 20) * MINUTE) : null,
      checkedInBy: cameIn ? (spec.by === undefined ? "usr_door" : spec.by) : null,
      ticketTypeId: spec.ticketTypeId ?? null,
      priceMinor: spec.price ?? 0,
      source: spec.source ?? "manual",
      channel: spec.channel ?? null,
    } satisfies HistoryGuest;
  });
}

function event(id: string, startsAt: Date | null, over: Partial<HistoryEvent> = {}): HistoryEvent {
  return {
    id,
    title: id,
    category: "meetup",
    format: "in_person",
    status: "published",
    startsAt,
    endsAt: startsAt ? new Date(startsAt.getTime() + 3 * 3_600_000) : null,
    timezone: "Africa/Lagos",
    currency: "NGN",
    absorbFees: false,
    publishedAt: startsAt ? new Date(startsAt.getTime() - 30 * DAY) : null,
    tickets: [],
    guests: [],
    views: [],
    ...over,
  };
}

/** A past event where free guests came 60% of the time and paid guests 90%. */
function pastMeetup(id: string, daysAgo: number): HistoryEvent {
  const start = at(-daysAgo);
  return event(id, start, {
    guests: [...guests(start, { n: 50, came: 30 }), ...guests(start, { n: 20, came: 18, price: 500_000 })],
  });
}

// ------------------------------------------------------------ True headcount

describe("True headcount", () => {
  const upcoming = () => {
    const start = at(14);
    return event("evt_next", start, { guests: [...guests(start, { n: 100 }), ...guests(start, { n: 50, price: 500_000 })] });
  };

  it("waits for three past events with a door record", () => {
    const two = [pastMeetup("a", 30), pastMeetup("b", 60)];
    expect(trueHeadcount(upcoming(), two, NOW)).toMatchObject({ status: "not_enough", have: 2, need: 3 });
    // An online event, or one with too few guests or nobody scanned, doesn't count.
    const online = { ...pastMeetup("c", 90), format: "online" };
    const tiny = event("d", at(-100), { guests: guests(at(-100), { n: 5, came: 5 }) });
    const noScans = event("e", at(-110), { guests: guests(at(-110), { n: 40 }) });
    expect(trueHeadcount(upcoming(), [...two, online, tiny, noScans], NOW)).toMatchObject({ status: "not_enough", have: 2 });
  });

  it("forecasts from each group's own show-up rate, with a range and what to plan for", () => {
    const past = [pastMeetup("a", 30), pastMeetup("b", 60), pastMeetup("c", 90)];
    const h = trueHeadcount(upcoming(), past, NOW);
    if (h.status !== "ready") throw new Error(h.status);
    // 100 free at ~60% + 50 paid at ~88% (pulled a little towards the overall 68.6%)
    expect(h.registered).toBe(150);
    expect(h.expected).toBeGreaterThanOrEqual(100);
    expect(h.expected).toBeLessThanOrEqual(106);
    expect(h.low).toBeLessThan(h.expected);
    expect(h.high).toBeGreaterThan(h.expected);
    expect(h.planFor).toBe(h.high);
    expect(h.segments.map((s) => s.segment)).toEqual(["free_early", "paid_early"]);
    expect(h.segments[0]!.showRate).toBeCloseTo(60.6, 0);
    expect(h.lastEvent).toEqual({ id: "a", title: "a", showRate: 68.6 });
    expect(h.basis).toMatchObject({ guests: 210, events: [{ id: "a", guests: 70, came: 48 }, { id: "b" }, { id: "c" }] });
  });

  it("leaves out walk-ins and cancelled places, and doesn't apply online, undated or over", () => {
    const start = at(14);
    const e = event("evt_next", start, {
      guests: [...guests(start, { n: 10, cancelled: 4 }), ...guests(start, { n: 3, source: "walk_in" })],
    });
    const past = [pastMeetup("a", 30), pastMeetup("b", 60), pastMeetup("c", 90)];
    expect(trueHeadcount(e, past, NOW)).toMatchObject({ status: "ready", registered: 6 });
    expect(trueHeadcount({ ...e, format: "online" }, past, NOW).status).toBe("not_applicable");
    expect(trueHeadcount({ ...e, startsAt: null }, past, NOW).status).toBe("not_applicable");
    expect(trueHeadcount(pastMeetup("a", 30), past, NOW).status).toBe("not_applicable");
  });
});

// ------------------------------------------------------------ Pace check

describe("Pace check", () => {
  /** 100 sign-ups: half 20 days out, half 5 days out. */
  const past = (id: string, daysAgo: number, category = "meetup") => {
    const start = at(-daysAgo);
    return event(id, start, {
      category,
      guests: [...guests(start, { n: 50, daysBefore: 20 }), ...guests(start, { n: 50, daysBefore: 5 })],
    });
  };

  it("compares with past events at the same point and projects the finish", () => {
    const start = at(10); // 10 days out: past events had 50 of their 100 by now
    const e = event("evt_next", start, { guests: guests(start, { n: 30, daysBefore: 12 }) });
    const p = paceCheck(e, [past("a", 30), past("b", 60), past("x", 40, "conference")], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p).toMatchObject({ daysLeft: 10, signups: 30, verdict: "behind", projected: 60, projectedLow: 60, projectedHigh: 60 });
    expect(p.compared).toEqual({ id: "a", title: "a", atThisPoint: 50, final: 100, changePct: -40 });
    // Same kind (meetup) only, since there are two of them
    expect(p.basis.events.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("counts a guest who cancelled later as signed up at that point, and caps the finish at capacity", () => {
    const start = at(10);
    const e = event("evt_next", start, {
      guests: guests(start, { n: 80, daysBefore: 12 }),
      tickets: [{ id: "t", name: "General", priceMinor: 0, capacity: 120, salesStart: null, salesEnd: null, hidden: false }],
    });
    const a = past("a", 30);
    a.guests.push(...guests(a.startsAt!, { n: 10, daysBefore: 25, cancelled: 10 })); // cancelled the day before: counted 10 days out
    const p = paceCheck(e, [a, past("b", 60)], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p.compared.atThisPoint).toBe(60);
    expect(p.verdict).toBe("ahead");
    expect(p.projected).toBe(120); // 80 / 0.5 = 160, capped at the 120 places
    expect(p.capacity).toBe(120);
  });

  it("compares with the latest of the same series before the latest of the same kind", () => {
    expect(seriesOf("Design Meetup #14")).toBe("design meetup");
    expect(seriesOf("Founders Supper Club: Harmattan Edition")).toBe("founders supper club");
    expect(seriesOf("Lagos Product Summit 2026")).toBe("lagos product summit");
    const start = at(10);
    const e = event("evt_next", start, { title: "Design Meetup #14", guests: guests(start, { n: 30, daysBefore: 12 }) });
    const mixer = { ...past("mixer", 20), title: "Lagos Tech Mixer" };
    const older = { ...past("dm13", 50), title: "Design Meetup #13" };
    const p = paceCheck(e, [mixer, older], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p.compared.title).toBe("Design Meetup #13");
  });

  it("is too early when past events had nobody this far out, and lists what differs", () => {
    const far = event("evt_far", at(60), { guests: [] });
    expect(paceCheck(far, [past("a", 30), past("b", 60)], NOW).status).toBe("too_early");
    const start = at(10, 19);
    const paid = event("evt_next", start, {
      guests: guests(start, { n: 50, daysBefore: 12 }),
      tickets: [{ id: "t", name: "Seat", priceMinor: 1_500_000, capacity: null, salesStart: null, salesEnd: null, hidden: false }],
    });
    const p = paceCheck(paid, [past("a", 30), past("b", 60)], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p.differences).toEqual(
      expect.arrayContaining([
        { what: "price", now: "₦15,000", then: "No tickets" },
        { what: "time", now: "19:00", then: "18:00" },
      ]),
    );
  });
});

// ------------------------------------------------------------ Channel truth

describe("Channel truth", () => {
  it("shows which channels bring people who come", () => {
    const start = at(-20);
    const e = event("a", start, {
      guests: [
        ...guests(start, { n: 100, came: 45, source: "eventbrite" }),
        ...guests(start, { n: 20, came: 15, source: "page", channel: "eventbrite" }), // the Eventbrite listing's link
        ...guests(start, { n: 100, came: 90, source: "page" }),
        ...guests(start, { n: 5, came: 5, source: "luma" }),
        ...guests(start, { n: 7, came: 7, source: "walk_in" }),
      ],
    });
    const c = channelTruth([e], NOW);
    if (c.status !== "ready") throw new Error(c.status);
    expect(c.channels).toEqual([
      { channel: "eventbrite", signups: 120, came: 60, signupShare: 53.3, cameShare: 38.7, showRate: 50, small: false },
      { channel: "page", signups: 100, came: 90, signupShare: 44.4, cameShare: 58.1, showRate: 90, small: false },
      { channel: "luma", signups: 5, came: 5, signupShare: 2.2, cameShare: 3.2, showRate: 100, small: true },
    ]);
    expect(c.best).toBe("page"); // luma is 100% but too small to name
    expect(c.leaky).toEqual({ channel: "eventbrite", signupShare: 53.3, cameShare: 38.7 });
    expect(c.overallShowRate).toBe(68.9);
  });

  it("needs 30 guests from events with a door record", () => {
    const start = at(-20);
    expect(channelTruth([event("a", start, { guests: guests(start, { n: 20, came: 10 }) })], NOW)).toMatchObject({ status: "not_enough", have: 20 });
  });
});

// ------------------------------------------------------------ Door plan

describe("Door plan", () => {
  /** 60 arrivals: 10 early (-20..-11 min), 40 in a rush (+10..+29), 10 late (+60..+69). */
  const arrive = (i: number) => (i < 10 ? -20 + i : i < 50 ? 10 + ((i - 10) % 20) : 60 + (i - 50));
  const past = (id: string, daysAgo: number, by: string | null = "usr_door") => {
    const start = at(-daysAgo);
    return event(id, start, { guests: guests(start, { n: 70, came: 60, arrive, by }) });
  };

  it("finds the rush, the lateness and the door's own speed", () => {
    const start = at(7);
    const e = event("evt_next", start, { guests: guests(start, { n: 200 }) });
    const d = doorPlan(e, [past("a", 30), past("b", 60)], NOW, 180);
    if (d.status !== "ready") throw new Error(d.status);
    expect(d.expectedArrivals).toBe(180);
    // 70% of 120 = 84 arrivals: the 80 of the rush plus the 4 latest of the early ones
    expect(d.rush).toMatchObject({ from: "17:48", to: "18:29", share: 70 });
    expect(d.medianLateMinutes).toBe(20);
    // One person scanned 40 people within 10-29 minutes: at most 20 in any 10 minutes, 2 a minute.
    expect(d).toMatchObject({ perMinute: 2, assumed: false, startFirstTalkAt: "18:20" });
    // 180 × 40/120 = 60 arrivals in each rush slot of 10 minutes, 20 per person → 3 people;
    // the late slot (19:00-19:10) still has 30, so one person is enough from 19:10.
    expect(d.peakStaff).toBe(3);
    expect(d.oneEnoughFrom).toBe("19:10");
    expect(d.basis.arrivals).toBe(120);
  });

  it("assumes 4 a minute when nobody's speed is on record, and uses past turnout without a headcount", () => {
    const start = at(7);
    const e = event("evt_next", start, { guests: guests(start, { n: 70 }) });
    const d = doorPlan(e, [past("a", 30, null), past("b", 60, null)], NOW, null);
    if (d.status !== "ready") throw new Error(d.status);
    expect(d).toMatchObject({ assumed: true, perMinute: 4, expectedArrivals: 60 });
    expect(doorPlan(e, [past("a", 30)], NOW, null).status).toBe("not_enough");
  });
});

// ------------------------------------------------------------ Guest radar

describe("Guest radar", () => {
  it("finds regulars, quiet regulars, similar guests and doubtful sign-ups", () => {
    const contacts = new Map<string, Contact>(
      ["reg", "quiet", "similar", "doubtful", "unsub", "coming"].map((id) => [id, { name: id, email: `${id}@x.test`, unsubscribed: id === "unsub" }]),
    );
    const make = (id: string, daysAgo: number, people: { contact: string; came: boolean }[], category = "meetup") => {
      const start = at(-daysAgo);
      const filler = guests(start, { n: 12, came: 6 });
      const named = people.map((p) => guests(start, { n: 1, came: p.came ? 1 : 0, contact: () => p.contact })[0]!);
      return event(id, start, { category, guests: [...filler, ...named] });
    };
    const past = [
      make("e1", 10, [{ contact: "reg", came: true }, { contact: "doubtful", came: false }, { contact: "unsub", came: true }]),
      make("e2", 20, [{ contact: "reg", came: true }, { contact: "doubtful", came: false }, { contact: "unsub", came: true }, { contact: "coming", came: true }]),
      make("e3", 30, [{ contact: "similar", came: true }, { contact: "coming", came: true }]),
      make("e4", 40, [{ contact: "quiet", came: true }]),
      make("e5", 50, [{ contact: "quiet", came: true }], "party"),
    ];
    const start = at(14);
    const e = event("evt_next", start, {
      guests: [guests(start, { n: 1, contact: () => "doubtful" })[0]!, guests(start, { n: 1, contact: () => "coming" })[0]!],
    });
    const r = guestRadar(e, past, contacts, NOW);
    if (r.status !== "ready") throw new Error(r.status);
    expect(r.regulars.people.map((p) => p.contactId)).toEqual(["reg", "quiet"]); // not unsub, not coming
    expect(r.regulars.people[0]).toMatchObject({ came: 2, signedUp: 2, email: "reg@x.test" });
    expect(r.quiet?.people.map((p) => p.contactId)).toEqual(["quiet"]);
    expect(r.similar?.people.map((p) => p.contactId)).toEqual(["similar"]);
    expect(r.doubtful.people.map((p) => p.contactId)).toEqual(["doubtful"]);
    expect(r.events).toBe(5);
  });
});

// ------------------------------------------------------------ Ticket coach

describe("Ticket coach", () => {
  it("spots tiers that sold out fast or barely sold, Paystack's fee and payday", () => {
    const start = at(-30);
    const fast = { id: "t_fast", name: "Early bird", priceMinor: 1_000_000, capacity: 10, salesStart: new Date(start.getTime() - 20 * DAY), salesEnd: null, hidden: false };
    const slow = { id: "t_slow", name: "VIP", priceMinor: 6_000_000, capacity: 100, salesStart: null, salesEnd: null, hidden: false };
    const past = event("a", start, {
      tickets: [fast, slow],
      guests: [
        ...guests(start, { n: 10, price: fast.priceMinor, ticketTypeId: fast.id, daysBefore: 19.2 }), // sold out ~19h after opening
        ...guests(start, { n: 10, price: slow.priceMinor, ticketTypeId: slow.id }),
      ],
    });
    const next = event("evt_next", at(20), {
      tickets: [{ id: "t_std", name: "Standard", priceMinor: 2_500_000, capacity: 300, salesStart: null, salesEnd: null, hidden: false }],
    });
    const c = ticketCoach(next, [past], NOW);
    expect(c.findings).toEqual([
      expect.objectContaining({ kind: "sold_fast", eventId: "a", tier: "Early bird", hours: 19, sold: 10, capacity: 10 }),
      expect.objectContaining({ kind: "slow", tier: "VIP", sold: 10, capacity: 100 }),
    ]);
    expect(c.fees).toEqual([
      {
        tier: "Standard",
        priceMinor: 2_500_000,
        feeMinor: feeForGuest(2_500_000, "NGN", false),
        whoPays: "guest",
        guestPaysMinor: 2_500_000 + feeForGuest(2_500_000, "NGN", false),
        organiserGetsMinor: 2_500_000,
      },
    ]);
    expect(c.payday).toBeNull(); // only 20 paid sign-ups
    expect(c.nextPayday).toBe("2026-12-25");
  });
});

// ------------------------------------------------------------ Local notes

describe("Local notes", () => {
  it("knows Easter and Nigeria's public holidays, rain, payday, December and Friday traffic", () => {
    expect(easterSunday(2026)).toBe("04-05");
    expect(easterSunday(2027)).toBe("03-28");
    const kinds = (iso: string, format = "in_person", timezone = "Africa/Lagos") =>
      localNotes({ startsAt: new Date(iso), timezone, format }).map((n) => n.kind);
    // Friday 1 October 2027, 18:00 in Lagos: Independence Day, rainy season, the 1st (payday), Friday traffic
    expect(kinds("2027-10-01T17:00:00Z")).toEqual(["holiday", "rainy_season", "payday", "friday_traffic"]);
    // Saturday 27 March 2027: the day after Good Friday (26 March), a long weekend
    expect(kinds("2027-03-27T10:00:00Z")).toEqual(["long_weekend", "payday"]);
    expect(kinds("2026-12-26T17:00:00Z")).toEqual(["holiday", "payday", "december"]);
    expect(kinds("2027-07-14T17:00:00Z", "online")).toEqual([]);
    expect(kinds("2027-10-01T17:00:00Z", "in_person", "Europe/London")).toEqual([]);
  });

  it("knows the Eid holidays: expected until declared, with the day either side", () => {
    const notes = (iso: string) => localNotes({ startsAt: new Date(iso), timezone: "Africa/Lagos", format: "online" });
    // Eid al-Fitr 2027 is expected on Tuesday 9 March, a two-day holiday
    expect(nigerianHolidays(2027).get("2027-03-09")).toEqual({ name: "Eid al-Fitr", expected: "2027-03-09" });
    expect(nigerianHolidays(2027).get("2027-03-10")).toEqual({ name: "Eid al-Fitr holiday", expected: "2027-03-09" });
    const day = notes("2027-03-09T17:00:00Z");
    expect(day.map((n) => n.title)).toEqual(["Eid al-Fitr is expected to be a public holiday"]);
    expect(day[0]!.detail).toContain("moon sighting");
    // the moon can be sighted a day early or late: Monday 8 March and Thursday 11 March
    expect(notes("2027-03-08T17:00:00Z").map((n) => n.title)).toEqual(["Eid al-Fitr may fall on this date"]);
    expect(notes("2027-03-08T17:00:00Z")[0]!.detail).toContain("Tue 9 March");
    expect(notes("2027-03-11T17:00:00Z").map((n) => n.title)).toEqual(["Eid al-Fitr may fall on this date"]);
    // Friday 12 March, three days after Eid: a long weekend, still marked expected
    expect(notes("2027-03-12T17:00:00Z").map((n) => n.title)).toEqual(["Long weekend (Eid al-Fitr, expected on 2027-03-09)"]);
    expect(notes("2027-03-15T17:00:00Z")).toEqual([]);
    // Eid-el-Maulud 2027 is expected on Sunday 15 August, one day
    expect(notes("2027-08-13T17:00:00Z").map((n) => n.title)).toEqual(["Long weekend (Eid-el-Maulud, expected on 2027-08-15)"]);
    expect(notes("2027-08-16T17:00:00Z").map((n) => n.title)).toEqual(["Eid-el-Maulud may fall on this date"]);
    expect(notes("2027-08-17T17:00:00Z")).toEqual([]);
    // once declared, Ivy states it plainly and drops the day-either-side warning
    const m = MOON_HOLIDAYS.find((h) => h.date === "2027-03-09")!;
    m.confirmed = true;
    try {
      expect(notes("2027-03-09T17:00:00Z").map((n) => n.title)).toEqual(["Eid al-Fitr is a public holiday"]);
      expect(notes("2027-03-08T17:00:00Z").map((n) => n.title)).toEqual(["Long weekend (Eid al-Fitr on 2027-03-09)"]);
    } finally {
      m.confirmed = false;
    }
  });
});

// ------------------------------------------------------------ the endpoints

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, cookie: string) =>
  route(request("/x", { cookie }), { params: Promise.resolve(params) }).then(async (res) => ({ status: res.status, body: await res.json() }));

const routes = {
  event: handle(endpoints.getEventInsights, ({ ctx, params }) => insights.eventInsights(ctx, params.id)),
  workspace: handle(endpoints.getWorkspaceInsights, ({ ctx }) => insights.workspaceInsights(ctx)),
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
};

describe("the insight endpoints", () => {
  let organiser: string;
  let door: string;
  let outsider: string;
  let next: string;

  beforeAll(async () => {
    await resetDatabase();
    const o = await signUp("Ivy Organiser", "ivy@insights.test");
    const ws = await createWorkspace(o.cookie, "Ivy Events", "ivy-insights");
    organiser = o.cookie;
    const d = await signUp("Door Person", "door@insights.test");
    await addMember(ws, d.id, "door_staff");
    door = await signIn("door@insights.test");
    const x = await signUp("Other Organiser", "other@insights.test");
    await createWorkspace(x.cookie, "Other Events", "other-insights");
    outsider = x.cookie;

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
      for (let i = 0; i < n; i++) await post(routes.add, { id: e.id }, { email: `g${i}@insights.test`, name: `Guest ${i}`, source: i % 3 ? "manual" : "eventbrite" });
      return e.id as string;
    };
    // Three past meetups (dates in the past are allowed for setup; times are set below).
    const pastIds = [await make("Meetup #1", "2026-09-10T18:00", 30), await make("Meetup #2", "2026-10-10T18:00", 30), await make("Meetup #3", "2026-11-10T18:00", 30)];
    next = await make("Meetup #4", "2030-01-10T18:00", 12);
    for (const id of pastIds) {
      await db.execute(sql`update registrations r set created_at = e.starts_at - interval '9 days' from events e where e.id = r.event_id and r.event_id = ${id}`);
      // Two in three came, 25 minutes after the start, scanned by the organiser
      await db.execute(sql`
        update registrations r set checked_in_at = e.starts_at + interval '25 minutes', checked_in_by = (select id from "user" where email = 'ivy@insights.test')
        from events e where e.id = r.event_id and r.event_id = ${id} and abs(hashtext(r.id)) % 3 <> 0`);
    }
  });

  it("gives an organiser every insight for an event, with receipts", async () => {
    const { status, body } = await call(routes.event, { id: next }, organiser);
    expect(status).toBe(200);
    expect(body.headcount).toMatchObject({ status: "ready", registered: 12 });
    expect(body.headcount.basis.events).toHaveLength(3);
    expect(body.door).toMatchObject({ status: "ready", medianLateMinutes: 25 });
    expect(body.radar.status).toBe("ready");
    expect(body.radar.doubtful.count).toBeGreaterThanOrEqual(0);
    expect(body.pace.status).toBe("too_early"); // 2030 is years away
    expect(body.tickets).toMatchObject({ status: "ready", fees: [], pastEvents: 3 });
    expect(body.notes).toEqual([]); // 10 January 2030, a Thursday: nothing to say
  });

  it("gives door staff everything but the radar, and other workspaces nothing", async () => {
    const d = await call(routes.event, { id: next }, door);
    expect(d.status).toBe(200);
    expect(d.body.radar).toBeNull();
    expect((await call(routes.event, { id: next }, outsider)).status).toBe(404);
  });

  it("works out Channel truth across the workspace", async () => {
    const { status, body } = await call(routes.workspace, {}, organiser);
    expect(status).toBe(200);
    expect(body.channels.status).toBe("ready");
    expect(body.channels.channels.map((c: { channel: string }) => c.channel).sort()).toEqual(["eventbrite", "manual"]);
    expect(body.channels.basis.guests).toBe(90);
    expect((await call(routes.workspace, {}, outsider)).body.channels.status).toBe("not_enough");
  });
});
