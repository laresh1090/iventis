/**
 * The nightly checks (POST /pack-checks, GET /pack-checks/packs): only the
 * checker's token gets in, results are saved, the team is emailed only when
 * something is new (and when it works again), and the Sync page shows each
 * platform's latest form check.
 */
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { emailOutbox, packChecks } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import { assertCheckToken, checkPlan, saveChecks } from "../src/services/pack-checks.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import * as sync from "../src/services/sync.ts";
import { createWorkspace, request, resetDatabase, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const TOKEN = "checker-token-0123456789-abcdefghijklmnop";
const TEAM = "team@iventis.example";

const routes = {
  plan: handle(endpoints.packCheckPlan, async ({ request }) => {
    assertCheckToken(request.headers.get("x-check-token"));
    return checkPlan();
  }),
  report: handle(endpoints.packCheckReport, async ({ body, request }) => {
    assertCheckToken(request.headers.get("x-check-token"));
    return saveChecks(body);
  }),
  overview: handle(endpoints.syncOverview, ({ ctx }) => sync.syncOverview(ctx)),
};

const call = (route: Route, init: Parameters<typeof request>[1] & { bearer?: string } = {}) => {
  const { bearer, ...rest } = init;
  return route(request("/x", { ...rest, headers: { ...(rest.headers ?? {}), ...(bearer ? { "x-check-token": bearer } : {}) } }), {
    params: Promise.resolve({}),
  });
};
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

type Result = { site: string; page: string; pageName: string; outcome: string; summary: string; problems?: object[] };
let night = 0;
/** One night's run, a day after the last. */
const report = (results: Result[]) => {
  night += 1;
  const at = new Date(Date.UTC(2026, 11, 1 + night, 2, 0)).toISOString();
  return call(routes.report, {
    method: "POST",
    bearer: TOKEN,
    body: {
      startedAt: at,
      finishedAt: at,
      browser: "Chrome/143.0.7499.40",
      results: results.map((r) => ({ version: "2026-12-23.1", url: null, problems: [], ...r })),
    },
  }).then(json);
};
const tickets = (outcome: string, summary: string): Result => ({ site: "practice", page: "tickets", pageName: "Tickets", outcome, summary });
const basicsSame: Result = { site: "practice", page: "basics", pageName: "Basic info", outcome: "same", summary: "Every box took the sample event (5 boxes filled)." };
const teamEmails = () => db.select().from(emailOutbox).where(eq(emailOutbox.kind, "pack_check")).orderBy(desc(emailOutbox.createdAt));

let organiser: string;
const saved = { token: env.PACK_CHECK_TOKEN, team: env.TEAM_ALERT_EMAIL };

beforeAll(async () => {
  await resetDatabase();
  env.PACK_CHECK_TOKEN = TOKEN;
  env.TEAM_ALERT_EMAIL = TEAM;
  const files = await readPackFiles();
  await savePack(files.find((f) => f.file === "practice.json")!.pack!);
  organiser = (await signUp("Ngozi Okafor", "ngozi@example.test")).cookie;
  await createWorkspace(organiser, "Product Circle", "product-circle");
});

afterAll(() => {
  env.PACK_CHECK_TOKEN = saved.token;
  env.TEAM_ALERT_EMAIL = saved.team;
});

describe("who may call", () => {
  it("is switched off without PACK_CHECK_TOKEN, and refuses a wrong token", async () => {
    expect(() => assertCheckToken("anything", "")).toThrow(/aren't set up/);
    expect((await call(routes.plan)).status).toBe(401);
    expect((await call(routes.plan, { bearer: "not-the-token" })).status).toBe(401);
  });

  it("gives the checker the packs the extension is served", async () => {
    const { status, body } = await call(routes.plan, { bearer: TOKEN }).then(json);
    expect(status).toBe(200);
    expect(body.packs.map((p: { id: string }) => p.id)).toEqual(["practice"]);
    expect(body.packs[0].checks.pages.tickets).toBe("http://127.0.0.1:4600/create/tickets");
  });

  it("refuses results for a platform it doesn't know", async () => {
    const { status, body } = await report([{ ...basicsSame, site: "nowhere" }]);
    expect(status).toBe(422);
    expect(body.error.code).toBe("unknown_site");
  });
});

describe("a night's results", () => {
  it("saves every step and stays quiet when nothing changed", async () => {
    const { status, body } = await report([basicsSame, tickets("same", "Every box took the sample event (4 boxes filled).")]);
    expect(status).toBe(200);
    expect(body).toEqual({ saved: 2, emailed: false, alerts: [] });
    expect(await db.select().from(packChecks)).toHaveLength(2);
    expect(await teamEmails()).toHaveLength(0);
  });

  it("emails the team the night a step changes, with what to do", async () => {
    const changed = 'The box that was "Ticket name" is now "Ticket type".';
    const { body } = await report([basicsSame, { ...tickets("major", changed), problems: [{ field: "ticket-name", label: "Ticket name", reason: "changed" }] }]);
    expect(body.emailed).toBe(true);
    expect(body.alerts).toEqual([expect.objectContaining({ kind: "new", site: "practice", siteName: "Practice platform", page: "tickets", outcome: "major" })]);
    const [email] = await teamEmails();
    expect(email).toMatchObject({ to: TEAM, subject: "Practice platform changed its form: the Tickets step" });
    expect(email!.text).toContain(changed);
    expect(email!.text).toContain("refuses to fill this step");
  });

  it("doesn't email the same problem again the next night", async () => {
    const { body } = await report([basicsSame, tickets("major", 'The box that was "Ticket name" is now "Ticket type".')]);
    expect(body).toMatchObject({ emailed: false, alerts: [] });
    expect(await teamEmails()).toHaveLength(1);
  });

  it("shows the change on the Sync page, since the night it began", async () => {
    const { body } = await call(routes.overview, { cookie: organiser }).then(json);
    const practice = body.platforms.find((p: { id: string }) => p.id === "practice");
    expect(practice.check).toMatchObject({
      outcome: "major",
      changed: [{ page: "tickets", name: "Tickets", outcome: "major", since: "2026-12-04T02:00:00.000Z" }],
    });
    expect(practice.check.at).toBe("2026-12-05T02:00:00.000Z");
  });

  it("a night signed out is the checker's problem: emailed, but the Sync page keeps the last real result", async () => {
    const { body } = await report([
      { ...basicsSame, outcome: "signed-out", summary: "Practice platform asked to sign in." },
      { ...tickets("signed-out", "Practice platform asked to sign in.") },
    ]);
    expect(body.alerts.map((a: { outcome: string }) => a.outcome)).toEqual(["signed-out", "signed-out"]);
    const [email] = await teamEmails();
    expect(email!.subject).toBe("Nightly checks: 2 changes on the platforms");
    expect(email!.text).toContain("--sign-in");
    const overview = await call(routes.overview, { cookie: organiser }).then(json);
    expect(overview.body.platforms.find((p: { id: string }) => p.id === "practice").check.outcome).toBe("major");
  });

  it("says when a step works again", async () => {
    const { body } = await report([basicsSame, tickets("same", "Every box took the sample event (4 boxes filled).")]);
    expect(body.alerts.filter((a: { kind: string }) => a.kind === "fixed").map((a: { page: string }) => a.page)).toEqual(["basics", "tickets"]);
    const overview = await call(routes.overview, { cookie: organiser }).then(json);
    expect(overview.body.platforms.find((p: { id: string }) => p.id === "practice").check).toMatchObject({ outcome: "same", changed: [] });
  });

  it("leaves a step it couldn't open out of the comparison", async () => {
    const { body } = await report([basicsSame, tickets("not-checked", "Needs a draft event (CHECKS_DRAFTS).")]);
    expect(body).toMatchObject({ saved: 2, alerts: [] });
  });
});
