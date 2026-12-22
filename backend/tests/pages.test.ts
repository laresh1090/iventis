/**
 * Event pages end to end: what the public sees, registering on the page (and
 * every rule that can refuse it), visits, and the organiser's page settings.
 */
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailOutbox, registrations } from "../src/db/schema/index.ts";
import * as events from "../src/services/events.ts";
import * as pages from "../src/services/pages.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  updateEvent: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  archive: handle(endpoints.archiveEvent, ({ ctx, params }) => events.archiveEvent(ctx, params.id)),
  page: handle(endpoints.getPublicPage, ({ params }) => pages.publicPage(params.workspace, params.event)),
  register: handle(endpoints.registerOnPage, ({ params, body }) => pages.registerOnPage(params.workspace, params.event, body)),
  view: handle(endpoints.recordPageView, ({ params }) => pages.recordView(params.workspace, params.event)),
  list: handle(endpoints.listPages, async ({ ctx }) => ({ data: await pages.listPages(ctx) })),
  getSettings: handle(endpoints.getPageSettings, ({ ctx }) => pages.getPageSettings(ctx)),
  updateSettings: handle(endpoints.updatePageSettings, ({ ctx, body }) => pages.updatePageSettings(ctx, body)),
};

const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}) =>
  route(request("/x", init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

let organiser: string;
let doorStaff: string;
let ipCounter = 0;
/** Each registration comes from its own IP unless a test says otherwise, so the per-IP limit stays out of the way. */
const freshIp = () => `10.0.0.${++ipCounter}`;

const EVENT = {
  title: "Open Day",
  category: "meetup",
  format: "hybrid",
  summary: "Come and see.",
  description: "Doors at nine.",
  startsLocal: "2030-06-01T09:00",
  endsLocal: "2030-06-01T17:00",
  timezone: "Africa/Lagos",
  venueName: "The Hall",
  city: "Lagos",
  onlineUrl: "https://meet.example.test/secret-room",
  registrationForm: { phone: true, company: false },
  tickets: [
    { name: "Free", priceMinor: 0, capacity: 2 },
    { name: "Paid", priceMinor: 500_000, capacity: 10 },
    { name: "Crew", priceMinor: 0, capacity: 5, hidden: true },
    { name: "Later", priceMinor: 0, capacity: null, salesStartLocal: "2030-05-01T09:00" },
    { name: "Gone", priceMinor: 0, capacity: null, salesEndLocal: "2020-01-01T00:00" },
  ],
} as const;

let eventId: string;
let ticket: Record<string, string>;
const where = { workspace: "open-house", event: "open-day" };

const registerAs = (body: object, ip = freshIp()) =>
  call(routes.register, where, { method: "POST", body, headers: { "x-real-ip": ip } }).then(json);
const person = (n: string, extra: object = {}) => ({
  ticketTypeId: ticket.Free,
  name: `Guest ${n}`,
  email: `guest-${n}@example.test`,
  phone: "+234 800 000 0000",
  ...extra,
});

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  const ws = await createWorkspace(o.cookie, "Open House", "open-house");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const created = await json(await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: EVENT })));
  expect(created.status).toBe(201);
  eventId = created.body.id;
  ticket = Object.fromEntries((created.body.tickets as { id: string; name: string }[]).map((t) => [t.name, t.id]));
});

