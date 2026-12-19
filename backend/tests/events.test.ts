/**
 * Events API end to end: real route handlers, sessions and test database.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import * as service from "../src/services/events.ts";
import { localToUtc, utcToLocal } from "../src/shared/time.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  list: handle(endpoints.listEvents, ({ ctx, query }) => service.listEvents(ctx, query)),
  create: handle(endpoints.createEvent, ({ ctx, body }) => service.createEvent(ctx, body)),
  get: handle(endpoints.getEvent, ({ ctx, params }) => service.getEvent(ctx, params.id)),
  update: handle(endpoints.updateEvent, ({ ctx, params, body }) => service.updateEvent(ctx, params.id, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => service.publishEvent(ctx, params.id)),
  archive: handle(endpoints.archiveEvent, ({ ctx, params }) => service.archiveEvent(ctx, params.id)),
  duplicate: handle(endpoints.duplicateEvent, ({ ctx, params }) => service.duplicateEvent(ctx, params.id)),
  remove: handle(endpoints.deleteEvent, ({ ctx, params }) => service.deleteEvent(ctx, params.id)),
};

/** Calls a route with path params, as Next.js would. */
const call = (route: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>, id: string, init: Parameters<typeof request>[1]) =>
  route(request(`/events/${id}`, init), { params: Promise.resolve({ id }) });

const json = async (res: Response) => ({ status: res.status, body: await res.json() });

/** Everything needed to publish. */
const COMPLETE = {
  title: "Lagos Product Summit",
  category: "conference",
  format: "in_person",
  summary: "A day of sharp talks.",
  description: "Talks, panels and good people.",
  startsLocal: "2030-11-28T09:00",
  endsLocal: "2030-11-28T17:00",
  timezone: "Africa/Lagos",
  venueName: "Landmark Centre",
  city: "Lagos",
  tickets: [{ name: "Early bird", priceMinor: 1_500_000, capacity: 100 }],
} as const;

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

async function create(body: object, cookie = organiser) {
  return json(await routes.create(request("/events", { method: "POST", cookie, body })));
}

describe("time zones", () => {
  it("converts wall time in a zone to UTC and back, across daylight saving", () => {
    expect(localToUtc("2030-11-28T09:00", "Africa/Lagos").toISOString()).toBe("2030-11-28T08:00:00.000Z");
    expect(localToUtc("2030-07-01T09:00", "Europe/London").toISOString()).toBe("2030-07-01T08:00:00.000Z"); // summer, UTC+1
    expect(localToUtc("2030-01-01T09:00", "Europe/London").toISOString()).toBe("2030-01-01T09:00:00.000Z");
    expect(utcToLocal(new Date("2030-11-28T08:00:00Z"), "Africa/Lagos")).toBe("2030-11-28T09:00");
  });
});

describe("create and read", () => {
  it("creates a draft from almost nothing", async () => {
    const { status, body } = await create({});
    expect(status).toBe(201);
    expect(body).toMatchObject({ title: "Untitled event", status: "draft", phase: "draft", cover: "library:ballroom-setup" });
    expect(body.id).toMatch(/^evt_[0-9a-z]{20}$/);
    expect(body.readiness.canPublish).toBe(false);
  });

  it("stores local times as UTC and returns both", async () => {
    const { body } = await create(COMPLETE);
    expect(body.startsAt).toBe("2030-11-28T08:00:00.000Z");
    expect(body.startsLocal).toBe("2030-11-28T09:00");
    expect(body.capacity).toBe(100);
    expect(body.minPriceMinor).toBe(1_500_000);
    expect(body.readiness.canPublish).toBe(true);
  });

  it("gives each event a unique slug and finds it by slug", async () => {
    const a = await create({ title: "Design Meetup" });
    const b = await create({ title: "Design Meetup" });
    expect(a.body.slug).toBe("design-meetup");
    expect(b.body.slug).toBe("design-meetup-2");
    const bySlug = await json(await call(routes.get, "design-meetup-2", { cookie: organiser }));
    expect(bySlug.body.id).toBe(b.body.id);
  });

  it("rejects bad input with field-level errors", async () => {
    const { status, body } = await create({ title: "x".repeat(80), currency: "EUR", startsLocal: "28/11/2030" });
    expect(status).toBe(400);
    expect(body.error.details.issues.map((i: { path: string }) => i.path).sort()).toEqual(["currency", "startsLocal", "title"]);
  });

  it("refuses an end before the start", async () => {
    const { status, body } = await create({ startsLocal: "2030-11-28T09:00", endsLocal: "2030-11-28T08:00" });
    expect(status).toBe(422);
    expect(body.error.code).toBe("ends_before_start");
  });
});

describe("update", () => {
  it("keeps ticket ids when sent back, adds and removes others", async () => {
    const { body: e } = await create({ tickets: [{ name: "A", priceMinor: 0, capacity: 10 }, { name: "B", priceMinor: 0, capacity: 10 }] });
    const [a] = e.tickets;
    const { body } = await json(
      await call(routes.update, e.id, {
        method: "PATCH",
        cookie: organiser,
        body: { tickets: [{ id: a.id, name: "A renamed", priceMinor: 500, capacity: 20 }, { name: "C", priceMinor: 0, capacity: null }] },
      }),
    );
    expect(body.tickets.map((t: { name: string }) => t.name)).toEqual(["A renamed", "C"]);
    expect(body.tickets[0].id).toBe(a.id);
    expect(body.capacity).toBeNull(); // one ticket is unlimited
  });

  it("keeps the wall time when only the time zone changes", async () => {
    const { body: e } = await create({ startsLocal: "2030-11-28T09:00", timezone: "Africa/Lagos" });
    const { body } = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { timezone: "Europe/London" } }));
    expect(body.startsLocal).toBe("2030-11-28T09:00");
    expect(body.startsAt).toBe("2030-11-28T09:00:00.000Z");
  });

  it("lets the slug follow the title while a draft", async () => {
    const { body: e } = await create({ title: "Old name" });
    const { body } = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { title: "New name" } }));
    expect(body.slug).toBe("new-name");
  });
});

