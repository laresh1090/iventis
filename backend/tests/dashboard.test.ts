/**
 * Dashboard numbers end to end: registrations in a range against the range
 * before, per day and per source; upcoming events and the next one; check-ins;
 * contacts; activity; and what door staff and other workspaces see.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import * as checkin from "../src/services/checkin.ts";
import * as dashboard from "../src/services/dashboard.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancel: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  scans: handle(endpoints.recordScans, ({ ctx, params, body }) => checkin.recordScans(ctx, params.id, body.scans)),
  dashboard: handle(endpoints.getDashboard, ({ ctx, query }) => dashboard.dashboard(ctx, query.range)),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}, query = "") =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) }).then(async (res) => ({
    status: res.status,
    body: await res.json(),
  }));

const READY = {
  category: "conference",
  format: "in_person",
  summary: "A day of sharp talks.",
  description: "Talks, panels and good people.",
  timezone: "Africa/Lagos",
  venueName: "Landmark Centre",
  city: "Lagos",
  tickets: [{ name: "General", priceMinor: 0, capacity: 50 }],
} as const;

let organiser: string;
let doorStaff: string;
let outsider: string;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@dash.test");
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-dash");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@dash.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@dash.test");
  const x = await signUp("Xena Outsider", "xena@dash.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-dash");
  outsider = x.cookie;
});

async function newEvent(title: string, startsLocal: string | null, publish: boolean) {
  const body = startsLocal ? { ...READY, title, startsLocal } : { title };
  const created = await call(routes.createEvent, {}, { method: "POST", cookie: organiser, body });
  expect(created.status).toBe(201);
  if (publish) expect((await call(routes.publish, { id: created.body.id }, { method: "POST", cookie: organiser })).status).toBe(200);
  return created.body.id as string;
}

const add = async (id: string, email: string, source = "manual") => {
  const res = await call(routes.add, { id }, { method: "POST", cookie: organiser, body: { email, name: email.split("@")[0], source } });
  expect(res.status).toBe(201);
  return res.body as { id: string; ticketCode: string };
};

const get = (cookie = organiser, query = "") => call(routes.dashboard, {}, { cookie }, query);

describe("the dashboard", () => {
  it("counts every day of the range, with zeros, in the workspace's time zone", () => {
    expect(dashboard.fillDays([{ day: "2030-03-01", count: 4 }], "2030-03-02", 3)).toEqual([
      { day: "2030-02-28", count: 0 },
      { day: "2030-03-01", count: 4 },
      { day: "2030-03-02", count: 0 },
    ]);
  });

  it("starts empty, with the team member who joined as the only activity", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      range: 14,
      timezone: "Africa/Lagos",
      registrations: { total: 0, previous: 0, changePct: null, sinceMonday: 0 },
      upcoming: { count: 0, nextStartsAt: null },
      checkins: { total: 0, turnout: null },
      contacts: { total: 0, newThisMonth: 0 },
      nextEvent: null,
      sources: [],
      comingUp: [],
    });
    expect(body.perDay).toHaveLength(14);
    expect(body.perDay.every((d: { count: number }) => d.count === 0)).toBe(true);
    expect(body.activity).toEqual([expect.objectContaining({ kind: "joined", name: "Dayo Door", role: "door_staff" })]);
  });

  it("adds up registrations, sources, events, check-ins and activity", async () => {
    const first = await newEvent("First Summit", "2030-05-01T09:00", true);
    const second = await newEvent("Second Summit", "2031-05-01T09:00", true);
    await newEvent("Rough Idea", null, false);
    const a = await add(first, "a@dash.test");
    await add(first, "b@dash.test", "eventbrite");
    const c = await add(first, "c@dash.test");
    const d = await add(second, "d@dash.test", "eventbrite");
    await call(routes.cancel, { id: first, guestId: c.id }, { method: "POST", cookie: organiser });
    // d signed up 10 days ago: inside 14 days, outside 7 (and in the 7 days before those).
    await db.execute(sql`update registrations set created_at = now() - interval '10 days' where id = ${d.id}`);
    const scanned = await call(routes.scans, { id: first }, {
      method: "POST",
      cookie: doorStaff,
      body: { scans: [{ key: "dash-scan-1", code: a.ticketCode, scannedAt: new Date().toISOString(), gate: "Gate A" }] },
    });
    expect(scanned.body.results[0].result).toBe("checked_in");

    const { body } = await get();
    expect(body.registrations).toMatchObject({ total: 3, previous: 0, changePct: null });
    expect(body.perDay.at(-1).count).toBe(2);
    expect(body.perDay.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(3);
    expect(body.sources).toEqual([
      { source: "eventbrite", count: 2 },
      { source: "manual", count: 1 },
    ]);
    expect(body.upcoming).toMatchObject({ count: 2, nextStartsAt: "2030-05-01T08:00:00.000Z" });
    expect(body.nextEvent).toMatchObject({ title: "First Summit", registered: 2, checkedIn: 1 });
    expect(body.comingUp.map((e: { title: string }) => e.title)).toEqual(["First Summit", "Second Summit", "Rough Idea"]);
    expect(body.checkins).toEqual({ total: 1, turnout: null });
    expect(body.contacts.total).toBe(4);
    expect(body.activity[0]).toMatchObject({ kind: "checked_in", event: "First Summit", count: 1 });
    expect(body.activity.map((x: { kind: string }) => x.kind)).toEqual(
      expect.arrayContaining(["cancelled", "registered", "published"]),
    );

    const week = await get(organiser, "?range=7");
    expect(week.body.registrations).toMatchObject({ total: 2, previous: 1, changePct: 100 });
    expect(week.body.perDay).toHaveLength(7);
    expect((await get(organiser, "?range=9")).status).toBe(400);
  });

  it("shows door staff the event numbers but not contacts, and other workspaces nothing of ours", async () => {
    const door = await get(doorStaff);
    expect(door.status).toBe(200);
    expect(door.body.contacts).toBeNull();
    expect(door.body.registrations.total).toBe(3);
    const other = await get(outsider);
    expect(other.body).toMatchObject({ registrations: { total: 0 }, comingUp: [], nextEvent: null, activity: [] });
  });
});
