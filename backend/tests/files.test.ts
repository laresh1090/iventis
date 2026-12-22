/**
 * Uploads end to end: pictures in and out, profile photos, workspace logos,
 * workspace defaults, and pictures used by events (covers, speakers).
 */
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import * as events from "../src/services/events.ts";
import * as files from "../src/services/files.ts";
import { dashboard } from "../src/services/dashboard.ts";
import { updateCurrent } from "../src/services/workspaces.ts";
import { MAX_UPLOAD_BYTES } from "../src/schemas/file.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c?: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  upload: handle(endpoints.uploadFile, async ({ ctx, query, request: r }) =>
    files.uploadFile(ctx, query.purpose, await files.readUpload(r)),
  ),
  get: handle(endpoints.getFile, async ({ params, response }) => {
    response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    return files.readFile(params.id);
  }),
  setAvatar: handle(endpoints.setAvatar, async ({ ctx, request: r }) => files.setAvatar(ctx, await files.readUpload(r))),
  removeAvatar: handle(endpoints.removeAvatar, ({ ctx }) => files.removeAvatar(ctx)),
  setLogo: handle(endpoints.setWorkspaceLogo, async ({ ctx, request: r }) => files.setLogo(ctx, await files.readUpload(r))),
  removeLogo: handle(endpoints.removeWorkspaceLogo, ({ ctx }) => files.removeLogo(ctx)),
  updateWorkspace: handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body)),
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  updateEvent: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  duplicate: handle(endpoints.duplicateEvent, ({ ctx, params }) => events.duplicateEvent(ctx, params.id)),
  dashboard: handle(endpoints.getDashboard, ({ ctx, query }) => dashboard(ctx, query.range)),
};

/** A picture of the given size, as a phone or laptop would send it. */
const picture = (width: number, height: number, format: "jpeg" | "png" = "jpeg") =>
  sharp({ create: { width, height, channels: 3, background: "#0E8F62" } })[format]().toBuffer();

/** Sends raw bytes, like the browser's fetch(url, { body: file }). */
function send(route: Route, path: string, bytes: Uint8Array | string, cookie?: string, method = "POST", type = "image/jpeg") {
  const headers = new Headers({ "content-type": type });
  if (cookie) headers.set("cookie", cookie);
  return route(new Request(`http://localhost:3000/api/v1${path}`, { method, headers, body: bytes as BodyInit }));
}

const json = async (res: Response) => ({ status: res.status, body: await res.json() });
const withId = (id: string) => ({ params: Promise.resolve({ id }) });

let organiser: string;
let doorStaff: string;
let outsider: string;
let organiserId: string;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  organiserId = o.id;
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-events");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const x = await signUp("Xena Outsider", "xena@example.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-events");
  outsider = x.cookie;
});

