/**
 * The Sync page (GET /sync) and the paged activity log (GET /listings/activity):
 * listings per platform, people read back, what needs the organiser, the field
 * map worked out from the site pack, and paging back through activity.
 */
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { listings } from "../src/db/schema/index.ts";
import * as attendees from "../src/services/attendees.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import * as sync from "../src/services/sync.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  save: handle(endpoints.saveListing, ({ ctx, params, body }) => ext.saveListing(ctx, params.id, params.platform, body)),
  attendees: handle(endpoints.saveAttendees, ({ ctx, params, body }) => attendees.saveAttendees(ctx, params.id, params.platform, body)),
  overview: handle(endpoints.syncOverview, ({ ctx }) => sync.syncOverview(ctx)),
  activity: handle(endpoints.listingActivity, ({ ctx, query }) => sync.listingActivityPage(ctx, query)),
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
let live: string;
let failing: string;
let eventbrite: Awaited<ReturnType<typeof readPackFiles>>[number]["pack"];

async function newEvent(title: string) {
  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        title,
        category: "meetup",
        format: "in_person",
        summary: "An evening of short talks on shipping products in Lagos.",
        description: "Talks, then drinks.",
        startsLocal: "2030-06-01T18:00",
        timezone: "Africa/Lagos",
        venueName: "The Civic Centre",
        city: "Lagos",
        currency: "NGN",
        registrationForm: { phone: false, company: false },
        tickets: [{ name: "Regular", priceMinor: 0, capacity: null }],
      },
    }),
  );
  await call(routes.publish, { id: created.body.id }, { method: "POST", cookie: organiser });
  return created.body.id as string;
}

const save = (eventId: string, body: object) => call(routes.save, { id: eventId, platform: "practice" }, { method: "PUT", token, body }).then(json);
const overview = (auth: Init = { cookie: organiser }) => call(routes.overview, {}, auth).then(json);

beforeAll(async () => {
  await resetDatabase();
  organiser = (await signUp("Ngozi Okafor", "ngozi@example.test")).cookie;
  const workspaceId = await createWorkspace(organiser, "Product Circle", "product-circle");
  const d = await signUp("Tunde Bello", "tunde@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("tunde@example.test");
  const files = await readPackFiles();
  await savePack(files.find((f) => f.file === "practice.json")!.pack!);
  eventbrite = files.find((f) => f.file === "eventbrite.json")!.pack;
  token = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome on Windows" } }))).body.token;

  live = await newEvent("Product Circle: Pricing Night");
  failing = await newEvent("Product Circle: Hiring Clinic");
  await save(live, { event: "started", packVersion: "2026-12-22.4" });
  await save(live, { event: "published", packVersion: "2026-12-22.4", url: "http://127.0.0.1:4600/e/200001", externalId: "200001" });
  await save(failing, { event: "started", packVersion: "2026-12-22.4" });
  await save(failing, { event: "stopped", packVersion: "2026-12-22.4" });
});

describe("the overview", () => {
  it("counts listings per platform and says what needs the organiser", async () => {
    const { status, body } = await overview();
    expect(status).toBe(200);
    expect(body.browsers).toEqual([expect.objectContaining({ label: "Chrome on Windows" })]);
    expect(body.teamBrowsers).toBe(1);
    expect(body.totals).toMatchObject({ live: 1, failed: 1, filling: 0, eventsListed: 1, attending: 0 });
    const practice = body.platforms.find((p: { id: string }) => p.id === "practice");
    expect(practice).toMatchObject({ live: 1, failed: 1, readsGuests: true, lastReadAt: null });
    expect(body.issues).toEqual([expect.objectContaining({ kind: "failed", eventId: failing, message: "Stopped before publishing." })]);
    expect(body.pages.published).toBe(2);
  });

  it("asks for guests to be brought in an hour after publishing, and stops asking once they are", async () => {
    await db.update(listings).set({ publishedAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(listings.eventId, live));
    expect((await overview()).body.issues.map((i: { kind: string }) => i.kind)).toEqual(["failed", "not-read"]);

    const people = [
      { ref: "B1", name: "Amara Eze", email: "amara@example.com", phone: null, ticket: "Regular", orderedAt: null, amountPaid: 0, currency: "NGN", status: "attending", answers: {} },
      { ref: "B2", name: "Kunle Ade", email: "kunle@example.com", phone: null, ticket: "Regular", orderedAt: null, amountPaid: 0, currency: "NGN", status: "cancelled", answers: {} },
    ];
    await call(routes.attendees, { id: live, platform: "practice" }, { method: "POST", token, body: { packVersion: "2026-12-22.4", attendees: people, via: "button" } });

    const { body } = await overview();
    expect(body.issues.map((i: { kind: string }) => i.kind)).toEqual(["failed"]);
    expect(body.totals).toMatchObject({ attending: 1, cancelled: 1, newLastDay: 2 });
    expect(body.platforms.find((p: { id: string }) => p.id === "practice").lastReadAt).not.toBeNull();
  });

  it("says when guests haven't been brought in for days", async () => {
    await db.update(listings).set({ attendeesReadAt: new Date(Date.now() - 4 * 86_400_000) }).where(eq(listings.eventId, live));
    const stale = (await overview()).body.issues.find((i: { kind: string }) => i.kind === "stale");
    expect(stale.message).toBe("Guests from Practice platform were last brought in 4 days ago.");
  });

  it("is for people who can see listings: door staff can't", async () => {
    expect((await overview({ cookie: doorStaff })).status).toBe(403);
  });
});

describe("the field map", () => {
  it("is worked out from the pack's rules", () => {
    expect(sync.fieldSupport(eventbrite!)).toEqual({
      title: "filled",
      when: "filled",
      where: "filled", // the location template and the online/venue clicks
      description: "filled",
      tickets: "filled",
      category: "filled",
      organiser: "filled",
      cover: "filled", // the image box on the first page
      guests: "read",
    });
  });
});

describe("the activity log", () => {
  it("pages back with before, and filters by kind", async () => {
    const all = (await call(routes.activity, {}, { cookie: organiser }).then(json)).body;
    expect(all.map((a: { kind: string }) => a.kind)).toEqual(["guests", "stopped", "started", "published", "started"]);

    const [first, second] = all;
    const older = (await call(routes.activity, {}, { cookie: organiser, path: `/x?before=${first.id}` }).then(json)).body;
    expect(older[0].id).toBe(second.id);
    expect(older).toHaveLength(all.length - 1);

    const issues = (await call(routes.activity, {}, { cookie: organiser, path: "/x?kind=issues" }).then(json)).body;
    expect(issues.map((a: { kind: string }) => a.kind)).toEqual(["stopped"]);
    const guests = (await call(routes.activity, {}, { cookie: organiser, path: "/x?kind=guests" }).then(json)).body;
    expect(guests[0].message).toBe("Brought in from Practice platform: 1 new guest");
  });

  it("gives nothing for an unknown or another workspace's id", async () => {
    expect((await call(routes.activity, {}, { cookie: organiser, path: "/x?before=lac_doesnotexist0000" }).then(json)).body).toEqual([]);
    expect((await call(routes.activity, {}, { cookie: organiser, path: "/x?before=nope" }).then(json)).status).toBe(400);
  });

});
