/**
 * Guests API end to end: add, cancel, restore, move, list, CSV import and export, ticket
 * limits (including simultaneous requests) and who may do what.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { parseCsv, toCsv } from "../src/lib/csv.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  getEvent: handle(endpoints.getEvent, ({ ctx, params }) => events.getEvent(ctx, params.id)),
  updateEvent: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  archiveEvent: handle(endpoints.archiveEvent, ({ ctx, params }) => events.archiveEvent(ctx, params.id)),
  list: handle(endpoints.listGuests, ({ ctx, params, query }) => guests.listGuests(ctx, params.id, query)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancel: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  restore: handle(endpoints.restoreGuest, ({ ctx, params }) => guests.restoreGuest(ctx, params.id, params.guestId)),
  update: handle(endpoints.updateGuest, ({ ctx, params, body }) => guests.updateGuest(ctx, params.id, params.guestId, body)),
  import: handle(endpoints.importGuests, ({ ctx, params, body }) => guests.importGuests(ctx, params.id, body)),
  export: handle(endpoints.exportGuests, async ({ ctx, params, response }) => {
    const { filename, csv } = await guests.exportGuests(ctx, params.id);
    response.headers.set("Content-Disposition", `attachment; filename="${filename}"`);
    return csv;
  }),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}, query = "") =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

let organiser: string;
let doorStaff: string;
let outsider: string;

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
});

/** A new event with the given tickets; returns its id and ticket ids. */
async function newEvent(tickets: { name: string; priceMinor: number; capacity: number | null }[]) {
  const res = await json(
    await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "Guest test", tickets } })),
  );
  expect(res.status).toBe(201);
  return { id: res.body.id as string, tickets: (res.body.tickets as { id: string }[]).map((t) => t.id) };
}

const add = (id: string, body: object, cookie = organiser) =>
  call(routes.add, { id }, { method: "POST", cookie, body }).then(json);
const importCsv = (id: string, body: object) =>
  call(routes.import, { id }, { method: "POST", cookie: organiser, body }).then(json);

