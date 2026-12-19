/**
 * Workspace roles and what each one may do.
 *
 * A "statement" lists the actions possible on one kind of thing.
 * A role is a subset of those actions. Every API route checks the caller's
 * role against these lists, so permissions are defined here and nowhere else.
 *
 *   organiser   everything, including billing and deleting the workspace
 *   editor      events, guests, emails, contacts, listings; no billing or team
 *   door_staff  check-in only (can read events and guests to find people)
 */
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

export const statements = {
  // Built-in workspace actions (team, invitations, the workspace itself)
  ...defaultStatements,
  // Iventis actions
  event: ["read", "write", "publish", "delete"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
  billing: ["manage"],
} as const;

export const ac = createAccessControl(statements);

export const organiser = ac.newRole({
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  team: ["create", "update", "delete"],
  ac: ["create", "read", "update", "delete"],
  event: ["read", "write", "publish", "delete"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
  billing: ["manage"],
});

export const editor = ac.newRole({
  event: ["read", "write", "publish"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
});

export const doorStaff = ac.newRole({
  event: ["read"],
  guest: ["read"],
  checkin: ["scan"],
});

/** Role names as stored in the database. */
export const roles = { organiser, editor, door_staff: doorStaff };
export type RoleName = keyof typeof roles;
