/**
 * Ivy watches and the 60-second debrief (guide 27): each nudge rule at its
 * threshold, the debrief's numbers on a made-up history, a look's life in the
 * database (stored, updated, dismissed, resolved, back again), who sees which
 * action, tagging who came and who didn't, and the debrief's AI words with
 * the number guard against the stand-in provider.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { aiCalls, aiCredentials, events as eventsTable, ivyDebriefs, ivyNudges, ivyWatch, registrations } from "../src/db/schema/index.ts";
import { addKey } from "../src/ai/keys.ts";
import {
  DAY,
  MINUTE,
  debriefNudge,
  debriefOf,
  draftNudge,
  eventNudges,
  refundNudge,
  tagFor,
  type EventInsights,
  type HistoryEvent,
  type HistoryGuest,
} from "../src/insights/index.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import { checkChanges, debriefWords } from "../src/services/ivy-debrief.ts";
import * as ivyAsk from "../src/services/ivy-ask.ts";
import * as ivyDebrief from "../src/services/ivy-debrief.ts";
import * as watch from "../src/services/ivy-watch.ts";
import type { DebriefDto } from "../src/schemas/ivy.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

// ------------------------------------------------------------ made-up events

const NOW = new Date("2026-12-24T09:00:00Z");
let seq = 0;

function guest(startsAt: Date, over: Partial<HistoryGuest> = {}): HistoryGuest {
  return {
    contactId: `con_${++seq}`,
    registeredAt: new Date(startsAt.getTime() - 10 * DAY),
    status: "registered",
    cancelledAt: null,
    checkedInAt: null,
    checkedInBy: null,
    ticketTypeId: null,
    priceMinor: 0,
    source: "page",
    channel: null,
    ...over,
  };
}

function ev(id: string, startsAt: Date, over: Partial<HistoryEvent> = {}): HistoryEvent {
  return {
    id,
    title: id,
    category: "meetup",
    format: "in_person",
    status: "published",
    startsAt,
    endsAt: new Date(startsAt.getTime() + 3 * 3_600_000),
    timezone: "Africa/Lagos",
    currency: "NGN",
    absorbFees: false,
    publishedAt: null,
    tickets: [],
    guests: [],
    views: [],
    ...over,
  };
}

/** Insights where nothing is ready, to switch on one at a time. */
function quiet(): EventInsights {
  const notEnough = { status: "not_enough" as const, have: 0, need: 3, reason: "" };
  return {
    headcount: notEnough,
    pace: notEnough,
    door: notEnough,
    radar: null,
    tickets: { status: "ready", findings: [], fees: [], currency: "NGN", payday: null, nextPayday: null, pastEvents: 0 },
    notes: [],
  } as EventInsights;
}

const pace = (changePct: number, daysLeft: number, page: { visits: number; signups: number; rate: number; comparedRate: number | null } | null = null) =>
  ({
    status: "ready",
    daysLeft,
    signups: 40,
    verdict: changePct <= -15 ? "behind" : changePct >= 15 ? "ahead" : "on_track",
    compared: { id: "evt_prev", title: "Design Meetup #13", atThisPoint: 80, final: 140, changePct },
    projected: 80,
    projectedLow: 70,
    projectedHigh: 90,
    capacity: null,
    page,
    differences: [],
    basis: { events: [] },
  }) as EventInsights["pace"];

const radar = (regulars: number, doubtful: number) =>
  ({
    status: "ready",
    regulars: { count: regulars, people: [] },
    quiet: null,
    similar: null,
    doubtful: { count: doubtful, people: [] },
    events: 3,
  }) as EventInsights["radar"];

const kinds = (list: { kind: string }[]) => list.map((c) => c.kind);

