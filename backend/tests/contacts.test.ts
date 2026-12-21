/**
 * Contacts API end to end: overview numbers, segments, list filters and
 * sorting, profile with event history, add, edit, bulk tag, import, export,
 * and who may do what.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { parseCsv } from "../src/lib/csv.ts";
import * as contacts from "../src/services/contacts.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancelGuest: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  overview: handle(endpoints.contactsOverview, ({ ctx }) => contacts.contactsOverview(ctx)),
  list: handle(endpoints.listContacts, ({ ctx, query }) => contacts.listContacts(ctx, query)),
  get: handle(endpoints.getContact, ({ ctx, params }) => contacts.getContact(ctx, params.id)),
  create: handle(endpoints.createContact, ({ ctx, body }) => contacts.createContact(ctx, body)),
  update: handle(endpoints.updateContact, ({ ctx, params, body }) => contacts.updateContact(ctx, params.id, body)),
  tag: handle(endpoints.tagContacts, ({ ctx, body }) => contacts.tagContacts(ctx, body)),
  import: handle(endpoints.importContacts, ({ ctx, body }) => contacts.importContacts(ctx, body)),
  export: handle(endpoints.exportContacts, async ({ ctx, query }) => (await contacts.exportContacts(ctx, query)).csv),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, init: Parameters<typeof request>[1] = {}, query = "", params: Record<string, string> = {}) =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

let organiser: string;
let doorStaff: string;
let outsider: string;
let summit: { id: string; vip: string; standard: string };
let meetup: string;
const ids: Record<string, string> = {};

/** Who is registered where (built in beforeAll). */
async function guest(eventId: string, email: string, name: string, extra: object = {}) {
  const res = await json(await call(routes.addGuest, { method: "POST", cookie: organiser, body: { email, name, ...extra } }, "", { id: eventId }));
  expect(res.status).toBe(201);
  ids[email] = res.body.contactId;
  return res.body;
}

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-events");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const x = await signUp("Xena Outsider", "xena@example.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-events");
  outsider = x.cookie;

  const s = await json(
    await routes.createEvent(
      request("/events", {
        method: "POST",
        cookie: organiser,
        body: { title: "Summit", startsLocal: "2030-03-01T09:00", tickets: [{ name: "VIP", priceMinor: 0, capacity: null }, { name: "Standard", priceMinor: 0, capacity: null }] },
      }),
    ),
  );
  summit = { id: s.body.id, vip: s.body.tickets[0].id, standard: s.body.tickets[1].id };
  const m = await json(
    await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "Meetup", startsLocal: "2030-01-01T18:00" } })),
  );
  meetup = m.body.id;

  // Amara: both events, VIP at the summit (a regular and a VIP buyer).
  await guest(summit.id, "amara@example.test", "Amara Okafor", { ticketTypeId: summit.vip, source: "eventbrite", company: "Paystack" });
  await guest(meetup, "amara@example.test", "Amara Okafor");
  // Bola: summit only, standard.
  await guest(summit.id, "bola@example.test", "Bola Adeyemi", { ticketTypeId: summit.standard, source: "luma" });
  // Chidi: both events, but cancelled the meetup, so one event counts.
  await guest(summit.id, "chidi@example.test", "Chidi Eze", { ticketTypeId: summit.standard });
  const c = await guest(meetup, "chidi@example.test", "Chidi Eze");
  await call(routes.cancelGuest, { method: "POST", cookie: organiser }, "", { id: meetup, guestId: c.id });
});

describe("overview and segments", () => {
  it("counts contacts, regulars, VIP buyers and sources", async () => {
    const res = await json(await call(routes.overview, { cookie: organiser }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, newThisMonth: 3, cameBack: { count: 1, pct: 33.3 }, unsubscribed: { count: 0, pct: 0 } });
    const seg = Object.fromEntries(res.body.segments.map((s: { key: string; count: number }) => [s.key, s.count]));
    expect(seg).toEqual({ all: 3, regulars: 1, vip: 1, eventbrite: 1, speakers: 0, no_shows: 0 });
    expect(res.body.segments.find((s: { key: string }) => s.key === "regulars").initials).toEqual(["AO"]);
  });
});

describe("listing contacts", () => {
  const names = (body: { data: { name: string }[] }) => body.data.map((c) => c.name);

  it("sorts by most events, then name; cancelled registrations don't count", async () => {
    const res = await json(await call(routes.list, { cookie: organiser }));
    expect(names(res.body)).toEqual(["Amara Okafor", "Bola Adeyemi", "Chidi Eze"]);
    expect(res.body.data.map((c: { events: number }) => c.events)).toEqual([2, 1, 1]);
    expect(res.body).toMatchObject({ total: 3, page: 1, pageCount: 1 });
  });

  it("filters by search, first source, event and segment", async () => {
    const q = async (query: string) => names((await json(await call(routes.list, { cookie: organiser }, query))).body);
    expect(await q("?q=paystack")).toEqual(["Amara Okafor"]);
    expect(await q("?source=luma")).toEqual(["Bola Adeyemi"]);
    expect(await q(`?eventId=${meetup}`)).toEqual(["Amara Okafor"]); // Chidi cancelled
    expect(await q("?segment=vip")).toEqual(["Amara Okafor"]);
    expect(await q("?sort=name")).toEqual(["Amara Okafor", "Bola Adeyemi", "Chidi Eze"]);
  });

  it("pages with page numbers", async () => {
    const p2 = await json(await call(routes.list, { cookie: organiser }, "?limit=2&page=2"));
    expect(p2.body).toMatchObject({ total: 3, page: 2, pageCount: 2 });
    expect(names(p2.body)).toEqual(["Chidi Eze"]);
  });
});

