/**
 * Ivy's AI waterfall (src/ai) against a stand-in provider server
 * (fake-ai.ts): the order keys are tried in, benching, the paid reserve,
 * repair, the number guard, caching, the allowance, the off switch and the
 * daily cap; then the three adapters' requests, and the endpoints.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import { db } from "../src/db/client.ts";
import { aiCache, aiCalls, aiControls, aiCredentials, workspaceAi } from "../src/db/schema/index.ts";
import { classifyHttp, IvyUnavailable, retryAfterFrom } from "../src/ai/errors.ts";
import { addKey, listKeys, moveKey, testKey } from "../src/ai/keys.ts";
import { allowanceFor, costMicroUsd, FREE_MONTHLY, setControls } from "../src/ai/allowance.ts";
import { orderKeys, runTask } from "../src/ai/run.ts";
import { checkShape, extractJson, getTask, parseTask, registerTask } from "../src/ai/tasks.ts";
import * as events from "../src/services/events.ts";
import { checkNumbers, eventBrief, factsFromInsights, ivyAllowance, numbersIn } from "../src/services/ivy-words.ts";
import { eventInsights } from "../src/services/insights.ts";
import type { EventInsightsDto } from "../src/schemas/insights.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { createWorkspace, request, resetDatabase, signUp } from "./helpers.ts";

const ai = fakeAi();

/** Adds a key pointing at the fake server. The key string picks the fake's script. */
const key = (apiKey: string, tier: "free" | "paid", extra: Partial<Parameters<typeof addKey>[0]> = {}) => {
  const provider = extra.provider ?? "groq";
  const shape = provider === "anthropic" ? "anthropic" : provider === "gemini" ? "gemini" : "openai";
  return addKey({ provider, model: "test-model", apiKey, tier, baseUrl: fakeUrl(shape), ...extra });
};
const calls = () => db.select().from(aiCalls);

// A metered task and a cached one, only for these tests.
registerTask(`---
key: test_metered
mode: text
max_tokens: 50
metered: true
---
## System
Test.
## Prompt
Say {{word}}.
`);
registerTask(`---
key: test_cached
version: 3
mode: text
max_tokens: 50
cache_hours: 1
---
## System
Test.
## Prompt
Say {{word}}.
`);

let workspaceId: string;
let userId: string;
let cookie: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Ada Organiser", "ada@example.test");
  cookie = o.cookie;
  userId = o.id;
  workspaceId = await createWorkspace(o.cookie, "Ada Events", "ada-events");
});
afterAll(() => ai.stop());

beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.delete(aiCache);
  await db.delete(aiCredentials);
  await db.delete(aiControls);
  await db.delete(workspaceAi);
});

describe("task files", () => {
  it("reads the front matter, sections and schema", () => {
    const brief = getTask("event_brief");
    expect(brief).toMatchObject({ mode: "json", effort: "low", maxTokens: 400, metered: false, cacheHours: 12, budgetMs: 25_000 });
    expect(brief.requiredKeys).toEqual(["headline", "body", "focus"]);
    expect(brief.vars.sort()).toEqual(["facts", "title"]);
    expect((brief.schema as { required: string[] }).required).toEqual(["headline", "body", "focus"]);
  });

  it("refuses a task without the sections it needs", () => {
    expect(() => parseTask("---\nkey: x\n---\n## Prompt\nhi")).toThrow(/## System/);
    expect(() => parseTask("---\nkey: x\nmode: json\n---\n## System\na\n## Prompt\nb")).toThrow(/Schema/);
    expect(() => parseTask("## System\na")).toThrow(/front matter/);
  });

  it("reads JSON out of fenced or chatty replies and checks its shape", () => {
    expect(extractJson('Sure! ```json\n{"ok": true}\n``` hope that helps')).toEqual({ ok: true });
    expect(extractJson('Here you go: {"a": {"b": 1}} done')).toEqual({ a: { b: 1 } });
    expect(() => extractJson("no json here")).toThrow();
    const brief = getTask("event_brief");
    expect(checkShape(brief, { headline: "a", body: "b", focus: "door" })).toBeNull();
    expect(checkShape(brief, { headline: "a", body: "b" })).toMatch(/focus/);
    expect(checkShape(brief, { headline: "a", body: "b", focus: "weather" })).toMatch(/one of/);
    expect(checkShape(brief, { headline: "x".repeat(81), body: "b", focus: "door" })).toMatch(/longer than 80/);
    expect(checkShape(brief, { headline: 3, body: "b", focus: "door" })).toMatch(/should be string/);
  });
});

describe("reading failures", () => {
  it("sorts HTTP failures into kinds", () => {
    expect(classifyHttp(429, "slow down").kind).toBe("rate_limit");
    expect(classifyHttp(400, "You exceeded your current quota").kind).toBe("rate_limit");
    expect(classifyHttp(503, "The model is overloaded").kind).toBe("rate_limit");
    expect(classifyHttp(401, "bad key").kind).toBe("key_rejected");
    expect(classifyHttp(402, "no credit").kind).toBe("key_rejected");
    expect(classifyHttp(500, "oops").kind).toBe("server");
    expect(classifyHttp(400, "model not found").kind).toBe("bad_request");
  });

  it("finds how long to wait wherever the provider said it", () => {
    const now = Date.parse("2026-12-23T10:00:00Z");
    expect(retryAfterFrom(new Headers({ "retry-after": "30" }), undefined, "")).toBe(30);
    expect(retryAfterFrom(new Headers({ "retry-after": "Wed, 23 Dec 2026 10:01:00 GMT" }), undefined, "", now)).toBe(60);
    const gemini = { error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "41s" }] } };
    expect(retryAfterFrom(undefined, gemini, "")).toBe(41);
    expect(retryAfterFrom(undefined, undefined, "Rate limit reached. Please try again in 7.66s.")).toBeCloseTo(7.66);
    expect(retryAfterFrom(undefined, undefined, "please retry in 2m")).toBe(120);
    expect(retryAfterFrom(undefined, undefined, "try again in 450ms")).toBeCloseTo(0.45);
    expect(retryAfterFrom(undefined, undefined, "nothing")).toBeUndefined();
  });
});

