# 06. Demo data, tests and CI

**Goal:** one command fills your local database with the demo team from the design. A test suite checks login, roles, validation, pagination and rate limits against a separate test database. GitHub runs typecheck, lint, tests and build on every push. Also in this guide: a new login now starts in the user's first workspace.
**Time:** about 2–3 hours.
**Before you start:** guides 01–05 are done, PostgreSQL is running, and both `iventis_dev` and `iventis_test` exist (guide 02). `npm run typecheck` passes (in `iventis`).

## What you will build

```
npm run db:seed   ──► backend/scripts/seed.ts ──► iventis_dev
                        Amara Okafor (organiser, owner), Daniel Reyes (organiser),
                        Chloe Martin (editor), Tunde Bakare (door staff)
                        in workspace "Lagos Founders Meetup"

npm test          ──► Vitest ──► backend/tests/*.test.ts ──► iventis_test
                        global-setup.ts: apply migrations
                        each DB test file: empty every table first

git push          ──► GitHub Actions (.github/workflows/ci.yml)
                        PostgreSQL 17 container → npm ci → typecheck → lint → test → build
```

Words used in this guide:
- **Seed data:** fake but realistic records loaded into a development database, so you can log in and click around straight away.
- **Test database:** a second database (`iventis_test`) that tests may empty and refill at will. Tests never touch `iventis_dev`.
- **CI (continuous integration):** a server (here GitHub Actions) that runs all checks on every push, so a broken change is noticed in minutes, not weeks later.
- **Mock:** a fake replacement for a module during tests.

---

## Step 1: New logins start in the first workspace

Until now, a fresh login had no "current workspace" until the web page's `SessionGuard` picked one. That works in the browser, but an API client (later the extension) would get "Choose a workspace first" after every login. The fix belongs on the server.

Better Auth can run code just before it saves a new session: `databaseHooks.session.create.before`. We use it to set `activeOrganizationId` to the user's oldest membership.

Replace `backend/src/auth/auth.ts` with:

```ts
/**
 * Login and workspaces (Better Auth).
 *
 * What this sets up:
 *   - email + password sign-up and login, password reset by email
 *   - magic-link login ("email me a link")
 *   - Google and LinkedIn login, when their keys are in .env
 *   - workspaces (Better Auth calls them "organizations") with roles:
 *     organiser, editor, door_staff (see permissions.ts)
 *
 * All endpoints are served under /api/v1/auth/* by the Next.js app
 * (frontend/src/app/api/v1/auth/[...all]/route.ts).
 */
import { asc, eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink, organization } from "better-auth/plugins";
import { db } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
import { membership } from "../db/schema/index.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { authRateLimitStorage } from "../api/rate-limit.ts";
import { ac, roles } from "./permissions.ts";

export const AUTH_BASE_PATH = "/api/v1/auth";

/** Social providers are only switched on when both keys exist. */
const socialProviders = {
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
    : {}),
  ...(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET
    ? { linkedin: { clientId: env.LINKEDIN_CLIENT_ID, clientSecret: env.LINKEDIN_CLIENT_SECRET } }
    : {}),
};

export const auth = betterAuth({
  appName: "Iventis",
  baseURL: env.APP_URL,
  basePath: AUTH_BASE_PATH,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  // Do not send anonymous usage data to the library's authors.
  telemetry: { enabled: false },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 30, // 30 minutes, as the forgot-password page promises
    // After a reset, log the user out everywhere else.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        kind: "reset_password",
        to: user.email,
        subject: "Reset your Iventis password",
        text: `Hi ${user.name || "there"},\n\nSomeone asked to reset the password for your Iventis account. If it was you, use the button below. The link works for 30 minutes.\n\nIf it wasn't you, ignore this email. Your password stays the same.`,
        action: { label: "Choose a new password", url },
      });
    },
  },

  socialProviders,

  // Limit repeated login attempts. Counts live in Postgres (table rate_limit),
  // so the limit holds across server restarts and multiple servers.
  // Defaults: 100 requests per 10 seconds per IP; stricter built-in rules apply
  // to sign-in, sign-up and password reset.
  rateLimit: {
    enabled: true,
    customStorage: authRateLimitStorage,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days ("Keep me logged in for 30 days")
    updateAge: 60 * 60 * 24, // refresh the expiry at most once a day
  },

  databaseHooks: {
    session: {
      create: {
        // Every new login starts in the user's first workspace (oldest membership),
        // so API clients such as the extension have a current workspace at once.
        // Users with no workspace yet keep none; onboarding creates one.
        before: async (session) => {
          const [first] = await db
            .select({ workspaceId: membership.organizationId })
            .from(membership)
            .where(eq(membership.userId, session.userId))
            .orderBy(asc(membership.createdAt))
            .limit(1);
          return { data: { ...session, activeOrganizationId: first?.workspaceId ?? null } };
        },
      },
    },
  },

  plugins: [
    magicLink({
      expiresIn: 60 * 15, // 15 minutes, as the login page promises
      sendMagicLink: async ({ email, url }) => {
        await sendEmail({
          kind: "magic_link",
          to: email,
          subject: "Your Iventis login link",
          text: "Use the button below to log in to Iventis. The link works once, for 15 minutes.\n\nIf you didn't ask for it, you can ignore this email.",
          action: { label: "Log in to Iventis", url },
        });
      },
    }),
    organization({
      ac,
      roles,
      creatorRole: "organiser",
      invitationExpiresIn: 60 * 60 * 24 * 7, // 7 days
      schema: {
        // In Iventis an "organization" is a workspace, and a member has a membership.
        organization: {
          modelName: "workspace",
          additionalFields: {
            brandColor: { type: "string", required: false, defaultValue: "#0E8F62", input: true },
          },
        },
        member: { modelName: "membership" },
      },
      sendInvitationEmail: async ({ id, email, role, organization, inviter }) => {
        await sendEmail({
          kind: "invitation",
          to: email,
          subject: `${inviter.user.name || "A teammate"} invited you to ${organization.name} on Iventis`,
          text: `${inviter.user.name || "A teammate"} invited you to join ${organization.name} on Iventis as ${role.replace("_", " ")}.\n\nThe invitation works for 7 days.`,
          action: { label: "Accept invitation", url: `${env.APP_URL}/accept-invite/${id}` },
        });
      },
    }),
  ],
});