describe("the nudge rules", () => {
  const soon = new Date(NOW.getTime() + 10 * DAY);

  it("speaks up about pace only when well behind and close enough, and offers to tag the regulars", () => {
    const e = ev("Design Meetup #14", soon);
    const behind = eventNudges(e, { ...quiet(), pace: pace(-50, 10), radar: radar(58, 0) }, NOW);
    expect(kinds(behind)).toEqual(["pace_behind"]);
    expect(behind[0]!.body).toContain('"Design Meetup #13" had 80 at this point and ended with 140');
    expect(behind[0]!.action).toMatchObject({ kind: "tag_people", group: "regulars", count: 58, tag: "Invite: Design Meetup #14" });
    expect(eventNudges(e, { ...quiet(), pace: pace(-10, 10) }, NOW)).toEqual([]); // within the band
    expect(eventNudges(e, { ...quiet(), pace: pace(-50, 40) }, NOW)).toEqual([]); // too far out to worry
    // Without regulars to invite, the action opens Pace check.
    expect(eventNudges(e, { ...quiet(), pace: pace(-50, 10), radar: radar(0, 0) }, NOW)[0]!.action).toMatchObject({ kind: "open", href: "/events/Design Meetup #14#ivy-pace" });
  });

  it("speaks up about a ticket type 90% gone, or sold out while people are still looking", () => {
    const tiers = [
      { id: "tkt_a", name: "Early bird", priceMinor: 500000, capacity: 50, salesStart: null, salesEnd: null, hidden: false },
      { id: "tkt_b", name: "Regular", priceMinor: 800000, capacity: 100, salesStart: null, salesEnd: null, hidden: false },
      { id: "tkt_c", name: "Crew", priceMinor: 0, capacity: 5, salesStart: null, salesEnd: null, hidden: true },
    ];
    const g = (ticketTypeId: string, count: number) => Array.from({ length: count }, () => guest(soon, { ticketTypeId }));
    const e = ev("Lagos Product Summit", soon, { tickets: tiers, guests: [...g("tkt_a", 50), ...g("tkt_b", 92), ...g("tkt_c", 5)] });
    const found = eventNudges(e, quiet(), NOW);
    expect(found.map((c) => c.title)).toEqual(["Early bird is sold out for Lagos Product Summit", "Regular tickets are nearly gone"]);
    expect(found[1]!.body).toBe("92 of 100 Regular places are taken for Lagos Product Summit, which is in 10 days.");
    // Sold out the day before is good news, not a nudge.
    const tomorrow = new Date(NOW.getTime() + DAY);
    expect(eventNudges(ev("x", tomorrow, { tickets: [tiers[0]!], guests: g("tkt_a", 50) }), quiet(), NOW)).toEqual([]);
  });

  it("speaks up about a page that converts far worse than the compared event", () => {
    const e = ev("Lagos Product Summit", soon);
    const leaky = eventNudges(e, { ...quiet(), pace: pace(0, 10, { visits: 2648, signups: 188, rate: 7.1, comparedRate: 15.5 }) }, NOW);
    expect(kinds(leaky)).toEqual(["page_leaky"]);
    expect(leaky[0]!.body).toContain("2,648 visits and 188 sign-ups (7.1% of visits)");
    expect(eventNudges(e, { ...quiet(), pace: pace(0, 10, { visits: 2648, signups: 300, rate: 11.3, comparedRate: 15.5 }) }, NOW)).toEqual([]);
    expect(eventNudges(e, { ...quiet(), pace: pace(0, 10, { visits: 80, signups: 1, rate: 1.3, comparedRate: 15.5 }) }, NOW)).toEqual([]); // too few visits to say
  });

  it("in the last 3 days, says what to plan for when far fewer will come than hold a place", () => {
    const in2 = new Date(NOW.getTime() + 2 * DAY);
    const headcount = { status: "ready", registered: 412, expected: 312, low: 301, high: 325, planFor: 325, showRate: 75.7, segments: [], lastEvent: null, basis: { events: [], guests: 0 } } as EventInsights["headcount"];
    const door = { status: "ready", peakStaff: 2, rush: { from: "08:40", to: "09:30" } } as unknown as EventInsights["door"];
    const found = eventNudges(ev("Lagos Tech Breakfast", in2), { ...quiet(), headcount, door }, NOW);
    expect(found[0]).toMatchObject({ kind: "doors_soon", title: "Plan for 325, not 412" });
    expect(found[0]!.body).toBe("Lagos Tech Breakfast is in 2 days. From your past events, 301 to 325 of the 412 people holding a place will come. Have 2 people on the door from 08:40.");
    expect(eventNudges(ev("x", soon), { ...quiet(), headcount, door }, NOW)).toEqual([]); // 10 days out: the card is enough
  });

  it("offers to tag the people who may not come in the last week", () => {
    const in5 = new Date(NOW.getTime() + 5 * DAY);
    const found = eventNudges(ev("Design Meetup #14", in5), { ...quiet(), radar: radar(0, 12) }, NOW);
    expect(found[0]!.action).toMatchObject({ kind: "tag_people", group: "doubtful", count: 12, tag: "Still coming: Design Meetup…" }); // 31 characters cut to fit a tag
    expect(eventNudges(ev("x", in5), { ...quiet(), radar: radar(0, 9) }, NOW)).toEqual([]);
  });

  it("nudges about drafts that start soon, debriefs just ended, and refunds to do by hand", () => {
    expect(draftNudge(ev("Founders Dinner", new Date(NOW.getTime() + 4 * DAY), { status: "draft" }), NOW)).toMatchObject({ kind: "not_published", score: 78 });
    expect(draftNudge(ev("x", new Date(NOW.getTime() + 20 * DAY), { status: "draft" }), NOW)).toBeNull();
    expect(draftNudge(ev("x", new Date(NOW.getTime() + 4 * DAY)), NOW)).toBeNull(); // published

    const ended = new Date(NOW.getTime() - 2 * DAY);
    const people = [...Array.from({ length: 6 }, () => guest(ended, { checkedInAt: ended })), ...Array.from({ length: 4 }, () => guest(ended))];
    const d = debriefNudge(ev("Design Meetup #13", ended, { guests: people }), NOW);
    expect(d).toMatchObject({ kind: "debrief_ready", body: "6 of the 10 who signed up came (60%). See the arrivals, the channels and three changes for next time." });
    expect(debriefNudge(ev("x", new Date(NOW.getTime() - 9 * DAY), { guests: people }), NOW)).toBeNull(); // over a week ago
    expect(debriefNudge(ev("x", ended, { guests: people.slice(6, 8) }), NOW)).toBeNull(); // nothing to say

    expect(refundNudge("evt_1", "Lagos Product Summit", 2)!.title).toBe("2 payments for Lagos Product Summit need refunding by hand");
    expect(refundNudge("evt_1", "x", 0)).toBeNull();
  });

  it("cuts tags to fit a contact tag", () => {
    expect(tagFor("Invite", "Design Meetup #14")).toBe("Invite: Design Meetup #14");
    const long = tagFor("Still coming", "Lagos Product Summit 2026: Pricing");
    expect(long.length).toBeLessThanOrEqual(30);
    expect(long).toBe("Still coming: Lagos Product…");
  });
});