describe("CSV files", () => {
  it("reads quotes, byte-order marks, semicolons and every kind of line ending", () => {
    expect(parseCsv('\uFEFFName,Email\r\n"Okafor, Amara",a@x.co\n"Say ""hi""",b@x.co\r')).toEqual([
      ["Name", "Email"],
      ["Okafor, Amara", "a@x.co"],
      ['Say "hi"', "b@x.co"],
    ]);
    expect(parseCsv("Name;Email\nAmara;a@x.co")).toEqual([["Name", "Email"], ["Amara", "a@x.co"]]);
    expect(parseCsv('a,"line one\nline two"\n\n,\n')).toEqual([["a", "line one\nline two"]]);
  });

  it("writes cells that can't run as spreadsheet formulas", () => {
    const csv = toCsv([["=HYPERLINK(\"x\")", "+234 803", "plain", 'say "hi"']]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")",'+234 803,plain,"say ""hi"""`);
  });
});

describe("adding guests", () => {
  it("adds a guest, creates the contact and uses the only ticket type", async () => {
    const e = await newEvent([{ name: "Standard", priceMinor: 0, capacity: 10 }]);
    const res = await add(e.id, { email: "  Amara@Example.TEST ", name: "Amara Okafor", company: "Paystack" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      email: "amara@example.test",
      name: "Amara Okafor",
      company: "Paystack",
      ticket: { id: e.tickets[0], name: "Standard" },
      source: "manual",
      status: "registered",
    });
    expect(res.body.id).toMatch(/^reg_/);
    expect(res.body.contactId).toMatch(/^con_/);
  });

  it("refuses the same person twice (email case does not matter)", async () => {
    const e = await newEvent([]);
    expect((await add(e.id, { email: "dup@example.test", name: "Dup" })).status).toBe(201);
    const again = await add(e.id, { email: "DUP@example.test", name: "Dup Again" });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("already_registered");
    expect(again.body.error.details.guestId).toMatch(/^reg_/);
  });

  it("keeps a contact's details and only fills in empty ones", async () => {
    const a = await newEvent([]);
    const b = await newEvent([]);
    await add(a.id, { email: "keep@example.test", name: "Keep Me", company: "First Co" });
    const res = await add(b.id, { email: "keep@example.test", name: "Other Name", company: "Second Co", phone: "+234 1" });
    expect(res.body).toMatchObject({ name: "Keep Me", company: "First Co", phone: "+234 1" });
  });

  it("validates input", async () => {
    const e = await newEvent([]);
    const res = await add(e.id, { email: "not-an-email", name: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.issues.map((i: { path: string }) => i.path).sort()).toEqual(["email", "name"]);
    const wrongTicket = await add(e.id, { email: "t@example.test", name: "T", ticketTypeId: "tkt_notthisevent" });
    expect(wrongTicket.body.error.code).toBe("ticket_not_found");
  });

  it("never sells more than a ticket's quantity", async () => {
    const e = await newEvent([{ name: "Tiny", priceMinor: 0, capacity: 2 }]);
    await add(e.id, { email: "s1@example.test", name: "S1" });
    await add(e.id, { email: "s2@example.test", name: "S2" });
    const third = await add(e.id, { email: "s3@example.test", name: "S3" });
    expect(third.status).toBe(422);
    expect(third.body.error.code).toBe("sold_out");
  });

  it("never oversells when requests arrive at the same moment", async () => {
    const e = await newEvent([{ name: "Rush", priceMinor: 0, capacity: 3 }]);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => add(e.id, { email: `rush${i}@example.test`, name: `Rush ${i}` })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 422)).toHaveLength(5);
    const event = await json(await call(routes.getEvent, { id: e.id }, { cookie: organiser }));
    expect(event.body.tickets[0].sold).toBe(3);
    expect(event.body.registered).toBe(3);
  });

  it("cancelling frees the place, and adding again restores the guest", async () => {
    const e = await newEvent([{ name: "One", priceMinor: 0, capacity: 1 }]);
    const g = await add(e.id, { email: "c1@example.test", name: "C1" });
    const cancelled = await json(
      await call(routes.cancel, { id: e.id, guestId: g.body.id }, { method: "POST", cookie: organiser }),
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("cancelled");
    expect((await add(e.id, { email: "c2@example.test", name: "C2" })).status).toBe(201);
    // The place is taken again, so the first guest can't come back now.
    expect((await add(e.id, { email: "c1@example.test", name: "C1" })).body.error.code).toBe("sold_out");
  });

  it("archived events take no new guests", async () => {
    const e = await newEvent([]);
    await call(routes.archiveEvent, { id: e.id }, { method: "POST", cookie: organiser });
    expect((await add(e.id, { email: "late@example.test", name: "Late" })).body.error.code).toBe("event_archived");
  });
});

describe("cancelling, restoring and moving guests", () => {
  const cancel = (id: string, guestId: string, cookie = organiser) =>
    call(routes.cancel, { id, guestId }, { method: "POST", cookie }).then(json);
  const restore = (id: string, guestId: string, cookie = organiser) =>
    call(routes.restore, { id, guestId }, { method: "POST", cookie }).then(json);
  const move = (id: string, guestId: string, ticketTypeId: string | null, cookie = organiser) =>
    call(routes.update, { id, guestId }, { method: "PATCH", cookie, body: { ticketTypeId } }).then(json);

  it("restores a cancelled guest on the same ticket, keeping their registration date", async () => {
    const e = await newEvent([{ name: "One", priceMinor: 0, capacity: 1 }]);
    const g = await add(e.id, { email: "r1@example.test", name: "R1" });
    await cancel(e.id, g.body.id);
    const back = await restore(e.id, g.body.id);
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ status: "registered", cancelledAt: null, ticket: { id: e.tickets[0] } });
    expect(back.body.registeredAt).toBe(g.body.registeredAt);
    // Restoring twice changes nothing.
    expect((await restore(e.id, g.body.id)).body.status).toBe("registered");
  });

  it("won't restore onto a ticket that has filled up meanwhile", async () => {
    const e = await newEvent([{ name: "One", priceMinor: 0, capacity: 1 }]);
    const g = await add(e.id, { email: "r2@example.test", name: "R2" });
    await cancel(e.id, g.body.id);
    await add(e.id, { email: "r3@example.test", name: "R3" });
    const res = await restore(e.id, g.body.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("sold_out");
    const list = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?status=cancelled"));
    expect(list.body.data.map((x: { email: string }) => x.email)).toEqual(["r2@example.test"]);
  });

  it("moves a guest to a ticket with room, freeing the old place", async () => {
    const e = await newEvent([
      { name: "General", priceMinor: 0, capacity: 1 },
      { name: "VIP", priceMinor: 0, capacity: 1 },
    ]);
    const [general, vip] = e.tickets as [string, string];
    const a = await add(e.id, { email: "m1@example.test", name: "M1", ticketTypeId: general });
    const moved = await move(e.id, a.body.id, vip);
    expect(moved.status).toBe(200);
    expect(moved.body.ticket).toMatchObject({ id: vip, name: "VIP" });
    // General has its place back; VIP is now full.
    const b = await add(e.id, { email: "m2@example.test", name: "M2", ticketTypeId: general });
    expect(b.status).toBe(201);
    const full = await move(e.id, b.body.id, vip);
    expect(full.status).toBe(422);
    expect(full.body.error.code).toBe("sold_out");
    // Moving to the ticket they already hold, or to no ticket, is fine.
    expect((await move(e.id, a.body.id, vip)).status).toBe(200);
    expect((await move(e.id, a.body.id, null)).body.ticket).toBeNull();
  });

  it("refuses tickets of other events, cancelled guests and unknown guests", async () => {
    const e = await newEvent([{ name: "Here", priceMinor: 0, capacity: null }]);
    const other = await newEvent([{ name: "Elsewhere", priceMinor: 0, capacity: null }]);
    const g = await add(e.id, { email: "m3@example.test", name: "M3" });
    expect((await move(e.id, g.body.id, other.tickets[0]!)).body.error.code).toBe("ticket_not_found");
    await cancel(e.id, g.body.id);
    expect((await move(e.id, g.body.id, e.tickets[0]!)).body.error.code).toBe("guest_cancelled");
    expect((await move(e.id, "reg_nobody", e.tickets[0]!)).status).toBe(404);
    expect((await restore(other.id, g.body.id)).status).toBe(404);
  });

  it("door staff and other workspaces can't cancel, restore or move", async () => {
    const e = await newEvent([{ name: "Here", priceMinor: 0, capacity: null }]);
    const g = await add(e.id, { email: "m4@example.test", name: "M4" });
    expect((await cancel(e.id, g.body.id, doorStaff)).status).toBe(403);
    expect((await move(e.id, g.body.id, null, doorStaff)).status).toBe(403);
    expect((await restore(e.id, g.body.id, doorStaff)).status).toBe(403);
    expect((await move(e.id, g.body.id, null, outsider)).status).toBe(404);
  });
});

