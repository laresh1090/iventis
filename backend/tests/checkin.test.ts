/**
 * Check-in API end to end: QR and name scans, the "first scan wins" rule for
 * offline phones, resending the same scan, wrong and cancelled tickets,
 * walk-ins, undo, the offline roster, live numbers, who may do what, and the
 * contact numbers that check-in feeds (turnout, No-shows).
 */
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { ticketCodeFrom } from "../src/schemas/checkin.ts";
import * as checkin from "../src/services/checkin.ts";
import * as contacts from "../src/services/contacts.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancel: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  roster: handle(endpoints.checkinRoster, ({ ctx, params, query }) => checkin.checkinRoster(ctx, params.id, query.since)),
  scans: handle(endpoints.recordScans, ({ ctx, params, body }) => checkin.recordScans(ctx, params.id, body.scans)),
  walkIn: handle(endpoints.walkIn, ({ ctx, params, body }) => checkin.walkIn(ctx, params.id, body)),
  undo: handle(endpoints.undoCheckin, ({ ctx, params, body }) => checkin.undoCheckin(ctx, params.id, body)),
  stats: handle(endpoints.checkinStats, ({ ctx, params }) => checkin.checkinStats(ctx, params.id)),
  overview: handle(endpoints.contactsOverview, ({ ctx }) => contacts.contactsOverview(ctx)),
  listContacts: handle(endpoints.listContacts, ({ ctx, query }) => contacts.listContacts(ctx, query)),
  getContact: handle(endpoints.getContact, ({ ctx, params }) => contacts.getContact(ctx, params.id)),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}, query = "") =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) }).then(async (res) => ({
    status: res.status,
    body: await res.json(),
  }));

let organiser: string;
let doorStaff: string;
let outsider: string;
let keyNo = 0;
const key = () => `test-scan-${++keyNo}-${Date.now()}`;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@checkin.test");
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-checkin");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@checkin.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@checkin.test");
  const x = await signUp("Xena Outsider", "xena@checkin.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-checkin");
  outsider = x.cookie;
});

type Guest = { id: string; contactId: string; ticketCode: string };

async function newEvent(cookie = organiser, extra: object = {}) {
  const res = await routes.createEvent(
    request("/events", {
      method: "POST",
      cookie,
      body: { title: "Door test", tickets: [{ name: "General", priceMinor: 0, capacity: 100 }, { name: "VIP", priceMinor: 0, capacity: 2 }], ...extra },
    }),
  );
  const body = await res.json();
  expect(res.status).toBe(201);
  return { id: body.id as string, tickets: (body.tickets as { id: string }[]).map((t) => t.id) };
}

async function addGuest(eventId: string, email: string, name: string, ticketTypeId?: string, cookie = organiser): Promise<Guest> {
  const res = await call(routes.add, { id: eventId }, { method: "POST", cookie, body: { email, name, ticketTypeId } });
  expect(res.status).toBe(201);
  return res.body;
}

const scan = (eventId: string, scans: object[], cookie = doorStaff) =>
  call(routes.scans, { id: eventId }, { method: "POST", cookie, body: { scans } });
const now = () => new Date().toISOString();

describe("reading a QR code", () => {
  it("finds the code in the ticket's web address or on its own", () => {
    const code = "AbCdEfGhIjKlMnOpQrStUv_-";
    expect(ticketCodeFrom(code)).toBe(code);
    expect(ticketCodeFrom(`https://iventis.app/t/${code}`)).toBe(code);
    expect(ticketCodeFrom(`  http://localhost:3000/t/${code}/?utm=x `)).toBe(code);
    expect(ticketCodeFrom("https://example.com/hello world")).toBeNull();
    expect(ticketCodeFrom("short")).toBeNull();
  });
});