describe("the debrief's numbers", () => {
  const start = new Date("2026-12-12T17:00:00Z"); // 18:00 in Lagos
  const at = (min: number) => new Date(start.getTime() + min * MINUTE);

  // Three past meetups for a forecast, each 20 signed up and 15 came.
  const past = [40, 30, 20].map((daysBefore, i) => {
    const s = new Date(start.getTime() - daysBefore * DAY);
    const gs = Array.from({ length: 20 }, (_, j) => guest(s, { checkedInAt: j < 15 ? new Date(s.getTime() + 20 * MINUTE) : null, checkedInBy: "usr_door" }));
    return ev(`Design Meetup #${11 + i}`, s, { guests: gs });
  });

  it("tells turnout against the forecast at the start, arrivals, channels and the one before", () => {
    const gs = [
      ...Array.from({ length: 10 }, (_, i) => guest(start, { source: "page", checkedInAt: at(-40 + i * 2), checkedInBy: "usr_door" })), // early, before the first bar
      ...Array.from({ length: 6 }, (_, i) => guest(start, { source: "eventbrite", checkedInAt: at(10 + i), checkedInBy: i % 2 ? "usr_door" : "usr_amara" })),
      ...Array.from({ length: 4 }, () => guest(start, { source: "eventbrite" })), // didn't come
      guest(start, { source: "walk_in", checkedInAt: at(200), checkedInBy: "usr_door" }), // late walk-in, in the last bar
      guest(start, { status: "cancelled", cancelledAt: at(-DAY / MINUTE) }),
    ];
    const e = ev("Design Meetup #14", start, { guests: gs });
    const d = debriefOf(e, [e, ...past], NOW);
    if (d.status !== "ready") throw new Error("not ready");
    expect(d.turnout).toEqual({ registered: 20, came: 16, walkIns: 1, cancelled: 1, showRate: 80, noShows: 4 });
    expect(d.forecast).toMatchObject({ expected: 15, verdict: "inside" });
    expect(d.arrivals!.total).toBe(17);
    expect(d.arrivals!.slots[0]).toEqual({ label: "17:30", fromMinutes: -30, count: 10 });
    expect(d.arrivals!.slots.at(-1)).toEqual({ label: "19:15", fromMinutes: 75, count: 1 });
    expect(d.arrivals!.busiest).toEqual({ from: "18:10", to: "18:20", count: 6 }); // the six from Eventbrite, one a minute
    expect(d.arrivals!.scanners).toBe(2);
    expect(d.channels).toEqual([
      { channel: "eventbrite", signups: 10, came: 6, showRate: 60 },
      { channel: "page", signups: 10, came: 10, showRate: 100 },
    ]);
    expect(d.previous).toMatchObject({ title: "Design Meetup #13", registered: 20, came: 15, showRate: 75 });
  });

  it("waits until the event is over, and doesn't call everyone a no-show without a door record", () => {
    const e = ev("Online AMA", start, { format: "online", guests: Array.from({ length: 30 }, () => guest(start)) });
    expect(debriefOf(e, [e], new Date(start.getTime() + 60 * MINUTE)).status).toBe("not_applicable");
    const d = debriefOf(e, [e], NOW);
    expect(d.status === "ready" && d.turnout.noShows).toBe(0);
    expect(d.status === "ready" && d.arrivals).toBeNull();
  });
});

