/**
 * Registrations from the organiser's own website or form (D-73):
 *   - what form tools send, turned into people (lib/form-payload.ts)
 *   - form links: made in the app, filled by the form tool, no login
 *   - lists on the organiser's pages, saved and read by the extension
 */
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, ownSources, platformAttendees, registrations } from "../src/db/schema/index.ts";
import { peopleFromDelivery } from "../src/lib/form-payload.ts";
import * as attendees from "../src/services/attendees.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import * as guests from "../src/services/guests.ts";
import * as own from "../src/services/own-sources.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  list: handle(endpoints.listOwnSources, ({ ctx, params }) => own.listOwnSources(ctx, params.id)),
  createInbox: handle(endpoints.createInbox, ({ ctx, params, body }) => own.createInbox(ctx, params.id, body)),
  remove: handle(endpoints.deleteOwnSource, ({ ctx, params }) => own.deleteOwnSource(ctx, params.id, params.sourceId)),
  createPage: handle(endpoints.createOwnPage, ({ ctx, params, body }) => own.createOwnPage(ctx, params.id, body)),
  savePeople: handle(endpoints.saveOwnPeople, ({ ctx, params, body }) => own.saveOwnPeople(ctx, params.id, params.sourceId, body)),
  pages: handle(endpoints.ownPages, ({ ctx }) => own.ownPages(ctx)),
  inbox: handle(endpoints.receiveInbox, async ({ params, request }) => own.receiveInbox(params.token, await own.readDelivery(request))),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  people: handle(endpoints.platformAttendees, ({ ctx, params, query }) => attendees.eventPlatformAttendees(ctx, params.id, query.platform)),
};

