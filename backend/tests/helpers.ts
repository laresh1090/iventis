/** Shared helpers for tests that use the database. */
import { sql } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db } from "../src/db/client.ts";

/** Empties every table (keeps the tables themselves). Call in beforeAll/beforeEach. */
export async function resetDatabase() {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const list = rows.map((r) => `"${r.tablename}"`).join(", ");
  await db.execute(sql.raw(`truncate table ${list} cascade`));
}

export const PASSWORD = "test-password-123";

/** Signs a user up and returns their id and the Cookie header of their session. */
export async function signUp(name: string, email: string) {
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email, password: PASSWORD },
    returnHeaders: true,
  });
  return { id: response.user.id, cookie: cookieFrom(headers) };
}

/** Logs an existing user in again (a new session). */
export async function signIn(email: string) {
  const { headers } = await auth.api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  return cookieFrom(headers);
}

/** Creates a workspace as the given user; it becomes their current workspace. */
export async function createWorkspace(cookie: string, name: string, slug: string) {
  const created = await auth.api.createOrganization({ body: { name, slug }, headers: new Headers({ cookie }) });
  if (!created) throw new Error("workspace not created");
  return created.id;
}

export async function addMember(workspaceId: string, userId: string, role: RoleName) {
  await auth.api.addMember({ body: { organizationId: workspaceId, userId, role } });
}

function cookieFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

/** Builds a Request for a route handler, like the browser would send it. */
export function request(
  path: string,
  options: { method?: string; cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`http://localhost:3000/api/v1${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : typeof options.body === "string" ? options.body : JSON.stringify(options.body),
  });
}