describe("scanning", () => {
  it("checks a guest in once; a second scan says who checked them in, where and when", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "ada@checkin.test", "Ada Obi");
    const first = await scan(e.id, [{ key: key(), code: `http://localhost:3000/t/${g.ticketCode}`, scannedAt: now(), gate: "Gate A" }]);
    expect(first.status).toBe(200);
    expect(first.body.results[0]).toMatchObject({ result: "checked_in", guest: { id: g.id, name: "Ada Obi", gate: "Gate A" } });
    expect(first.body.results[0].guest.checkedInAt).not.toBeNull();

    const again = await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now(), gate: "Gate B" }], organiser);
    expect(again.body.results[0]).toMatchObject({
      result: "already_in",
      firstCheckin: { gate: "Gate A", by: "Dayo Door" },
    });
  });

  it("answers a resent scan the same way and saves it once", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "resend@checkin.test", "Re Send");
    const s = { key: key(), code: g.ticketCode, scannedAt: now(), gate: "Gate A" };
    const a = await scan(e.id, [s]);
    const b = await scan(e.id, [s]);
    expect(a.body.results[0].result).toBe("checked_in");
    expect(b.body.results[0].result).toBe("checked_in");
    const stats = await call(routes.stats, { id: e.id }, { cookie: doorStaff });
    expect(stats.body.staff).toEqual([expect.objectContaining({ name: "Dayo Door", scans: 1, gate: "Gate A" })]);
  });

  it("keeps the earliest scan when an offline phone sends an older one later", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "early@checkin.test", "Early Bird");
    const later = new Date(Date.now() - 60_000).toISOString();
    const earlier = new Date(Date.now() - 10 * 60_000).toISOString();
    expect((await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: later, gate: "Gate B" }])).body.results[0].result).toBe("checked_in");
    const offline = await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: earlier, gate: "Gate A" }], organiser);
    expect(offline.body.results[0].result).toBe("checked_in");
    expect(offline.body.results[0].guest).toMatchObject({ checkedInAt: earlier, gate: "Gate A" });
  });

  it("never records a scan in the future (a phone's clock can be fast)", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "future@checkin.test", "Fu Ture");
    const res = await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: new Date(Date.now() + 3_600_000).toISOString() }]);
    expect(new Date(res.body.results[0].guest.checkedInAt).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("refuses cancelled tickets, tickets for another event, other workspaces' tickets and nonsense", async () => {
    const e = await newEvent();
    const other = await newEvent(organiser, { title: "The other one" });
    const cancelled = await addGuest(e.id, "gone@checkin.test", "Gone Away");
    expect((await call(routes.cancel, { id: e.id, guestId: cancelled.id }, { method: "POST", cookie: organiser })).status).toBe(200);
    const elsewhere = await addGuest(other.id, "else@checkin.test", "Else Where");
    const theirs = await newEvent(outsider);
    const foreign = await addGuest(theirs.id, "foreign@checkin.test", "For Eign", undefined, outsider);

    const res = await scan(e.id, [
      { key: key(), code: cancelled.ticketCode, scannedAt: now() },
      { key: key(), code: elsewhere.ticketCode, scannedAt: now() },
      { key: key(), code: foreign.ticketCode, scannedAt: now() },
      { key: key(), code: "https://example.com/menu", scannedAt: now() },
      { key: key(), guestId: elsewhere.id, scannedAt: now() },
    ]);
    expect(res.body.results.map((r: { result: string }) => r.result)).toEqual([
      "cancelled",
      "other_event",
      "not_found",
      "not_found",
      "not_found",
    ]);
    expect(res.body.results[1]).toMatchObject({ guest: null, otherEvent: { title: "The other one" } });
  });

  it("checks in a guest found by name, and accepts a whole offline queue at once", async () => {
    const e = await newEvent();
    const a = await addGuest(e.id, "q1@checkin.test", "Queue One");
    const b = await addGuest(e.id, "q2@checkin.test", "Queue Two");
    const res = await scan(e.id, [
      { key: key(), guestId: a.id, scannedAt: now() },
      { key: key(), code: b.ticketCode, scannedAt: now() },
      { key: key(), code: b.ticketCode, scannedAt: now() },
    ]);
    expect(res.body.results.map((r: { result: string }) => r.result)).toEqual(["checked_in", "checked_in", "already_in"]);
  });

  it("checks the input: one of code or guestId, at most 200 scans", async () => {
    const e = await newEvent();
    expect((await scan(e.id, [{ key: key(), scannedAt: now() }])).status).toBe(400);
    const many = Array.from({ length: 201 }, () => ({ key: key(), code: "x".repeat(24), scannedAt: now() }));
    expect((await scan(e.id, many)).status).toBe(400);
  });
});