describe("the order keys are tried in", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const later = new Date("2026-12-23T11:00:00Z");
  const k = (id: string, tier: string, position: number, provider = "groq", benchedUntil: Date | null = null) => ({ id, tier, position, provider, benchedUntil });

  it("puts free before paid and benched keys last, without dropping any", () => {
    const keys = [k("paid1", "paid", 1), k("free2", "free", 2), k("free1", "free", 1, "groq", later), k("paid2", "paid", 2, "groq", later)];
    expect(orderKeys(keys, [], now).map((x) => x.id)).toEqual(["free2", "paid1", "free1", "paid2"]);
    // A bench that has ended no longer counts.
    expect(orderKeys(keys, [], new Date("2026-12-23T12:00:00Z")).map((x) => x.id)).toEqual(["free1", "free2", "paid1", "paid2"]);
  });

  it("tries the task's preferred providers first within a group", () => {
    const keys = [k("a", "free", 1, "groq"), k("b", "free", 2, "gemini"), k("c", "free", 3, "mistral")];
    expect(orderKeys(keys, ["gemini", "mistral"], now).map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});

describe("the waterfall", () => {
  it("says AI isn't set up when there are no keys", async () => {
    await expect(runTask("ping", {})).rejects.toMatchObject({ status: 503, code: "ivy_unavailable", reason: "not_configured" });
  });

  it("moves past a rate-limited key, benches it for as long as asked, and tries it last next time", async () => {
    const first = await key("free-limited", "free");
    await key("free-good", "free");
    ai.script("free-limited", [{ status: 429, headers: { "retry-after": "30" } }]);

    const result = await runTask("ping", {});
    expect(result.output).toEqual({ ok: true });
    expect(result.attempts.map((a) => a.outcome)).toEqual(["rate_limit", "ok"]);

    const [benched] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, first));
    expect(benched!.benchReason).toBe("rate_limit");
    const seconds = (benched!.benchedUntil!.getTime() - Date.now()) / 1000;
    expect(seconds).toBeGreaterThan(20);
    expect(seconds).toBeLessThanOrEqual(31);

    const [row] = await calls();
    expect(row).toMatchObject({ status: "ok", provider: "groq", tier: "free", inputTokens: 100, outputTokens: 20, metered: false });

    // Next time the benched key is asked last, so the good one answers at once.
    ai.reset();
    const again = await runTask("ping", {});
    expect(again.attempts.map((a) => a.outcome)).toEqual(["ok"]);
    expect(ai.callsFor("free-limited")).toHaveLength(0);
  });

  it("benches a rejected key for an hour, and a key that answers again comes off the bench", async () => {
    const bad = await key("free-rejected", "free");
    await key("free-good", "free");
    ai.script("free-rejected", [{ status: 401 }, {}]);
    await runTask("ping", {});
    const [row] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, bad));
    expect(row!.benchReason).toBe("key_rejected");
    expect((row!.benchedUntil!.getTime() - Date.now()) / 60_000).toBeGreaterThan(55);

    // Fixed (e.g. credit topped up): the team tests it, it answers, the bench is cleared.
    const test = await testKey(bad);
    expect(test.ok).toBe(true);
    const [after] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, bad));
    expect(after!.benchedUntil).toBeNull();
  });

  it("gives a reply that isn't valid JSON one repair try on the same key", async () => {
    await key("free-sloppy", "free");
    ai.script("free-sloppy", [{ text: "Sure thing, the connection works." }, { text: '```json\n{"ok": true}\n```' }]);
    const result = await runTask("ping", {});
    expect(result.attempts).toMatchObject([{ outcome: "ok", repaired: true }]);
    const repair = ai.callsFor("free-sloppy")[1]!.body as { messages: { content: string }[] };
    expect(repair.messages[1]!.content).toMatch(/could not be used because it wasn't a valid JSON object/);
    const [row] = await calls();
    expect(row!.inputTokens).toBe(200); // both tries are counted
  });

  it("moves on after a key fails its repair, a refusal, an empty or a cut-short reply", async () => {
    await key("free-hopeless", "free");
    await key("free-refuses", "free");
    await key("free-empty", "free");
    await key("free-cut", "free");
    await key("paid-good", "paid", { priceInCents: 300, priceOutCents: 1500 });
    ai.script("free-hopeless", [{ text: "no" }]);
    ai.script("free-refuses", [{ refusal: true }]);
    ai.script("free-empty", [{ text: "   " }]);
    ai.script("free-cut", [{ cutShort: true }]);
    const result = await runTask("ping", {});
    expect(result.attempts.map((a) => a.outcome)).toEqual(["bad_output", "refused", "empty", "cut_short", "ok"]);
    const [row] = await calls();
    // 100 × 300 + 20 × 1500 = 60,000 cent-tokens ÷ 100 = 600 millionths of a dollar
    expect(row).toMatchObject({ tier: "paid", costMicroUsd: 600 });
    expect(costMicroUsd(100, 20, 300, 1500)).toBe(600);
  });

  it("keeps time back for the paid key, so a slow free key can't use it all", async () => {
    await key("free-slow", "free", { timeoutMs: 20_000 });
    await key("paid-fast", "paid", { timeoutMs: 2_000 });
    ai.script("free-slow", [{ delayMs: 5_000 }]);
    const t0 = Date.now();
    const result = await runTask("ping", {}, { budgetMs: 4_000 });
    const took = Date.now() - t0;
    expect(result.attempts.map((a) => a.outcome)).toEqual(["timeout", "ok"]);
    // The free key got 4s − 2s reserve = 2s, not its own 20s.
    expect(result.attempts[0]!.ms).toBeLessThan(2_600);
    expect(took).toBeLessThan(4_000);
  });

  it("when every key fails: one 'unavailable' row with every attempt, and a 503 for the caller", async () => {
    await key("free-down", "free");
    await key("paid-down", "paid");
    ai.script("free-down", [{ status: 500 }]);
    ai.script("paid-down", [{ status: 503 }]);
    const error = (await runTask("ping", {}).catch((e) => e)) as IvyUnavailable;
    expect(error).toBeInstanceOf(IvyUnavailable);
    expect(error.reason).toBe("all_failed");
    const [row] = await calls();
    expect(row).toMatchObject({ status: "unavailable", provider: null });
    expect(row!.attempts.map((a) => a.outcome)).toEqual(["server", "server"]);
  });

  it("the off switch stops everything except a key test", async () => {
    const id = await key("free-good", "free");
    await setControls({ paused: true, pausedReason: "provider incident" });
    await expect(runTask("ping", {})).rejects.toMatchObject({ reason: "paused" });
    expect((await testKey(id)).ok).toBe(true);
  });

  it("stops paid keys for the day at the cap, and says so instead of 'providers down'", async () => {
    await key("free-down", "free");
    await key("paid-good", "paid", { priceInCents: 300, priceOutCents: 1500 });
    ai.script("free-down", [{ status: 500 }]);
    await setControls({ dailyPaidCapMicroUsd: 1000 });
    await runTask("ping", {}); // 600 spent
    await runTask("ping", {}); // 1,200 spent: over the cap
    const error = (await runTask("ping", {}).catch((e) => e)) as IvyUnavailable;
    expect(error.reason).toBe("over_budget");
    expect(error.attempts.map((a) => a.outcome)).toEqual(["server", "skipped_budget"]);
    expect(ai.callsFor("paid-good")).toHaveLength(2);
  });

  it("only sensitive tasks are kept off free keys", async () => {
    registerTask(`---\nkey: test_sensitive\nmode: text\nsensitive: true\n---\n## System\nT.\n## Prompt\nHi.\n`);
    await key("free-good", "free");
    await expect(runTask("test_sensitive", {})).rejects.toMatchObject({ reason: "not_configured" });
    await key("paid-good", "paid");
    const result = await runTask("test_sensitive", {});
    expect(result.attempts.map((a) => a.credentialId)).toHaveLength(1);
    expect(ai.callsFor("free-good")).toHaveLength(0);
  });

  it("reuses a cached answer for the same words, and asks again for new words", async () => {
    await key("free-good", "free");
    ai.script("free-good", [{ text: "Hello" }]);
    const a = await runTask("test_cached", { word: "hello" });
    const b = await runTask("test_cached", { word: "hello" });
    expect([a.cached, b.cached]).toEqual([false, true]);
    expect(b.output).toBe("Hello");
    await runTask("test_cached", { word: "goodbye" });
    expect(ai.requests).toHaveLength(2);
  });

  it("counts metered tasks against the monthly allowance", async () => {
    await key("free-good", "free");
    ai.script("free-good", [{ text: "Hi" }]);
    await db.insert(workspaceAi).values({ workspaceId, plan: "free", monthlyLimit: 2 });
    const opts = { workspaceId, userId };
    await runTask("test_metered", { word: "a" }, opts);
    await runTask("test_metered", { word: "b" }, opts);
    await expect(runTask("test_metered", { word: "c" }, opts)).rejects.toMatchObject({ status: 422, code: "ivy_allowance_used" });
    // Unmetered tasks and failed answers don't count.
    await runTask("test_cached", { word: "z" }, opts);
    expect((await allowanceFor(workspaceId)).used).toBe(2);
    await db.delete(workspaceAi);
    expect(await allowanceFor(workspaceId)).toMatchObject({ plan: "free", limit: FREE_MONTHLY, used: 2, left: FREE_MONTHLY - 2 });
  });
});

