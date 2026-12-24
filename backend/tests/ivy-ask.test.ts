/**
 * Ask Ivy (services/ivy-ask.ts) against the stand-in provider (fake-ai.ts):
 * the tool loop, the number guard on answers, checked cards, metering once
 * per question, no guest names sent to the AI, permissions, and the tag action.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { aiCalls, aiCredentials, contacts } from "../src/db/schema/index.ts";
import { addKey } from "../src/ai/keys.ts";
import { checkStep } from "../src/services/ivy-ask.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import * as ivyAsk from "../src/services/ivy-ask.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const routes = {
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
  ask: handle(endpoints.askIvy, ({ ctx, body }) => ivyAsk.askIvy(ctx, body)),
  act: handle(endpoints.ivyAct, ({ ctx, body }) => ivyAsk.ivyAct(ctx, body)),
};
const call = (route: Route, cookie: string, body?: unknown, params: Record<string, string> = {}) =>
  route(request("/x", { method: "POST", cookie, body }), { params: Promise.resolve(params) }).then(async (r) => ({ status: r.status, body: await r.json() }));

const ai = fakeAi();
const step = (s: Partial<{ type: string; tool: string; event: string; group: string; text: string; cards: unknown[] }>) => ({
  text: JSON.stringify({ type: "tool", tool: "", event: "", group: "", text: "", cards: [], ...s }),
});
const prompts = () => ai.callsFor("ivy-test-key").map((r) => (r.body.messages as { content: string }[])[1]!.content);

let organiser: string;
let door: string;
let editor: string;
let next: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Ada Organiser", "ada@ask.test");
  const ws = await createWorkspace(o.cookie, "Ada Events", "ada-ask");
  organiser = o.cookie;
  const d = await signUp("Door Person", "door@ask.test");
  await addMember(ws, d.id, "door_staff");
  door = await signIn("door@ask.test");
  const ed = await signUp("Edi Editor", "editor@ask.test");
  await addMember(ws, ed.id, "editor");
  editor = await signIn("editor@ask.test");

  const post = (route: Route, params: Record<string, string>, body?: unknown) =>
    route(request("/x", { method: "POST", cookie: organiser, body }), { params: Promise.resolve(params) }).then((r) => r.json());
  const make = async (title: string, startsLocal: string, n: number) => {
    const e = await post(routes.create, {}, {
      title,
      category: "meetup",
      format: "in_person",
      summary: "Talks and people.",
      description: "Talks, demos and good conversation.",
      timezone: "Africa/Lagos",
      venueName: "CcHub",
      city: "Lagos",
      startsLocal,
      tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
    });
    await post(routes.publish, { id: e.id });
    for (let i = 0; i < n; i++) await post(routes.add, { id: e.id }, { email: `chiamaka${i}@ask.test`, name: `Chiamaka Obi ${i}`, source: i % 3 ? "manual" : "eventbrite" });
    return e.id as string;
  };
  const pastIds = [await make("Lagos Design Meetup #1", "2026-09-10T18:00", 30), await make("Lagos Design Meetup #2", "2026-10-10T18:00", 30), await make("Lagos Design Meetup #3", "2026-11-10T18:00", 30)];
  next = await make("Lagos Design Meetup #4", "2030-01-10T18:00", 12);
  for (const id of pastIds) {
    await db.execute(sql`update registrations r set created_at = e.starts_at - interval '9 days' from events e where e.id = r.event_id and r.event_id = ${id}`);
    await db.execute(sql`
      update registrations r set checked_in_at = e.starts_at + interval '25 minutes', checked_in_by = (select id from "user" where email = 'ada@ask.test')
      from events e where e.id = r.event_id and r.event_id = ${id} and abs(hashtext(r.id)) % 3 <> 0`);
  }
  await addKey({ provider: "groq", model: "test-model", apiKey: "ivy-test-key", tier: "free", baseUrl: fakeUrl("openai") });
});
afterAll(() => ai.stop());
beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.update(aiCredentials).set({ benchedUntil: null });
});

describe("one question", () => {
  it("looks at the tools it asks for, answers with their numbers, and offers checked cards", async () => {
    ai.script("ivy-test-key", [
      step({ tool: "events" }),
      step({ tool: "event_facts", event: "Lagos Design Meetup #4" }),
      step({
        type: "answer",
        text: "Lagos Design Meetup #4 has 12 sign-ups of 300 places.",
        cards: [
          { kind: "open", event: "Lagos Design Meetup #4", section: "door", group: "", tag: "" },
          { kind: "open", event: "Abuja Gala", section: "event", group: "", tag: "" }, // no such event: dropped
          { kind: "open", event: "", section: "analytics", group: "", tag: "" },
        ],
      }),
    ]);
    const { status, body } = await call(routes.ask, organiser, { question: "How is my next meetup doing?" });
    expect(status).toBe(200);
    expect(body.answer).toBe("Lagos Design Meetup #4 has 12 sign-ups of 300 places.");
    expect(body.used.map((u: { label: string }) => u.label)).toEqual(["Your events", "Lagos Design Meetup #4: Ivy's numbers"]);
    expect(body.cards).toEqual([
      { kind: "open", label: "Open the Door plan", href: `/events/${next}#ivy-door`, eventTitle: "Lagos Design Meetup #4" },
      { kind: "open", label: "Open Analytics", href: "/analytics" },
    ]);

    // The second step saw the events list, the third the event's facts.
    const sent = prompts();
    expect(sent[1]).toContain(`"Lagos Design Meetup #4" (id ${next}): upcoming`);
    expect(sent[2]).toContain("sign-ups: 12 hold a place of 300");
    expect(sent[2]).toContain("headcount: 12 people hold a place");
    expect(sent[2]).toContain("You may ask for 2 more tools at most.");

    // Three steps, one question: only the first is metered.
    const rows = await db.select().from(aiCalls);
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.metered)).toHaveLength(1);
    expect(body.allowance).toEqual({ left: 29, limit: 30 });
  });

  it("sends the AI counts and titles, never a guest's name or email", async () => {
    ai.script("ivy-test-key", [
      step({ tool: "event_facts", event: "meetup #4" }),
      step({ tool: "people", event: "Lagos Design Meetup #4", group: "regulars" }),
      step({ type: "answer", text: "Invite your regulars." }),
    ]);
    await call(routes.ask, organiser, { question: "Who should I invite to this one?", eventId: next });
    const everything = JSON.stringify(ai.requests.map((r) => r.body));
    expect(everything).not.toMatch(/Chiamaka|chiamaka\d+@ask\.test/);
    expect(prompts()[0]).toContain(`The organiser is looking at the event "Lagos Design Meetup #4"`);
    expect(prompts()[2]).toMatch(/- "Lagos Design Meetup #4": \d+ regulars \(came to 2 or more past events\)/);
  });

  it("rejects an answer with a number the tools didn't give, and asks once more", async () => {
    ai.script("ivy-test-key", [
      step({ tool: "event_facts", event: "Lagos Design Meetup #4" }),
      step({ type: "answer", text: "About 288 places are still free." }), // 300 − 12, worked out by the model
      step({ type: "answer", text: "12 of the 300 places are taken." }),
    ]);
    const { body } = await call(routes.ask, organiser, { question: "How many places are left?" });
    expect(body.answer).toBe("12 of the 300 places are taken.");
    expect(prompts()[2]).toMatch(/numbers that are not in the facts \(288\)/);
  });

  it("won't fetch the same thing twice, and makes the model answer after the last tool", async () => {
    expect(checkStep({ type: "tool", tool: "channels", event: "", group: "", text: "", cards: [] }, { last: false, asked: new Set(["channels||"]), allowed: "" })).toMatch(/already have/);
    expect(checkStep({ type: "tool", tool: "events", event: "", group: "", text: "", cards: [] }, { last: true, asked: new Set(), allowed: "" })).toMatch(/answer now/);
    expect(checkStep({ type: "tool", tool: "people", event: "x", group: "", text: "", cards: [] }, { last: false, asked: new Set(), allowed: "" })).toMatch(/group/);
    expect(checkStep({ type: "answer", tool: "", event: "", group: "", text: " ", cards: [] }, { last: false, asked: new Set(), allowed: "" })).toMatch(/empty/);

    ai.script("ivy-test-key", [
      step({ tool: "event_facts", event: "Meetup A" }),
      step({ tool: "event_facts", event: "Meetup B" }),
      step({ tool: "event_facts", event: "Meetup C" }),
      step({ tool: "event_facts", event: "Meetup D" }),
      step({ tool: "events" }), // a 5th tool: refused, repaired below
      step({ type: "answer", text: "I couldn't find those events." }),
    ]);
    const { body } = await call(routes.ask, organiser, { question: "Compare meetups A, B, C and D" });
    expect(body.answer).toBe("I couldn't find those events.");
    const sent = prompts();
    expect(sent[1]).toContain('No event matches "Meetup A"');
    expect(sent[4]).toContain("answer now, with what you have");
    expect(sent[5]).toMatch(/could not be used because you may not ask for more tools/);
  });

  it("explains a missing tool result instead of failing, e.g. a title that matches several events", async () => {
    ai.script("ivy-test-key", [step({ tool: "event_facts", event: "Lagos Design Meetup" }), step({ type: "answer", text: "Which meetup do you mean?" })]);
    await call(routes.ask, organiser, { question: "How did the design meetup go?" });
    expect(prompts()[1]).toContain('More than one event matches "Lagos Design Meetup"');
  });

  it("tells the organiser when Ivy can't answer, without counting the question", async () => {
    ai.script("ivy-test-key", [{ status: 500 }]);
    const { status, body } = await call(routes.ask, organiser, { question: "How is my next meetup doing?" });
    expect(status).toBe(503);
    expect(body.error.code).toBe("ivy_unavailable");
    const rows = await db.select().from(aiCalls);
    expect(rows.every((r) => r.status !== "ok")).toBe(true);
  });
});

describe("cards that change something", () => {
  it("offers to tag a radar group only with people in it, and tags them when confirmed", async () => {
    const card = { kind: "tag_people", event: "Lagos Design Meetup #4", section: "", group: "regulars", tag: "Meetup #4 invite" };
    ai.script("ivy-test-key", [
      step({ tool: "people", event: "Lagos Design Meetup #4", group: "regulars" }),
      step({ type: "answer", text: "Invite your regulars.", cards: [card, { ...card, group: "quiet" }] }), // quiet: needs 4 past events, dropped
    ]);
    const { body } = await call(routes.ask, organiser, { question: "Who should I invite?" });
    expect(body.cards).toHaveLength(1);
    const offer = body.cards[0];
    expect(offer).toMatchObject({ kind: "tag_people", eventId: next, group: "regulars", tag: "Meetup #4 invite", groupLabel: "regulars" });
    expect(offer.count).toBeGreaterThan(0);
    expect(offer.label).toBe(`Tag ${offer.count} people "Meetup #4 invite"`);

    // Nothing was tagged by the answer itself.
    const tagged = () => db.select({ id: contacts.id }).from(contacts).where(sql`'Meetup #4 invite' = any(${contacts.tags})`);
    expect(await tagged()).toHaveLength(0);

    const done = await call(routes.act, organiser, { kind: "tag_people", eventId: next, group: "regulars", tag: "Meetup #4 invite" });
    expect(done).toMatchObject({ status: 200, body: { updated: offer.count, tag: "Meetup #4 invite", href: "/contacts?q=Meetup%20%234%20invite" } });
    expect(await tagged()).toHaveLength(offer.count);
    // Regulars are people who haven't signed up for this event: none of its 12 guests.
    const [someone] = await db.select().from(contacts).where(eq(contacts.email, "chiamaka0@ask.test"));
    expect(someone!.tags).not.toContain("Meetup #4 invite");
  });

  it("keeps each role to what it may do", async () => {
    const card = { kind: "tag_people", event: "Lagos Design Meetup #4", section: "", group: "regulars", tag: "Invite" };
    // Door staff can ask, but the people tool and tag cards need contacts.
    ai.script("ivy-test-key", [step({ tool: "people", event: "Lagos Design Meetup #4", group: "regulars" }), step({ type: "answer", text: "Guest radar isn't available to you.", cards: [card] })]);
    const asked = await call(routes.ask, door, { question: "Who should I invite?" });
    expect(asked.status).toBe(200);
    expect(asked.body.cards).toEqual([]);
    expect(prompts()[1]).toContain("can't see contacts");
    expect((await call(routes.act, door, { kind: "tag_people", eventId: next, group: "regulars", tag: "Invite" })).status).toBe(403);
    // Editors may tag (contact:write).
    expect((await call(routes.act, editor, { kind: "tag_people", eventId: next, group: "regulars", tag: "Invite" })).status).toBe(200);
  });

  it("checks the question itself", async () => {
    expect((await call(routes.ask, organiser, { question: "" })).status).toBe(400);
    expect((await call(routes.ask, organiser, { question: "x".repeat(601) })).status).toBe(400);
    expect((await call(routes.ask, "", { question: "Hello there" })).status).toBe(401);
  });
});