// ------------------------------------------------------------ in the database

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const routes = {
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  update: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
  nudges: handle(endpoints.listNudges, ({ ctx, query }) => watch.listNudges(ctx, query)),
  dismiss: handle(endpoints.dismissNudge, ({ ctx, params }) => watch.dismissNudge(ctx, params.id)),
  debrief: handle(endpoints.getDebrief, ({ ctx, params }) => ivyDebrief.eventDebrief(ctx, params.id)),
  act: handle(endpoints.ivyAct, ({ ctx, body }) => ivyAsk.ivyAct(ctx, body)),
};
const send = (route: Route, cookie: string, method: string, params: Record<string, string> = {}, body?: unknown, url = "/x") =>
  route(request(url, { method, cookie, body }), { params: Promise.resolve(params) }).then(async (r) => ({ status: r.status, body: await r.json() }));

/** "YYYY-MM-DDTHH:mm" in Lagos (UTC+1), `days` from now. */
const lagos = (days: number, time = "18:00") => `${new Date(Date.now() + days * DAY + 3_600_000).toISOString().slice(0, 10)}T${time}`;

const KEY = "ivy-watch-test-key";
const ai = fakeAi();
let organiser: string;
let door: string;
let workspaceId: string;
let otherWorkspace: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Amara Okafor", "amara@watch.test");
  workspaceId = await createWorkspace(o.cookie, "Lagos Founders Meetup", "lfm-watch");
  organiser = o.cookie;
  const d = await signUp("Tunde Bakare", "tunde@watch.test");
  await addMember(workspaceId, d.id, "door_staff");
  door = await signIn("tunde@watch.test");
  const x = await signUp("Kemi Adebayo", "kemi@watch.test");
  otherWorkspace = await createWorkspace(x.cookie, "Kemi Events", "kemi-watch");
  await addKey({ provider: "groq", model: "test-model", apiKey: KEY, tier: "free", baseUrl: fakeUrl("openai") });
});
afterAll(() => ai.stop());
beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.update(aiCredentials).set({ benchedUntil: null });
});