describe("the adapters' requests", () => {
  it("Claude: through the SDK, with structured output (limits taken out), effort and the refusal fallback", async () => {
    await key("claude-key", "paid", { provider: "anthropic", model: "claude-opus-5-5" });
    ai.script("claude-key", [{ text: '{"headline": "Order food for 325", "body": "Plan for 325.", "focus": "headcount"}' }]);
    await runTask("event_brief", { title: "Lagos Product Summit", facts: "- headcount: plan for 325." });
    const [req] = ai.callsFor("claude-key");
    expect(req!.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(req!.body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 400, fallbacks: "default", output_config: { effort: "low" } });
    const schema = (req!.body.output_config as { format: { type: string; schema: { properties: Record<string, object> } } }).format;
    expect(schema.type).toBe("json_schema");
    expect(schema.schema.properties.headline).toEqual({ type: "string" }); // maxLength taken out
    expect(req!.body.system).toMatch(/You are Ivy/);
  });

  it("Claude: a refusal or an older model's settings are handled", async () => {
    await key("claude-refuses", "paid", { provider: "anthropic", model: "claude-opus-5-5" });
    await key("claude-old", "paid", { provider: "anthropic", model: "claude-haiku-4-5" });
    ai.script("claude-refuses", [{ refusal: true }]);
    const result = await runTask("ping", {});
    expect(result.attempts.map((a) => a.outcome)).toEqual(["refused", "ok"]);
    const old = ai.callsFor("claude-old")[0]!.body;
    expect(old.output_config).toMatchObject({ format: { type: "json_schema" } });
    expect((old.output_config as { effort?: string }).effort).toBeUndefined();
    expect(old.fallbacks).toBeUndefined();
  });

  it("Gemini: JSON mime type and room for thinking; RetryInfo benches the key", async () => {
    const id = await key("gemini-key", "free", { provider: "gemini", model: "gemini-test" });
    await key("free-good", "free");
    ai.script("gemini-key", [
      { status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "40s" }] } } },
    ]);
    await runTask("ping", {});
    const [req] = ai.callsFor("gemini-key");
    expect(req!.path).toBe("/gemini/v1beta/models/gemini-test:generateContent");
    expect(req!.body).toMatchObject({ generationConfig: { responseMimeType: "application/json", maxOutputTokens: 200 } });
    const [row] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, id));
    const seconds = (row!.benchedUntil!.getTime() - Date.now()) / 1000;
    expect(seconds).toBeGreaterThan(30);
    expect(seconds).toBeLessThanOrEqual(41);
  });

  it("the OpenAI shape: each provider's own settings", async () => {
    await key("openai-key", "free", { provider: "openai" });
    await key("openrouter-key", "free", { provider: "openrouter" });
    ai.script("openai-key", [{ status: 400, body: { error: { message: "model not found" } } }]);
    await runTask("ping", {});
    const openai = ai.callsFor("openai-key")[0]!.body;
    expect(openai).toMatchObject({ max_completion_tokens: 50, response_format: { type: "json_object" } });
    const openrouter = ai.callsFor("openrouter-key")[0]!;
    expect(openrouter.body.response_format).toBeUndefined();
    expect(openrouter.body.max_tokens).toBe(50);
    expect(openrouter.headers["x-title"]).toBe("Iventis");
    expect((openrouter.body.messages as { content: string }[])[1]!.content).toMatch(/matching this JSON Schema/);
  });
});