describe("ticket types with guests", () => {
  it("can't be removed or made smaller than what is sold", async () => {
    const e = await newEvent([{ name: "Held", priceMinor: 0, capacity: 5 }]);
    await add(e.id, { email: "h1@example.test", name: "H1" });
    await add(e.id, { email: "h2@example.test", name: "H2" });
    const patch = (body: object) =>
      call(routes.updateEvent, { id: e.id }, { method: "PATCH", cookie: organiser, body }).then(json);

    const removed = await patch({ tickets: [{ name: "Other", priceMinor: 0, capacity: null }] });
    expect(removed.status).toBe(422);
    expect(removed.body.error.code).toBe("ticket_has_guests");

    const smaller = await patch({ tickets: [{ id: e.tickets[0], name: "Held", priceMinor: 0, capacity: 1 }] });
    expect(smaller.body.error.code).toBe("capacity_below_sold");

    const same = await patch({ tickets: [{ id: e.tickets[0], name: "Held (renamed)", priceMinor: 0, capacity: 2 }] });
    expect(same.status).toBe(200);
    expect(same.body.tickets[0]).toMatchObject({ name: "Held (renamed)", sold: 2 });
  });
});

describe("listing guests", () => {
  it("lists newest first with search, source filter, total and pages", async () => {
    const e = await newEvent([]);
    await add(e.id, { email: "first@example.test", name: "First Person", company: "Paystack" });
    await add(e.id, { email: "second@example.test", name: "Second Person", source: "eventbrite" });
    await add(e.id, { email: "third@example.test", name: "Third Person", source: "eventbrite" });

    const all = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?limit=2"));
    expect(all.body.total).toBe(3);
    expect(all.body.data.map((g: { name: string }) => g.name)).toEqual(["Third Person", "Second Person"]);
    const next = await json(
      await call(routes.list, { id: e.id }, { cookie: organiser }, `?limit=2&cursor=${all.body.nextCursor}`),
    );
    expect(next.body.data.map((g: { name: string }) => g.name)).toEqual(["First Person"]);
    expect(next.body.nextCursor).toBeNull();

    const search = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?q=paystack"));
    expect(search.body.data.map((g: { email: string }) => g.email)).toEqual(["first@example.test"]);
    const bySource = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?source=eventbrite"));
    expect(bySource.body.total).toBe(2);
  });
});

