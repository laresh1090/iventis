/**
 * Plan with Ivy and Write with Ivy (services/ivy-plan.ts) against the
 * stand-in provider (fake-ai.ts): the draft's numbers, times and date are
 * checked against the brief and the organiser's past events, the draft becomes
 * ordinary event fields, and Write with Ivy keeps to the event's details.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { aiCalls, aiCredentials } from "../src/db/schema/index.ts";
import { addKey } from "../src/ai/keys.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import { checkDate, checkPlan, detailLines, timesIn, toFields, type PlanDraft } from "../src/services/ivy-plan.ts";
import * as ivyPlan from "../src/services/ivy-plan.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const routes = {
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
  plan: handle(endpoints.planEvent, ({ ctx, body }) => ivyPlan.planEvent(ctx, body)),
  write: handle(endpoints.writeCopy, ({ ctx, body }) => ivyPlan.writeCopy(ctx, body)),
};
const call = (route: Route, cookie: string, body?: unknown) =>
  route(request("/x", { method: "POST", cookie, body }), { params: Promise.resolve({}) }).then(async (r) => ({ status: r.status, body: await r.json() }));

const KEY = "ivy-plan-test-key";
const ai = fakeAi();
const prompts = () => ai.callsFor(KEY).map((r) => (r.body.messages as { content: string }[])[1]!.content);

const DRAFT: PlanDraft = {
  title: "Lagos Design Meetup #4",
  summary: "An evening of talks on research ops and good conversation with Lagos designers.",
  description: "Designers, researchers and product people meet at CcHub for short talks on research operations.\n\nCome for the talks, stay for the conversation.",
  category: "meetup",
  format: "in_person",
  date: "2027-01-15",
  start_time: "18:00",
  end_time: "21:00",
  venue_name: "CcHub",
  address: "",
  city: "Lagos",
  tags: ["design", "research"],
  agenda: [
    { time: "18:00", title: "Doors open and networking" },
    { time: "18:45", title: "Talks: research ops in practice" },
    { time: "20:00", title: "Open conversation" },
  ],
  tickets: [{ name: "General", price: "0", capacity: "300" }],
  notes: ["Places: 300, like your last three meetups.", "Add the speakers when you have them."],
};
const reply = (d: Partial<PlanDraft>) => ({ text: JSON.stringify({ ...DRAFT, ...d }) });
const BRIEF = "Lagos Design Meetup #4 on Friday 15 January at 6pm until 9pm, at CcHub in Lagos. Free. Talks on research ops for designers and researchers.";

let organiser: string;
let door: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Ada Organiser", "ada@plan.test");
  const ws = await createWorkspace(o.cookie, "Ada Events", "ada-plan");
  organiser = o.cookie;
  const d = await signUp("Door Person", "door@plan.test");
  await addMember(ws, d.id, "door_staff");
  door = await signIn("door@plan.test");

  const post = (route: Route, params: Record<string, string>, body?: unknown) =>
    route(request("/x", { method: "POST", cookie: organiser, body }), { params: Promise.resolve(params) }).then((r) => r.json());
  for (const [title, startsLocal] of [["Lagos Design Meetup #1", "2026-09-10T18:00"], ["Lagos Design Meetup #2", "2026-10-09T18:00"], ["Lagos Design Meetup #3", "2026-11-13T18:00"]] as const) {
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
      endsLocal: startsLocal.replace("18:00", "21:00"),
      tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
    });
    await post(routes.publish, { id: e.id });
    for (let i = 0; i < 5; i++) await post(routes.add, { id: e.id }, { email: `tobi${i}@plan.test`, name: `Tobi Adeyemi ${i}`, source: "manual" });
  }
  await addKey({ provider: "groq", model: "test-model", apiKey: KEY, tier: "free", baseUrl: fakeUrl("openai") });
});
afterAll(() => ai.stop());
beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.update(aiCredentials).set({ benchedUntil: null });
});

describe("reading times and dates", () => {
  it("reads clock times the way organisers write them", () => {
    expect([...timesIn("Doors 6pm, talks from 6:30 pm, close 9.15PM")]).toEqual(["18:00", "18:30", "21:15"]);
    expect(timesIn("starts 18:30").has("18:30")).toBe(true);
    expect(timesIn("at 12pm").has("12:00")).toBe(true);
    expect(timesIn("at 12am").has("00:00")).toBe(true);
    expect(timesIn("room 4, 2026 edition").size).toBe(0);
  });

  it("checks the model's date against what the brief says", () => {
    const today = "2026-12-24";
    expect(checkDate("2027-01-15", "Friday 15 January", today)).toBeNull(); // a Friday
    expect(checkDate("2027-01-16", "Friday 15 January", today)).toMatch(/saturday, but the brief says friday/);
    expect(checkDate("2027-02-15", "15 January", today)).toMatch(/february, but the brief says january/);
    expect(checkDate("2026-12-01", "1 December", today)).toMatch(/before today/);
    expect(checkDate("2027-01-15", "a meetup soon", today)).toMatch(/no date/);
    expect(checkDate("2027-01-01", "next Friday", today)).toBeNull(); // worked out from a weekday: allowed, and a Friday
    expect(checkDate("15/01/2027", "15 January", today)).toMatch(/YYYY-MM-DD/);
  });
});

describe("the plan's rules", () => {
  const ctx = { brief: BRIEF, allowed: `${BRIEF}\n- "Meetup" … 300 places`, today: "2026-12-24", times: timesIn(BRIEF) };
  it("accepts a draft whose numbers all come from the brief or the history", () => {
    expect(checkPlan(DRAFT, ctx)).toBeNull();
  });
  it("refuses made-up prices, places, times and words", () => {
    expect(checkPlan({ ...DRAFT, tickets: [{ name: "General", price: "5000", capacity: "300" }] }, ctx)).toMatch(/price 5000 isn't in the brief/);
    expect(checkPlan({ ...DRAFT, tickets: [{ name: "General", price: "0", capacity: "250" }] }, ctx)).toMatch(/capacity 250/);
    expect(checkPlan({ ...DRAFT, start_time: "17:30" }, ctx)).toMatch(/17:30 isn't a time in the brief/);
    expect(checkPlan({ ...DRAFT, agenda: [{ time: "22:00", title: "After party" }] }, ctx)).toMatch(/after the end/);
    expect(checkPlan({ ...DRAFT, agenda: [{ time: "19:00", title: "Talks" }, { time: "18:30", title: "Doors" }] }, ctx)).toMatch(/time order/);
    expect(checkPlan({ ...DRAFT, summary: "Join 200 designers for talks." }, ctx)).toMatch(/numbers that are not in the brief or the past events \(200\)/);
    expect(checkPlan({ ...DRAFT, category: "festival" }, ctx)).toMatch(/category/);
  });
  it("turns the draft into the event form's fields", () => {
    const f = toFields(DRAFT, "NGN", "Africa/Lagos");
    expect(f).toMatchObject({
      title: "Lagos Design Meetup #4",
      startsLocal: "2027-01-15T18:00",
      endsLocal: "2027-01-15T21:00",
      venueName: "CcHub",
      tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
      agenda: [{ time: "18:00", title: "Doors open and networking" }, expect.anything(), expect.anything()],
    });
    expect(toFields({ ...DRAFT, tickets: [{ name: "VIP", price: "₦15,000", capacity: "" }] }, "NGN", "Africa/Lagos").tickets).toEqual([{ name: "VIP", priceMinor: 1_500_000, capacity: null }]);
  });
});

describe("POST /ivy/plan", () => {
  it("drafts from the brief and the organiser's past events, after a repair", async () => {
    ai.script(KEY, [reply({ tickets: [{ name: "General", price: "2000", capacity: "300" }] }), reply({})]);
    const { status, body } = await call(routes.plan, organiser, { brief: BRIEF });
    expect(status).toBe(200);
    expect(body.fields).toMatchObject({ title: "Lagos Design Meetup #4", startsLocal: "2027-01-15T18:00", currency: "NGN", timezone: "Africa/Lagos", tickets: [{ priceMinor: 0, capacity: 300 }] });
    expect(body.notes).toContain("Places: 300, like your last three meetups.");
    expect(body.basis).toEqual({ pastEvents: 3 });
    expect(body.allowance).toEqual({ left: 29, limit: 30 });

    const sent = prompts();
    expect(sent[0]).toContain(`- "Lagos Design Meetup #3" (meetup, in person): Fri 13 Nov 2026, 18:00–21:00, CcHub, Lagos; 5 signed up, 0 came; tickets: "General" free, 300 places.`);
    expect(sent[0]).toContain(BRIEF);
    expect(sent[1]).toMatch(/price 2000 isn't in the brief or the past events/);
    expect(JSON.stringify(ai.requests.map((r) => r.body))).not.toMatch(/Tobi|tobi\d@plan\.test/);
  });

  it("sends back a date on the wrong weekday", async () => {
    ai.script(KEY, [reply({ date: "2027-01-16" }), reply({})]);
    const { body } = await call(routes.plan, organiser, { brief: BRIEF });
    expect(body.fields.startsLocal).toBe("2027-01-15T18:00");
    expect(prompts()[1]).toMatch(/is a saturday, but the brief says friday/);
  });

  it("lets editors plan, not door staff, and wants a real brief", async () => {
    expect((await call(routes.plan, door, { brief: BRIEF })).status).toBe(403);
    expect((await call(routes.plan, organiser, { brief: "a party" })).status).toBe(400);
  });
});

describe("POST /ivy/write", () => {
  const event = {
    title: "Lagos Design Meetup #4",
    category: "meetup",
    format: "in_person",
    startsLocal: "2027-01-15T18:00",
    venueName: "CcHub",
    city: "Lagos",
    tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
    agenda: [{ time: "18:45", title: "Talks: research ops in practice" }],
  };

  it("writes from the details, with only their numbers", async () => {
    expect(detailLines(event as never)).toContain("When: Friday 15 January 2027, 18:00");
    ai.script(KEY, [{ text: JSON.stringify({ text: "Join 200 designers at CcHub." }) }, { text: JSON.stringify({ text: "Talks on research ops and good conversation at CcHub, Lagos, from 18:00." }) }]);
    const { status, body } = await call(routes.write, organiser, { target: "summary", event });
    expect(status).toBe(200);
    expect(body.text).toBe("Talks on research ops and good conversation at CcHub, Lagos, from 18:00.");
    expect(prompts()[1]).toMatch(/numbers that are not in the details \(200\)/);
  });

  it("keeps a summary to 140 characters", async () => {
    ai.script(KEY, [{ text: JSON.stringify({ text: "x".repeat(141) }) }, { text: JSON.stringify({ text: "Short and clear." }) }]);
    const { body } = await call(routes.write, organiser, { target: "summary", event });
    expect(body.text).toBe("Short and clear.");
    expect(prompts()[1]).toMatch(/longer than 140/);
  });
});
