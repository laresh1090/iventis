import { describe, expect, it } from "vitest";
import { AppError } from "../src/api/errors.ts";
import { decodeCursor, encodeCursor, pageQuery, toPage } from "../src/api/pagination.ts";

describe("cursors", () => {
  it("round-trips a timestamp and id", () => {
    const at = new Date("2026-12-19T05:37:32.721Z");
    expect(decodeCursor(encodeCursor(at, "abc"))).toEqual({ createdAt: at, id: "abc" });
  });
  it("treats a missing cursor as the first page", () => {
    expect(decodeCursor(undefined)).toBeNull();
  });
  it("rejects a tampered cursor with a 400", () => {
    for (const bad of ["zzz", Buffer.from('["not a date","x"]').toString("base64url"), Buffer.from("[1,2]").toString("base64url")]) {
      expect(() => decodeCursor(bad)).toThrowError(AppError);
    }
  });
});

describe("pageQuery", () => {
  it("defaults limit to 50 and reads it from a string", () => {
    expect(pageQuery.parse({})).toEqual({ limit: 50 });
    expect(pageQuery.parse({ limit: "10" })).toEqual({ limit: 10 });
  });
  it("rejects limits outside 1..100", () => {
    expect(pageQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(pageQuery.safeParse({ limit: "101" }).success).toBe(false);
  });
});

describe("toPage", () => {
  const rows = [1, 2, 3].map((n) => ({ id: `r${n}`, createdAt: new Date(n * 1000) }));
  const page = (r: typeof rows, limit: number) => toPage(r, limit, (x) => x, (x) => x.id);

  it("cuts the extra row and points the cursor at the last row shown", () => {
    const result = page(rows, 2);
    expect(result.data).toEqual(["r1", "r2"]);
    expect(decodeCursor(result.nextCursor!)).toEqual({ createdAt: rows[1]!.createdAt, id: "r2" });
  });
  it("has no next page when nothing extra was fetched", () => {
    expect(page(rows, 3)).toEqual({ data: ["r1", "r2", "r3"], nextCursor: null });
  });
});