describe("walk-ins and undo", () => {
  it("door staff register a walk-in, who is checked in at once; someone already on the list is pointed to", async () => {
    const e = await newEvent();
    const res = await call(routes.walkIn, { id: e.id }, {
      method: "POST",
      cookie: doorStaff,
      body: { key: key(), name: "Walk In", email: "walk@checkin.test", ticketTypeId: e.tickets[0], gate: "Gate A" },
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ result: "checked_in", guest: { name: "Walk In", ticket: "General", gate: "Gate A" } });

    const again = await call(routes.walkIn, { id: e.id }, {
      method: "POST",
      cookie: doorStaff,
      body: { key: key(), name: "Walk In", email: "walk@checkin.test", ticketTypeId: e.tickets[0] },
    });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: "already_registered", details: { guestId: res.body.guest.id } });
  });

  it("a walk-in can't take a sold-out ticket", async () => {
    const e = await newEvent();
    await addGuest(e.id, "v1@checkin.test", "V One", e.tickets[1]);
    await addGuest(e.id, "v2@checkin.test", "V Two", e.tickets[1]);
    const res = await call(routes.walkIn, { id: e.id }, {
      method: "POST",
      cookie: doorStaff,
      body: { key: key(), name: "V Three", email: "v3@checkin.test", ticketTypeId: e.tickets[1] },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("sold_out");
  });

  it("undo makes the guest 'not arrived' again, and they can be scanned again", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "oops@checkin.test", "Oops Wrong");
    await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now() }]);
    const undone = await call(routes.undo, { id: e.id }, { method: "POST", cookie: doorStaff, body: { key: key(), guestId: g.id } });
    expect(undone.status).toBe(200);
    expect(undone.body).toMatchObject({ result: "undone", guest: { checkedInAt: null } });
    expect((await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now() }])).body.results[0].result).toBe("checked_in");
  });
});

describe("the offline roster", () => {
  it("has a fingerprint of each ticket code, never the code, and later only what changed", async () => {
    const e = await newEvent();
    const a = await addGuest(e.id, "r1@checkin.test", "Ro One");
    const b = await addGuest(e.id, "r2@checkin.test", "Ro Two");
    // A change made up to 5 seconds before a roster is sent again next time (the overlap), so wait past it.
    await new Promise((r) => setTimeout(r, 5_200));
    const full = await call(routes.roster, { id: e.id }, { cookie: doorStaff });
    expect(full.status).toBe(200);
    expect(full.body.full).toBe(true);
    expect(full.body.guests).toHaveLength(2);
    const ro = full.body.guests.find((x: { id: string }) => x.id === a.id);
    expect(ro.codeHash).toBe(createHash("sha256").update(a.ticketCode).digest("base64url"));
    expect(JSON.stringify(full.body)).not.toContain(a.ticketCode);

    await scan(e.id, [{ key: key(), code: b.ticketCode, scannedAt: now() }]);
    const changes = await call(routes.roster, { id: e.id }, { cookie: doorStaff }, `?since=${encodeURIComponent(full.body.asOf)}`);
    expect(changes.body.full).toBe(false);
    expect(changes.body.guests.map((x: { id: string }) => x.id)).toEqual([b.id]);
  }, 15_000);
});

