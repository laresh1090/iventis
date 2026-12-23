/**
 * The browser extension's API: connecting browsers (tokens), what a token may
 * and may not do, site packs, the listing source, reporting listings, the
 * activity log, recordings, and the ?src= channel on event pages.
 */
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { extensionTokens, membership, pageViews, registrations } from "../src/db/schema/index.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import * as sync from "../src/services/sync.ts";
import * as pages from "../src/services/pages.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  listEvents: handle(endpoints.listEvents, ({ ctx, query }) => events.listEvents(ctx, query)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  browsers: handle(endpoints.listBrowsers, ({ ctx }) => ext.listBrowsers(ctx)),
  disconnect: handle(endpoints.disconnectBrowser, ({ ctx, params }) => ext.disconnectBrowser(ctx, params.id)),
  disconnectSelf: handle(endpoints.disconnectSelf, ({ ctx }) => ext.disconnectSelf(ctx)),
  me: handle(endpoints.extensionMe, ({ ctx }) => ext.extensionMe(ctx)),
  sites: handle(endpoints.listSites, () => ext.listSites()),
  site: handle(endpoints.getSite, ({ params }) => ext.getSite(params.id)),
  events: handle(endpoints.extensionEvents, ({ ctx }) => ext.extensionEvents(ctx)),
  source: handle(endpoints.listingSource, ({ ctx, params, query }) => ext.listingSource(ctx, params.id, query.platform)),
  save: handle(endpoints.saveListing, ({ ctx, params, body }) => ext.saveListing(ctx, params.id, params.platform, body)),
  eventListings: handle(endpoints.eventListings, ({ ctx, params }) => ext.eventListings(ctx, params.id)),
  activity: handle(endpoints.listingActivity, ({ ctx, query }) => sync.listingActivityPage(ctx, query)),
  recording: handle(endpoints.uploadRecording, ({ ctx, body }) => ext.uploadRecording(ctx, body)),
  view: handle(endpoints.recordPageView, ({ params, query }) => pages.recordView(params.workspace, params.event, query.src)),
  register: handle(endpoints.registerOnPage, ({ params, body }) => pages.registerOnPage(params.workspace, params.event, body)),
};

type Init = Parameters<typeof request>[1] & { token?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request("/x", { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

let organiser: string;
let organiserId: string;
let doorStaff: string;
let other: string;
let workspaceId: string;
let otherWorkspaceId: string;
let token: string;
let eventId: string;
let draftId: string;

const report = (over: object = {}) => ({
  pageId: "basics",
  pageName: "Basic info",
  packVersion: "2026-12-22.1",
  at: new Date().toISOString(),
  drift: "none",
  driftSummary: "This step looks the same as when it was recorded.",
  filled: [{ field: "title", label: "Event title", value: "Listing Night" }],
  check: [{ field: "tags", label: "Tags", reason: "not-found" }],
  skipped: [],
  ...over,
});

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  organiser = o.cookie;
  organiserId = o.id;
  workspaceId = await createWorkspace(organiser, "List House", "list-house");
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const x = await signUp("Xena Other", "xena@example.test");
  other = x.cookie;
  otherWorkspaceId = await createWorkspace(other, "Other House", "other-house");

  // The practice platform's pack, exactly as shipped.
  const practice = (await readPackFiles()).find((f) => f.file === "practice.json")!.pack!;
  await savePack(practice);

  const base = {
    category: "meetup",
    format: "in_person",
    summary: "Build in public.",
    description: "First paragraph.\nSame paragraph.\n\nSecond <b>paragraph</b>.",
    timezone: "Africa/Lagos",
    venueName: "The Hall",
    address: "12 Admiralty Way",
    city: "Lagos",
    currency: "NGN",
    registrationForm: { phone: false, company: false },
  };
  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        ...base,
        title: "Listing Night",
        startsLocal: "2030-06-01T20:00",
        endsLocal: "2030-06-01T23:30",
        tags: ["ai", "fintech"],
        tickets: [
          { name: "Early bird", priceMinor: 450_000, capacity: 50 },
          { name: "Team", priceMinor: 0, capacity: 5, hidden: true },
        ],
      },
    }),
  );
  eventId = created.body.id;
  expect((await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
  const draft = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: { ...base, title: "Still a draft", startsLocal: "2030-07-01T10:00", tickets: [{ name: "Free", priceMinor: 0, capacity: null }] },
    }),
  );
  if (!draft.body.id) throw new Error(JSON.stringify(draft.body));
  draftId = draft.body.id;
});

