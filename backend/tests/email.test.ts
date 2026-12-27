/**
 * Slice 21, sending email: the job queue, sending through Iventis's or the
 * organiser's own Brevo (against a stand-in Brevo, fake-brevo.ts), retries,
 * a key Brevo stops accepting, unsubscribe links, delivery reports, bounces
 * and complaints, and who may change the settings.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailAccounts, emailEvents, emailOutbox, emailSuppressions, jobs, rateLimit } from "../src/db/schema/index.ts";
import { deliverJob, sendEmail } from "../src/email/index.ts";
import { pullEvents } from "../src/email/events.ts";
import { readUnsubscribeToken, unsubscribePageUrl, unsubscribeToken } from "../src/email/unsubscribe.ts";
import { env } from "../src/env.ts";
import { claim, enqueue, PermanentJobError, RETRY_MINUTES, runDue } from "../src/jobs/queue.ts";
import { enqueueSchedules, slotStart } from "../src/jobs/worker.ts";
import { newId } from "../src/lib/id.ts";
import * as settings from "../src/services/email-settings.ts";
import * as unsub from "../src/services/unsubscribe.ts";
import { fakeBrevo, IVENTIS_KEY, ORGANISER_KEY } from "./fake-brevo.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  settings: handle(endpoints.getEmailSettings, ({ ctx }) => settings.getEmailSettings(ctx)),
  connect: handle(endpoints.connectBrevo, ({ ctx, body }) => settings.connectBrevo(ctx, body)),
  senders: handle(endpoints.listBrevoSenders, ({ ctx }) => settings.listBrevoSenders(ctx)),
  update: handle(endpoints.updateEmailSender, ({ ctx, body }) => settings.updateEmailSender(ctx, body)),
  disconnect: handle(endpoints.disconnectBrevo, ({ ctx }) => settings.disconnectBrevo(ctx)),
  test: handle(endpoints.sendTestEmail, ({ ctx }) => settings.sendTestEmail(ctx)),
  log: handle(endpoints.emailLog, ({ ctx, query }) => settings.emailLog(ctx, query.limit)),
  unsubState: handle(endpoints.getUnsubscribe, ({ params }) => unsub.getUnsubscribe(params.token)),
  unsubscribe: handle(endpoints.unsubscribe, ({ params }) => unsub.unsubscribe(params.token)),
  resubscribe: handle(endpoints.resubscribe, ({ params }) => unsub.resubscribe(params.token)),
};

const call = (route: Route, params: Record<string, string> = {}, init: Parameters<typeof request>[1] = {}) =>
  route(request("/x", init), { params: Promise.resolve(params) }).then(async (res) => ({ status: res.status, body: res.status === 204 ? null : await res.json() }));

const brevo = fakeBrevo();
let cookie: string;
let doorCookie: string;
let workspaceId: string;
let otherWorkspaceId: string;

const outboxRow = async (id: string) => (await db.select().from(emailOutbox).where(eq(emailOutbox.id, id)))[0]!;
const ticket = (to: string, ws = workspaceId) =>
  sendEmail({ kind: "ticket", workspaceId: ws, to, subject: "Your ticket: Lagos Founders Meetup #15", text: "Hi Amara, you're registered." });
// Linking is rate limited (10 in 10 minutes per person): connect() starts from a clean count.
const connect = async (apiKey = ORGANISER_KEY, extra: object = {}) => {
  await db.delete(rateLimit);
  return call(routes.connect, {}, { method: "PUT", cookie, body: { apiKey, ...extra } });
};

beforeAll(async () => {
  await brevo.start();
  await resetDatabase();
  const o = await signUp("Ngozi Eze", "ngozi@example.test");
  cookie = o.cookie;
  workspaceId = await createWorkspace(cookie, "Lagos Founders Meetup", "lagos-founders");
  const d = await signUp("Tunde Bakare", "tunde@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorCookie = await signIn("tunde@example.test");
  const other = await signUp("Chidi Okeke", "chidi@example.test");
  otherWorkspaceId = await createWorkspace(other.cookie, "Abuja Design Week", "abuja-design");
});

afterAll(async () => {
  env.EMAIL_TRANSPORT = "outbox";
  await brevo.stop();
});

// ------------------------------------------------------------ the job queue

describe("Job queue", () => {
  beforeEach(async () => {
    await db.delete(jobs);
  });

  it("runs a job once, and a dedupe key adds it only once", async () => {
    const seen: string[] = [];
    expect(await enqueue("t.say", { word: "hello" }, { dedupeKey: "say-once" })).toMatch(/^job_/);
    expect(await enqueue("t.say", { word: "again" }, { dedupeKey: "say-once" })).toBeNull();
    expect(await runDue({ "t.say": async (p) => void seen.push(String(p.word)) })).toBe(1);
    expect(await runDue({ "t.say": async (p) => void seen.push(String(p.word)) })).toBe(0);
    expect(seen).toEqual(["hello"]);
    const [row] = await db.select().from(jobs);
    expect(row).toMatchObject({ status: "done", attempts: 1 });
  });

  it("waits for run_at, retries a failure later, and fails for good after max attempts", async () => {
    const t0 = new Date("2026-12-27T10:00:00Z");
    await enqueue("t.flaky", {}, { runAt: new Date("2026-12-27T10:05:00Z"), maxAttempts: 3 });
    const boom = { "t.flaky": async () => { throw new Error("Brevo is down"); } };
    expect(await runDue(boom, { now: () => t0 })).toBe(0); // not due yet
    const at = (m: number) => () => new Date(Date.parse("2026-12-27T10:05:00Z") + m * 60_000);
    expect(await runDue(boom, { now: at(0) })).toBe(1);
    let [row] = await db.select().from(jobs);
    expect(row).toMatchObject({ status: "queued", attempts: 1, lastError: "Brevo is down" });
    expect(row!.runAt.getTime() - at(0)().getTime()).toBe(RETRY_MINUTES[0]! * 60_000);
    expect(await runDue(boom, { now: at(0.5) })).toBe(0); // the retry isn't due yet
    expect(await runDue(boom, { now: at(1) })).toBe(1);
    expect(await runDue(boom, { now: at(7) })).toBe(1);
    [row] = await db.select().from(jobs);
    expect(row).toMatchObject({ status: "failed", attempts: 3 });
  });

  it("fails at once on a permanent error or an unknown kind", async () => {
    await enqueue("t.bad", {});
    await enqueue("t.unknown", {});
    await runDue({ "t.bad": async () => { throw new PermanentJobError("no sender"); } });
    const rows = await db.select().from(jobs);
    expect(rows.map((r) => [r.kind, r.status, r.attempts]).sort()).toEqual([["t.bad", "failed", 1], ["t.unknown", "failed", 1]]);
    expect(rows.find((r) => r.kind === "t.unknown")!.lastError).toContain("No handler");
  });

  it("gives a job back when its worker died (lock expired), never to two workers at once", async () => {
    await enqueue("t.slow", {});
    const t = new Date();
    const first = await claim(5, t);
    expect(first).toHaveLength(1);
    expect(await claim(5, t)).toHaveLength(0); // locked
    const later = new Date(t.getTime() + 11 * 60_000); // past LOCK_MINUTES
    const again = await claim(5, later);
    expect(again.map((j) => j.id)).toEqual(first.map((j) => j.id));
    expect(again[0]!.attempts).toBe(2);
  });

  it("enqueues each schedule once per slot, however often the worker ticks", async () => {
    expect(slotStart({ kind: "x", everyMinutes: 10 }, new Date("2026-12-27T10:27:41Z")).toISOString()).toBe("2026-12-27T10:20:00.000Z");
    expect(slotStart({ kind: "x", dailyAtUtc: { hour: 1, minute: 0 } }, new Date("2026-12-27T00:30:00Z")).toISOString()).toBe("2026-12-26T01:00:00.000Z");
    expect(slotStart({ kind: "x", dailyAtUtc: { hour: 1, minute: 0 } }, new Date("2026-12-27T01:00:00Z")).toISOString()).toBe("2026-12-27T01:00:00.000Z");
    const now = new Date("2026-12-27T10:27:41Z");
    expect(await enqueueSchedules(now)).toBe(3);
    expect(await enqueueSchedules(new Date("2026-12-27T10:29:59Z"))).toBe(0);
    expect(await enqueueSchedules(new Date("2026-12-27T10:30:00Z"))).toBe(1); // the next email.events slot
    const keys = (await db.select({ k: jobs.dedupeKey }).from(jobs)).map((r) => r.k).sort();
    expect(keys).toEqual([
      "email.events@2026-12-27T10:20:00.000Z",
      "email.events@2026-12-27T10:30:00.000Z",
      "ivy.watch@2026-12-27T01:00:00.000Z",
      "jobs.cleanup@2026-12-27T03:30:00.000Z",
    ]);
  });
});

// ------------------------------------------------------------ outbox (development)

describe("Outbox transport", () => {
  it("saves a guest's ticket without sending it, marked with its workspace", async () => {
    env.EMAIL_TRANSPORT = "outbox";
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({
      status: "outbox",
      via: "outbox",
      category: "transactional",
      workspaceId,
      from: "Lagos Founders Meetup via Iventis <hello@iventis.example>",
    });
    expect(brevo.sent).toHaveLength(0);
  });
});

// ------------------------------------------------------------ real sending (stand-in Brevo)

describe("Sending through Brevo", () => {
  beforeAll(() => {
    env.EMAIL_TRANSPORT = "brevo";
  });
  beforeEach(async () => {
    brevo.reset();
    await db.delete(jobs);
    await db.delete(emailSuppressions);
    await db.delete(emailAccounts);
  });

  it("sends Iventis's own emails from Iventis's account", async () => {
    const id = await sendEmail({ kind: "invitation", to: "Daniel@Example.test", subject: "Join Lagos Founders Meetup", text: "You're invited.", action: { label: "Accept", url: "http://localhost:3000/accept" } });
    const row = await outboxRow(id);
    expect(row).toMatchObject({ status: "sent", via: "iventis", to: "daniel@example.test", attempts: 1 });
    expect(row.providerMessageId).toBe(brevo.sent[0]!.messageId);
    expect(brevo.sent[0]).toMatchObject({ key: IVENTIS_KEY, sender: { name: "Iventis", email: "hello@iventis.example" }, subject: "Join Lagos Founders Meetup" });
    expect(brevo.sent[0]!.textContent).toContain("Accept: http://localhost:3000/accept");
    expect(brevo.sent[0]!.headers).toBeUndefined(); // no unsubscribe on account emails
  });

  it("sends a guest's ticket as '<Workspace> via Iventis' until the organiser links Brevo", async () => {
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent", via: "iventis" });
    expect(brevo.sent[0]!.sender).toEqual({ name: "Lagos Founders Meetup via Iventis", email: "hello@iventis.example" });
    expect(brevo.sent[0]!.htmlContent).toContain("Lagos Founders Meetup");
  });

  it("links an organiser's Brevo: checks the key and sender, stores the key encrypted", async () => {
    expect(JSON.stringify((await connect("xsmtpsib-abcdefabcdefabcdefabcdefabcdef")).body.error)).toContain("SMTP key");
    const wrong = await connect(`xkeysib-${"1".repeat(64)}-NotARealKey00000`);
    expect(wrong).toMatchObject({ status: 422, body: { error: { code: "brevo_key_rejected" } } });
    brevo.options.ipBlocked = ORGANISER_KEY;
    expect((await connect()).body.error.code).toBe("brevo_ip_blocked");
    brevo.options.ipBlocked = null;
    expect((await connect(ORGANISER_KEY, { senderEmail: "new@lagosfounders.example" })).body.error.code).toBe("brevo_sender_not_verified");

    const ok = await connect(ORGANISER_KEY, { replyTo: "ngozi@lagosfounders.example" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      transport: "brevo",
      brevo: {
        keyLast4: "0Key",
        accountEmail: "ngozi@lagosfounders.example",
        sender: { name: "Lagos Founders", email: "hello@lagosfounders.example" },
        replyTo: "ngozi@lagosfounders.example",
        status: "ok",
      },
    });
    const [stored] = await db.select().from(emailAccounts).where(eq(emailAccounts.workspaceId, workspaceId));
    expect(stored!.apiKey).toMatch(/^v1\./);
    expect(stored!.apiKey).not.toContain("xkeysib");
    expect(JSON.stringify((await call(routes.settings, {}, { cookie })).body)).not.toContain(ORGANISER_KEY);
    expect((await call(routes.senders, {}, { cookie })).body).toEqual({ senders: [{ name: "Lagos Founders", email: "hello@lagosfounders.example" }] });
  });

  it("refuses a Brevo account with no verified sender", async () => {
    brevo.options.senders.set(IVENTIS_KEY + "x", []);
    brevo.options.keys.add(`xkeysib-${"2".repeat(64)}-NoSendersYet0000`);
    const r = await connect(`xkeysib-${"2".repeat(64)}-NoSendersYet0000`);
    expect(r).toMatchObject({ status: 422, body: { error: { code: "brevo_no_sender" } } });
  });

  it("sends guests' emails from the organiser's own account, sender and reply-to once linked", async () => {
    await connect(ORGANISER_KEY, { replyTo: "ngozi@lagosfounders.example" });
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent", via: "workspace", from: "Lagos Founders <hello@lagosfounders.example>" });
    expect(brevo.sent[0]).toMatchObject({ key: ORGANISER_KEY, sender: { email: "hello@lagosfounders.example" }, replyTo: { email: "ngozi@lagosfounders.example" } });
    // another workspace is not affected
    await ticket("bola@example.test", otherWorkspaceId);
    expect(brevo.sent[1]).toMatchObject({ key: IVENTIS_KEY, sender: { name: "Abuja Design Week via Iventis" } });
  });

  it("sends the organiser a test email and changes the sender only to a verified one", async () => {
    await connect();
    const t = await call(routes.test, {}, { method: "POST", cookie });
    expect(t.body.email).toMatchObject({ kind: "test", to: "ngozi@example.test", status: "sent", via: "workspace", subject: "Test email from Lagos Founders Meetup" });
    brevo.options.senders.get(ORGANISER_KEY)![1]!.active = true;
    const u = await call(routes.update, {}, { method: "PATCH", cookie, body: { senderEmail: "new@lagosfounders.example", replyTo: "" } });
    expect(u.body.brevo).toMatchObject({ sender: { email: "new@lagosfounders.example" }, replyTo: null });
    brevo.options.senders.get(ORGANISER_KEY)![1]!.active = false;
    expect((await call(routes.update, {}, { method: "PATCH", cookie, body: { senderEmail: "new@lagosfounders.example" } })).body.error.code).toBe("brevo_sender_not_verified");
  });

  it("retries in the background while Brevo is down, then sends", async () => {
    brevo.options.downFor = 2;
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "queued", attempts: 1, lastError: "Service temporarily unavailable" });
    const [job] = await db.select().from(jobs);
    expect(job).toMatchObject({ kind: "email.send", payload: { outboxId: id } });
    const later = (m: number) => () => new Date(Date.now() + m * 60_000);
    await runDue({ "email.send": deliverJob }, { now: later(2) }); // still down: retried later
    expect(await outboxRow(id)).toMatchObject({ status: "queued", attempts: 2 });
    await runDue({ "email.send": deliverJob }, { now: later(10) });
    expect(await outboxRow(id)).toMatchObject({ status: "sent", attempts: 3, lastError: null });
    expect(brevo.sent).toHaveLength(1);
    expect((await db.select().from(jobs))[0]!.status).toBe("done");
  });

  it("marks an email Brevo rejects as failed, with Brevo's reason", async () => {
    brevo.options.rejectSend = "email is not valid in to";
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "failed", lastError: "email is not valid in to" });
    expect(await db.select().from(jobs)).toHaveLength(0);
  });

  it("falls back to Iventis when Brevo stops accepting the organiser's key, and says so in Settings", async () => {
    await connect();
    brevo.options.keys.delete(ORGANISER_KEY); // the organiser deleted the key in Brevo
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent", via: "iventis", from: "Lagos Founders Meetup via Iventis <hello@iventis.example>" });
    const s = (await call(routes.settings, {}, { cookie })).body;
    expect(s.brevo).toMatchObject({ status: "broken", problem: "Key not found" });
    // Reconnecting with a working key makes it "ok" again.
    brevo.options.keys.add(ORGANISER_KEY);
    expect((await connect()).body.brevo.status).toBe("ok");
  });

  it("lets only someone who can change the workspace link Brevo", async () => {
    const r = await call(routes.connect, {}, { method: "PUT", cookie: doorCookie, body: { apiKey: ORGANISER_KEY } });
    expect(r.status).toBe(403);
    await connect();
    expect((await call(routes.disconnect, {}, { method: "DELETE", cookie })).body).toMatchObject({ brevo: null });
    expect((await call(routes.senders, {}, { cookie })).body.error.code).toBe("brevo_not_connected");
  });

  it("shows the workspace's delivery log, newest first, never another workspace's", async () => {
    await ticket("first@example.test");
    await ticket("second@example.test");
    await ticket("elsewhere@example.test", otherWorkspaceId);
    const log = (await call(routes.log, {}, { cookie })).body.emails as { to: string; status: string }[];
    expect(log.slice(0, 2).map((e) => e.to)).toEqual(["second@example.test", "first@example.test"]);
    expect(log.some((e) => e.to === "elsewhere@example.test")).toBe(false);
  });
});

// ------------------------------------------------------------ unsubscribe

describe("Unsubscribe links", () => {
  beforeAll(async () => {
    await db.insert(contacts).values({ id: newId("con"), workspaceId, email: "kemi@example.test", name: "Kemi Adebayo", firstSource: "page" });
  });

  it("signs the link so nobody can unsubscribe someone else by editing it", () => {
    const token = unsubscribeToken(workspaceId, "Kemi@Example.test");
    expect(readUnsubscribeToken(token)).toEqual({ workspaceId, email: "kemi@example.test" });
    const [p, s] = token.split(".");
    const forged = `${Buffer.from(`${workspaceId}|tolu@example.test`).toString("base64url")}.${s}`;
    expect(readUnsubscribeToken(forged)).toBeNull();
    expect(readUnsubscribeToken(`${p}.AAAA`)).toBeNull();
    expect(unsubscribePageUrl(token)).toBe(`http://localhost:3000/u/${token}`);
  });

  it("unsubscribes, undoes, and answers 404 for a changed link", async () => {
    const token = unsubscribeToken(workspaceId, "kemi@example.test");
    expect((await call(routes.unsubState, { token })).body).toEqual({ workspaceName: "Lagos Founders Meetup", email: "ke**@example.test", unsubscribed: false });
    // a mail app's one-click POST
    const one = await routes.unsubscribe(
      new Request("http://localhost:3000/api/v1/x", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }),
      { params: Promise.resolve({ token }) },
    );
    expect(one.status).toBe(200);
    const [c] = await db.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.email, "kemi@example.test")));
    expect(c!.unsubscribedAt).not.toBeNull();
    expect((await call(routes.resubscribe, { token }, { method: "POST" })).body.unsubscribed).toBe(false);
    expect((await call(routes.unsubState, { token: token.slice(0, -3) + "abc" })).status).toBe(404);
  });

  it("still sends an unsubscribed guest their ticket", async () => {
    env.EMAIL_TRANSPORT = "brevo";
    brevo.reset();
    await call(routes.unsubscribe, { token: unsubscribeToken(workspaceId, "kemi@example.test") }, { method: "POST" });
    const id = await ticket("kemi@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent" });
  });
});

// ------------------------------------------------------------ delivery reports

describe("Delivery reports from Brevo", () => {
  beforeAll(() => {
    env.EMAIL_TRANSPORT = "brevo";
  });
  beforeEach(async () => {
    brevo.reset();
    await db.delete(emailSuppressions);
    await db.delete(emailAccounts);
    expect((await connect()).status).toBe(200);
  });

  it("records delivered, opened and clicked once, however often it pulls", async () => {
    const id = await ticket("amara@example.test");
    const msg = (await outboxRow(id)).providerMessageId!;
    brevo.report(msg, "delivered", { date: "2026-12-27T10:00:05Z" });
    brevo.report(msg, "opened", { date: "2026-12-27T10:12:00Z" });
    brevo.report(msg, "clicks", { date: "2026-12-27T10:12:30Z", link: "http://localhost:3000/t/abc" });
    brevo.report(msg, "requests"); // not one we keep
    const r = await pullEvents(new Date());
    expect(r).toMatchObject({ events: 3, failed: 0 });
    expect(r.accounts).toBe(2); // Iventis's own, and the organiser's
    expect((await pullEvents(new Date())).events).toBe(0);
    const row = await outboxRow(id);
    expect(row).toMatchObject({ status: "delivered" });
    expect(row.deliveredAt!.toISOString()).toBe("2026-12-27T10:00:05.000Z");
    expect(row.openedAt!.toISOString()).toBe("2026-12-27T10:12:00.000Z");
    expect(row.clickedAt!.toISOString()).toBe("2026-12-27T10:12:30.000Z");
    const evs = await db.select().from(emailEvents).where(eq(emailEvents.outboxId, id));
    expect(evs.map((e) => e.type).sort()).toEqual(["clicked", "delivered", "opened"]);
    expect(evs.find((e) => e.type === "clicked")!.detail).toBe("http://localhost:3000/t/abc");
  });

  it("stops writing to an address that bounced for good, from any account", async () => {
    const id = await ticket("nobody@example.test");
    brevo.report((await outboxRow(id)).providerMessageId!, "hardBounces", { reason: "550 5.1.1 user unknown" });
    await pullEvents(new Date());
    expect(await outboxRow(id)).toMatchObject({ status: "bounced" });
    expect(await db.select().from(emailSuppressions)).toEqual([
      expect.objectContaining({ scope: workspaceId, email: "nobody@example.test", reason: "bounced", detail: "550 5.1.1 user unknown" }),
    ]);
    const again = await ticket("nobody@example.test");
    expect(await outboxRow(again)).toMatchObject({ status: "skipped", skipReason: "bounced" });
    const elsewhere = await ticket("nobody@example.test", otherWorkspaceId);
    expect(await outboxRow(elsewhere)).toMatchObject({ status: "skipped", skipReason: "bounced" });
    expect(brevo.sent).toHaveLength(1);
  });

  it("a spam complaint stops that organiser's emails to the person, not other organisers'", async () => {
    const id = await ticket("annoyed@example.test");
    brevo.report((await outboxRow(id)).providerMessageId!, "spam");
    await pullEvents(new Date());
    expect(await outboxRow(id)).toMatchObject({ status: "complained" });
    expect(await outboxRow(await ticket("annoyed@example.test"))).toMatchObject({ status: "skipped", skipReason: "complained" });
    expect(await outboxRow(await ticket("annoyed@example.test", otherWorkspaceId))).toMatchObject({ status: "sent" });
  });

  it("an unsubscribe through Brevo's own link unsubscribes the contact", async () => {
    await db.insert(contacts).values({ id: newId("con"), workspaceId, email: "femi@example.test", name: "Femi Ola", firstSource: "page" });
    const id = await ticket("femi@example.test");
    brevo.report((await outboxRow(id)).providerMessageId!, "unsubscribed");
    await pullEvents(new Date());
    const [c] = await db.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.email, "femi@example.test")));
    expect(c!.unsubscribedAt).not.toBeNull();
  });

  it("marks an organiser's account broken when Brevo refuses its key while pulling", async () => {
    brevo.options.keys.delete(ORGANISER_KEY);
    const r = await pullEvents(new Date());
    expect(r.failed).toBe(1);
    const [acc] = await db.select().from(emailAccounts).where(eq(emailAccounts.workspaceId, workspaceId));
    expect(acc).toMatchObject({ status: "broken" });
  });
});
