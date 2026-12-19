/**
 * The API end to end: real route handlers, real login sessions, real test
 * database. Only the HTTP server itself is left out.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineEndpoint } from "../src/api/endpoint.ts";
import { endpoints, errors, handle } from "../src/api/index.ts";
import { getMe } from "../src/services/me.ts";
import { getCurrent, listForUser, updateCurrent } from "../src/services/workspaces.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

// The same route functions as frontend/src/app/api/v1/**/route.ts
const routes = {
  me: handle(endpoints.getMe, ({ ctx }) => getMe(ctx)),
  workspaces: handle(endpoints.listWorkspaces, ({ ctx, query }) => listForUser(ctx, query)),
  current: handle(endpoints.getCurrentWorkspace, ({ ctx }) => getCurrent(ctx)),
  update: handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body)),
};

let owner: { id: string; cookie: string };
let editor: { id: string; cookie: string };
let alphaId: string;
let betaId: string;

beforeAll(async () => {
  await resetDatabase();
  owner = await signUp("Olu Owner", "owner@example.test");
  alphaId = await createWorkspace(owner.cookie, "Alpha Events", "alpha-events");
  betaId = await createWorkspace(owner.cookie, "Beta Events", "beta-events"); // now current
  const e = await signUp("Ed Editor", "editor@example.test");
  await addMember(betaId, e.id, "editor");
  editor = { id: e.id, cookie: await signIn("editor@example.test") }; // new session after joining
});

const json = async (res: Response) => ({ status: res.status, body: await res.json() });

describe("login and context", () => {
  it("401 when logged out, with the standard error body and a request id", async () => {
    const res = await routes.me(request("/me"));
    const { status, body } = await json(res);
    expect(status).toBe(401);
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
  });

  it("refuses bearer tokens until the extension phase", async () => {
    const res = await routes.me(request("/me", { headers: { authorization: "Bearer abc" } }));
    expect(res.status).toBe(401);
  });

  it("GET /me returns the user, current workspace and permissions", async () => {
    const { status, body } = await json(await routes.me(request("/me", { cookie: owner.cookie })));
    expect(status).toBe(200);
    expect(body.user.email).toBe("owner@example.test");
    expect(body.workspace.id).toBe(betaId);
    expect(body.roles).toEqual(["organiser"]);
    expect(body.permissions.organization).toEqual(["update", "delete"]);
  });

  it("a new login starts in the user's first workspace", async () => {
    const { body } = await json(await routes.me(request("/me", { cookie: editor.cookie })));
    expect(body.workspace.id).toBe(betaId);
    expect(body.roles).toEqual(["editor"]);
  });

  it("X-Workspace-Id switches workspace; other people's workspaces are 403", async () => {
    const own = await routes.current(request("/workspaces/current", { cookie: owner.cookie, headers: { "x-workspace-id": alphaId } }));
    expect((await own.json()).slug).toBe("alpha-events");

    const foreign = await routes.current(request("/workspaces/current", { cookie: editor.cookie, headers: { "x-workspace-id": alphaId } }));
    expect(foreign.status).toBe(403);
    const missing = await routes.current(request("/workspaces/current", { cookie: editor.cookie, headers: { "x-workspace-id": "does-not-exist" } }));
    expect(await missing.json()).toMatchObject({ error: { message: (await foreign.json()).error.message } });
  });
});

describe("GET /workspaces (pagination)", () => {
  it("pages through the list with nextCursor", async () => {
    const first = await json(await routes.workspaces(request("/workspaces?limit=1", { cookie: owner.cookie })));
    expect(first.body.data.map((w: { slug: string }) => w.slug)).toEqual(["alpha-events"]);
    expect(first.body.nextCursor).toEqual(expect.any(String));

    const second = await json(
      await routes.workspaces(request(`/workspaces?limit=1&cursor=${first.body.nextCursor}`, { cookie: owner.cookie })),
    );
    expect(second.body.data).toHaveLength(1);
    expect(second.body.data[0]).toMatchObject({ slug: "beta-events", isCurrent: true, roles: ["organiser"] });
    expect(second.body.nextCursor).toBeNull();
  });

  it("400 for a bad limit or cursor", async () => {
    const tooBig = await json(await routes.workspaces(request("/workspaces?limit=500", { cookie: owner.cookie })));
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.details.issues[0].path).toBe("limit");
    const badCursor = await routes.workspaces(request("/workspaces?cursor=zzz", { cookie: owner.cookie }));
    expect(badCursor.status).toBe(400);
  });
});

