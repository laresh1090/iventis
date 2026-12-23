/**
 * Reading guests back from a platform (two-way listing, D-72):
 * POST /extension/events/{id}/listings/{platform}/attendees and what it does
 * to contacts, the guest list, check-in, and the listing's totals.
 */
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailOutbox, platformAttendees, registrations } from "../src/db/schema/index.ts";
import * as attendees from "../src/services/attendees.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import * as sync from "../src/services/sync.ts";
import * as guests from "../src/services/guests.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  save: handle(endpoints.saveListing, ({ ctx, params, body }) => ext.saveListing(ctx, params.id, params.platform, body)),
  eventListings: handle(endpoints.eventListings, ({ ctx, params }) => ext.eventListings(ctx, params.id)),
  extEvents: handle(endpoints.extensionEvents, ({ ctx }) => ext.extensionEvents(ctx)),
  activity: handle(endpoints.listingActivity, ({ ctx, query }) => sync.listingActivityPage(ctx, query)),
  sites: handle(endpoints.listSites, () => ext.listSites()),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancelGuest: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  attendees: handle(endpoints.saveAttendees, ({ ctx, params, body }) => attendees.saveAttendees(ctx, params.id, params.platform, body)),
  live: handle(endpoints.liveListings, ({ ctx, query }) => attendees.liveListings(ctx, query.platform)),
  people: handle(endpoints.platformAttendees, ({ ctx, params, query }) => attendees.eventPlatformAttendees(ctx, params.id, query.platform)),
};

type Init = Parameters<typeof request>[1] & { token?: string; path?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, path = "/x", ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request(path, { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

let organiser: string;
let doorStaff: string;
let token: string;
let eventId: string;
let earlyBird: string;

/** One person as the extension sends them (see @iventis/site-pack attendees.ts). */
const person = (ref: string, email: string, over: object = {}) => ({
  ref,
  name: email.split("@")[0]!.replace(".", " "),
  email,
  phone: null,
  ticket: "Early bird",
  orderedAt: "2026-12-20T10:00:00.000Z",
  amountPaid: 450000,
  currency: "NGN",
  status: "attending",
  answers: {},
  ...over,
});

const read = (people: object[], auth: Init = { token }, extra: object = {}) =>
  call(routes.attendees, { id: eventId, platform: "practice" }, { method: "POST", body: { packVersion: "2026-12-22.4", attendees: people, via: "button", ...extra }, ...auth }).then(json);

/** Each email's guest status and source for the event ("missing" = not on the list at all). */
async function guestList(emails: string[]) {
  const rows = await db
    .select({ email: contacts.email, status: registrations.status, source: registrations.source, ticket: registrations.ticketTypeId })
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .where(and(eq(registrations.eventId, eventId), inArray(contacts.email, emails)));
  return Object.fromEntries(emails.map((e) => [e, rows.find((r) => r.email === e) ?? "missing"]));
}

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  organiser = o.cookie;
  const workspaceId = await createWorkspace(organiser, "List House", "list-house");
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  await savePack((await readPackFiles()).find((f) => f.file === "practice.json")!.pack!);

  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        title: "Guests Night",
        category: "meetup",
        format: "in_person",
        summary: "s",
        description: "d",
        startsLocal: "2030-06-01T20:00",
        timezone: "Africa/Lagos",
        venueName: "The Hall",
        city: "Lagos",
        currency: "NGN",
        registrationForm: { phone: false, company: false },
        tickets: [
          { name: "Early bird", priceMinor: 450_000, capacity: 2 },
          { name: "Regular", priceMinor: 600_000, capacity: null },
        ],
      },
    }),
  );
  eventId = created.body.id;
  earlyBird = created.body.tickets[0].id;
  await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser });
  token = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome" } }))).body.token;
});

describe("before the listing is live", () => {
  it("refuses, and door staff can't bring guests in", async () => {
    expect((await read([person("A1", "amara@example.com")])).body.error.code).toBe("listing_not_live");
    expect((await read([], { cookie: doorStaff })).status).toBe(403);
  });

  it("says which platforms can read guests", async () => {
    const sites = await json(await call(routes.sites, {}, { token }));
    expect(sites.body).toEqual([expect.objectContaining({ id: "practice", readsGuests: true })]);
  });
});