describe("live numbers", () => {
  it("counts arrivals per ticket and per 15 minutes, newest arrivals first", async () => {
    const e = await newEvent();
    const a = await addGuest(e.id, "s1@checkin.test", "Stat One", e.tickets[0]);
    const b = await addGuest(e.id, "s2@checkin.test", "Stat Two", e.tickets[1]);
    await addGuest(e.id, "s3@checkin.test", "Stat Three", e.tickets[0]);
    await scan(e.id, [
      { key: key(), code: a.ticketCode, scannedAt: new Date(Date.now() - 40 * 60_000).toISOString(), gate: "Gate A" },
      { key: key(), code: b.ticketCode, scannedAt: now(), gate: "Gate B" },
    ]);
    const { status, body } = await call(routes.stats, { id: e.id }, { cookie: doorStaff });
    expect(status).toBe(200);
    expect(body).toMatchObject({ registered: 3, checkedIn: 2 });
    expect(body.byTicket).toEqual([
      expect.objectContaining({ name: "General", registered: 2, checkedIn: 1 }),
      expect.objectContaining({ name: "VIP", registered: 1, checkedIn: 1 }),
    ]);
    expect(body.recent.map((r: { name: string }) => r.name)).toEqual(["Stat Two", "Stat One"]);
    expect(body.arrivals.length).toBeGreaterThanOrEqual(3);
    expect(body.arrivals.reduce((n: number, x: { count: number }) => n + x.count, 0)).toBe(2);
  });
});

describe("who may do what", () => {
  it("other workspaces can't see or scan an event", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "private@checkin.test", "Pri Vate");
    expect((await call(routes.roster, { id: e.id }, { cookie: outsider })).status).toBe(404);
    expect((await call(routes.stats, { id: e.id }, { cookie: outsider })).status).toBe(404);
    expect((await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now() }], outsider)).status).toBe(404);
  });
});

describe("what check-in tells the Contacts page", () => {
  it("turnout and No-shows count only finished events that used check-in", async () => {
    const past = await newEvent(organiser, { title: "Last month", startsLocal: "2026-01-10T18:00", endsLocal: "2026-01-10T21:00" });
    const came = await addGuest(past.id, "came@checkin.test", "Came Along");
    const missed = await addGuest(past.id, "missed@checkin.test", "Missed It");
    // An earlier finished event nobody scanned at says nothing about anyone.
    const untracked = await newEvent(organiser, { title: "No scanner", startsLocal: "2026-01-03T18:00", endsLocal: "2026-01-03T21:00" });
    await addGuest(untracked.id, "came@checkin.test", "Came Along");
    await scan(past.id, [{ key: key(), code: came.ticketCode, scannedAt: "2026-01-10T18:30:00Z" }]);

    const overview = await call(routes.overview, {}, { cookie: organiser });
    expect(overview.body.turnout).toEqual({ pct: 50, events: 1 });
    expect(overview.body.segments.find((s: { key: string }) => s.key === "no_shows").count).toBe(1);

    const list = await call(routes.listContacts, {}, { cookie: organiser }, "?segment=no_shows");
    expect(list.body.data.map((c: { name: string }) => c.name)).toEqual(["Missed It"]);

    const profile = await call(routes.getContact, { id: came.contactId }, { cookie: organiser });
    expect(profile.body.turnout).toEqual({ attended: 1, of: 1 });
    const visits = profile.body.history.map((h: { event: { title: string }; tracked: boolean; checkedInAt: string | null }) => [
      h.event.title,
      h.tracked,
      h.checkedInAt !== null,
    ]);
    expect(visits).toEqual([
      ["Last month", true, true],
      ["No scanner", false, false],
    ]);
    expect((await call(routes.getContact, { id: missed.contactId }, { cookie: organiser })).body.turnout).toEqual({ attended: 0, of: 1 });
  });
});