describe("publish", () => {
  it("422 lists what is missing", async () => {
    const { body: e } = await create({ title: "Half done" });
    const { status, body } = await json(await call(routes.publish, e.id, { method: "POST", cookie: organiser }));
    expect(status).toBe(422);
    expect(body.error.code).toBe("event_not_ready");
    expect(body.error.details.missing).toEqual(["basics", "date", "venue", "tickets", "description"]);
  });

  it("publishes a complete event, then fixes its slug and refuses edits that break it", async () => {
    const { body: e } = await create({ ...COMPLETE, title: "Ready Summit" });
    const published = await json(await call(routes.publish, e.id, { method: "POST", cookie: organiser }));
    expect(published.status).toBe(200);
    expect(published.body).toMatchObject({ status: "published", phase: "live" });

    const renamed = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { title: "Renamed Summit" } }));
    expect(renamed.body.slug).toBe("ready-summit");

    const broken = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { venueName: "", tickets: [] } }));
    expect(broken.status).toBe(422);
    expect(broken.body.error.details.missing).toEqual(["venue", "tickets"]);
    // The refused edit was rolled back completely.
    const after = await json(await call(routes.get, e.id, { cookie: organiser }));
    expect(after.body.venueName).toBe("Landmark Centre");
    expect(after.body.tickets).toHaveLength(1);
  });

  it("only drafts can be deleted; published ones are archived", async () => {
    const { body: draft } = await create({ title: "Throwaway" });
    expect((await call(routes.remove, draft.id, { method: "DELETE", cookie: organiser })).status).toBe(204);
    expect((await call(routes.get, draft.id, { cookie: organiser })).status).toBe(404);

    const { body: e } = await create({ ...COMPLETE, title: "Keep Me" });
    await call(routes.publish, e.id, { method: "POST", cookie: organiser });
    const refused = await json(await call(routes.remove, e.id, { method: "DELETE", cookie: organiser }));
    expect(refused.body.error.code).toBe("archive_instead");
    const archived = await json(await call(routes.archive, e.id, { method: "POST", cookie: organiser }));
    expect(archived.body.phase).toBe("archived");
  });

  it("duplicates into a dateless draft with the same tickets", async () => {
    const { body: e } = await create({ ...COMPLETE, title: "Tech Mixer" });
    const { status, body } = await json(await call(routes.duplicate, e.id, { method: "POST", cookie: organiser }));
    expect(status).toBe(201);
    expect(body).toMatchObject({ title: "Tech Mixer (copy)", status: "draft", startsAt: null, venueName: "Landmark Centre" });
    expect(body.tickets.map((t: { name: string }) => t.name)).toEqual(["Early bird"]);
    expect(body.tickets[0].id).not.toBe(e.tickets[0].id);
  });
});

describe("lists", () => {
  it("filters by phase and search, with pagination", async () => {
    const past = await create({ ...COMPLETE, title: "Old Awards", startsLocal: "2020-01-10T18:00", endsLocal: "2020-01-10T22:00" });
    await call(routes.publish, past.body.id, { method: "POST", cookie: organiser });

    const phase = async (p: string) =>
      (await json(await routes.list(request(`/events?phase=${p}&limit=100`, { cookie: organiser })))).body.data.map((e: { title: string }) => e.title);
    expect(await phase("past")).toEqual(["Old Awards"]);
    expect(await phase("live")).toEqual(["Renamed Summit"]); // renamed in the publish test
    expect(await phase("archived")).toEqual(["Keep Me"]);
    expect(await phase("all")).not.toContain("Keep Me");

    const search = await json(await routes.list(request("/events?q=landmark&limit=100", { cookie: organiser })));
    expect(search.body.data.length).toBeGreaterThan(1);

    const page1 = await json(await routes.list(request("/events?limit=2", { cookie: organiser })));
    const page2 = await json(await routes.list(request(`/events?limit=2&cursor=${page1.body.nextCursor}`, { cookie: organiser })));
    const ids = [...page1.body.data, ...page2.body.data].map((e: { id: string }) => e.id);
    expect(new Set(ids).size).toBe(4);
  });
});

describe("access", () => {
  it("other workspaces can't see or change an event, by id or slug", async () => {
    const { body: e } = await create({ title: "Private Party" });
    expect((await call(routes.get, e.id, { cookie: outsider })).status).toBe(404);
    expect((await call(routes.get, e.slug, { cookie: outsider })).status).toBe(404);
    const patch = await call(routes.update, e.id, { method: "PATCH", cookie: outsider, body: { title: "Hacked" } });
    expect(patch.status).toBe(404);
    const list = await json(await routes.list(request("/events?limit=100", { cookie: outsider })));
    expect(list.body.data).toEqual([]);
  });

  it("door staff can read events but not create, change or publish them", async () => {
    const { body: e } = await create({ title: "Door Test" });
    expect((await call(routes.get, e.id, { cookie: doorStaff })).status).toBe(200);
    expect((await create({ title: "Nope" }, doorStaff)).status).toBe(403);
    expect((await call(routes.update, e.id, { method: "PATCH", cookie: doorStaff, body: { title: "Nope" } })).status).toBe(403);
    expect((await call(routes.publish, e.id, { method: "POST", cookie: doorStaff })).status).toBe(403);
  });
});