describe("CSV import", () => {
  const FILE = [
    "First Name,Last Name,Email,Ticket Type,Company",
    "Amara,Okafor,amara@import.test,VIP,Paystack",
    "Daniel,Reyes,DANIEL@import.test,,Flutterwave",
    ",,,VIP,",
    "Bad,Email,not-an-email,,",
    "Amara,Again,amara@import.test,,",
    "Who,Ever,who@import.test,Platinum,",
  ].join("\r\n");

  it("previews without saving, then imports with clear reasons for skipped rows", async () => {
    const e = await newEvent([
      { name: "Standard", priceMinor: 0, capacity: null },
      { name: "VIP", priceMinor: 6_000_000, capacity: 10 },
    ]);
    const preview = await importCsv(e.id, { csv: FILE, ticketTypeId: e.tickets[0], dryRun: true });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ dryRun: true, rows: 6, added: 2, alreadyRegistered: 0, skippedCount: 4 });
    expect(preview.body.columns).toMatchObject({ email: "Email", firstName: "First Name", ticket: "Ticket Type" });
    expect(preview.body.skipped).toEqual([
      { row: 4, reason: "No email" },
      { row: 5, reason: '"not-an-email" is not a valid email' },
      { row: 6, reason: "Same email as row 2" },
      { row: 7, reason: 'No ticket type called "Platinum"' },
    ]);
    const nothingYet = await json(await call(routes.list, { id: e.id }, { cookie: organiser }));
    expect(nothingYet.body.total).toBe(0);

    const real = await importCsv(e.id, { csv: FILE, ticketTypeId: e.tickets[0], source: "eventbrite" });
    expect(real.body).toMatchObject({ dryRun: false, added: 2, newContacts: 2 });
    const list = await json(await call(routes.list, { id: e.id }, { cookie: organiser }));
    const byEmail = Object.fromEntries(list.body.data.map((g: { email: string }) => [g.email, g]));
    expect(byEmail["amara@import.test"]).toMatchObject({ name: "Amara Okafor", ticket: { name: "VIP" }, source: "eventbrite" });
    expect(byEmail["daniel@import.test"]).toMatchObject({ company: "Flutterwave", ticket: { name: "Standard" } });

    const again = await importCsv(e.id, { csv: FILE, ticketTypeId: e.tickets[0] });
    expect(again.body).toMatchObject({ added: 0, alreadyRegistered: 2, newContacts: 0 });
  });

  it("saves nothing when the file would oversell a ticket", async () => {
    const e = await newEvent([{ name: "Small", priceMinor: 0, capacity: 2 }]);
    const csv = "email\nx1@import.test\nx2@import.test\nx3@import.test";
    const res = await importCsv(e.id, { csv });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("sold_out");
    const list = await json(await call(routes.list, { id: e.id }, { cookie: organiser }));
    expect(list.body.total).toBe(0);
  });

  it("explains a file without an email column", async () => {
    const e = await newEvent([]);
    const res = await importCsv(e.id, { csv: "Name;Phone\nAmara;123" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("no_email_column");
    expect(res.body.error.details.headers).toEqual(["Name", "Phone"]);
  });
});

describe("CSV export", () => {
  it("downloads every guest as a safe CSV file", async () => {
    const e = await newEvent([{ name: "General", priceMinor: 0, capacity: null }]);
    await add(e.id, { email: "x@export.test", name: '=HYPERLINK("http://evil")', company: "Acme, Inc." });
    const res = await call(routes.export, { id: e.id }, { cookie: organiser });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="guest-test(-\d+)?-guests-\d{4}-\d{2}-\d{2}\.csv"$/);
    const rows = parseCsv(await res.text());
    expect(rows[0]).toEqual(["Name", "Email", "Phone", "Company", "Job title", "Ticket", "Source", "Registered", "Status", "Checked in"]);
    expect(rows[1]!.slice(0, 7)).toEqual(["'=HYPERLINK(\"http://evil\")", "x@export.test", "", "Acme, Inc.", "", "General", "Added by you"]);
    expect(rows[1]![8]).toBe("Registered");
  });
});

describe("who may do what", () => {
  it("door staff can look guests up but not change the list; other workspaces see nothing", async () => {
    const e = await newEvent([]);
    await add(e.id, { email: "seen@example.test", name: "Seen" });
    expect((await call(routes.list, { id: e.id }, { cookie: doorStaff })).status).toBe(200);
    expect((await add(e.id, { email: "no@example.test", name: "No" }, doorStaff)).status).toBe(403);
    expect((await call(routes.export, { id: e.id }, { cookie: doorStaff })).status).toBe(403);
    expect((await call(routes.list, { id: e.id }, { cookie: outsider })).status).toBe(404);
    expect((await add(e.id, { email: "no@example.test", name: "No" }, outsider)).status).toBe(404);
  });
});