export type Session = typeof auth.$Infer.Session;
```

The new parts are the `drizzle-orm` and `membership` imports and the `databaseHooks` block.

Check (in `backend`): `npx tsc --noEmit -p .` prints nothing.

## Step 2: The seed script

Create `backend/scripts/seed.ts`:

```ts
/**
 * Loads demo data into the DEVELOPMENT database, matching the people and
 * workspace shown in the frontend design (Settings → Team).
 *
 *   npm run db:seed            (in iventis or backend)
 *
 * Safe to run again: it first deletes the previous demo data (users with an
 * @demo.iventis.test email and the demo workspace), then creates it fresh.
 * It also empties the rate_limit table, so you can log in straight away.
 * Nothing else in the database is touched.
 *
 * It refuses to run when NODE_ENV is "production" or APP_URL is not localhost.
 *
 * Event, guest and email demo data is added to this script in the phases that
 * create those tables (Phase 1 onwards).
 */
import { eq, inArray, like } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db, pool } from "../src/db/client.ts";
import { emailOutbox, invitation, rateLimit, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";

/** Every demo account uses this password. It is only ever used on your own computer. */
export const DEMO_PASSWORD = "iventis-demo-2026";
export const DEMO_DOMAIN = "demo.iventis.test"; // ".test" is reserved: it can never be a real address

const DEMO_WORKSPACE = { name: "Lagos Founders Meetup", slug: "lagos-founders-meetup", brandColor: "#0E8F62" };

const DEMO_PEOPLE: { name: string; email: string; role: RoleName }[] = [
  { name: "Amara Okafor", email: `amara@${DEMO_DOMAIN}`, role: "organiser" }, // creates the workspace
  { name: "Daniel Reyes", email: `daniel@${DEMO_DOMAIN}`, role: "organiser" },
  { name: "Chloe Martin", email: `chloe@${DEMO_DOMAIN}`, role: "editor" },
  { name: "Tunde Bakare", email: `tunde@${DEMO_DOMAIN}`, role: "door_staff" },
];

function refuseOutsideDevelopment() {
  const host = new URL(env.APP_URL).hostname;
  if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(host)) {
    throw new Error(`Seed refused: NODE_ENV=${env.NODE_ENV}, APP_URL=${env.APP_URL}. Demo data is for local development only.`);
  }
}