describe("connecting a browser", () => {
  it("makes a token once and keeps only its hash", async () => {
    const res = await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome on Windows" } }));
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^ivx_[\w-]{64}$/);
    expect(res.body.workspace).toEqual({ id: workspaceId, name: "List House", slug: "list-house" });
    token = res.body.token;
    const [row] = await db.select().from(extensionTokens).where(eq(extensionTokens.id, res.body.id));
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);

    const list = await json(await call(routes.browsers, {}, { cookie: organiser }));
    expect(list.body).toEqual([expect.objectContaining({ id: res.body.id, label: "Chrome on Windows", lastUsedAt: null })]);
  });

  it("doesn't let door staff connect, or a token make another token", async () => {
    expect((await call(routes.connect, {}, { method: "POST", cookie: doorStaff, body: { label: "Phone" } })).status).toBe(403);
    const res = await json(await call(routes.connect, {}, { method: "POST", token, body: { label: "Sneaky" } }));
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("This endpoint needs the web app's login session, not a token.");
  });
});

describe("what a token can do", () => {
  it("works on extension endpoints and is pinned to its workspace", async () => {
    const me = await json(await call(routes.me, {}, { token, headers: { "x-workspace-id": otherWorkspaceId } }));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      user: { id: organiserId, name: "Ola Organiser" },
      workspace: { id: workspaceId, slug: "list-house" },
      canList: true,
      appUrl: "http://localhost:3000",
    });
  });

  it("is refused everywhere else", async () => {
    const res = await json(await call(routes.listEvents, {}, { token }));
    expect(res.status).toBe(401);
  });

  it("stops working when the person leaves the workspace", async () => {
    const x = await signUp("Temp Editor", "temp@example.test");
    await addMember(workspaceId, x.id, "editor");
    const cookie = await signIn("temp@example.test");
    const t = (await json(await call(routes.connect, {}, { method: "POST", cookie, body: { label: "Edge" } }))).body.token;
    expect((await call(routes.me, {}, { token: t })).status).toBe(200);
    await db.delete(membership).where(and(eq(membership.userId, x.id), eq(membership.organizationId, workspaceId)));
    expect((await call(routes.me, {}, { token: t })).status).toBe(403);
  });

  it("stops working when disconnected, from Settings or from the extension", async () => {
    const a = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Brave" } }))).body;
    expect((await call(routes.disconnect, { id: a.id }, { method: "DELETE", cookie: other })).status).toBe(404); // not theirs: nothing to see
    expect((await call(routes.disconnect, { id: a.id }, { method: "DELETE", cookie: organiser })).status).toBe(204);
    const gone = await json(await call(routes.me, {}, { token: a.token }));
    expect(gone).toMatchObject({ status: 401, body: { error: { code: "extension_token_invalid" } } });
    expect((await call(routes.disconnect, { id: a.id }, { method: "DELETE", cookie: organiser })).status).toBe(404);

    const b = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Edge" } }))).body;
    expect((await call(routes.disconnectSelf, {}, { method: "DELETE", token: b.token })).status).toBe(204);
    expect((await call(routes.me, {}, { token: b.token })).status).toBe(401);
    expect((await call(routes.disconnectSelf, {}, { method: "DELETE", cookie: organiser })).status).toBe(400);
  });
});

describe("site packs", () => {
  it("lists the platforms and serves a whole pack", async () => {
    const sites = await json(await call(routes.sites, {}, { token }));
    expect(sites.body).toEqual([expect.objectContaining({ id: "practice", name: "Practice platform", internal: true })]);
    const pack = await json(await call(routes.site, { id: "practice" }, { token }));
    expect(pack.body.fields.length).toBeGreaterThan(10);
    expect((await json(await call(routes.site, { id: "nowhere" }, { token }))).body.error.code).toBe("site_not_found");
  });
});