describe("bringing guests in", () => {
  beforeAll(async () => {
    const save = (body: object) => call(routes.save, { id: eventId, platform: "practice" }, { method: "PUT", token, body }).then(json);
    await save({ event: "started", packVersion: "2026-12-22.4" });
    await save({ event: "published", packVersion: "2026-12-22.4", url: "http://127.0.0.1:4600/e/100001", externalId: "100001" });
    // Someone the organiser added by hand before the platform's list was read.
    await call(routes.addGuest, { id: eventId }, { method: "POST", cookie: organiser, body: { email: "femi@example.com", name: "Femi Johnson", source: "manual" } });
  });

  it("adds attending people as guests and contacts, keeps the platform's details, sends no ticket", async () => {
    const res = await read([
      person("A1", "amara@example.com", { name: "Amara Okafor", answers: { Company: "Paystack", "How did you hear about us?": "Twitter" }, phone: "+234 803 000 0001" }),
      person("A2", "TUNDE@example.com", { ticket: "  early   BIRD " }),
      person("A3", "kemi@example.com", { ticket: "VIP", amountPaid: 0 }), // no such ticket here: no ticket type
      person("A4", "chidi@example.com", { status: "cancelled" }), // cancelled before we ever saw them
      person("A5", "femi@example.com"), // already on the list (added by hand)
      person("A5", "femi@example.com"), // the same booking twice in one request counts once
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 5, newGuests: 3, alreadyGuests: 1, cancelled: 0, keptOnList: 0, newContacts: 4 });
    expect(res.body.guests).toMatchObject({ attending: 4, cancelled: 1, refunded: 0, paidMinor: 3 * 450000, currency: "NGN" });

    const list = await guestList(["amara@example.com", "tunde@example.com", "kemi@example.com", "chidi@example.com", "femi@example.com"]);
    expect(list["amara@example.com"]).toMatchObject({ status: "registered", source: "practice", ticket: earlyBird });
    expect(list["tunde@example.com"]).toMatchObject({ status: "registered", ticket: earlyBird }); // names matched loosely, emails lower-cased
    expect(list["kemi@example.com"]).toMatchObject({ status: "registered", ticket: null });
    expect(list["chidi@example.com"]).toBe("missing");
    expect(list["femi@example.com"]).toMatchObject({ status: "registered", source: "manual" }); // not added twice, source kept

    const [amara] = await db.select().from(contacts).where(eq(contacts.email, "amara@example.com"));
    expect(amara).toMatchObject({ name: "Amara Okafor", phone: "+234 803 000 0001", firstSource: "practice" });
    expect(await db.select().from(emailOutbox)).toEqual([]); // the platform sent their tickets, not us

    // Over the Early bird's capacity of 2 (Amara, Tunde, Femi's ticket aside): the platform sold them, so they're kept.
    const people = await json(await call(routes.people, { id: eventId }, { cookie: organiser }));
    expect(people.body).toHaveLength(5);
    expect(people.body.find((p: { email: string }) => p.email === "amara@example.com")).toMatchObject({
      platform: "practice",
      ticket: "Early bird",
      status: "attending",
      amountPaidMinor: 450000,
      answers: { Company: "Paystack", "How did you hear about us?": "Twitter" },
      guestId: expect.stringMatching(/^reg_/),
    });
  });

  it("reading the same list again changes nothing and logs nothing", async () => {
    const before = (await json(await call(routes.activity, {}, { cookie: organiser }))).body.length;
    const res = await read([
      person("A1", "amara@example.com", { name: "Amara Okafor" }),
      person("A2", "tunde@example.com"),
      person("A3", "kemi@example.com", { ticket: "VIP", amountPaid: 0 }),
      person("A4", "chidi@example.com", { status: "cancelled" }),
      person("A5", "femi@example.com"),
    ]);
    expect(res.body).toMatchObject({ newGuests: 0, alreadyGuests: 0, cancelled: 0, newContacts: 0 });
    expect((await json(await call(routes.activity, {}, { cookie: organiser }))).body.length).toBe(before);
  });

  it("follows cancellations and refunds, but never undoes a check-in, another source or the organiser's own choice", async () => {
    // Tunde has arrived; the organiser took Kemi off the list in Iventis.
    await db.update(registrations).set({ checkedInAt: new Date() }).where(eq(registrations.contactId, (await db.select().from(contacts).where(eq(contacts.email, "tunde@example.com")))[0]!.id));
    const kemi = (await json(await call(routes.people, { id: eventId }, { cookie: organiser }))).body.find((p: { email: string }) => p.email === "kemi@example.com");
    await call(routes.cancelGuest, { id: eventId, guestId: kemi.guestId }, { method: "POST", cookie: organiser });

    const res = await read([
      person("A1", "amara@example.com", { status: "refunded" }), // -> off the list
      person("A2", "tunde@example.com", { status: "cancelled" }), // checked in -> kept
      person("A3", "kemi@example.com", { ticket: "VIP" }), // still attending there; the organiser's cancel stands
      person("A4", "chidi@example.com"), // was cancelled, now attending -> on the list
      person("A5", "femi@example.com", { status: "cancelled" }), // added by hand -> kept
    ]);
    expect(res.body).toMatchObject({ newGuests: 1, cancelled: 1, keptOnList: 2 });
    expect(res.body.guests).toMatchObject({ attending: 2, cancelled: 2, refunded: 1 });
    const list = await guestList(["amara@example.com", "tunde@example.com", "kemi@example.com", "chidi@example.com", "femi@example.com"]);
    expect(Object.fromEntries(Object.entries(list).map(([e, r]) => [e, typeof r === "string" ? r : r.status]))).toEqual({
      "amara@example.com": "cancelled",
      "tunde@example.com": "registered",
      "kemi@example.com": "cancelled",
      "chidi@example.com": "registered",
      "femi@example.com": "registered",
    });
  });

  it("keeps a guest who still holds another booking", async () => {
    // Chidi books a second ticket, then cancels the first: still coming.
    const res = await read([person("A6", "chidi@example.com", { ticket: "Regular" }), person("A4", "chidi@example.com", { status: "cancelled" })]);
    expect(res.body).toMatchObject({ cancelled: 0 });
    expect((await guestList(["chidi@example.com"]))["chidi@example.com"]).toMatchObject({ status: "registered" });
    const rows = await db.select().from(platformAttendees).where(eq(platformAttendees.email, "chidi@example.com"));
    expect(rows.map((r) => [r.ref, r.status]).sort()).toEqual([["A4", "cancelled"], ["A6", "attending"]]);
  });

  it("shows the totals on listings, the extension's events and its live-listing lookup, and logs changes", async () => {
    const listings = await json(await call(routes.eventListings, { id: eventId }, { cookie: organiser }));
    expect(listings.body[0].guests).toMatchObject({ attending: 2, cancelled: 3, refunded: 1, readAt: expect.any(String) });
    const extEvents = await json(await call(routes.extEvents, {}, { token }));
    expect(extEvents.body[0].listings[0]).toMatchObject({ platform: "practice", externalId: "100001", guests: { attending: 2 } });
    const live = await json(await call(routes.live, {}, { token, path: "/x?platform=practice" }));
    expect(live.body).toEqual([expect.objectContaining({ eventId, externalId: "100001", eventTitle: "Guests Night" })]);

    const activity = (await json(await call(routes.activity, {}, { cookie: organiser }))).body.map((a: { message: string }) => a.message);
    expect(activity.slice(0, 2)).toEqual([
      "Brought in from Practice platform: 1 new guest, 1 cancelled, 2 cancelled there but kept (checked in or registered another way)",
      "Brought in from Practice platform: 3 new guests",
    ]);
  });

  it("refuses bad records", async () => {
    expect((await read([person("A9", "not-an-email")])).status).toBe(400);
    expect((await read([person("A9", "x@example.com", { status: "maybe" })])).status).toBe(400);
    expect((await read([{ ...person("A9", "x@example.com"), password: "x" }])).status).toBe(400);
    expect((await read([person("A3", "kemi@example.com")], { token }, { attendingRefs: [] })).status).toBe(400); // an empty list never cancels everyone
  });

  it("a complete export of attending people (Eventbrite): whoever is missing from it has cancelled", async () => {
    // Attending before: Kemi (A3) and Chidi's second booking (A6). The export now lists only Kemi.
    const res = await read([person("A3", "kemi@example.com", { ticket: "VIP" })], { token }, { attendingRefs: ["A3"] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 1, cancelled: 1 });
    expect(res.body.guests).toMatchObject({ attending: 1, cancelled: 4 });
    expect((await guestList(["chidi@example.com"]))["chidi@example.com"]).toMatchObject({ status: "cancelled" });
    const [a6] = await db.select().from(platformAttendees).where(eq(platformAttendees.ref, "A6"));
    expect(a6).toMatchObject({ status: "cancelled", ticketName: "Regular" }); // the platform's details are kept
  });
});
