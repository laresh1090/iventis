import { beforeEach, describe, expect, it } from "vitest";
import { authRateLimitStorage, consume } from "../src/api/rate-limit.ts";
import { resetDatabase } from "./helpers.ts";

beforeEach(resetDatabase);

describe("consume", () => {
  it("allows up to max requests, then refuses", async () => {
    const rule = { max: 3, window: 60 };
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await consume("t:a", rule));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
    expect(results[3]!.resetSeconds).toBeGreaterThan(0);
    expect(results[3]!.resetSeconds).toBeLessThanOrEqual(60);
  });

  it("counts each key separately", async () => {
    const rule = { max: 1, window: 60 };
    expect((await consume("t:x", rule)).allowed).toBe(true);
    expect((await consume("t:y", rule)).allowed).toBe(true);
    expect((await consume("t:x", rule)).allowed).toBe(false);
  });

  it("starts a new window when the old one has passed", async () => {
    const rule = { max: 1, window: 1 };
    expect((await consume("t:w", rule)).allowed).toBe(true);
    expect((await consume("t:w", rule)).allowed).toBe(false);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await consume("t:w", rule)).allowed).toBe(true);
  });

  it("never lets simultaneous requests past the limit", async () => {
    const rule = { max: 5, window: 60 };
    const results = await Promise.all(Array.from({ length: 20 }, () => consume("t:race", rule)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });
});

describe("authRateLimitStorage (Better Auth)", () => {
  it("reports retryAfter only when refused", async () => {
    const rule = { max: 1, window: 10 };
    expect(await authRateLimitStorage.consume("1.2.3.4|/sign-in/email", rule)).toEqual({ allowed: true, retryAfter: null });
    const refused = await authRateLimitStorage.consume("1.2.3.4|/sign-in/email", rule);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfter).toBeGreaterThan(0);
  });
});