describe("managing keys", () => {
  it("never lists the key itself, and moves keys within their tier", async () => {
    const a = await key("sk-first-key-0001", "free");
    const b = await key("sk-second-key-0002", "free");
    const c = await key("sk-third-key-0003", "free");
    await key("sk-paid-key-0004", "paid");
    await moveKey(c, 1);
    const list = await listKeys();
    expect(list.map((k) => [k.tier, k.position, k.id])).toEqual([
      ["free", 1, c],
      ["free", 2, a],
      ["free", 3, b],
      ["paid", 1, list[3]!.id],
    ]);
    expect(list[0]).not.toHaveProperty("secret");
    expect(list[0]!.keyLast4).toBe("0003");
    const [stored] = await db.select().from(aiCredentials).where(eq(aiCredentials.id, a));
    expect(stored!.secret).toMatch(/^v1\./);
    expect(stored!.secret).not.toContain("sk-first-key");
  });

  it("refuses an unknown provider or a missing model", async () => {
    await expect(addKey({ provider: "chatbot", model: "x", apiKey: "12345678", tier: "free" })).rejects.toThrow(/Unknown provider/);
    await expect(addKey({ provider: "groq", model: " ", apiKey: "12345678", tier: "free" })).rejects.toThrow(/model/);
  });
});

