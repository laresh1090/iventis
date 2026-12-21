/**
 * Workspace roles and what each one may do.
 *
 * A "statement" lists the actions possible on one kind of thing.
 * A role is a subset of those actions. Every API route checks the caller's
 * role against these lists, so permissions are defined here and nowhere else.
 *
 *   organiser   everything, including billing and deleting the workspace
 *   editor      events, guests, emails, contacts, listings; no billing or team
 *   door_staff  check-in only (can read events and guests to find people, and
 *               register walk-ins at the door)
 */
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

export const statements = {
  // Built-in workspace actions (team, invitations, the workspace itself)
  ...defaultStatements,
  // Iventis actions
  event: ["read", "write", "publish", "delete"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan", "walk_in"],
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
  checkin: ["scan", "walk_in"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
  billing: ["manage"],
});

export const editor = ac.newRole({
  event: ["read", "write", "publish"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan", "walk_in"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
});

export const doorStaff = ac.newRole({
  event: ["read"],
  guest: ["read"],
  checkin: ["scan", "walk_in"],
});

/** Role names as stored in the database. */
export const roles = { organiser, editor, door_staff: doorStaff };
export type RoleName = keyof typeof roles;

/**
 * A permission to check, e.g. { event: ["write"] } or { organization: ["update"] }.
 * Only actions listed in `statements` above are accepted (TypeScript checks it).
 */
export type Permission = {
  [K in keyof typeof statements]?: ReadonlyArray<(typeof statements)[K][number]>;
};

/**
 * Role names from a membership row. Better Auth stores several roles as
 * "editor,door_staff"; unknown names are ignored (they grant nothing).
 */
export function parseRoles(stored: string | null | undefined): RoleName[] {
  return (stored ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter((r): r is RoleName => Object.hasOwn(roles, r));
}

type AnyRole = { authorize: (request: Permission) => { success: boolean } };

/** True when at least one of the roles allows every action in `permission`. */
export function can(roleNames: readonly RoleName[], permission: Permission): boolean {
  return roleNames.some((name) => (roles[name] as unknown as AnyRole).authorize(permission).success);
}

/** Everything the roles allow, merged: { event: ["read", "write"], ... }. */
export function permissionsOf(roleNames: readonly RoleName[]): Record<string, string[]> {
  const merged: Record<string, Set<string>> = {};
  for (const name of roleNames) {
    const granted = (roles[name] as unknown as { statements: Record<string, readonly string[]> }).statements;
    for (const [resource, actions] of Object.entries(granted)) {
      merged[resource] ??= new Set();
      for (const action of actions) merged[resource].add(action);
    }
  }
  return Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, [...v]]));
}