type Init = Parameters<typeof request>[1] & { token?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request("/x", { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

/** What a form tool does: POST to the link, no login, its own content type. */
const deliver = (link: string, body: string | FormData, contentType?: string) => {
  const token = link.split("/").pop()!;
  const req = new Request(`http://localhost:3000/api/v1/inbox/${token}`, {
    method: "POST",
    headers: contentType ? { "content-type": contentType } : undefined,
    body,
  });
  return routes.inbox(req, { params: Promise.resolve({ token }) }).then(json);
};

// ---------------------------------------------------------------------------
// What form tools send
// ---------------------------------------------------------------------------

describe("reading what a form tool sends", () => {
  it("Typeform: answers matched to their questions, the response token as the ref", () => {
    const { attendees: [p] } = peopleFromDelivery({
      event_id: "01J0",
      event_type: "form_response",
      form_response: {
        form_id: "lT4Z3j",
        token: "a3a12ec67a1365927098a606107fac15",
        submitted_at: "2026-12-20T14:05:00Z",
        definition: {
          id: "lT4Z3j",
          title: "Lagos Design Week: register",
          fields: [
            { id: "f1", title: "What's your full name?", type: "short_text" },
            { id: "f2", title: "Your email address", type: "email" },
            { id: "f3", title: "Phone number", type: "phone_number" },
            { id: "f4", title: "Which day will you attend?", type: "multiple_choice" },
            { id: "f5", title: "Where do you work?", type: "short_text" },
          ],
        },
        answers: [
          { type: "text", text: "Ngozi Eze", field: { id: "f1", type: "short_text" } },
          { type: "email", email: "Ngozi.Eze@gmail.com", field: { id: "f2", type: "email" } },
          { type: "phone_number", phone_number: "+2348031234567", field: { id: "f3", type: "phone_number" } },
          { type: "choice", choice: { label: "Saturday" }, field: { id: "f4", type: "multiple_choice" } },
          { type: "text", text: "Andela", field: { id: "f5", type: "short_text" } },
        ],
      },
    });
    expect(p).toMatchObject({
      ref: "sub:a3a12ec67a1365927098a606107fac15",
      name: "Ngozi Eze",
      email: "ngozi.eze@gmail.com",
      phone: "+2348031234567",
      status: "attending",
      orderedAt: "2026-12-20T14:05:00.000Z",
      answers: { "Which day will you attend?": "Saturday", "Where do you work?": "Andela" },
    });
  });

  it("Tally: labels kept, choice ids turned into their text", () => {
    const { attendees: [p] } = peopleFromDelivery({
      eventId: "a4cb",
      eventType: "FORM_RESPONSE",
      createdAt: "2026-12-20T15:00:00Z",
      data: {
        responseId: "2wgx4n",
        submissionId: "2wgx4n",
        formId: "VwbNEw",
        formName: "Founders breakfast",
        createdAt: "2026-12-20T15:00:00Z",
        fields: [
          { key: "question_a", label: "First name", type: "INPUT_TEXT", value: "Tunde" },
          { key: "question_b", label: "Last name", type: "INPUT_TEXT", value: "Bakare" },
          { key: "question_c", label: "Email", type: "INPUT_EMAIL", value: "tunde@paystack.com" },
          {
            key: "question_d",
            label: "Dietary needs",
            type: "MULTIPLE_CHOICE",
            value: ["opt2"],
            options: [
              { id: "opt1", text: "None" },
              { id: "opt2", text: "Vegetarian" },
            ],
          },
        ],
      },
    });
    expect(p).toMatchObject({ ref: "sub:2wgx4n", name: "Tunde Bakare", email: "tunde@paystack.com", answers: { "Dietary needs": "Vegetarian" } });
  });

  it("Jotform: the raw request's questions, name and phone parts joined", () => {
    const { attendees: [p] } = peopleFromDelivery({
      formID: "240011",
      submissionID: "5900112233",
      pretty: "Full Name:Halima Yusuf, E-mail:halima@yusuf.ng",
      rawRequest: JSON.stringify({
        slug: "submit/240011",
        q3_fullName: { first: "Halima", last: "Yusuf" },
        q4_email: "halima@yusuf.ng",
        q5_phoneNumber: { full: "(080) 3555-0101" },
        q6_howDid: "Instagram",
        event_id: "1700",
      }),
    });
    expect(p).toMatchObject({ ref: "sub:5900112233", name: "Halima Yusuf", email: "halima@yusuf.ng", phone: "(080) 3555-0101", answers: { "How did": "Instagram" } });
  });

  it("anything else: labels and values, nested or flat, bookkeeping left out", () => {
    const { attendees: [p] } = peopleFromDelivery({
      form_id: "7",
      entry_id: "311",
      date_created: "2026-12-21 09:30:00",
      ip: "102.89.1.1",
      user_agent: "Mozilla/5.0",
      fields: { your_name: "Kemi Adeyemi", email_address: "kemi@adeyemi.co", whatsapp_number: "0803 000 1111", company: "Kuda", "t-shirt_size": "M" },
    });
    expect(p).toMatchObject({ ref: "sub:311", name: "Kemi Adeyemi", email: "kemi@adeyemi.co", phone: "0803 000 1111", answers: { Company: "Kuda", "T shirt size": "M" } });
    expect(Object.keys(p!.answers)).toEqual(["Company", "T shirt size"]);
  });

  it("a list of registrations at once; one without an email is skipped", () => {
    const out = peopleFromDelivery([{ name: "Ada Obi", email: "ada@obi.ng" }, { name: "No Email" }, { name: "Femi Ola", email: "femi@ola.ng" }]);
    expect(out.attendees.map((a) => a.email)).toEqual(["ada@obi.ng", "femi@ola.ng"]);
    expect(out.skipped).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// The API
// ---------------------------------------------------------------------------

let organiser: string;
let doorStaff: string;
let token: string;
let eventId: string;

async function guestList(emails: string[]) {
  const rows = await db
    .select({ email: contacts.email, status: registrations.status, source: registrations.source })
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .where(and(eq(registrations.eventId, eventId), inArray(contacts.email, emails)));
  return Object.fromEntries(emails.map((e) => [e, rows.find((r) => r.email === e) ?? "missing"]));
}

beforeAll(async () => {
  await resetDatabase();
  organiser = (await signUp("Ola Organiser", "ola@example.test")).cookie;
  const workspaceId = await createWorkspace(organiser, "Own Forms House", "own-forms-house");
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        title: "Lagos Design Week: Opening Night",
        category: "meetup",
        format: "in_person",
        summary: "s",
        description: "d",
        startsLocal: "2030-06-01T18:00",
        timezone: "Africa/Lagos",
        venueName: "Alliance Française",
        city: "Lagos",
        currency: "NGN",
        registrationForm: { phone: false, company: false },
        tickets: [{ name: "General admission", priceMinor: 0, capacity: 300 }],
      },
    }),
  );
  eventId = created.body.id;
  token = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome" } }))).body.token;
});

describe("form links", () => {
  let link: string;
  let sourceId: string;

  it("are made in the app by organisers (not door staff), and shown with their link", async () => {
    expect((await call(routes.createInbox, { id: eventId }, { method: "POST", cookie: doorStaff, body: { kind: "inbox", name: "Typeform" } })).status).toBe(403);
    // The extension's token can't make one either: links are made in the app.
    expect((await call(routes.createInbox, { id: eventId }, { method: "POST", token, body: { kind: "inbox", name: "Typeform" } })).status).toBe(401);
    const made = await json(await call(routes.createInbox, { id: eventId }, { method: "POST", cookie: organiser, body: { kind: "inbox", name: "Typeform" } }));
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ kind: "inbox", name: "Typeform", url: null, guests: { attending: 0, readAt: null }, lastError: null });
    expect(made.body.inboxUrl).toMatch(/^http:\/\/localhost:3000\/api\/v1\/inbox\/[\w-]{32}$/);
    link = made.body.inboxUrl;
    sourceId = made.body.id;
    // Only the hash and an encrypted copy are stored.
    const [row] = await db.select().from(ownSources).where(eq(ownSources.id, sourceId));
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.tokenEnc).not.toContain(link.split("/").pop());
  });

  it("put each registration on the guest list (JSON), once, whatever the tool sends twice", async () => {
    const body = JSON.stringify({ submission_id: "S-1001", name: "Ngozi Eze", email: "ngozi@eze.ng", phone: "+2348031234567", company: "Andela" });
    const first = await deliver(link, body, "application/json");
    expect(first).toEqual({ status: 200, body: { ok: true, received: 1, newGuests: 1 } });
    expect((await deliver(link, body, "application/json")).body.newGuests).toBe(0);
    expect(await guestList(["ngozi@eze.ng"])).toEqual({ "ngozi@eze.ng": { email: "ngozi@eze.ng", status: "registered", source: "own_form" } });
    const listed = (await json(await call(routes.list, { id: eventId }, { cookie: organiser }))).body;
    expect(listed[0]).toMatchObject({ id: sourceId, guests: { attending: 1 }, lastError: null });
    expect(listed[0].guests.readAt).not.toBeNull();
    const people = (await json(await call(routes.people, { id: eventId }, { cookie: organiser }))).body;
    expect(people[0]).toMatchObject({ platform: "own_form", ownSourceId: sourceId, name: "Ngozi Eze", phone: "+2348031234567", answers: { Company: "Andela" } });
  });

  it("take a urlencoded form and a multipart form (Jotform)", async () => {
    expect((await deliver(link, "full_name=Tunde+Bakare&email=tunde%40bakare.ng", "application/x-www-form-urlencoded")).body.newGuests).toBe(1);
    const form = new FormData();
    form.set("formID", "240011");
    form.set("submissionID", "5900112233");
    form.set("rawRequest", JSON.stringify({ q3_fullName: { first: "Halima", last: "Yusuf" }, q4_email: "halima@yusuf.ng" }));
    expect((await deliver(link, form)).body.newGuests).toBe(1);
    expect(await guestList(["tunde@bakare.ng", "halima@yusuf.ng"])).toMatchObject({ "tunde@bakare.ng": { status: "registered" }, "halima@yusuf.ng": { status: "registered" } });
  });

  it("refuse a delivery with no email, and say why on the event", async () => {
    const res = await deliver(link, JSON.stringify({ name: "Someone" }), "application/json");
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("no_email");
    const listed = (await json(await call(routes.list, { id: eventId }, { cookie: organiser }))).body;
    expect(listed[0].lastError).toMatch(/email question/);
    // The next good delivery clears it.
    await deliver(link, JSON.stringify({ name: "Femi Ola", email: "femi@ola.ng" }), "application/json");
    expect((await json(await call(routes.list, { id: eventId }, { cookie: organiser }))).body[0].lastError).toBeNull();
  });

  it("stop working when removed; the guests stay", async () => {
    expect((await call(routes.remove, { id: eventId, sourceId }, { method: "DELETE", cookie: doorStaff })).status).toBe(403);
    expect((await call(routes.remove, { id: eventId, sourceId }, { method: "DELETE", cookie: organiser })).status).toBe(204);
    expect((await deliver(link, JSON.stringify({ email: "late@comer.ng" }), "application/json")).status).toBe(404);
    expect(await guestList(["ngozi@eze.ng"])).toMatchObject({ "ngozi@eze.ng": { status: "registered" } });
    expect(await db.select().from(platformAttendees).where(eq(platformAttendees.ownSourceId, sourceId))).toHaveLength(0);
  });

  it("don't take a made-up link", async () => {
    expect((await deliver("x/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", JSON.stringify({ email: "a@b.ng" }), "application/json")).status).toBe(404);
  });
});