/** Removes the demo data from a previous run. Memberships, sessions and accounts go with their user (cascade). */
async function removeDemoData() {
  await db.delete(workspace).where(eq(workspace.slug, DEMO_WORKSPACE.slug));
  await db.delete(invitation).where(like(invitation.email, `%@${DEMO_DOMAIN}`));
  await db.delete(user).where(like(user.email, `%@${DEMO_DOMAIN}`));
  await db.delete(emailOutbox).where(like(emailOutbox.to, `%@${DEMO_DOMAIN}`));
  await db.delete(rateLimit);
}

async function createDemoData() {
  // 1. Accounts (Better Auth hashes the passwords, exactly as on the sign-up page)
  const ids = new Map<string, string>();
  for (const person of DEMO_PEOPLE) {
    const result = await auth.api.signUpEmail({
      body: { name: person.name, email: person.email, password: DEMO_PASSWORD },
    });
    ids.set(person.email, result.user.id);
  }
  // The demo addresses cannot receive email, so mark them as verified.
  await db.update(user).set({ emailVerified: true }).where(inArray(user.id, [...ids.values()]));

  // 2. The workspace, created by the first person (who becomes its organiser)
  const [owner, ...team] = DEMO_PEOPLE;
  const created = await auth.api.createOrganization({
    body: { ...DEMO_WORKSPACE, userId: ids.get(owner!.email)! },
  });
  if (!created) throw new Error("Could not create the demo workspace.");

  // 3. Everyone else joins with their role
  for (const person of team) {
    await auth.api.addMember({
      body: { userId: ids.get(person.email)!, organizationId: created.id, role: person.role },
    });
  }
  return created.id;
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const workspaceId = await createDemoData();

  console.log(`\nDemo workspace "${DEMO_WORKSPACE.name}" (${workspaceId})`);
  console.table(DEMO_PEOPLE.map((p) => ({ name: p.name, email: p.email, role: p.role })));
  console.log(`Password for every demo account: ${DEMO_PASSWORD}`);
  console.log(`Log in at ${env.APP_URL}/login`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
```

Why it works like this:
- **It goes through Better Auth** (`auth.api.signUpEmail`, `createOrganization`, `addMember`) instead of inserting rows by hand, so passwords are hashed exactly as on the sign-up page and every related row is created.
- **`.test` email addresses:** the `.test` domain is reserved and can never belong to a real person, so no demo email can reach anyone.
- **Safe to repeat:** it deletes the previous demo users (and with them, through `on delete cascade`, their sessions, accounts and memberships) and the demo workspace, then creates them again.
- **Refuses outside development**, so it can never run against a real database by mistake.
- It runs with plain `node` (type stripping), which is why the backend allows only erasable TypeScript (guide 05, Step 1).

Add the script to `backend/package.json` (`"db:seed"`) and to the root `package.json` (`"db:seed": "npm run db:seed --workspace backend"`). Both files are shown in full in Step 7.

Run (in `iventis`): `npm run db:seed`

Check: it prints a table of four people and `Password for every demo account: iventis-demo-2026`. Run it a second time: same output, no error. Then open http://localhost:3000/login and log in as `amara@demo.iventis.test` with that password. You land on `/dashboard` (not onboarding), and the sidebar shows **LF Lagos Founders Meetup**.

## Step 3: Install Vitest

Vitest 5 needs `@types/node` 22 or newer. We run Node 24, so we use version 24 type definitions in both packages, then install Vitest.

Run (in `iventis`):
```
npm install -D --workspace backend --workspace frontend @types/node@^24
npm install -D --workspace backend vitest
```
If you install Vitest first, npm stops with `ERESOLVE could not resolve ... peerOptional @types/node@"^22.0.0 || >=24.0.0" from vitest`. That is the reason for the order above.

Check: `npm ls vitest @types/node --depth=0` shows `vitest@5.1.2` and `@types/node@24.19.5`.

## Step 4: Test configuration

Create `backend/vitest.config.ts`:

```ts
/**
 * Test settings (Vitest).
 *
 * Tests use the separate TEST database (TEST_DATABASE_URL, e.g. iventis_test),
 * never the development one: tests delete every row between files.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Locally, settings come from iventis/.env. In CI they are set by the workflow.
const envFile = resolve(import.meta.dirname, "../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || !new URL(testUrl).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must be set and point at a database whose name ends in _test.");
}

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Point the app code at the test database before anything imports src/env.ts.
    env: { NODE_ENV: "test", DATABASE_URL: testUrl, EMAIL_TRANSPORT: "outbox" },
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    // Test files share one database, so run them one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
```

- `env` swaps `DATABASE_URL` for `TEST_DATABASE_URL` **before** any app code reads settings, so the app code in tests talks to `iventis_test`.
- The check that the database name ends in `_test` protects your development data: tests empty every table.
- `fileParallelism: false`: the test files share one database, so they must not run at the same time.

Create `backend/tests/global-setup.ts` (runs once, before all tests):

```ts
/**
 * Runs once before all tests: brings the test database up to date by applying
 * every migration in src/db/migrations (the same files production uses).
 */
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export default async function setup() {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: fileURLToPath(new URL("../src/db/migrations", import.meta.url)),
    });
  } finally {
    await pool.end();
  }
}
```

It applies the same migration files that production uses, so the test database always has the current tables.

Create `backend/tests/setup.ts` (runs before every test file):

```ts
/**
 * Runs before each test file.
 * `connection()` from next/server only works inside a real Next.js request;
 * in tests there is none, so replace it with a function that does nothing.
 */
import { vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
```

Create `backend/tests/helpers.ts`:

```ts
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
```

`signUp` and `signIn` call Better Auth directly with `returnHeaders: true` and keep the `Set-Cookie` value. Passing that as a `cookie` header makes the next request "logged in", exactly like a browser.

Add `tests` and `vitest.config.ts` to `backend/tsconfig.json`, so the tests are type-checked too:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "types": ["node"]
  },
  "include": ["src", "scripts", "tests", "drizzle.config.ts", "vitest.config.ts"]
}
```

## Step 5: The tests

Create the five test files below. Each `it(...)` is one test; its sentence says what must be true.

`backend/tests/permissions.test.ts` (roles, no database):

```ts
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
    expect(merged.checkin).toEqual(["scan"]);
    expect(merged.event).toEqual(expect.arrayContaining(["read", "write", "publish"]));
    expect(merged.organization).toBeUndefined();
  });
});
```

`backend/tests/pagination.test.ts` (cursors, no database):

```ts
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
```

`backend/tests/rate-limit.test.ts` (uses the database):

```ts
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
```

The last `consume` test fires 20 requests at the same moment with a limit of 5, and exactly 5 must pass. This proves the single-statement SQL from guide 05 is safe under load.

`backend/tests/api.test.ts` (the API end to end):

```ts
/**
 * The API end to end: real route handlers, real login sessions, real test
 * database. Only the HTTP server itself is left out.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineEndpoint } from "../src/api/endpoint.ts";
import { endpoints, errors, handle } from "../src/api/index.ts";
import { getMe } from "../src/services/me.ts";
import { getCurrent, listForUser, updateCurrent } from "../src/services/workspaces.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

// The same route functions as frontend/src/app/api/v1/**/route.ts
const routes = {
  me: handle(endpoints.getMe, ({ ctx }) => getMe(ctx)),
  workspaces: handle(endpoints.listWorkspaces, ({ ctx, query }) => listForUser(ctx, query)),
  current: handle(endpoints.getCurrentWorkspace, ({ ctx }) => getCurrent(ctx)),
  update: handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body)),
};

let owner: { id: string; cookie: string };
let editor: { id: string; cookie: string };
let alphaId: string;
let betaId: string;

beforeAll(async () => {
  await resetDatabase();
  owner = await signUp("Olu Owner", "owner@example.test");
  alphaId = await createWorkspace(owner.cookie, "Alpha Events", "alpha-events");
  betaId = await createWorkspace(owner.cookie, "Beta Events", "beta-events"); // now current
  const e = await signUp("Ed Editor", "editor@example.test");
  await addMember(betaId, e.id, "editor");
  editor = { id: e.id, cookie: await signIn("editor@example.test") }; // new session after joining
});

const json = async (res: Response) => ({ status: res.status, body: await res.json() });

describe("login and context", () => {
  it("401 when logged out, with the standard error body and a request id", async () => {
    const res = await routes.me(request("/me"));
    const { status, body } = await json(res);
    expect(status).toBe(401);
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
  });

  it("refuses bearer tokens until the extension phase", async () => {
    const res = await routes.me(request("/me", { headers: { authorization: "Bearer abc" } }));
    expect(res.status).toBe(401);
  });

  it("GET /me returns the user, current workspace and permissions", async () => {
    const { status, body } = await json(await routes.me(request("/me", { cookie: owner.cookie })));
    expect(status).toBe(200);
    expect(body.user.email).toBe("owner@example.test");
    expect(body.workspace.id).toBe(betaId);
    expect(body.roles).toEqual(["organiser"]);
    expect(body.permissions.organization).toEqual(["update", "delete"]);
  });

  it("a new login starts in the user's first workspace", async () => {
    const { body } = await json(await routes.me(request("/me", { cookie: editor.cookie })));
    expect(body.workspace.id).toBe(betaId);
    expect(body.roles).toEqual(["editor"]);
  });

  it("X-Workspace-Id switches workspace; other people's workspaces are 403", async () => {
    const own = await routes.current(request("/workspaces/current", { cookie: owner.cookie, headers: { "x-workspace-id": alphaId } }));
    expect((await own.json()).slug).toBe("alpha-events");

    const foreign = await routes.current(request("/workspaces/current", { cookie: editor.cookie, headers: { "x-workspace-id": alphaId } }));
    expect(foreign.status).toBe(403);
    const missing = await routes.current(request("/workspaces/current", { cookie: editor.cookie, headers: { "x-workspace-id": "does-not-exist" } }));
    expect(await missing.json()).toMatchObject({ error: { message: (await foreign.json()).error.message } });
  });
});

describe("GET /workspaces (pagination)", () => {
  it("pages through the list with nextCursor", async () => {
    const first = await json(await routes.workspaces(request("/workspaces?limit=1", { cookie: owner.cookie })));
    expect(first.body.data.map((w: { slug: string }) => w.slug)).toEqual(["alpha-events"]);
    expect(first.body.nextCursor).toEqual(expect.any(String));

    const second = await json(
      await routes.workspaces(request(`/workspaces?limit=1&cursor=${first.body.nextCursor}`, { cookie: owner.cookie })),
    );
    expect(second.body.data).toHaveLength(1);
    expect(second.body.data[0]).toMatchObject({ slug: "beta-events", isCurrent: true, roles: ["organiser"] });
    expect(second.body.nextCursor).toBeNull();
  });

  it("400 for a bad limit or cursor", async () => {
    const tooBig = await json(await routes.workspaces(request("/workspaces?limit=500", { cookie: owner.cookie })));
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.details.issues[0].path).toBe("limit");
    const badCursor = await routes.workspaces(request("/workspaces?cursor=zzz", { cookie: owner.cookie }));
    expect(badCursor.status).toBe(400);
  });
});

describe("PATCH /workspaces/current", () => {
  it("updates and normalises the colour", async () => {
    const { status, body } = await json(
      await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: { name: "Beta Live", brandColor: "#1a2b3c" } })),
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: betaId, name: "Beta Live", brandColor: "#1A2B3C" });
  });

  it("400 lists every invalid and unknown field", async () => {
    const { status, body } = await json(
      await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: { slug: "Bad Slug", brandColor: "red", extra: 1 } })),
    );
    expect(status).toBe(400);
    expect(body.error.details.issues.map((i: { path: string }) => i.path)).toEqual(["slug", "brandColor", "extra"]);
  });

  it("400 for an empty body and for invalid JSON", async () => {
    expect((await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: {} }))).status).toBe(400);
    const broken = await json(await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: "{oops" })));
    expect(broken.body.error.code).toBe("invalid_json");
  });

  it("409 when the slug is taken", async () => {
    const { status, body } = await json(
      await routes.update(request("/workspaces/current", { method: "PATCH", cookie: owner.cookie, body: { slug: "alpha-events" } })),
    );
    expect(status).toBe(409);
    expect(body.error.code).toBe("slug_taken");
  });

  it("403 for an editor", async () => {
    const res = await routes.update(request("/workspaces/current", { method: "PATCH", cookie: editor.cookie, body: { name: "Hijack" } }));
    expect(res.status).toBe(403);
    expect((await routes.current(request("/workspaces/current", { cookie: editor.cookie }))).status).toBe(200);
  });
});

describe("wrapper behaviour", () => {
  it("429 with Retry-After once the endpoint's limit is used up", async () => {
    const limited = handle(
      defineEndpoint({ id: "test.limited", method: "GET", path: "/t", summary: "t", tag: "Test", access: "user", rateLimit: { max: 2, window: 60 }, response: z.object({ ok: z.boolean() }) }),
      () => ({ ok: true }),
    );
    const statuses = [];
    let last: Response | undefined;
    for (let i = 0; i < 3; i++) {
      last = await limited(request("/t", { cookie: owner.cookie }));
      statuses.push(last.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(last!.headers.get("ratelimit-remaining")).toBe("0");
  });

  it("hides unexpected errors behind a generic 500 and logs them", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = handle(
      defineEndpoint({ id: "test.broken", method: "GET", path: "/t", summary: "t", tag: "Test", access: "public", response: z.object({}) }),
      () => {
        throw new Error("secret database detail");
      },
    );
    const { status, body } = await json(await broken(request("/t")));
    expect(status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("passes AppErrors through unchanged", async () => {
    const gone = handle(
      defineEndpoint({ id: "test.gone", method: "GET", path: "/t", summary: "t", tag: "Test", access: "public", response: z.object({}) }),
      () => {
        throw errors.notFound("thing_not_found", "Thing not found.");
      },
    );
    const { status, body } = await json(await gone(request("/t")));
    expect(status).toBe(404);
    expect(body.error).toMatchObject({ code: "thing_not_found", message: "Thing not found." });
  });

  it("fails loudly (outside production) when a handler breaks its response schema", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const drifted = handle(
      defineEndpoint({ id: "test.drift", method: "GET", path: "/t", summary: "t", tag: "Test", access: "public", response: z.object({ count: z.number() }) }),
      () => ({ count: "three" }) as unknown as { count: number },
    );
    expect((await drifted(request("/t"))).status).toBe(500);
    expect(String(log.mock.calls[0]?.[1])).toContain("does not match its schema");
    log.mockRestore();
  });
});
```

It builds the same route functions as the files in `frontend/src/app/api/v1` and calls them with real `Request` objects. The only thing missing is the network.

`backend/tests/openapi.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { endpoints } from "../src/api/endpoints/index.ts";
import { buildOpenApiDocument } from "../src/api/openapi.ts";

describe("OpenAPI document", () => {
  const doc = buildOpenApiDocument(endpoints, "http://localhost:3000");

  it("lists every endpoint once, with a unique operationId", () => {
    const operations = Object.values(doc.paths).flatMap((methods) => Object.values(methods)) as { operationId: string }[];
    expect(operations).toHaveLength(Object.keys(endpoints).length);
    expect(new Set(operations.map((o) => o.operationId)).size).toBe(operations.length);
  });

  it("documents query parameters, body and permission", () => {
    const list = (doc.paths["/workspaces"] as Record<string, { parameters: { name: string }[] }>).get!;
    expect(list.parameters.map((p) => p.name)).toEqual(["limit", "cursor"]);
    const patch = (doc.paths["/workspaces/current"] as Record<string, Record<string, unknown>>).patch!;
    expect(patch["x-permission"]).toEqual({ organization: ["update"] });
    expect(JSON.stringify(patch.requestBody)).toContain("brandColor");
  });

  it("is valid JSON with the 3.1 header", () => {
    expect(JSON.parse(JSON.stringify(doc)).openapi).toBe("3.1.0");
  });
});
```

## Step 6: Run the tests

Run (in `iventis`): `npm test`

Check: the output ends with
```
 Test Files  5 passed (5)
      Tests  38 passed (38)
```

**Prove the tests can fail.** A test suite that can never fail is worth nothing. Try it once:
1. In `backend/src/api/context.ts`, change the line `if (!can(ctx.workspace.roles, permission)) throw errors.forbidden();` to `void can; void permission;`.
2. Run `npm test`. The test **"403 for an editor"** fails.
3. Undo the change (`git checkout backend/src/api/context.ts`) and run `npm test` again: all pass.

## Step 7: Scripts

`backend/package.json` now has `db:seed`, `test` (`vitest run`, once) and `test:watch` (`vitest`, re-runs on every save):

```json
{
  "name": "@iventis/backend",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    "./db": "./src/db/client.ts",
    "./db/schema": "./src/db/schema/index.ts",
    "./env": "./src/env.ts",
    "./health": "./src/health.ts",
    "./auth": "./src/auth/auth.ts",
    "./auth/client": "./src/auth/client.ts",
    "./auth/session": "./src/auth/session.ts",
    "./auth/permissions": "./src/auth/permissions.ts",
    "./email": "./src/email/index.ts",
    "./auth/next": "./src/auth/next.ts",
    "./auth/cookies": "./src/auth/cookies.ts",
    "./api": "./src/api/index.ts",
    "./api/openapi": "./src/api/openapi.ts",
    "./services/*": "./src/services/*.ts",
    "./schemas/*": "./src/schemas/*.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "db:setup": "node --env-file-if-exists=../.env scripts/setup-db.ts",
    "db:seed": "node --env-file-if-exists=../.env scripts/seed.ts",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "db:studio": "drizzle-kit studio",
    "auth:generate": "node --env-file-if-exists=../.env ../node_modules/auth/dist/index.mjs generate --config src/auth/auth.ts --output src/db/schema/auth.ts --yes",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "better-auth": "^1.7.31",
    "drizzle-orm": "^0.45.4",
    "pg": "^8.23.1",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/node": "^24.19.5",
    "@types/pg": "^8.23.1",
    "auth": "^1.7.31",
    "drizzle-kit": "^0.31.11",
    "typescript": "^5.9.3",
    "vitest": "^5.1.2"
  },
  "peerDependencies": {
    "next": ">=16"
  }
}
```

The frontend gets a `typecheck` script, so `npm run typecheck` at the root checks both packages. It runs `next typegen` first: that command writes `next-env.d.ts`, which tells TypeScript what an imported `.jpg` is. The file is generated and ignored by Git, so a fresh copy (like CI) does not have it, and without `typegen` you get `Cannot find module '@/assets/images/....jpg'`.

```json
{
  "name": "iventis-frontend",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "typecheck": "next typegen && tsc --noEmit"
  },
  "dependencies": {
    "@iventis/backend": "^0.1.0",
    "next": "16.5.3",
    "react": "19.3.1",
    "react-dom": "19.3.1"
  },
  "devDependencies": {
    "@tailwindcss/container-queries": "^0.1.1",
    "@types/node": "^24.19.5",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "autoprefixer": "^10.7.1",
    "eslint": "^10",
    "eslint-config-next": "16.5.3",
    "postcss": "^8.5.35",
    "tailwindcss": "^3.4.19",
    "typescript": "^5"
  }
}
```

The root `package.json` gains `lint`, `db:seed` and `test`:

```json
{
  "name": "iventis",
  "private": true,
  "workspaces": [
    "backend",
    "frontend"
  ],
  "scripts": {
    "dev": "npm run dev --workspace frontend",
    "build": "npm run build --workspace frontend",
    "start": "npm run start --workspace frontend",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "lint": "npm run lint --workspace frontend",
    "db:setup": "npm run db:setup --workspace backend",
    "db:seed": "npm run db:seed --workspace backend",
    "db:generate": "npm run db:generate --workspace backend",
    "db:migrate": "npm run db:migrate --workspace backend",
    "db:studio": "npm run db:studio --workspace backend",
    "test": "npm run test --workspace backend"
  }
}
```

Check (in `iventis`): `npm run typecheck` and `npm run lint` both finish without errors.

## Step 8: Let Git see the `.github` folder

The root `.gitignore` is a whitelist (guide 01): everything at the root is ignored unless listed. Add one line under `!/packages/`:
```
!/.github/
```
Remember that `.gitignore` itself is never committed (it ignores itself), so make this change on every machine that pushes.

Check: `git status` shows `.github/` as untracked once Step 9 creates the file.

## Step 9: The CI workflow

Create `.github/workflows/ci.yml` (in `iventis`):

```yaml
# Checks every push and pull request: install, typecheck, lint, test, build.
# Tests run against a throwaway PostgreSQL 17 started for each run.
name: CI

on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 20

    services:
      postgres:
        image: postgres:17
        env:
          POSTGRES_USER: iventis
          POSTGRES_PASSWORD: iventis
          POSTGRES_DB: iventis_test
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U iventis"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10

    # Settings for CI only. These are not secrets: the database exists only
    # for this run, and nothing is deployed from here.
    env:
      DATABASE_URL: postgres://iventis:iventis@localhost:5432/iventis_test
      TEST_DATABASE_URL: postgres://iventis:iventis@localhost:5432/iventis_test
      APP_URL: http://localhost:3000
      BETTER_AUTH_SECRET: ci-only-secret-not-used-anywhere-else-0123456789
      EMAIL_TRANSPORT: outbox
      NEXT_TELEMETRY_DISABLED: "1"

    steps:
      - uses: actions/checkout@v5

      - uses: actions/setup-node@v5
        with:
          node-version: 24
          cache: npm

      - name: Install
        run: npm ci

      - name: Typecheck
        run: npm run typecheck

      - name: Lint
        run: npm run lint

      - name: Test
        run: npm test

      - name: Build
        run: npm run build
```

What each part does:
- **`on`:** run on every push to `main` and on every pull request.
- **`concurrency`:** if you push twice quickly, the older run is cancelled.
- **`services.postgres`:** GitHub starts a fresh PostgreSQL 17 for each run and deletes it afterwards. `options` waits until it accepts connections.
- **`env`:** the settings `.env` provides locally. They are not secrets: this database lives for a few minutes and nothing is deployed from CI. Never put real secrets in this file; real ones go in the repository's **Settings → Secrets**.
- **`npm ci`:** installs exactly what `package-lock.json` says (faster and stricter than `npm install`).
- `actions/checkout@v5` and `actions/setup-node@v5` run on Node 24. The older `@v4` versions run on Node 20, which GitHub has retired for actions.

> Save the file as UTF-8 **without** a byte-order mark. Windows PowerShell 5's `Set-Content -Encoding utf8` adds one; VS Code and Git Bash do not.

Commit and push (guide 01 rules: check the staged files first). Then open https://github.com/laresh1090/iventis/actions, or run `gh run list --limit 1` in a terminal.

Check: the **CI** run turns green, and every step (Install, Typecheck, Lint, Test, Build) has a tick.

## Verify the whole guide
- [ ] `npm run db:seed` prints the four demo people; running it twice works
- [ ] Logging in as `amara@demo.iventis.test` / `iventis-demo-2026` goes straight to `/dashboard` with "Lagos Founders Meetup"
- [ ] `curl` login as `chloe@demo.iventis.test`, then `GET /api/v1/me` shows the workspace and `"roles":["editor"]` (a fresh login already has a current workspace)
- [ ] `NODE_ENV=production node --env-file=.env backend/scripts/seed.ts` (in `iventis`, Git Bash) prints `Seed refused: ...`
- [ ] `npm test`: 38 passed
- [ ] The GitHub Actions run for your push is green

## Troubleshooting
- **`TEST_DATABASE_URL must be set and point at a database whose name ends in _test`:** add `TEST_DATABASE_URL` to `iventis/.env` (guide 02).
- **Tests fail with `password authentication failed`:** the `iventis` login has no access to `iventis_test`; run `npm run db:setup` again (guide 02).
- **`Seed refused`:** `APP_URL` in `.env` is not localhost, or `NODE_ENV` is `production`.
- **Seed fails with "duplicate key ... workspace_slug_unique":** someone else's workspace already uses `lagos-founders-meetup` in your dev database; delete it in `npm run db:studio` or rename it.
- **CI fails at "Install" with `npm ci` lockfile errors:** `package-lock.json` is out of date; run `npm install` locally and commit the lockfile.
- **CI fails at "Typecheck" with `Cannot find module '@/assets/images/...jpg'`:** the frontend `typecheck` script must be `next typegen && tsc --noEmit` (Step 7).
- **CI cannot find the workflow:** `.github/` was not committed; check Step 8.

## Versions used
- vitest 5.1.2, @types/node 24.19.5
- better-auth 1.7.31, drizzle-orm 0.45.4, pg 8.23.1, zod 4.6.7
- GitHub Actions: actions/checkout@v5, actions/setup-node@v5, postgres:17, Node 24