describe("the public page", () => {
  it("doesn't exist while the event is a draft", async () => {
    const { status, body } = await json(await call(routes.page, where));
    expect(status).toBe(404);
    expect(body.error.code).toBe("page_not_found");
  });

  it("shows a published event without anything private", async () => {
    expect((await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
    const { status, body } = await json(await call(routes.page, where));
    expect(status).toBe(200);
    expect(body.event.title).toBe("Open Day");
    expect(body.workspace).toMatchObject({ name: "Open House", slug: "open-house" });
    expect(JSON.stringify(body)).not.toContain("secret-room"); // the online link is for registered guests only
    expect(body.tickets.map((t: { name: string }) => t.name)).toEqual(["Free", "Paid", "Later", "Gone"]); // no hidden "Crew"
    expect(body.tickets.find((t: { name: string }) => t.name === "Later").saleState).toBe("scheduled");
    expect(body.tickets.find((t: { name: string }) => t.name === "Gone").saleState).toBe("ended");
    expect(body.tickets[0].left).toBe(2);
    expect(body.going).toBe(0);
    expect(body.registration).toEqual({ open: true, closedReason: null });
  });

  it("is found only under its own workspace's address", async () => {
    expect((await call(routes.page, { workspace: "someone-else", event: "open-day" })).status).toBe(404);
  });
});

describe("registering on the page", () => {
  it("registers a guest, shows the ticket and emails it", async () => {
    const { status, body } = await registerAs(person("1"));
    expect(status).toBe(200);
    expect(body.status).toBe("registered");
    expect(body.ticketPath).toMatch(/^\/t\/[A-Za-z0-9_-]{24}$/);

    const [reg] = await db
      .select({ source: registrations.source, addedBy: registrations.addedBy, code: registrations.ticketCode })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .where(eq(contacts.email, "guest-1@example.test"));
    expect(reg).toMatchObject({ source: "page", addedBy: null });
    expect(body.ticketPath).toBe(`/t/${reg!.code}`);

    const mail = await db.select().from(emailOutbox).where(eq(emailOutbox.to, "guest-1@example.test"));
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ kind: "ticket", subject: "Your ticket: Open Day" });
    expect(mail[0]!.actionUrl).toContain(body.ticketPath);
    expect(mail[0]!.text).toContain("Join online: https://meet.example.test/secret-room"); // hybrid: guests get the link
  });

  it("never shows an existing guest's ticket: it emails it again instead", async () => {
    const { status, body } = await registerAs(person("1", { email: "GUEST-1@example.test", name: "Somebody Else" }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "already_registered", ticketPath: null });
    const mail = await db.select().from(emailOutbox).where(eq(emailOutbox.to, "guest-1@example.test"));
    expect(mail).toHaveLength(2);
    // The guest's details are never overwritten by the form.
    const [c] = await db.select({ name: contacts.name }).from(contacts).where(eq(contacts.email, "guest-1@example.test"));
    expect(c!.name).toBe("Guest 1");
  });

  it("asks for the questions the organiser turned on", async () => {
    const { status, body } = await registerAs(person("2", { phone: "  " }));
    expect(status).toBe(400);
    expect(body.error.details.issues).toEqual([{ path: "phone", message: "Enter your phone number." }]);
  });

  it("refuses paid, hidden, not-yet-on-sale and ended tickets", async () => {
    const paid = await registerAs(person("3", { ticketTypeId: ticket.Paid }));
    expect(paid.status).toBe(422);
    expect(paid.body.error.code).toBe("payment_not_available");

    const hidden = await registerAs(person("3", { ticketTypeId: ticket.Crew }));
    expect(hidden.body.error.code).toBe("ticket_not_found");

    const later = await registerAs(person("3", { ticketTypeId: ticket.Later }));
    expect(later.body.error.code).toBe("ticket_not_on_sale");
    expect(later.body.error.message).toContain("goes on sale");

    const gone = await registerAs(person("3", { ticketTypeId: ticket.Gone }));
    expect(gone.body.error.message).toBe('Sales for "Gone" have ended.');
  });

  it("stops at the ticket's quantity", async () => {
    expect((await registerAs(person("4"))).body.status).toBe("registered"); // 2 of 2
    const full = await registerAs(person("5"));
    expect(full.status).toBe(422);
    expect(full.body.error.code).toBe("sold_out");
    const page = await json(await call(routes.page, where));
    expect(page.body.tickets[0]).toMatchObject({ saleState: "sold_out", left: 0 });
    expect(page.body.going).toBe(2);
  });

  it("quietly ignores bots that fill the hidden field", async () => {
    const { body } = await registerAs(person("6", { ticketTypeId: ticket.Later, website: "http://spam.example" }));
    expect(body.status).toBe("already_registered");
    const found = await db.select().from(contacts).where(eq(contacts.email, "guest-6@example.test"));
    expect(found).toHaveLength(0);
  });

  it("closes when the event is over", async () => {
    await expect(
      pages.registerOnPage("open-house", "open-day", { ...person("7"), company: null, jobTitle: null }, new Date("2031-01-01T00:00:00Z")),
    ).rejects.toMatchObject({ code: "registration_closed" });
    const page = await pages.publicPage("open-house", "open-day", new Date("2031-01-01T00:00:00Z"));
    expect(page.registration).toEqual({ open: false, closedReason: "event_over" });
  });

  it("limits how many registrations one IP can send", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await registerAs({ ...person(`rl${i}`), ticketTypeId: "nope" }, "10.9.9.9")).status);
    expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("visits and the Pages screen", () => {
  it("counts visits and page sign-ups", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await call(routes.view, where, { method: "POST", headers: { "x-real-ip": freshIp() } })).status).toBe(204);
    }
    const { status, body } = await json(await routes.list(request("/pages", { cookie: organiser }), { params: Promise.resolve({}) }));
    expect(status).toBe(200);
    expect(body.data).toEqual([
      expect.objectContaining({ eventId, path: "/e/open-house/open-day", visits: 3, pageSignups: 2, phase: "live" }),
    ]);
  });

  it("doesn't count visits to drafts", async () => {
    await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "Secret plan" } }));
    expect((await call(routes.view, { workspace: "open-house", event: "secret-plan" }, { method: "POST" })).status).toBe(404);
  });

  it("lets organisers change the page style, and the page follows", async () => {
    const empty = { params: Promise.resolve({}) };
    const before = await json(await routes.getSettings(request("/x", { cookie: doorStaff }), empty));
    expect(before.body).toEqual({ theme: "photo", accent: "#0E8F62", showCountdown: true, showGoing: true, showTicketsLeft: true });

    const refused = await routes.updateSettings(request("/x", { method: "PATCH", cookie: doorStaff, body: { theme: "dark" } }), empty);
    expect(refused.status).toBe(403);

    const bad = await routes.updateSettings(request("/x", { method: "PATCH", cookie: organiser, body: { accent: "#123456" } }), empty);
    expect(bad.status).toBe(400);

    const saved = await json(
      await routes.updateSettings(
        request("/x", { method: "PATCH", cookie: organiser, body: { theme: "dark", showGoing: false, showTicketsLeft: false } }),
        empty,
      ),
    );
    expect(saved.body).toMatchObject({ theme: "dark", accent: "#0E8F62", showGoing: false, showTicketsLeft: false });

    const page = await json(await call(routes.page, where));
    expect(page.body.style.theme).toBe("dark");
    expect(page.body.going).toBeNull();
    expect(page.body.tickets.every((t: { left: number | null }) => t.left === null)).toBe(true);
  });

  it("keeps archived pages up, closed", async () => {
    expect((await call(routes.archive, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
    const page = await json(await call(routes.page, where));
    expect(page.body.registration).toEqual({ open: false, closedReason: "archived" });
    const late = await registerAs(person("8"));
    expect(late.body.error.code).toBe("registration_closed");
    const rows = await db
      .select()
      .from(registrations)
      .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")));
    expect(rows).toHaveLength(2);
  });
});

describe("the organiser's page", () => {
  it("lists only published events, upcoming first, and past ones apart", async () => {
    const next = await json(
      await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { ...EVENT, title: "Next Thing", onlineUrl: null } })),
    );
    expect((await call(routes.publish, { id: next.body.id }, { method: "POST", cookie: organiser })).status).toBe(200);
    const page = await pages.organiserPage("open-house");
    expect(page.workspace.name).toBe("Open House");
    expect(page.upcoming.map((e) => e.title)).toEqual(["Next Thing"]); // not the draft, not the archived one
    expect(page.past).toEqual([]);
    const later = await pages.organiserPage("open-house", new Date("2031-01-01T00:00:00Z"));
    expect(later.upcoming).toEqual([]);
    expect(later.past.map((e) => e.slug)).toEqual(["next-thing"]);
    await expect(pages.organiserPage("nobody-here")).rejects.toMatchObject({ status: 404 });
  });
});