const newEvent = (title: string, startsLocal: string, over: Record<string, unknown> = {}) =>
  send(routes.create, organiser, "POST", {}, {
    title,
    category: "meetup",
    format: "in_person",
    summary: "Talks, demos and good conversation.",
    description: "Founders and operators meet for short talks and open conversation.",
    timezone: "Africa/Lagos",
    venueName: "CcHub",
    city: "Lagos",
    startsLocal,
    endsLocal: startsLocal.replace("18:00", "21:00"),
    tickets: [{ name: "General", priceMinor: 0, capacity: 200 }],
    ...over,
  }).then((r) => r.body as { id: string });

describe("a look in the database", () => {
  it("keeps what it finds, hides what was dismissed, resolves what's gone, and shows it again when it comes back", async () => {
    const e = await newEvent("Founders Dinner", lagos(4));
    let r = await watch.watchWorkspace(workspaceId);
    expect(r.open).toBe(1);
    const [row] = await db.select().from(ivyNudges).where(eq(ivyNudges.key, `draft:${e.id}`));
    expect(row).toMatchObject({ kind: "not_published", title: "Founders Dinner is still a draft", resolvedAt: null });

    // Dismissed: hidden, and stays hidden while it is still true.
    expect((await send(routes.dismiss, organiser, "POST", { id: row!.id })).status).toBe(200);
    await watch.watchWorkspace(workspaceId);
    expect((await send(routes.nudges, organiser, "GET")).body.nudges).toEqual([]);

    // Moved three weeks out: no longer a nudge (resolved).
    await send(routes.update, organiser, "PATCH", { id: e.id }, { startsLocal: lagos(21), endsLocal: lagos(21, "21:00") });
    await watch.watchWorkspace(workspaceId);
    const [gone] = await db.select().from(ivyNudges).where(eq(ivyNudges.id, row!.id));
    expect(gone!.resolvedAt).not.toBeNull();

    // Back to next week: it is new again, so it shows even though it was dismissed before.
    await send(routes.update, organiser, "PATCH", { id: e.id }, { startsLocal: lagos(6), endsLocal: lagos(6, "21:00") });
    r = await watch.watchWorkspace(workspaceId);
    const list = await send(routes.nudges, organiser, "GET");
    expect(list.body.nudges.map((x: { id: string; body: string }) => [x.id, x.body])).toEqual([[row!.id, "It starts in 6 days, and nobody can sign up until it's published."]]);
    expect(r.open).toBe(1);

    // Published: resolved for good.
    await send(routes.publish, organiser, "POST", { id: e.id });
    await watch.watchWorkspace(workspaceId);
    expect((await db.select().from(ivyNudges).where(eq(ivyNudges.id, row!.id)))[0]!.resolvedAt).not.toBeNull();
  });

  it("looks again when the list is asked for and the last look is over an hour old", async () => {
    const e = await newEvent("Fintech Breakfast", lagos(3, "08:00").replace("08:00", "18:00"));
    await db.update(ivyWatch).set({ lookedAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(ivyWatch.workspaceId, workspaceId));
    const list = await send(routes.nudges, organiser, "GET", {}, undefined, `/x?eventId=${e.id}`);
    expect(list.body.nudges.map((x: { kind: string }) => x.kind)).toEqual(["not_published"]);
    expect(Date.now() - Date.parse(list.body.lookedAt)).toBeLessThan(60_000);
  });

  it("gives door staff the list without the tagging action, and keeps workspaces apart", async () => {
    const e = await newEvent("Design Meetup #14", lagos(9));
    await db.insert(ivyNudges).values({
      id: "ivn_tagtest000000000001",
      workspaceId,
      eventId: e.id,
      kind: "doubtful",
      key: `doubtful:${e.id}`,
      score: 52,
      title: "12 people may not come to Design Meetup #14",
      body: "They signed up for your events before and never came.",
      action: { kind: "tag_people", label: "Tag 12 people", eventId: e.id, group: "doubtful", tag: "Still coming: Design Meetup #14", count: 12 },
    });
    await db.update(ivyWatch).set({ lookedAt: new Date() }).where(eq(ivyWatch.workspaceId, workspaceId));
    const mine = await send(routes.nudges, organiser, "GET", {}, undefined, `/x?eventId=${e.id}`);
    expect(mine.body.nudges[0].action).toMatchObject({ kind: "tag_people", group: "doubtful" });
    const theirs = await send(routes.nudges, door, "GET", {}, undefined, `/x?eventId=${e.id}`);
    expect(theirs.body.nudges[0].action).toEqual({ kind: "open", label: "Open Guest radar", href: `/events/${e.id}#ivy-radar` });
    expect((await send(routes.dismiss, door, "POST", { id: "ivn_tagtest000000000001" })).status).toBe(403);

    // Another workspace can't see or dismiss it.
    const k = await signIn("kemi@watch.test");
    const kemi = await send(routes.nudges, k, "GET");
    expect(kemi.status).toBe(200);
    expect(kemi.body.nudges).toEqual([]);
    expect((await send(routes.dismiss, k, "POST", { id: "ivn_tagtest000000000001" })).status).toBe(404);
    expect(otherWorkspace).toBeTruthy();
  });
});

describe("after the event", () => {
  let eventId: string;

  beforeAll(async () => {
    const e = await newEvent("Design Meetup #12", lagos(30));
    eventId = e.id;
    await send(routes.publish, organiser, "POST", { id: e.id });
    for (const [i, name] of ["Chidi Eze", "Ngozi Obi", "Bola Ade", "Femi Lawal"].entries()) {
      await send(routes.add, organiser, "POST", { id: e.id }, { email: `guest${i}@watch.test`, name, source: "manual" });
    }
  });

  it("only tags who came or didn't once the event is over, and only with a door record", async () => {
    const before = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "no_show", tag: "Missed: Design Meetup #12" });
    expect(before).toMatchObject({ status: 422, body: { error: { code: "event_not_over" } } });
    expect((await send(routes.debrief, organiser, "GET", { id: eventId })).body.status).toBe("not_applicable");

    // Move it into the past (as if it happened) with nobody checked in.
    const start = new Date(Date.now() - 3 * DAY);
    await db.update(eventsTable).set({ startsAt: start, endsAt: new Date(start.getTime() + 3 * 3_600_000) }).where(eq(eventsTable.id, eventId));
    const noDoor = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "no_show", tag: "Missed: Design Meetup #12" });
    expect(noDoor.body.error.code).toBe("no_door_record");

    // Two of the four were checked in.
    const regs = await db.select().from(registrations).where(eq(registrations.eventId, eventId));
    for (const r of regs.slice(0, 2)) await db.update(registrations).set({ checkedInAt: new Date(start.getTime() + 15 * MINUTE) }).where(eq(registrations.id, r.id));
    const missed = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "no_show", tag: "Missed: Design Meetup #12" });
    expect(missed.body).toMatchObject({ updated: 2, tag: "Missed: Design Meetup #12" });
    const cameIn = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "came", tag: "Came: Design Meetup #12" });
    expect(cameIn.body.updated).toBe(2);

    const d = await send(routes.debrief, organiser, "GET", { id: eventId });
    expect(d.body).toMatchObject({ status: "ready", turnout: { registered: 4, came: 2, noShows: 2 }, money: null, tags: { came: "Came: Design Meetup #12", noShow: "Missed: Design Meetup #12" } });
    expect(d.body.channels).toEqual([{ channel: "manual", label: "added by hand", signups: 4, came: 2, showRate: 50 }]);
  });

  it("writes three changes once, throws away made-up numbers, and keeps the words", async () => {
    const d = (await send(routes.debrief, organiser, "GET", { id: eventId })).body as Extract<DebriefDto, { status: "ready" }>;
    const good = {
      changes: [
        { title: "Invite the 2 who didn't come again", detail: "4 held a place and 2 came (50%). A friendly note brings some back." },
        { title: "Keep inviting by hand", detail: "Everyone was added by hand, and 2 of them came." },
        { title: "Check people in at the door", detail: "Scanning everyone shows who came at Design Meetup #12 and helps the forecast." },
      ],
    };
    const invented = { changes: [{ title: "Expect 30 more next time", detail: "Plan for 30." }, ...good.changes.slice(1)] };
    ai.script(KEY, [{ text: JSON.stringify(invented) }, { text: JSON.stringify(good) }]);
    const words = await debriefWords({ workspaceId, userId: null }, d);
    expect(words).toMatchObject({ status: "ready", changes: good.changes });
    expect(ai.callsFor(KEY)).toHaveLength(2); // the made-up "30" was sent back once
    expect(JSON.stringify(ai.callsFor(KEY)[0]!.body)).not.toContain("Chidi"); // no guest names go to the AI

    // Asked again: the kept words, no new AI call.
    expect(await debriefWords({ workspaceId, userId: null }, d)).toMatchObject({ status: "ready", changes: good.changes });
    expect(ai.callsFor(KEY)).toHaveLength(2);

    // The numbers changed (a late sync), but the words are under a day old: still kept.
    const changed = { ...d, turnout: { ...d.turnout, registered: 5, noShows: 3 } };
    await debriefWords({ workspaceId, userId: null }, changed);
    expect(ai.callsFor(KEY)).toHaveLength(2);
    // A day later they're written again; if that fails, the old words stay.
    await db.update(ivyDebriefs).set({ writtenAt: new Date(Date.now() - 2 * DAY) }).where(eq(ivyDebriefs.eventId, eventId));
    ai.script(KEY, [{ status: 500 }]);
    expect(await debriefWords({ workspaceId, userId: null }, changed)).toMatchObject({ status: "ready", changes: good.changes });
  });

  it("checks the shape of the changes", () => {
    expect(checkChanges("4 held a place", { changes: [] })).toContain("exactly three");
    expect(checkChanges("4 held a place", { changes: [1, 2, 3].map(() => ({ title: "Invite them", detail: "4 held a place." })) })).toBeNull();
    expect(checkChanges("4 held a place", { changes: [1, 2, 3].map(() => ({ title: "Invite them", detail: "5 held a place." })) })).toContain("5");
  });

  it("the daily job looks at every workspace and writes the week's debriefs", async () => {
    await db.delete(ivyDebriefs);
    ai.script(KEY, [{ text: JSON.stringify({ changes: [1, 2, 3].map((i) => ({ title: `Change ${["one", "two", "three"][i - 1]}`, detail: "4 held a place and 2 came (50%)." })) }) }]);
    const r = await watch.watchAll();
    expect(r).toMatchObject({ workspaces: 2, failed: 0, debriefs: 1 });
    const kept = await db.select().from(ivyDebriefs).where(and(eq(ivyDebriefs.eventId, eventId), eq(ivyDebriefs.workspaceId, workspaceId)));
    expect(kept).toHaveLength(1);
    const nudges = await db.select().from(ivyNudges).where(eq(ivyNudges.key, `debrief:${eventId}`));
    expect(nudges[0]).toMatchObject({ kind: "debrief_ready", resolvedAt: null });
  });
});