describe("Ivy's read (event_brief) and the number guard", () => {
  const insights: EventInsightsDto = {
    computedAt: "2026-12-23T10:00:00.000Z",
    headcount: {
      status: "ready",
      registered: 412,
      expected: 312,
      low: 301,
      high: 325,
      planFor: 325,
      showRate: 75.7,
      segments: [],
      lastEvent: { id: "evt_1", title: "Product Breakfast: Pricing in Naira", showRate: 78.2 },
      basis: { events: [], guests: 0 },
    },
    pace: { status: "not_enough", have: 1, need: 2, reason: "x" },
    door: {
      status: "ready",
      expectedArrivals: 312,
      rush: { from: "08:58", to: "09:38", fromMinutes: -2, toMinutes: 38, share: 70 },
      medianLateMinutes: 16,
      perMinute: 4,
      assumed: false,
      peakStaff: 2,
      oneEnoughFrom: "09:30",
      startFirstTalkAt: "09:20",
      slots: [],
      basis: { events: [], guests: 0, arrivals: 0 },
    },
    radar: null,
    tickets: { status: "ready", findings: [], fees: [], currency: "NGN", payday: null, nextPayday: null, pastEvents: 3 },
    notes: [],
  };

  it("writes the facts with the numbers as Ivy may repeat them", () => {
    const facts = factsFromInsights(insights);
    expect(facts[0]).toContain("412 people hold a place");
    expect(facts[0]).toContain("Plan food and seats for 325");
    expect(facts.some((f) => f.startsWith("door:") && f.includes("start the first talk at 09:20"))).toBe(true);
    expect(facts.some((f) => f.startsWith("pace:"))).toBe(false); // not enough history: left out
  });

  it("accepts numbers from the facts and rejects any it made up", () => {
    const facts = factsFromInsights(insights).join("\n");
    expect(numbersIn("1,786 guests at 09:30 on 2027-03-27, 86.4%")).toEqual(["1786", "09:30", "2027-03-27", "86.4"]);
    expect(checkNumbers(facts, { headline: "Plan for 325, not 412", body: "Two at the door until 09:30." })).toBeNull();
    expect(checkNumbers(facts, { headline: "Expect about 300", body: "" })).toMatch(/300/);
    expect(checkNumbers(facts, { headline: "87 people won't come", body: "" })).toMatch(/87/); // 412 − 325, worked out by the model
  });

  it("asks again when a number was made up, and caches the good answer", async () => {
    const [o] = await Promise.all([signUp("Bisi Organiser", "bisi@example.test")]);
    const ws = await createWorkspace(o.cookie, "Bisi Events", "bisi-events");
    const ctx = { user: { id: o.id }, workspace: { id: ws, roles: ["organiser"] } } as unknown as WorkspaceContext;
    const ev = await events.createEvent(ctx, { title: "Lagos Product Summit", format: "in_person" } as Parameters<typeof events.createEvent>[1]);

    await key("free-writer", "free");
    ai.script("free-writer", [
      { text: '{"headline": "About 87 people won\'t come", "body": "Plan for 325.", "focus": "headcount"}' },
      { text: '{"headline": "Plan food and seats for 325", "body": "412 hold a place but expect 301 to 325. Put 2 people on the door until 09:30.", "focus": "headcount"}' },
    ]);
    const brief = await eventBrief(ctx, ev.id, insights);
    expect(brief).toEqual({
      status: "ready",
      headline: "Plan food and seats for 325",
      body: "412 hold a place but expect 301 to 325. Put 2 people on the door until 09:30.",
      focus: "headcount",
      cached: false,
    });
    const repair = (ai.callsFor("free-writer")[1]!.body.messages as { content: string }[])[1]!.content;
    expect(repair).toMatch(/numbers that are not in the facts \(87\)/);
    expect((await eventBrief(ctx, ev.id, insights)).status === "ready" && (await eventBrief(ctx, ev.id, insights))).toMatchObject({ cached: true });
    expect(ai.requests).toHaveLength(2);
  });

  it("without keys, or with too little to say, the brief is 'unavailable' and the page carries on", async () => {
    const o = await signUp("Chidi Organiser", "chidi@example.test");
    const ws = await createWorkspace(o.cookie, "Chidi Events", "chidi-events");
    const ctx = { user: { id: o.id }, workspace: { id: ws, roles: ["organiser"] } } as unknown as WorkspaceContext;
    const ev = await events.createEvent(ctx, { title: "Abuja Founders Dinner", format: "in_person" } as Parameters<typeof events.createEvent>[1]);
    expect(await eventBrief(ctx, ev.id, insights)).toMatchObject({ status: "unavailable", reason: "not_configured" });
    const fresh = await eventInsights(ctx, ev.id);
    expect(await eventBrief(ctx, ev.id, fresh)).toMatchObject({ status: "unavailable", reason: "not_enough" });
  });
});