describe("events and the listing source", () => {
  it("lists events with why drafts can't be listed", async () => {
    const res = await json(await call(routes.events, {}, { token }));
    expect(res.body.map((e: { title: string; notReady: string | null }) => [e.title, e.notReady])).toEqual([
      ["Listing Night", null],
      ["Still a draft", "Publish it in Iventis first, so the listing can link to its page."],
    ]);
  });

  it("gives local dates, a tracked page link, public tickets and HTML", async () => {
    const res = await json(await call(routes.source, { id: eventId }, { token }));
    expect(res.status).toBe(400); // platform is required
    const ok = await json(
      await routes.source(new Request(`http://localhost:3000/api/v1/x?platform=practice`, { headers: { authorization: `Bearer ${token}` } }), {
        params: Promise.resolve({ id: eventId }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.body.event).toMatchObject({
      title: "Listing Night",
      startDate: "2030-06-01",
      startTime: "20:00",
      endDate: "2030-06-01",
      endTime: "23:30",
      startsAt: "2030-06-01T19:00:00.000Z",
      pageUrl: "http://localhost:3000/e/list-house/listing-night?src=practice",
      descriptionHtml: "<p>First paragraph.<br>Same paragraph.</p><p>Second &lt;b&gt;paragraph&lt;/b&gt;.</p>",
      isFree: false,
      capacity: 50,
      online: false,
    });
    expect(ok.body.tickets).toEqual([expect.objectContaining({ name: "Early bird", price: 4500, priceMinor: 450_000, free: false })]);
    expect(ok.body.organiser).toEqual({ name: "Ola Organiser", workspace: "List House" });

    const draft = await json(
      await routes.source(new Request(`http://localhost:3000/api/v1/x?platform=practice`, { headers: { authorization: `Bearer ${token}` } }), {
        params: Promise.resolve({ id: draftId }),
      }),
    );
    expect(draft.body.error.code).toBe("event_not_ready");
  });
});

describe("reporting a listing", () => {
  const save = (body: object, auth: Init = { token }) =>
    call(routes.save, { id: eventId, platform: "practice" }, { method: "PUT", body, ...auth }).then(json);

  it("must start before anything else", async () => {
    expect((await save({ event: "filled", packVersion: "2026-12-22.1", report: report() })).body.error.code).toBe("listing_not_started");
    expect((await save({ event: "filled", packVersion: "x" })).status).toBe(400); // no report
    expect((await save({ event: "published", packVersion: "x" })).status).toBe(400); // no url or id
  });

  it("goes filling -> live, keeps the report and logs each step", async () => {
    expect((await save({ event: "started", packVersion: "2026-12-22.1" })).body).toMatchObject({ status: "filling", platformName: "Practice platform" });
    const filled = await save({ event: "filled", packVersion: "2026-12-22.1", report: report() });
    expect(filled.body).toMatchObject({ status: "filling", toCheck: 1 });
    const live = await save({ event: "published", packVersion: "2026-12-22.1", url: "http://127.0.0.1:4600/e/100001", externalId: "100001" });
    expect(live.body).toMatchObject({ status: "live", url: "http://127.0.0.1:4600/e/100001", externalId: "100001" });
    expect(live.body.publishedAt).not.toBeNull();

    // Opening a live listing again (to edit it) keeps it live, even if a step has changed.
    expect((await save({ event: "started", packVersion: "2026-12-22.1" })).body.status).toBe("live");
    const blocked = await save({ event: "blocked", packVersion: "2026-12-22.1", report: report({ drift: "major", driftSummary: 'The box that was "Event title" is now "Name".', filled: [] }) });
    expect(blocked.body).toMatchObject({ status: "live", lastError: 'The box that was "Event title" is now "Name".' });

    const listed = await json(await call(routes.eventListings, { id: eventId }, { cookie: organiser }));
    expect(listed.body).toEqual([expect.objectContaining({ platform: "practice", status: "live" })]);
    const activity = await json(await call(routes.activity, {}, { cookie: organiser }));
    expect(activity.body.map((a: { message: string }) => a.message)).toEqual([
      `Didn't fill Basic info: Practice platform changed this step (The box that was "Event title" is now "Name".)`,
      "Opened Practice platform to list the event",
      "Published on Practice platform",
      "Filled 1 box on Basic info, 1 to check",
      "Opened Practice platform to list the event",
    ]);
    expect(activity.body[0]).toMatchObject({ eventTitle: "Listing Night", actor: "Ola Organiser" });
  });

  it("can't start a draft, and door staff can't report", async () => {
    const res = await call(routes.save, { id: draftId, platform: "practice" }, { method: "PUT", token, body: { event: "started", packVersion: "x" } }).then(json);
    expect(res.body.error.code).toBe("event_not_ready");
    expect((await save({ event: "started", packVersion: "x" }, { cookie: doorStaff })).status).toBe(403);
  });
});

describe("recordings", () => {
  it("keeps a valid recording and refuses junk", async () => {
    const recording = {
      schema: 1,
      recorderVersion: "1.0.0",
      host: "www.example.test",
      startUrl: "https://www.example.test/create",
      startedAt: "2026-12-22T10:00:00Z",
      finishedAt: null,
      pages: [{ url: "https://www.example.test/create", title: "Create", heading: "Basic info", capturedAt: "2026-12-22T10:00:01Z", controlCount: 0, controls: [] }],
      success: null,
    };
    const res = await json(await call(routes.recording, {}, { method: "POST", token, body: recording }));
    expect(res).toMatchObject({ status: 201, body: { id: expect.stringMatching(/^rec_/), pages: 1 } });
    expect((await call(routes.recording, {}, { method: "POST", token, body: { schema: 1 } })).status).toBe(400);
  });
});

describe("channels (?src=) on event pages", () => {
  it("counts visits per channel and remembers where a guest came from", async () => {
    const where = { workspace: "list-house", event: "listing-night" };
    const view = (q: string) =>
      routes.view(new Request(`http://localhost:3000/api/v1/x${q}`, { method: "POST" }), { params: Promise.resolve(where) });
    expect((await view("?src=practice")).status).toBe(204);
    await view("?src=practice");
    await view("");
    await view("?src=<script>"); // nonsense counts as a direct visit, never an error
    const rows = await db.select().from(pageViews).where(eq(pageViews.eventId, eventId));
    expect(Object.fromEntries(rows.map((r) => [r.channel, r.views]))).toEqual({ practice: 2, "": 2 });

    // Registering: a free event (paid tickets need Paystack, covered in payments.test.ts).
    const free = await json(
      await call(routes.createEvent, {}, {
        method: "POST",
        cookie: organiser,
        body: { title: "Free Night", category: "meetup", format: "online", summary: "s", description: "d", startsLocal: "2030-08-01T18:00", timezone: "Africa/Lagos", currency: "NGN", registrationForm: { phone: false, company: false }, tickets: [{ name: "Free", priceMinor: 0, capacity: null }] },
      }),
    );
    await call(routes.publish, { id: free.body.id }, { method: "POST", cookie: organiser });
    const reg = (email: string, src?: string) =>
      call(routes.register, { workspace: "list-house", event: "free-night" }, {
        method: "POST",
        headers: { "x-real-ip": `10.9.0.${email.length}` },
        body: { ticketTypeId: free.body.tickets[0].id, name: "Guest", email, ...(src === undefined ? {} : { src }) },
      }).then(json);
    expect((await reg("a@example.test", "practice")).body.status).toBe("registered");
    expect((await reg("bb@example.test", "NOT a channel!")).body.status).toBe("registered");
    expect((await reg("ccc@example.test")).body.status).toBe("registered");
    const regs = await db.select({ channel: registrations.channel }).from(registrations).where(eq(registrations.eventId, free.body.id));
    expect(regs.map((r) => r.channel ?? "direct").sort()).toEqual(["direct", "direct", "practice"]);
  });
});


describe("the cover sent to platforms", () => {
  it("is an address the extension can download: uploaded, from the library, or the https address given", () => {
    expect(ext.coverAddress("file:fil_abcdefghij0123456789")).toMatch(/\/api\/v1\/files\/fil_abcdefghij0123456789$/);
    expect(ext.coverAddress("library:meetup-audience")).toMatch(/\/covers\/meetup-audience$/);
    expect(ext.coverAddress("https://images.example.com/cover.jpg")).toBe("https://images.example.com/cover.jpg");
    expect(ext.coverAddress("http://insecure.example.com/x.jpg")).toBeNull();
    expect(ext.coverAddress("library:../etc")).toBeNull();
    expect(ext.coverAddress(null)).toBeNull();
  });
});
