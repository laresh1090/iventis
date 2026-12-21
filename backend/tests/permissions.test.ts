import { describe, expect, it } from "vitest";
import { can, parseRoles, permissionsOf } from "../src/auth/permissions.ts";

describe("parseRoles", () => {
  it("splits comma-separated roles and drops unknown ones", () => {
    expect(parseRoles("editor, door_staff,owner")).toEqual(["editor", "door_staff"]);
    expect(parseRoles(null)).toEqual([]);
    expect(parseRoles("toString")).toEqual([]); // not fooled by object built-ins
  });
});

describe("can", () => {
  it("lets organisers do everything", () => {
    expect(can(["organiser"], { organization: ["update"], billing: ["manage"] })).toBe(true);
  });
  it("keeps editors out of workspace settings and billing", () => {
    expect(can(["editor"], { event: ["write", "publish"] })).toBe(true);
    expect(can(["editor"], { organization: ["update"] })).toBe(false);
    expect(can(["editor"], { billing: ["manage"] })).toBe(false);
  });
  it("gives door staff check-in only", () => {
    expect(can(["door_staff"], { checkin: ["scan"] })).toBe(true);
    expect(can(["door_staff"], { event: ["write"] })).toBe(false);
  });
  it("allows when any one of several roles allows", () => {
    expect(can(["door_staff", "editor"], { event: ["write"] })).toBe(true);
  });
  it("denies with no roles", () => {
    expect(can([], { event: ["read"] })).toBe(false);
  });
});

describe("permissionsOf", () => {
  it("merges the actions of all roles", () => {
    const merged = permissionsOf(["door_staff", "editor"]);
    expect(merged.checkin).toEqual(["scan", "walk_in"]);
    expect(merged.event).toEqual(expect.arrayContaining(["read", "write", "publish"]));
    expect(merged.organization).toBeUndefined();
  });
});