describe("one contact", () => {
  it("shows the event history, latest event first, with ticket, source and status", async () => {
    const res = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["chidi@example.test"]! }));
    expect(res.status).toBe(200);
    expect(res.body.history.map((h: { event: { title: string }; status: string; ticket: string | null }) => [h.event.title, h.status, h.ticket])).toEqual([
      ["Summit", "registered", "Standard"],
      ["Meetup", "cancelled", null],
    ]);
  });

  it("adds a contact, and refuses an email that is already a contact", async () => {
    const res = await json(
      await call(routes.create, { method: "POST", cookie: organiser, body: { email: "New@Example.test", name: "New Person", tags: ["VIP", " vip ", "speaker"] } }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: "new@example.test", firstSource: "manual", events: 0, tags: ["VIP", "speaker"] });
    const again = await json(await call(routes.create, { method: "POST", cookie: organiser, body: { email: "amara@example.test", name: "X" } }));
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: "contact_exists", details: { contactId: ids["amara@example.test"] } });
  });

  it("edits details, tags and notes, but never the email", async () => {
    const id = ids["bola@example.test"]!;
    const res = await json(
      await call(routes.update, { method: "PATCH", cookie: organiser, body: { notes: "Prefers WhatsApp.", tags: ["Speaker"], phone: "+234 1" } }, "", { id }),
    );
    expect(res.body).toMatchObject({ notes: "Prefers WhatsApp.", tags: ["Speaker"], phone: "+234 1" });
    const email = await call(routes.update, { method: "PATCH", cookie: organiser, body: { email: "other@example.test" } }, "", { id });
    expect(email.status).toBe(400);
    const overview = await json(await call(routes.overview, { cookie: organiser }));
    // "Speaker" (Bola) and "speaker" (New Person) both count as speakers.
    expect(overview.body.segments.find((s: { key: string }) => s.key === "speakers").count).toBe(2);
  });

  it("tags many contacts without repeating a tag they already have", async () => {
    const res = await json(
      await call(routes.tag, { method: "POST", cookie: organiser, body: { ids: [ids["amara@example.test"], ids["bola@example.test"]], add: ["fintech", "SPEAKER"] } }),
    );
    expect(res.body).toEqual({ updated: 2 });
    const bola = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["bola@example.test"]! }));
    expect(bola.body.tags).toEqual(["Speaker", "fintech"]);
    const amara = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["amara@example.test"]! }));
    expect(amara.body.tags).toEqual(["fintech", "SPEAKER"]);
  });
});

describe("import and export", () => {
  it("previews, then adds new people and only fills in empty details of known ones", async () => {
    const csv = "Name,Email,Company,Phone\nAmara Changed,amara@example.test,Other Co,+234 9\nDayo New,dayo.new@example.test,Acme,\nBad,nope,,";
    const preview = await json(await call(routes.import, { method: "POST", cookie: organiser, body: { csv, tags: ["lagos"], dryRun: true } }));
    expect(preview.body).toMatchObject({ dryRun: true, rows: 3, added: 1, updated: 1, skippedCount: 1 });
    expect((await json(await call(routes.list, { cookie: organiser }, "?q=dayo.new"))).body.total).toBe(0);

    const real = await json(await call(routes.import, { method: "POST", cookie: organiser, body: { csv, tags: ["lagos"] } }));
    expect(real.body).toMatchObject({ added: 1, updated: 1 });
    const amara = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["amara@example.test"]! }));
    expect(amara.body).toMatchObject({ name: "Amara Okafor", company: "Paystack", phone: "+234 9" });
    expect(amara.body.tags).toContain("lagos");
  });

  it("exports the filtered list or chosen ids as CSV", async () => {
    const all = parseCsv(await (await call(routes.export, { cookie: organiser }, "?sort=name")).text());
    expect(all[0]).toEqual(["Name", "Email", "Phone", "Company", "Job title", "City", "Tags", "Events", "First found via", "Added", "Unsubscribed"]);
    expect(all.slice(1).map((r) => r[0])).toEqual(["Amara Okafor", "Bola Adeyemi", "Chidi Eze", "Dayo New", "New Person"]);
    const chosen = parseCsv(await (await call(routes.export, { cookie: organiser }, `?ids=${ids["bola@example.test"]}`)).text());
    expect(chosen.slice(1).map((r) => [r[0], r[7], r[8]])).toEqual([["Bola Adeyemi", "1", "Luma"]]);
  });
});

describe("who may do what", () => {
  it("door staff can't open contacts; other workspaces see nothing", async () => {
    expect((await call(routes.list, { cookie: doorStaff })).status).toBe(403);
    expect((await call(routes.get, { cookie: outsider }, "", { id: ids["amara@example.test"]! })).status).toBe(404);
    const tagged = await json(await call(routes.tag, { method: "POST", cookie: outsider, body: { ids: [ids["amara@example.test"]], add: ["x"] } }));
    expect(tagged.body).toEqual({ updated: 0 });
  });
});