describe("lists on the organiser's own pages (the extension)", () => {
  const reader = {
    kind: "table",
    row: "#registrations tbody > tr:has(> td)",
    cells: { name: { selector: ":scope > :nth-child(1)" }, email: { selector: ":scope > :nth-child(2)" } },
    answers: [{ label: "Company", cell: { selector: ":scope > :nth-child(3)" } }],
  };
  const url = "https://lagosdesignweek.com/wp-admin/admin.php?page=registrations";
  let sourceId: string;
  const one = (ref: string, email: string, name: string, over: object = {}) => ({
    ref,
    name,
    email,
    phone: null,
    ticket: null,
    orderedAt: null,
    amountPaid: null,
    currency: null,
    status: "attending",
    answers: {},
    ...over,
  });

  it("are saved from the extension; the same page taught again replaces the first", async () => {
    const made = await json(await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "lagosdesignweek.com", url, reader } }));
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ kind: "page", url, inboxUrl: null });
    sourceId = made.body.id;
    const again = await json(await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "Our website", url: `${url}#top`, reader } }));
    expect(again.body.id).toBe(sourceId);
    expect(again.body.name).toBe("Our website");
    // A list without an email column, or a sheet address that isn't Google's, is refused.
    const bad = await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "x", url, reader: { ...reader, cells: { name: reader.cells.name } } } });
    expect(bad.status).toBe(400);
    const sheet = { kind: "sheet", csvUrl: "https://evil.example/export?format=csv&gid=0", columns: { email: "^Email$" } };
    expect((await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "x", url, reader: sheet } })).status).toBe(400);
    const pages = (await json(await call(routes.pages, {}, { token }))).body;
    expect(pages).toEqual([expect.objectContaining({ id: sourceId, eventId, eventTitle: "Lagos Design Week: Opening Night", url: `${url}#top`, reader })]);
  });

  it("bring the people read there in; someone already registered isn't added twice", async () => {
    await call(routes.addGuest, { id: eventId }, { method: "POST", cookie: organiser, body: { email: "chidi@okeke.ng", name: "Chidi Okeke" } });
    const res = await json(
      await call(routes.savePeople, { id: eventId, sourceId }, {
        method: "POST",
        token,
        body: { attendees: [one("bisi@ade.ng", "bisi@ade.ng", "Bisi Ade", { answers: { Company: "Moniepoint" } }), one("chidi@okeke.ng", "chidi@okeke.ng", "Chidi Okeke")], skipped: 1, via: "first" },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 2, newGuests: 1, alreadyGuests: 1, guests: { attending: 2 } });
    expect(await guestList(["bisi@ade.ng", "chidi@okeke.ng"])).toMatchObject({ "bisi@ade.ng": { source: "own_form" }, "chidi@okeke.ng": { source: "manual" } });
    expect((await call(routes.savePeople, { id: eventId, sourceId }, { method: "POST", cookie: doorStaff, body: { attendees: [] } })).status).toBe(403);
  });
});