describe("uploading pictures", () => {
  it("re-encodes a cover as WebP, without metadata, and serves it to anyone with the link", async () => {
    const withGps = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#123456" } })
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1" } })
      .toBuffer();
    const { status, body } = await json(await send(routes.upload, "/files?purpose=cover", withGps, organiser));
    expect(status).toBe(201);
    expect(body).toMatchObject({ purpose: "cover", contentType: "image/webp", width: 1600, height: 900 });
    expect(body.ref).toBe(`file:${body.id}`);
    expect(body.url).toBe(`/api/v1/files/${body.id}`);

    // Logged out: still served (event pages, listings and emails show it).
    const res = await routes.get(request(`/files/${body.id}`), withId(body.id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const served = await sharp(new Uint8Array(await res.arrayBuffer())).metadata();
    expect(served.format).toBe("webp");
    expect(served.exif).toBeUndefined(); // the GPS position is gone
  });

  it("turns phone photos the right way up and keeps big covers at 2400 px", async () => {
    // Stored sideways (1000 × 800) with "rotate 90°" in its metadata: seen as 800 × 1000.
    const sideways = await sharp({ create: { width: 1000, height: 800, channels: 3, background: "#fff" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const turned = await json(await send(routes.upload, "/files?purpose=cover", sideways, organiser));
    expect(turned.body).toMatchObject({ width: 800, height: 1000 });

    const huge = await json(await send(routes.upload, "/files?purpose=cover", await picture(4000, 2000), organiser));
    expect(huge.body).toMatchObject({ width: 2400, height: 1200 });
  });

  it("crops speaker photos to a 512 px square", async () => {
    const { body } = await json(await send(routes.upload, "/files?purpose=speaker", await picture(900, 600, "png"), organiser));
    expect(body).toMatchObject({ purpose: "speaker", width: 512, height: 512 });
  });

  it("refuses pictures that are too small, not pictures, or too big", async () => {
    const small = await json(await send(routes.upload, "/files?purpose=cover", await picture(600, 300), organiser));
    expect(small.status).toBe(422);
    expect(small.body.error.code).toBe("image_too_small");
    expect(small.body.error.message).toContain("800 × 400");

    const text = await json(await send(routes.upload, "/files?purpose=cover", "<svg onload=alert(1)>", organiser, "POST", "image/png"));
    expect(text.status).toBe(415);
    expect(text.body.error.code).toBe("unsupported_image");

    const empty = await json(await send(routes.upload, "/files?purpose=cover", new Uint8Array(0), organiser));
    expect(empty.status).toBe(400);

    const big = await json(await send(routes.upload, "/files?purpose=cover", new Uint8Array(MAX_UPLOAD_BYTES + 1), organiser));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe("file_too_large");
  });

  it("checks who may upload, and the purpose", async () => {
    const bytes = await picture(1000, 600);
    expect((await send(routes.upload, "/files?purpose=cover", bytes)).status).toBe(401);
    expect((await send(routes.upload, "/files?purpose=cover", bytes, doorStaff)).status).toBe(403);
    expect((await send(routes.upload, "/files?purpose=avatar", bytes, organiser)).status).toBe(400);
  });

  it("answers 404 for unknown files and 400 for malformed ids", async () => {
    const unknown = "fil_aaaaaaaaaaaaaaaaaaaa";
    expect((await routes.get(request(`/files/${unknown}`), withId(unknown))).status).toBe(404);
    expect((await routes.get(request("/files/../../.env"), withId("../../.env"))).status).toBe(400);
  });
});

describe("profile photo and workspace logo", () => {
  it("sets, replaces (deleting the old one) and removes a profile photo", async () => {
    const first = await json(await send(routes.setAvatar, "/me/avatar", await picture(300, 300), organiser, "PUT"));
    expect(first.status).toBe(200);
    expect(first.body.image).toMatch(/^\/api\/v1\/files\/fil_/);
    const firstId = first.body.image.split("/").pop();

    const second = await json(await send(routes.setAvatar, "/me/avatar", await picture(400, 400), organiser, "PUT"));
    expect(second.body.image).not.toBe(first.body.image);
    expect((await routes.get(request(`/files/${firstId}`), withId(firstId))).status).toBe(404);

    const removed = await json(await routes.removeAvatar(request("/me/avatar", { method: "DELETE", cookie: organiser })));
    expect(removed).toEqual({ status: 200, body: { image: null } });
    expect(organiserId).toBeTruthy();
  });

  it("lets organisers set and remove the logo, not door staff", async () => {
    const set = await json(await send(routes.setLogo, "/workspaces/current/logo", await picture(200, 200), organiser, "PUT"));
    expect(set.status).toBe(200);
    expect(set.body.logo).toMatch(/^\/api\/v1\/files\/fil_/);
    expect((await send(routes.setLogo, "/workspaces/current/logo", await picture(200, 200), doorStaff, "PUT")).status).toBe(403);
    const removed = await json(await routes.removeLogo(request("/workspaces/current/logo", { method: "DELETE", cookie: organiser })));
    expect(removed.body.logo).toBeNull();
  });

  it("saves the workspace's time zone and currency, used by new events and the dashboard", async () => {
    const bad = await json(await routes.updateWorkspace(request("/workspaces/current", { method: "PATCH", cookie: organiser, body: { timezone: "Mars/Base" } })));
    expect(bad.status).toBe(400);
    const ok = await json(
      await routes.updateWorkspace(request("/workspaces/current", { method: "PATCH", cookie: organiser, body: { timezone: "Europe/London", currency: "GBP" } })),
    );
    expect(ok.body).toMatchObject({ timezone: "Europe/London", currency: "GBP" });

    const event = await json(await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "London meetup" } })));
    expect(event.body).toMatchObject({ timezone: "Europe/London", currency: "GBP" });
    const dash = await json(await routes.dashboard(request("/dashboard", { cookie: organiser })));
    expect(dash.body.timezone).toBe("Europe/London");

    // Put the defaults back for the tests below.
    await routes.updateWorkspace(request("/workspaces/current", { method: "PATCH", cookie: organiser, body: { timezone: "Africa/Lagos", currency: "NGN" } }));
  });
});

describe("pictures, speakers and sale dates on events", () => {
  let eventId: string;
  let cover: string;
  let photo: string;
  let foreign: string;

  beforeAll(async () => {
    cover = (await json(await send(routes.upload, "/files?purpose=cover", await picture(1200, 600), organiser))).body.ref;
    photo = (await json(await send(routes.upload, "/files?purpose=speaker", await picture(300, 300), organiser))).body.ref;
    foreign = (await json(await send(routes.upload, "/files?purpose=speaker", await picture(300, 300), outsider))).body.ref;
    const created = await json(
      await routes.createEvent(
        request("/events", {
          method: "POST",
          cookie: organiser,
          body: { title: "Design Meetup", startsLocal: "2030-05-10T18:00", endsLocal: "2030-05-10T21:00" },
        }),
      ),
    );
    eventId = created.body.id;
  });

  const patch = async (body: object) =>
    json(await routes.updateEvent(request(`/events/${eventId}`, { method: "PATCH", cookie: organiser, body }), withId(eventId)));

  it("uses an uploaded cover, and refuses another workspace's picture", async () => {
    expect((await patch({ cover })).body.cover).toBe(cover);
    const refused = await patch({ cover: foreign });
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe("file_not_found");
    expect((await patch({ cover: "file:fil_notreal" })).status).toBe(400);
  });

  it("saves speakers in order, keeps their ids, and copies them with the event", async () => {
    const saved = await patch({
      speakers: [
        { name: "Ngozi Eze", role: "Host · Lagos Founders", bio: null, photo },
        { name: "Marco Bianchi", role: "VP Product, Paystack", bio: "Builds payments.", photo: null },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.speakers).toHaveLength(2);
    expect(saved.body.speakers[0]).toMatchObject({ name: "Ngozi Eze", photo, photoUrl: `/api/v1/files/${photo.slice(5)}` });
    expect(saved.body.speakers[0].id).toMatch(/^spk_/);

    const [ngozi, marco] = saved.body.speakers;
    const reordered = await patch({ speakers: [{ ...marco }, { ...ngozi, role: "Host" }] });
    expect(reordered.body.speakers.map((s: { id: string }) => s.id)).toEqual([marco.id, ngozi.id]);
    expect(reordered.body.speakers[1].role).toBe("Host");

    const refused = await patch({ speakers: [{ name: "Spy", role: null, bio: null, photo: foreign }] });
    expect(refused.status).toBe(422);

    const copy = await json(await routes.duplicate(request(`/events/${eventId}/duplicate`, { method: "POST", cookie: organiser }), withId(eventId)));
    expect(copy.body.speakers.map((s: { name: string }) => s.name)).toEqual(["Marco Bianchi", "Ngozi Eze"]);
    expect(copy.body.speakers[0].id).not.toBe(marco.id);

    // An id from another event (or made up) is not reused: the speaker gets a new id, no clash.
    const borrowed = await patch({ speakers: [{ id: copy.body.speakers[0].id, name: "Borrowed", role: null, bio: null, photo: null }, { id: "spk_madeup", name: "Made up", role: null, bio: null, photo: null }] });
    expect(borrowed.status).toBe(200);
    expect(borrowed.body.speakers[0].id).not.toBe(copy.body.speakers[0].id);
    expect(borrowed.body.speakers[1].id).not.toBe("spk_madeup");
  });

  it("saves ticket sale dates in the event's time zone and says whether each ticket is on sale", async () => {
    const saved = await patch({
      tickets: [
        { name: "Early bird", priceMinor: 500_000, capacity: 50, salesStartLocal: "2026-01-01T09:00", salesEndLocal: "2026-02-01T23:59" },
        { name: "Regular", priceMinor: 900_000, capacity: 100, salesStartLocal: "2029-12-01T09:00", salesEndLocal: null },
        { name: "Door", priceMinor: 1_000_000, capacity: null },
      ],
    });
    expect(saved.status).toBe(200);
    const [early, regular, door] = saved.body.tickets;
    expect(early).toMatchObject({ salesStartLocal: "2026-01-01T09:00", salesEnd: "2026-02-01T22:59:00.000Z", saleState: "ended" });
    expect(regular).toMatchObject({ salesEndLocal: null, saleState: "scheduled" });
    expect(door).toMatchObject({ salesStart: null, salesEnd: null, saleState: "on_sale" });

    // Leaving the dates out keeps them.
    const kept = await patch({ tickets: saved.body.tickets.map(({ id, name, priceMinor, capacity }: Record<string, unknown>) => ({ id, name, priceMinor, capacity })) });
    expect(kept.body.tickets[0].salesStartLocal).toBe("2026-01-01T09:00");

    const backwards = await patch({
      tickets: [{ name: "Early bird", priceMinor: 0, capacity: 10, salesStartLocal: "2030-03-01T09:00", salesEndLocal: "2030-02-01T09:00" }],
    });
    expect(backwards.status).toBe(422);
    expect(backwards.body.error.code).toBe("sales_end_before_start");
  });
});