describe("PATCH /workspaces/current", () => {
  it("updates and normalises the colour", async () => {
    const { status, body } = await json(
      await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: { name: "Beta Live", brandColor: "#1a2b3c" } })),
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: betaId, name: "Beta Live", brandColor: "#1A2B3C" });
  });

  it("400 lists every invalid and unknown field", async () => {
    const { status, body } = await json(
      await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: { slug: "Bad Slug", brandColor: "red", extra: 1 } })),
    );
    expect(status).toBe(400);
    expect(body.error.details.issues.map((i: { path: string }) => i.path)).toEqual(["slug", "brandColor", "extra"]);
  });

  it("400 for an empty body and for invalid JSON", async () => {
    expect((await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: {} }))).status).toBe(400);
    const broken = await json(await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: "{oops" })));
    expect(broken.body.error.code).toBe("invalid_json");
  });

  it("409 when the slug is taken", async () => {
    const { status, body } = await json(
      await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: { slug: "alpha-events" } })),
    );
    expect(status).toBe(409);
    expect(body.error.code).toBe("slug_taken");
  });

  it("403 for an editor", async () => {
    const res = await routes.update(request("/workspaces/current", { method: "PATCH", cookie: editor.cookie, body: { name: "Hijack" } }));
    expect(res.status).toBe(403);
    expect((await routes.current(request("/workspaces/current", { cookie: editor.cookie }))).status).toBe(200);
  });
});

describe("wrapper behaviour", () => {
  it("429 with Retry-After once the endpoint's limit is used up", async () => {
    const limited = handle(
      defineEndpoint({ id: "test.limited", method: "GET", path: "/t", summary: "t", tag: "Test", access: "user", rateLimit: { max: 2, window: 60 }, response: z.object({ ok: z.boolean() }) }),
      () => ({ ok: true }),
    );
    const statuses = [];
    let last: Response | undefined;
    for (let i = 0; i < 3; i++) {
      last = await limited(request("/t", { cookie: owner.cookie }));
      statuses.push(last.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(last!.headers.get("ratelimit-remaining")).toBe("0");
  });

  it("hides unexpected errors behind a generic 500 and logs them", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = handle(
      defineEndpoint({ id: "test.broken", method: "GET", path: "/t", summary: "t", tag: "Test", access: "public", response: z.object({}) }),
      () => {
        throw new Error("secret database detail");
      },
    );
    const { status, body } = await json(await broken(request("/t")));
    expect(status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("passes AppErrors through unchanged", async () => {
    const gone = handle(
      defineEndpoint({ id: "test.gone", method: "GET", path: "/t", summary: "t", tag: "Test", access: "public", response: z.object({}) }),
      () => {
        throw errors.notFound("thing_not_found", "Thing not found.");
      },
    );
    const { status, body } = await json(await gone(request("/t")));
    expect(status).toBe(404);
    expect(body.error).toMatchObject({ code: "thing_not_found", message: "Thing not found." });
  });

  it("fails loudly (outside production) when a handler breaks its response schema", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const drifted = handle(
      defineEndpoint({ id: "test.drift", method: "GET", path: "/t", summary: "t", tag: "Test", access: "public", response: z.object({ count: z.number() }) }),
      () => ({ count: "three" }) as unknown as { count: number },
    );
    expect((await drifted(request("/t"))).status).toBe(500);
    expect(String(log.mock.calls[0]?.[1])).toContain("does not match its schema");
    log.mockRestore();
  });
});