describe("endpoints", () => {
  const routes = {
    createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
    brief: handle(endpoints.getEventBrief, ({ ctx, params }) => eventBrief(ctx, params.id)),
    allowance: handle(endpoints.getIvyAllowance, ({ ctx }) => ivyAllowance(ctx)),
  };
  type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
  const call = (route: Route, params: Record<string, string> = {}, init: Parameters<typeof request>[1] = {}) =>
    route(request("/x", init), { params: Promise.resolve(params) }).then(async (res) => ({ status: res.status, body: await res.json() }));

  it("GET /events/{id}/insights/brief and GET /ivy/allowance", async () => {
    const created = await call(routes.createEvent, {}, { method: "POST", cookie, body: { title: "Ada's Design Meetup", format: "in_person" } });
    expect(created.status).toBe(201);
    const brief = await call(routes.brief, { id: created.body.id }, { cookie });
    expect(brief).toMatchObject({ status: 200, body: { status: "unavailable", reason: "not_enough" } });
    const allowance = await call(routes.allowance, {}, { cookie });
    expect(allowance).toMatchObject({ status: 200, body: { plan: "free", limit: FREE_MONTHLY, used: 0, left: FREE_MONTHLY } });
    expect(await call(routes.allowance, {}, {})).toMatchObject({ status: 401 });
  });
});
