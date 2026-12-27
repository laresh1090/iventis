# 05. API foundation

**Goal:** every `/api/v1` route is built the same way. One wrapper handles login, workspace, permission, rate limit, input checking and errors. Routes are described once and documented automatically at `/api/v1/openapi.json`. As real examples, this guide adds `GET /me`, `GET /workspaces` (paginated), and `GET` + `PATCH /workspaces/current`.
**Time:** about 3 hours.
**Before you start:** guides 01–04 are done, PostgreSQL is running, `npm run typecheck` passes (in `iventis`), and you can sign up and log in.

## What you will build

```
Request ─► frontend/src/app/api/v1/<route>/route.ts   (2–5 lines)
              export const PATCH = handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body))
                          │                    │                                   │
                          │                    │                                   └─ service: backend/src/services/*.ts
                          │                    └─ endpoint definition: backend/src/api/endpoints/*.ts
                          │                        (method, path, access, permission, Zod schemas)
                          └─ the wrapper: backend/src/api/handler.ts
                               1. request id          X-Request-Id on every response
                               2. who is calling      session cookie (Better Auth)
                               3. rate limit          table rate_limit → 429
                                  login required?     → 401
                               4. workspace + role    X-Workspace-Id or current workspace → 403
                               5. validate input      params, query, JSON body → 400
                               6. run, check output   (outside production) → JSON
                               7. any error           → { "error": { code, message, requestId, details } }

backend/src/api/openapi.ts  ── reads every endpoint definition ──► GET /api/v1/openapi.json
```

Words used in this guide:
- **Endpoint definition:** a plain object that describes one route: its method, path, who may call it, the permission it needs, and the shape of its input and output. It is written once and used by the wrapper, the API docs and (later) the extension.
- **Context (`ctx`):** who is calling and in which workspace. Services receive it as their first argument.
- **Service:** a function in `backend/src/services` that does the real work (reads or writes the database). Routes, scripts and tests all call services, so the logic lives in one place.
- **Rate limit:** the most requests one caller may make in a time window, e.g. 30 per minute. Over the limit, the API answers `429 Too Many Requests`.
- **Cursor pagination:** a list is returned in pages; each page ends with a `nextCursor` string. Send it back as `?cursor=...` to get the next page.
- **OpenAPI:** a standard JSON format that describes an API. Tools such as Postman, Insomnia or Swagger UI can import it.

Why build this before any feature: every later phase (events, guests, emails, the extension) adds dozens of routes. If each route handled login, errors and validation by itself, they would all behave a little differently, and every fix would need to be made dozens of times.

---

## Step 1: Allow only "erasable" TypeScript in the backend

Backend scripts (like `scripts/setup-db.ts`, and the seed script in the next guide) run directly with Node, which removes the types and runs the rest. That only works for TypeScript that can simply be erased. Enums, `namespace` and constructor shortcuts like `constructor(private x: string)` are not erasable.

Replace `backend/tsconfig.json` with:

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
  "include": ["src", "scripts", "drizzle.config.ts"]
}
```

The new line is `"erasableSyntaxOnly": true`. From now on, `tsc` reports an error if anyone writes such code.

Check (in `backend`): `npx tsc --noEmit -p .` prints nothing.

## Step 2: The rate_limit table

Rate-limit counts are stored in Postgres, not in memory. In memory, every server would have its own count, and a restart would reset it. In Postgres, the limit holds for every server and survives restarts.

Create `backend/src/db/schema/rate-limit.ts`:

```ts
/**
 * rate_limit: one row per "who is calling what", counting requests in the
 * current time window. Used by both our API (src/api/rate-limit.ts) and the
 * login endpoints (Better Auth), so limits hold across every server instance.
 *
 * Example row: key "api:workspaces.update:usr_123", count 4, window started
 * 12:00:05. The count resets when the window has passed.
 */
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const rateLimit = pgTable(
  "rate_limit",
  {
    key: text().primaryKey(),
    count: integer().notNull(),
    windowStart: timestamp({ withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("rate_limit_window_start_idx").on(t.windowStart)],
);
```

Add it to `backend/src/db/schema/index.ts`:

```ts
/**
 * Database schema: every table, re-exported from one place.
 * Each area has its own file.
 *
 * auth.ts is GENERATED from src/auth/auth.ts by the Better Auth CLI
 * (`npm run auth:generate`). Never edit it by hand: change the auth config,
 * then regenerate.
 */
export * from "./auth.ts";
export * from "./email.ts";
export * from "./rate-limit.ts";
```

Generate and apply the migration (in `backend`):
```
npx drizzle-kit generate --name rate_limit
npx drizzle-kit migrate
```
`generate` writes `backend/src/db/migrations/0001_rate_limit.sql`. It must contain exactly:

```sql
CREATE TABLE "rate_limit" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"window_start" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rate_limit_window_start_idx" ON "rate_limit" USING btree ("window_start");
```

Check: the output of `migrate` ends with `migrations applied successfully!`.

## Step 3: Errors

Create `backend/src/api/errors.ts`:

```ts
/**
 * API errors.
 *
 * Services throw an AppError when something expected goes wrong ("event not
 * found", "slug taken"). The route wrapper (handler.ts) turns it into the
 * standard error JSON:
 *
 *   { "error": { "code": "slug_taken", "message": "...", "requestId": "..." } }
 *
 * Anything else that is thrown is treated as our bug: the client gets a 500
 * with a generic message, and the real error is logged on the server.
 */
import { z } from "zod";

export class AppError extends Error {
  /** HTTP status code, e.g. 404. */
  readonly status: number;
  /** Stable machine-readable code in snake_case, e.g. "event_not_found". */
  readonly code: string;
  /** Extra information for the client, e.g. which fields are invalid. */
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Shortcuts for the common cases, so services read clearly. */
export const errors = {
  invalidInput: (message: string, details?: Record<string, unknown>) =>
    new AppError(400, "invalid_input", message, details),
  unauthorized: (message = "Please log in to continue.") => new AppError(401, "unauthorized", message),
  forbidden: (message = "You don't have permission to do that.") => new AppError(403, "forbidden", message),
  notFound: (code: string, message: string) => new AppError(404, code, message),
  conflict: (code: string, message: string) => new AppError(409, code, message),
  businessRule: (code: string, message: string) => new AppError(422, code, message),
  rateLimited: (retryAfterSeconds: number) =>
    new AppError(429, "rate_limited", "Too many requests. Please wait a moment and try again.", {
      retryAfterSeconds,
    }),
};

/** The error body, as a Zod schema, so it appears in the OpenAPI document. */
export const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** Postgres error code for "unique value already exists". */
export function isUniqueViolation(err: unknown): boolean {
  const cause = (err as { cause?: unknown })?.cause ?? err;
  return (cause as { code?: string })?.code === "23505";
}
```

How to use it:
- In a service, `throw errors.notFound("event_not_found", "Event not found.")`. The client receives status 404 with `{"error":{"code":"event_not_found","message":"Event not found.","requestId":"req_..."}}`.
- The **code** is for programs (the web app and the extension check it); never change an existing code. The **message** is for people; write it as a short, friendly sentence.
- `requestId` is also in the `X-Request-Id` response header. When a user reports a problem, ask for it: the server log has the same id next to the real error.
- Anything thrown that is **not** an `AppError` is our bug. The client gets a generic 500 message, and the details go to the server log only. This way, database errors and stack traces never reach the browser.

Note the class sets its fields inside the constructor instead of using `constructor(readonly status: number ...)`. That shortcut is not erasable (Step 1).

## Step 4: Rate limiting

Create `backend/src/api/rate-limit.ts`:

```ts
/**
 * Rate limiting, stored in Postgres (table rate_limit).
 *
 * consume(key, rule) counts one request for `key` and says whether it is
 * allowed. It is a single SQL statement, so two requests arriving at the same
 * moment can never both slip past the limit, and it works the same with one
 * server or many.
 *
 * The window is "fixed": the first request starts a window of `window`
 * seconds; when it has passed, the next request starts a new one at count 1.
 */
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";

export type RateLimitRule = {
  /** Most requests allowed in one window. */
  max: number;
  /** Window length in seconds (keep it at 1 hour or less: old rows are cleaned after 1 day). */
  window: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the window resets. */
  resetSeconds: number;
};

export async function consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  const { rows } = await db.execute<{ count: number; reset_seconds: number }>(sql`
    insert into rate_limit as r (key, count, window_start)
    values (${key}, 1, now())
    on conflict (key) do update set
      count = case
        when r.window_start <= now() - make_interval(secs => ${rule.window}::double precision) then 1
        else r.count + 1
      end,
      window_start = case
        when r.window_start <= now() - make_interval(secs => ${rule.window}::double precision) then now()
        else r.window_start
      end
    returning
      r.count,
      greatest(1, ceil(extract(epoch from (r.window_start + make_interval(secs => ${rule.window}::double precision) - now()))))::int as reset_seconds
  `);
  const row = rows[0]!;

  // Now and then, delete rows nobody has used for a day, so the table stays small.
  if (Math.random() < 0.001) {
    db.execute(sql`delete from rate_limit where window_start < now() - interval '1 day'`).catch(() => {});
  }

  return {
    allowed: row.count <= rule.max,
    limit: rule.max,
    remaining: Math.max(0, rule.max - row.count),
    resetSeconds: row.reset_seconds,
  };
}

/**
 * Storage for Better Auth's own rate limiter (login, sign-up, reset...).
 * Plugged in through `rateLimit.customStorage` in src/auth/auth.ts.
 */
export const authRateLimitStorage = {
  async consume(key: string, rule: { window: number; max: number }) {
    const result = await consume(`auth:${key}`, rule);
    return { allowed: result.allowed, retryAfter: result.allowed ? null : result.resetSeconds };
  },
};

/**
 * The caller's IP address, for limiting people who are not logged in.
 * Locally there is no proxy, so this is usually "unknown" and all anonymous
 * requests share one bucket. In production the hosting platform sets
 * x-forwarded-for / x-real-ip and overwrites any value the client sent.
 */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}
```

How the SQL works, in plain words:
1. Try to **insert** a row for this key with count 1.
2. If the row already exists (`on conflict`), **update** it: if its window has ended, start a new window at count 1, otherwise add 1.
3. **Return** the new count and the seconds left in the window.

It is one statement, so Postgres handles it atomically: if 50 requests arrive at the same moment, each one gets a different count, and the 31st sees 31. Doing "read the count, then write count+1" as two steps would let several requests read the same old count and all slip through.

The keys look like this:
- `api:workspaces.updateCurrent:u:<user id>` for logged-in calls (one bucket per endpoint per user)
- `api:me.get:ip:<ip address>` for logged-out calls
- `auth:<ip>|/sign-in/email` for login endpoints (Better Auth builds this part)

## Step 5: Use the same store for login (Better Auth)

Better Auth has its own rate limiter for the login endpoints. By default it is only on in production and keeps counts in memory. We switch it on everywhere and point it at our table, through `authRateLimitStorage` from Step 4.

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
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink, organization } from "better-auth/plugins";
import { db } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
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

The new parts are the import of `authRateLimitStorage` and the `rateLimit` block. Better Auth's defaults then apply: 100 requests per 10 seconds per IP address, and stricter rules: sign-in, sign-up and password changes 3 per 10 seconds; password-reset emails 3 per 60 seconds.

> If you test logins by hand and suddenly get `429`, wait 10 seconds. To start fresh in development, run `delete from rate_limit;` against `iventis_dev` (Step 15 shows how).

## Step 6: Permission helpers

Add helper functions to the end of `backend/src/auth/permissions.ts`. The full file is now:

```ts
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
```

- `Permission` is a type, so TypeScript rejects typos: `{ event: ["wrtie"] }` does not compile.
- `parseRoles("editor,door_staff")` gives `["editor", "door_staff"]`. Better Auth stores several roles in one text column, separated by commas.
- `can(["editor"], { organization: ["update"] })` gives `false`.
- `permissionsOf(["door_staff"])` gives `{ event: ["read"], guest: ["read"], checkin: ["scan"] }`; `GET /me` returns this, so the web app can hide buttons the user may not press.

## Step 7: The request context

Create `backend/src/api/context.ts`:

```ts
/**
 * Who is calling, and in which workspace.
 *
 * Every API route gets a context ("ctx") built from the request:
 *   - PublicContext     anyone; `user` may be null
 *   - UserContext       a logged-in user
 *   - WorkspaceContext  a logged-in user acting inside one workspace they belong to
 *
 * Services take a context as their first argument. Because the context is a
 * plain object, scripts (seed data) and tests can build one by hand without
 * any HTTP request.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership } from "../db/schema/index.ts";
import { getSession } from "../auth/session.ts";
import { can, parseRoles, type Permission, type RoleName } from "../auth/permissions.ts";
import { errors } from "./errors.ts";

export type Access = "public" | "user" | "workspace";

export type ContextUser = { id: string; email: string; name: string; image: string | null };

export type PublicContext = {
  requestId: string;
  user: ContextUser | null;
  sessionId: string | null;
  /** The workspace saved in the login session ("current workspace"), if any. */
  activeWorkspaceId: string | null;
};
export type UserContext = PublicContext & { user: ContextUser; sessionId: string };
export type WorkspaceContext = UserContext & { workspace: { id: string; roles: RoleName[] } };

export type ContextFor<A extends Access> = A extends "workspace"
  ? WorkspaceContext
  : A extends "user"
    ? UserContext
    : PublicContext;

/** Header a client can send to pick a workspace other than the current one. */
export const WORKSPACE_HEADER = "x-workspace-id";

/** Reads the login session from the request headers (cookie). */
export async function resolveCaller(headers: Headers, requestId: string): Promise<PublicContext> {
  // Bearer tokens (extension, API clients) arrive with the extension in Phase 2.
  // Until then, refuse them clearly instead of silently ignoring them.
  if (headers.get("authorization")?.toLowerCase().startsWith("bearer ")) {
    throw errors.unauthorized("API tokens are not supported yet. Use the web app's login session.");
  }
  const result = await getSession(headers);
  if (!result) return { requestId, user: null, sessionId: null, activeWorkspaceId: null };
  return {
    requestId,
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      image: result.user.image ?? null,
    },
    sessionId: result.session.id,
    activeWorkspaceId: result.session.activeOrganizationId ?? null,
  };
}

/**
 * Picks the workspace for this request (header first, then the session's
 * current workspace) and checks the user is a member of it.
 */
export async function resolveWorkspace(ctx: UserContext, headers: Headers): Promise<WorkspaceContext> {
  const workspaceId = headers.get(WORKSPACE_HEADER)?.trim() || ctx.activeWorkspaceId;
  if (!workspaceId) {
    throw errors.invalidInput("Choose a workspace first.", { reason: "workspace_required" });
  }
  const [row] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.organizationId, workspaceId), eq(membership.userId, ctx.user.id)))
    .limit(1);
  const roleNames = parseRoles(row?.role);
  // Same answer whether the workspace does not exist or the user is not in it,
  // so nobody can probe for other people's workspace ids.
  if (roleNames.length === 0) throw errors.forbidden("You are not a member of this workspace.");
  return { ...ctx, workspace: { id: workspaceId, roles: roleNames } };
}

/** Stops the request with 403 unless the caller's role allows `permission`. */
export function assertCan(ctx: WorkspaceContext, permission: Permission): void {
  if (!can(ctx.workspace.roles, permission)) throw errors.forbidden();
}
```

Points to notice:
- There are three access levels: `public` (anyone), `user` (logged in), `workspace` (logged in **and** a member of the chosen workspace).
- The workspace comes from the `X-Workspace-Id` header if the client sends one, otherwise from the session's current workspace (set in onboarding, Guide 04).
- A workspace that does not exist and a workspace the user is not in give the **same** 403 message, so nobody can discover other people's workspace ids by trying them.
- A request with `Authorization: Bearer ...` gets a clear 401 for now. Tokens for the extension come in Phase 2.

## Step 8: Pagination helpers

Create `backend/src/api/pagination.ts`:

```ts
/**
 * Cursor pagination: `?limit=50&cursor=...` -> `{ data: [...], nextCursor }`.
 *
 * Why cursors instead of page numbers: with "page 3" a row added while you
 * read shifts everything and you see duplicates; a cursor says "continue after
 * this exact row", so lists stay correct and fast however long they get.
 *
 * Lists are ordered by (created_at, id). The cursor is the last row's pair,
 * encoded as URL-safe base64. Clients must treat it as an opaque string.
 */
import { and, eq, gt, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { errors } from "./errors.ts";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Query schema for every list endpoint. Extend it with filters as needed. */
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(200).optional(),
});
export type PageQuery = z.infer<typeof pageQuery>;

/** Response schema for a list of `item`. */
export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}

type Cursor = { createdAt: Date; id: string };

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString("base64url");
}

export function decodeCursor(cursor: string | undefined): Cursor | null {
  if (!cursor) return null;
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    const createdAt = new Date(String(iso));
    if (typeof id !== "string" || Number.isNaN(createdAt.getTime())) throw new Error("bad cursor");
    return { createdAt, id };
  } catch {
    throw errors.invalidInput("The cursor is not valid. Start again without it.", { field: "cursor" });
  }
}

/** WHERE condition "comes after the cursor" for a (createdAt, id) ordering. */
export function afterCursor(createdAt: PgColumn, id: PgColumn, cursor: Cursor | null): SQL | undefined {
  if (!cursor) return undefined;
  return or(gt(createdAt, cursor.createdAt), and(eq(createdAt, cursor.createdAt), gt(id, cursor.id)));
}

/**
 * Builds the page from rows fetched with `limit + 1`: the extra row only
 * tells us whether another page exists.
 */
export function toPage<Row, Item>(
  rows: Row[],
  limit: number,
  cursorOf: (row: Row) => { createdAt: Date; id: string },
  map: (row: Row) => Item,
): { data: Item[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  const next = hasMore && last ? cursorOf(last) : null;
  return { data: pageRows.map(map), nextCursor: next ? encodeCursor(next.createdAt, next.id) : null };
}
```

How a service uses it (you will see the real one in Step 12):
1. `decodeCursor(query.cursor)` turns the client's cursor back into `{ createdAt, id }` (or 400 if it was tampered with).
2. Query with `where(afterCursor(table.createdAt, table.id, cursor))`, `orderBy(createdAt, id)` and `limit(limit + 1)`.
3. `toPage(rows, limit, ...)` cuts the extra row and builds `nextCursor`.

Fetching one row more than asked is how we know whether there is a next page, without a slow `count(*)`.

**Timestamps for new tables:** the cursor stores times with millisecond precision. Give every new table's `created_at` `precision: 3` (as in Step 2), so the cursor and the stored time always match exactly.

## Step 9: Endpoint definitions

Create `backend/src/api/endpoint.ts`:

```ts
/**
 * Endpoint definitions: the contract of one API route, written once.
 *
 * A definition says the method, path, who may call it, which permission it
 * needs, and the Zod schemas for its input and output. The same object is used
 *   1. by the route wrapper (handler.ts) to check access and validate input,
 *   2. by the OpenAPI generator (openapi.ts) to document the route,
 *   3. later by the extension, to share the exact request and response types.
 */
import type { z } from "zod";
import type { Permission } from "../auth/permissions.ts";
import type { Access } from "./context.ts";
import type { RateLimitRule } from "./rate-limit.ts";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type EndpointDef = {
  /** Unique id, "area.action". Also the OpenAPI operationId and the rate-limit bucket. */
  id: string;
  method: HttpMethod;
  /** Path after /api/v1, with {name} for path parameters: "/events/{id}". */
  path: string;
  summary: string;
  description?: string;
  tag: string;
  access: Access;
  /** Checked after the workspace is known (only for access "workspace"). */
  permission?: Permission;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  /** The success body. null means "no body" (204). */
  response: z.ZodType | null;
  /** Success status. Default: 201 for POST, 204 when response is null, else 200. */
  successStatus?: number;
  /** Override the default limit, or false to switch it off (health checks). */
  rateLimit?: RateLimitRule | false;
};

/** Keeps the exact literal types (access, schemas) of a definition. */
export function defineEndpoint<const D extends EndpointDef>(def: D): D {
  return def;
}
```

`defineEndpoint` does nothing at run time. It only tells TypeScript to keep the exact types (for example `access: "workspace"` rather than any string), so the wrapper knows which context type the handler receives.

## Step 10: The route wrapper

Install nothing new: `next` is already installed for the frontend, and npm workspaces make it visible to the backend. Declare that the backend expects it, by adding to `backend/package.json` (full file in Step 14):
```json
"peerDependencies": { "next": ">=16" }
```

Create `backend/src/api/handler.ts`:

```ts
/**
 * The route wrapper. Every /api/v1 route is built with it:
 *
 *   export const PATCH = handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) =>
 *     workspaces.updateCurrent(ctx, body),
 *   );
 *
 * For each request it does, in order:
 *   1. give the request an id (X-Request-Id), returned on every response
 *   2. find the logged-in user (from the session cookie)
 *   3. count the request against the rate limit; 429 if over;
 *      then 401 if the route needs a logged-in user and there is none
 *   4. pick the workspace and check membership + permission; 403 if not allowed
 *   5. validate path params, query and JSON body with the endpoint's schemas; 400 if invalid
 *   6. run the handler and send its result as JSON
 *   7. turn any thrown error into the standard error JSON
 *
 * Route files stay a few lines long, and every route behaves the same way.
 */
import { connection } from "next/server";
import { z } from "zod";
import { env } from "../env.ts";
import {
  assertCan,
  resolveCaller,
  resolveWorkspace,
  type ContextFor,
  type UserContext,
} from "./context.ts";
import type { EndpointDef } from "./endpoint.ts";
import { AppError, errors, type ErrorBody } from "./errors.ts";
import { clientIp, consume, type RateLimitRule } from "./rate-limit.ts";

/** Default limits per caller per endpoint. */
const DEFAULT_LIMITS: Record<"anonymous" | "user", RateLimitRule> = {
  anonymous: { max: 60, window: 60 },
  user: { max: 300, window: 60 },
};

type Infer<S> = S extends z.ZodType ? z.output<S> : undefined;

export type HandlerInput<E extends EndpointDef> = {
  ctx: ContextFor<E["access"]>;
  params: Infer<E["params"]>;
  query: Infer<E["query"]>;
  body: Infer<E["body"]>;
  request: Request;
  /** Change the success status or add headers from inside the handler. */
  response: { status: number; headers: Headers };
};

type HandlerResult<E extends EndpointDef> = E["response"] extends z.ZodType
  ? z.input<E["response"]>
  : void;

/** What Next.js passes as the second argument to a route handler. */
type RouteContext = { params?: Promise<Record<string, string | string[] | undefined>> };

export function handle<const E extends EndpointDef>(
  endpoint: E,
  fn: (input: HandlerInput<E>) => Promise<HandlerResult<E>> | HandlerResult<E>,
) {
  return async function route(request: Request, routeContext?: RouteContext): Promise<Response> {
    // Never cache or prerender an API response; run at request time.
    await connection();

    const requestId = requestIdFrom(request.headers);
    const headers = new Headers({ "X-Request-Id": requestId, "Cache-Control": "no-store" });

    try {
      // 2. Who is calling
      const caller = await resolveCaller(request.headers, requestId);

      // 3. Rate limit, per endpoint and per user (or per IP when logged out).
      //    Done before the login check so logged-out guessing is limited too.
      if (endpoint.rateLimit !== false) {
        const rule = endpoint.rateLimit ?? (caller.user ? DEFAULT_LIMITS.user : DEFAULT_LIMITS.anonymous);
        const who = caller.user ? `u:${caller.user.id}` : `ip:${clientIp(request.headers)}`;
        const result = await consume(`api:${endpoint.id}:${who}`, rule);
        headers.set("RateLimit-Limit", String(result.limit));
        headers.set("RateLimit-Remaining", String(result.remaining));
        headers.set("RateLimit-Reset", String(result.resetSeconds));
        if (!result.allowed) {
          headers.set("Retry-After", String(result.resetSeconds));
          throw errors.rateLimited(result.resetSeconds);
        }
      }

      if (endpoint.access !== "public" && !caller.user) throw errors.unauthorized();

      // 4. Workspace and permission
      let ctx: ContextFor<E["access"]>;
      if (endpoint.access === "workspace") {
        const workspaceCtx = await resolveWorkspace(caller as UserContext, request.headers);
        if (endpoint.permission) assertCan(workspaceCtx, endpoint.permission);
        ctx = workspaceCtx as ContextFor<E["access"]>;
      } else {
        ctx = caller as ContextFor<E["access"]>;
      }

      // 5. Input
      const params = endpoint.params
        ? validate(endpoint.params, (await routeContext?.params) ?? {}, "params")
        : undefined;
      const query = endpoint.query
        ? validate(endpoint.query, searchParamsToObject(new URL(request.url).searchParams), "query")
        : undefined;
      const body = endpoint.body ? validate(endpoint.body, await readJson(request), "body") : undefined;

      // 6. Run
      const response = {
        status:
          endpoint.successStatus ?? (endpoint.response === null ? 204 : endpoint.method === "POST" ? 201 : 200),
        headers,
      };
      const result = await fn({ ctx, params, query, body, request, response } as HandlerInput<E>);

      if (endpoint.response === null || response.status === 204) {
        return new Response(null, { status: response.status, headers });
      }
      // Outside production, check the handler returned what the endpoint promises,
      // so the API docs and the real responses never drift apart.
      if (env.NODE_ENV !== "production") {
        const check = endpoint.response.safeParse(result);
        if (!check.success) {
          throw new Error(
            `Response of ${endpoint.id} does not match its schema:\n${z.prettifyError(check.error)}`,
          );
        }
      }
      return Response.json(result, { status: response.status, headers });
    } catch (err) {
      return errorResponse(err, requestId, headers, endpoint.id);
    }
  };
}

/** Turns any thrown value into the standard error response. */
export function errorResponse(err: unknown, requestId: string, headers: Headers, where: string): Response {
  let status = 500;
  let body: ErrorBody;
  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, requestId, details: err.details } };
  } else {
    // Our bug. Log everything on the server; tell the client nothing internal.
    console.error(`[api] ${where} failed (request ${requestId}):`, err);
    body = {
      error: {
        code: "internal_error",
        message: "Something went wrong on our side. Please try again.",
        requestId,
      },
    };
  }
  return Response.json(body, { status, headers });
}

function validate<S extends z.ZodType>(schema: S, value: unknown, where: "params" | "query" | "body") {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw errors.invalidInput(
    where === "body" ? "Some fields are not valid." : `The request ${where === "query" ? "query string" : "path"} is not valid.`,
    {
      in: where,
      issues: result.error.issues.map((issue) => ({
        // For unknown fields, name the fields themselves instead of their parent.
        path: [...issue.path, ...(issue.code === "unrecognized_keys" ? [issue.keys.join(", ")] : [])]
          .map(String)
          .join("."),
        message: issue.message,
      })),
    },
  );
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

/** ?a=1&b=2&b=3 -> { a: "1", b: ["2", "3"] } */
function searchParamsToObject(params: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    out[key] = all.length > 1 ? all : all[0]!;
  }
  return out;
}

/** Reuse a sane incoming X-Request-Id (from a proxy), or make a new one. */
function requestIdFrom(headers: Headers): string {
  const incoming = headers.get("x-request-id");
  return incoming && /^[\w.-]{8,64}$/.test(incoming) ? incoming : `req_${crypto.randomUUID().replaceAll("-", "")}`;
}
```

Read the comment at the top: it lists the order of the checks. Some details:
- `await connection()` tells Next.js "this needs a real request". Without it, Next.js (with `cacheComponents` switched on) could try to build the response once at build time and serve it to everyone.
- The rate limit runs **before** the "must be logged in" check, so even logged-out guessing is counted.
- The success status is 200, 201 for `POST`, or 204 when the endpoint has no response body. A handler can change it with `response.status = ...` (the health route does, Step 13).
- Outside production, the wrapper checks the handler's result against `endpoint.response`. If a developer changes a service and forgets the schema, the request fails with a clear message in development, before the docs become wrong.
- Response headers on every API call: `X-Request-Id`, `Cache-Control: no-store`, and `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (plus `Retry-After` on 429).

## Step 11: The OpenAPI document

Create `backend/src/api/openapi.ts`:

```ts
/**
 * Builds the OpenAPI 3.1 document (served at GET /api/v1/openapi.json) from
 * the endpoint definitions. Nothing is written by hand: add an endpoint to
 * src/api/endpoints and it appears here.
 *
 * Zod 4 converts schemas to JSON Schema itself (z.toJSONSchema), and
 * OpenAPI 3.1 uses JSON Schema directly.
 */
import { z } from "zod";
import type { EndpointDef } from "./endpoint.ts";
import { errorBodySchema } from "./errors.ts";

type JsonSchema = Record<string, unknown> & {
  properties?: Record<string, Record<string, unknown>>;
  required?: string[];
};

const toSchema = (schema: z.ZodType, io: "input" | "output"): JsonSchema => {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonSchema;
  return rest;
};

/** Path params and query fields become OpenAPI "parameters". */
function parametersOf(schema: z.ZodType | undefined, location: "path" | "query") {
  if (!schema) return [];
  const json = toSchema(schema, "input");
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    name,
    in: location,
    required: location === "path" || (json.required ?? []).includes(name),
    description: property.description,
    schema: property,
  }));
}

const errorStatuses: Record<number, string> = {
  400: "Invalid input",
  401: "Not logged in",
  403: "Not allowed (not a member, or the role lacks the permission)",
  404: "Not found",
  409: "Conflict",
  429: "Too many requests",
  500: "Server error",
};

export function buildOpenApiDocument(endpoints: Record<string, EndpointDef>, serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const e of Object.values(endpoints)) {
    const status = e.successStatus ?? (e.response === null ? 204 : e.method === "POST" ? 201 : 200);
    const errorCodes = [400, 500];
    if (e.access !== "public") errorCodes.push(401);
    if (e.access === "workspace") errorCodes.push(403);
    if (e.rateLimit !== false) errorCodes.push(429);
    if (e.method !== "GET" && e.method !== "POST") errorCodes.push(404, 409);

    const parameters = [...parametersOf(e.params, "path"), ...parametersOf(e.query, "query")];
    if (e.access === "workspace") {
      parameters.push({
        name: "X-Workspace-Id",
        in: "header" as "path",
        required: false,
        description: "Workspace to act in. Defaults to the session's current workspace.",
        schema: { type: "string" },
      });
    }

    const permission = e.permission
      ? Object.entries(e.permission)
          .map(([resource, actions]) => `${resource}:${(actions ?? []).join("|")}`)
          .join(", ")
      : null;

    paths[e.path] ??= {};
    paths[e.path]![e.method.toLowerCase()] = {
      operationId: e.id,
      summary: e.summary,
      description:
        [e.description, permission && `Requires permission: \`${permission}\`.`].filter(Boolean).join("\n\n") ||
        undefined,
      tags: [e.tag],
      security: e.access === "public" ? [] : [{ sessionCookie: [] }],
      ...(e.access === "workspace" && e.permission ? { "x-permission": e.permission } : {}),
      parameters: parameters.length ? parameters : undefined,
      requestBody: e.body
        ? { required: true, content: { "application/json": { schema: toSchema(e.body, "input") } } }
        : undefined,
      responses: {
        [status]: e.response
          ? { description: "Success", content: { "application/json": { schema: toSchema(e.response, "output") } } }
          : { description: "Success, no body" },
        ...Object.fromEntries(
          [...new Set(errorCodes)]
            .sort()
            .map((code) => [code, { $ref: `#/components/responses/Error${code}` }]),
        ),
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Iventis API",
      version: "1",
      description:
        "REST API used by the Iventis web app and browser extension. All errors use the Error shape. " +
        "Lists are paginated with ?limit and ?cursor. Login endpoints live under /api/v1/auth.",
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    tags: [...new Set(Object.values(endpoints).map((e) => e.tag))].map((name) => ({ name })),
    paths,
    components: {
      schemas: { Error: toSchema(errorBodySchema, "output") },
      responses: Object.fromEntries(
        Object.entries(errorStatuses).map(([code, description]) => [
          `Error${code}`,
          { description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        ]),
      ),
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
          description: "Set by logging in through /api/v1/auth. Browser clients send it automatically.",
        },
      },
    },
  };
}
```

Zod 4 converts its schemas to JSON Schema with `z.toJSONSchema`, and OpenAPI 3.1 uses JSON Schema directly. So no extra library is needed.

## Step 12: Schemas and services

Shared data shapes live in `backend/src/schemas/` (one file per area). Services, endpoint definitions and later the extension all import them.

Create `backend/src/schemas/workspace.ts`:

```ts
/**
 * Shapes of workspace data going in and out of the API.
 * Shared by services, endpoint definitions and (later) the extension.
 */
import { z } from "zod";
import { roles } from "../auth/permissions.ts";

const roleNames = Object.keys(roles) as [keyof typeof roles, ...(keyof typeof roles)[]];
export const roleSchema = z.enum(roleNames).describe("organiser, editor or door_staff");

/** Same rule as the onboarding form: lowercase letters, numbers, single hyphens. */
export const slugSchema = z
  .string()
  .min(2, "Use at least 2 characters.")
  .max(40, "Use 40 characters or fewer.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");

export const brandColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0E8F62.")
  .transform((v) => v.toUpperCase());

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logo: z.string().nullable(),
  brandColor: z.string(),
  createdAt: z.iso.datetime(),
});
export type WorkspaceDto = z.infer<typeof workspaceSchema>;

/** A workspace as seen by one member: with their roles. */
export const memberWorkspaceSchema = workspaceSchema.extend({
  roles: z.array(roleSchema),
  isCurrent: z.boolean().describe("True for the session's current workspace."),
});
export type MemberWorkspaceDto = z.infer<typeof memberWorkspaceSchema>;

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2, "Use at least 2 characters.").max(80, "Use 80 characters or fewer."),
    slug: slugSchema,
    brandColor: brandColorSchema,
    logo: z.url().max(2048).nullable(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
```

Create `backend/src/schemas/me.ts`:

```ts
/** GET /me: the logged-in user, their current workspace and what they may do there. */
import { z } from "zod";
import { roleSchema, workspaceSchema } from "./workspace.ts";

export const meSchema = z.object({
  user: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    image: z.string().nullable(),
  }),
  workspace: workspaceSchema.nullable().describe("The current workspace, or null before onboarding."),
  roles: z.array(roleSchema),
  permissions: z
    .record(z.string(), z.array(z.string()))
    .describe('What the roles allow in the current workspace, e.g. { "event": ["read", "write"] }.'),
});
export type MeDto = z.infer<typeof meSchema>;
```

Notes:
- Dates leave the API as ISO strings (`"2026-12-19T05:37:33.221Z"`), so response schemas use `z.iso.datetime()` and services call `.toISOString()`.
- `updateWorkspaceSchema` uses `.partial()` (every field optional, since PATCH changes only what you send), `.strict()` (unknown fields are an error, not silently ignored) and a `.refine` that rejects an empty body.
- The slug rule matches the onboarding form, so an address that onboarding accepts is also accepted here.

Create `backend/src/services/workspaces.ts`:

```ts
/**
 * Workspace service: reading and changing workspaces.
 * Permission checks happen in the route wrapper (endpoint.permission) before
 * these run; the functions here also always filter by the caller's own ids,
 * so they never touch another user's or workspace's data.
 */
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership, workspace } from "../db/schema/index.ts";
import type { UserContext, WorkspaceContext } from "../api/context.ts";
import { errors, isUniqueViolation } from "../api/errors.ts";
import { afterCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { parseRoles } from "../auth/permissions.ts";
import type { MemberWorkspaceDto, UpdateWorkspaceInput, WorkspaceDto } from "../schemas/workspace.ts";

type WorkspaceRow = typeof workspace.$inferSelect;

export function toWorkspaceDto(row: WorkspaceRow): WorkspaceDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logo: row.logo,
    brandColor: row.brandColor ?? "#0E8F62",
    createdAt: row.createdAt.toISOString(),
  };
}

/** The workspaces the user belongs to, oldest membership first. */
export async function listForUser(ctx: UserContext, page: PageQuery) {
  const cursor = decodeCursor(page.cursor);
  const rows = await db
    .select({ workspace, membershipId: membership.id, joinedAt: membership.createdAt, role: membership.role })
    .from(membership)
    .innerJoin(workspace, eq(workspace.id, membership.organizationId))
    .where(and(eq(membership.userId, ctx.user.id), afterCursor(membership.createdAt, membership.id, cursor)))
    .orderBy(asc(membership.createdAt), asc(membership.id))
    .limit(page.limit + 1);

  return toPage(
    rows,
    page.limit,
    (r) => ({ createdAt: r.joinedAt, id: r.membershipId }),
    (r): MemberWorkspaceDto => ({
      ...toWorkspaceDto(r.workspace),
      roles: parseRoles(r.role),
      isCurrent: r.workspace.id === ctx.activeWorkspaceId,
    }),
  );
}

export async function getById(id: string): Promise<WorkspaceDto | null> {
  const [row] = await db.select().from(workspace).where(eq(workspace.id, id)).limit(1);
  return row ? toWorkspaceDto(row) : null;
}

export async function getCurrent(ctx: WorkspaceContext): Promise<WorkspaceDto> {
  const found = await getById(ctx.workspace.id);
  if (!found) throw errors.notFound("workspace_not_found", "Workspace not found.");
  return found;
}

export async function updateCurrent(ctx: WorkspaceContext, input: UpdateWorkspaceInput): Promise<WorkspaceDto> {
  try {
    const [row] = await db.update(workspace).set(input).where(eq(workspace.id, ctx.workspace.id)).returning();
    if (!row) throw errors.notFound("workspace_not_found", "Workspace not found.");
    return toWorkspaceDto(row);
  } catch (err) {
    if (isUniqueViolation(err)) throw errors.conflict("slug_taken", "That web address is taken. Try another.");
    throw err;
  }
}
```

Create `backend/src/services/me.ts`:

```ts
/** The logged-in user, their current workspace and what they may do in it. */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership, workspace } from "../db/schema/index.ts";
import type { UserContext } from "../api/context.ts";
import { parseRoles, permissionsOf } from "../auth/permissions.ts";
import type { MeDto } from "../schemas/me.ts";
import { toWorkspaceDto } from "./workspaces.ts";

export async function getMe(ctx: UserContext): Promise<MeDto> {
  const current = ctx.activeWorkspaceId
    ? (
        await db
          .select({ workspace, role: membership.role })
          .from(membership)
          .innerJoin(workspace, eq(workspace.id, membership.organizationId))
          .where(and(eq(membership.userId, ctx.user.id), eq(membership.organizationId, ctx.activeWorkspaceId)))
          .limit(1)
      )[0]
    : undefined;

  const roleNames = parseRoles(current?.role);
  return {
    user: ctx.user,
    workspace: current ? toWorkspaceDto(current.workspace) : null,
    roles: roleNames,
    permissions: permissionsOf(roleNames),
  };
}
```

`updateCurrent` turns the database's "duplicate value" error (Postgres code `23505`) into a friendly `409 slug_taken`. Checking "is the slug free?" first and then saving would leave a gap where two people could take the same slug. Letting the unique index decide closes that gap.

## Step 13: Define the endpoints

Create the folder `backend/src/api/endpoints/` with four files.

`backend/src/api/endpoints/system.ts`:

```ts
import { z } from "zod";
import { defineEndpoint } from "../endpoint.ts";

export const health = defineEndpoint({
  id: "system.health",
  method: "GET",
  path: "/health",
  summary: "Check the app and database are up",
  description: "200 when everything is up, 503 when the database cannot be reached. For uptime monitors.",
  tag: "System",
  access: "public",
  rateLimit: false,
  response: z.object({
    status: z.enum(["ok", "error"]),
    database: z.enum(["up", "down"]),
    latencyMs: z.number(),
    checkedAt: z.iso.datetime(),
  }),
});
```

`backend/src/api/endpoints/me.ts`:

```ts
import { meSchema } from "../../schemas/me.ts";
import { defineEndpoint } from "../endpoint.ts";

export const getMe = defineEndpoint({
  id: "me.get",
  method: "GET",
  path: "/me",
  summary: "The logged-in user, current workspace, roles and permissions",
  description: "Clients (web app, extension) use this to decide what to show.",
  tag: "Me",
  access: "user",
  response: meSchema,
});
```

`backend/src/api/endpoints/workspaces.ts`:

```ts
import { memberWorkspaceSchema, updateWorkspaceSchema, workspaceSchema } from "../../schemas/workspace.ts";
import { defineEndpoint } from "../endpoint.ts";
import { pageOf, pageQuery } from "../pagination.ts";

export const listWorkspaces = defineEndpoint({
  id: "workspaces.list",
  method: "GET",
  path: "/workspaces",
  summary: "Workspaces the user belongs to",
  tag: "Workspaces",
  access: "user",
  query: pageQuery,
  response: pageOf(memberWorkspaceSchema),
});

export const getCurrentWorkspace = defineEndpoint({
  id: "workspaces.getCurrent",
  method: "GET",
  path: "/workspaces/current",
  summary: "The current workspace",
  tag: "Workspaces",
  access: "workspace",
  response: workspaceSchema,
});

export const updateCurrentWorkspace = defineEndpoint({
  id: "workspaces.updateCurrent",
  method: "PATCH",
  path: "/workspaces/current",
  summary: "Change the current workspace's name, web address, colour or logo",
  tag: "Workspaces",
  access: "workspace",
  permission: { organization: ["update"] },
  body: updateWorkspaceSchema,
  response: workspaceSchema,
  rateLimit: { max: 30, window: 60 },
});
```

`backend/src/api/endpoints/index.ts`:

```ts
/**
 * Every API endpoint, in one list. The OpenAPI document is built from it,
 * so an endpoint missing here is missing from the docs.
 */
import { getMe } from "./me.ts";
import { health } from "./system.ts";
import { getCurrentWorkspace, listWorkspaces, updateCurrentWorkspace } from "./workspaces.ts";

export const endpoints = {
  health,
  getMe,
  listWorkspaces,
  getCurrentWorkspace,
  updateCurrentWorkspace,
};
```

Then `backend/src/api/index.ts`, the one import route files need:

```ts
/** Everything an API route file needs. */
export { handle } from "./handler.ts";
export { endpoints } from "./endpoints/index.ts";
export { AppError, errors } from "./errors.ts";
export { assertCan } from "./context.ts";
export type { PublicContext, UserContext, WorkspaceContext } from "./context.ts";
```

**To add an endpoint later:** (1) define it in the right `endpoints/*.ts` file, (2) add it to `endpoints/index.ts`, (3) write the service function, (4) create the route file (Step 15). It appears in the OpenAPI document by itself.

## Step 14: Backend package exports

Replace `backend/package.json` with:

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
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "db:studio": "drizzle-kit studio",
    "auth:generate": "node --env-file-if-exists=../.env ../node_modules/auth/dist/index.mjs generate --config src/auth/auth.ts --output src/db/schema/auth.ts --yes"
  },
  "dependencies": {
    "better-auth": "^1.7.31",
    "drizzle-orm": "^0.45.4",
    "pg": "^8.23.1",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/node": "^20.19.43",
    "@types/pg": "^8.23.1",
    "auth": "^1.7.31",
    "drizzle-kit": "^0.31.11",
    "typescript": "^5.9.3"
  },
  "peerDependencies": {
    "next": ">=16"
  }
}
```

New entries: `./api`, `./api/openapi`, `./services/*`, `./schemas/*` and the `peerDependencies` block. The `*` exports mean "any file in that folder", so `@iventis/backend/services/me` resolves to `backend/src/services/me.ts` without adding a line per file.

Check (in `backend`): `npx tsc --noEmit -p .` prints nothing.

## Step 15: Route files

In `frontend/src/app/api/v1/`, replace `health/route.ts` and create four new route files. Folder names are the URL: `workspaces/current/route.ts` serves `/api/v1/workspaces/current`. The folder for the OpenAPI document is really named `openapi.json`.

`frontend/src/app/api/v1/health/route.ts`:

```ts
/**
 * GET /api/v1/health
 * Returns 200 when the app and database are up, 503 when the database is down.
 */
import { endpoints, handle } from "@iventis/backend/api";
import { checkHealth } from "@iventis/backend/health";

export const GET = handle(endpoints.health, async ({ response }) => {
  const health = await checkHealth();
  if (health.status !== "ok") response.status = 503;
  return health;
});
```

`frontend/src/app/api/v1/me/route.ts`:

```ts
/** GET /api/v1/me */
import { endpoints, handle } from "@iventis/backend/api";
import { getMe } from "@iventis/backend/services/me";

export const GET = handle(endpoints.getMe, ({ ctx }) => getMe(ctx));
```

`frontend/src/app/api/v1/workspaces/route.ts`:

```ts
/** GET /api/v1/workspaces */
import { endpoints, handle } from "@iventis/backend/api";
import { listForUser } from "@iventis/backend/services/workspaces";

export const GET = handle(endpoints.listWorkspaces, ({ ctx, query }) => listForUser(ctx, query));
```

`frontend/src/app/api/v1/workspaces/current/route.ts`:

```ts
/** GET and PATCH /api/v1/workspaces/current */
import { endpoints, handle } from "@iventis/backend/api";
import { getCurrent, updateCurrent } from "@iventis/backend/services/workspaces";

export const GET = handle(endpoints.getCurrentWorkspace, ({ ctx }) => getCurrent(ctx));

export const PATCH = handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body));
```

`frontend/src/app/api/v1/openapi.json/route.ts`:

```ts
/**
 * GET /api/v1/openapi.json
 * The API description, generated from the endpoint definitions. It only
 * changes when the code changes, so it is built once at build time and
 * served as a static file.
 */
import { endpoints } from "@iventis/backend/api";
import { buildOpenApiDocument } from "@iventis/backend/api/openapi";
import { env } from "@iventis/backend/env";

export function GET() {
  return Response.json(buildOpenApiDocument(endpoints, env.APP_URL));
}
```

The OpenAPI route does not use `handle`: it has no user, no input and no database. Next.js builds it once at build time (it shows as `○`, static, in the build output).

Check (in `frontend`): `npx tsc --noEmit -p .` and `npx eslint .` print nothing.

## Verify the whole guide

Stop any running server, then build and start (in `frontend`): `npx next build`, then `npx next start -p 3000`. The route list must include:
```
├ ƒ /api/v1/health
├ ƒ /api/v1/me
├ ○ /api/v1/openapi.json
├ ƒ /api/v1/workspaces
├ ƒ /api/v1/workspaces/current
```

Run these in **Git Bash** from any folder. They use a cookie file so curl stays logged in between commands.

```
B=http://localhost:3000/api/v1; J=$HOME/iventis-jar.txt; rm -f $J
CT="Content-Type: application/json"; O="Origin: http://localhost:3000"

# 1. Logged out
curl -s $B/me                                    # 401 {"error":{"code":"unauthorized",...}}

# 2. Sign up and create two workspaces (the second becomes the current one)
curl -s -c $J -X POST $B/auth/sign-up/email -H "$CT" -H "$O" -d '{"name":"Test Owner","email":"api-owner@example.com","password":"Passw0rd!x"}' > /dev/null
curl -s -b $J $B/workspaces/current              # 400 "Choose a workspace first."
curl -s -b $J -c $J -X POST $B/auth/organization/create -H "$CT" -H "$O" -d '{"name":"Alpha Events","slug":"alpha-events"}' > /dev/null
curl -s -b $J -c $J -X POST $B/auth/organization/create -H "$CT" -H "$O" -d '{"name":"Beta Events","slug":"beta-events"}' > /dev/null

# 3. Me, lists and pages
curl -s -b $J $B/me                              # workspace Beta Events, roles ["organiser"], full permissions
curl -s -b $J "$B/workspaces?limit=1"            # Alpha Events + a nextCursor
curl -s -b $J "$B/workspaces?limit=1&cursor=PASTE_NEXT_CURSOR"   # Beta Events, "nextCursor":null
curl -s -b $J "$B/workspaces?limit=500"          # 400, path "limit", "Too big..."

# 4. Validation and conflicts
curl -s -b $J -X PATCH $B/workspaces/current -H "$CT" -d '{"slug":"Bad Slug","brandColor":"red","extra":1}'   # 400 with 3 issues
curl -s -b $J -X PATCH $B/workspaces/current -H "$CT" -d '{oops'                    # 400 invalid_json
curl -s -b $J -X PATCH $B/workspaces/current -H "$CT" -d '{"slug":"alpha-events"}'  # 409 slug_taken
curl -s -i -b $J -X PATCH $B/workspaces/current -H "$CT" -d '{"name":"Beta Live","brandColor":"#1a2b3c"}'   # 200, brandColor "#1A2B3C", RateLimit-* headers

# 5. Rate limit: PATCH allows 30 per minute
for i in $(seq 1 35); do curl -s -o /dev/null -w "%{http_code} " -b $J -X PATCH $B/workspaces/current -H "$CT" -d '{"brandColor":"#0E8F62"}'; done; echo
# The first ones are 200, then 429 (fewer than 30 x 200 because step 4 used some)

# 6. Login rate limit: wrong password 6 times
for i in $(seq 1 6); do curl -s -o /dev/null -w "%{http_code} " -X POST $B/auth/sign-in/email -H "$CT" -H "$O" -d '{"email":"api-owner@example.com","password":"wrong-pass"}'; done; echo
# 401 401 401 429 429 429

# 7. API document
curl -s $B/openapi.json | head -c 300            # starts {"openapi":"3.1.0",...
```

Check the roles too. Invite an editor, accept as that editor, and try to change the workspace:
```
J2=$HOME/iventis-jar2.txt; rm -f $J2
IID=$(curl -s -b $J -X POST $B/auth/organization/invite-member -H "$CT" -H "$O" -d '{"email":"api-editor@example.com","role":"editor"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
curl -s -c $J2 -X POST $B/auth/sign-up/email -H "$CT" -H "$O" -d '{"name":"Ed Itor","email":"api-editor@example.com","password":"Passw0rd!x"}' > /dev/null
curl -s -b $J2 -c $J2 -X POST $B/auth/organization/accept-invitation -H "$CT" -H "$O" -d "{\"invitationId\":\"$IID\"}" > /dev/null
curl -s -b $J2 $B/me                                                          # roles ["editor"], no "organization" permission
curl -s -b $J2 -X PATCH $B/workspaces/current -H "$CT" -d '{"name":"Hijack"}'  # 403 forbidden
curl -s -b $J2 $B/workspaces/current                                          # 200: editors can read
```

Clean up the test data (in `backend`, any shell with Node):
```
node --env-file=../.env -e "const {Client}=require('pg');const c=new Client(process.env.DATABASE_URL);(async()=>{await c.connect();await c.query(\"delete from workspace where id in (select organization_id from membership m join \\\"user\\\" u on u.id=m.user_id where u.email like 'api-%@example.com')\");await c.query(\"delete from \\\"user\\\" where email like 'api-%@example.com'\");await c.query(\"delete from email_outbox where \\\"to\\\" like 'api-%@example.com'\");await c.query('delete from rate_limit');await c.end();console.log('clean')})()"
```

## Troubleshooting
- **Every request returns 429 while testing:** your bucket is full; wait for `Retry-After` seconds, or run the clean-up command above (it empties `rate_limit`).
- **`500 internal_error` with "does not match its schema" in the server log:** the service returned something different from `endpoint.response`. Fix the service or the schema; they must agree.
- **`403` "You are not a member of this workspace":** check the `X-Workspace-Id` header, or log in again so the session has a current workspace.
- **Typecheck error `TS1294: This syntax is not allowed when 'erasableSyntaxOnly' is enabled`:** replace the enum or constructor shortcut with plain code (see Step 3).
- **`Cannot find module 'next/server'` in the backend typecheck:** run `npm install` in `iventis`; `next` must be in the root `node_modules`.
- **The OpenAPI document does not show a new endpoint:** add it to `backend/src/api/endpoints/index.ts`, then rebuild (the document is built at build time).

## Versions used
- zod 4.6.7 (built-in `z.toJSONSchema`), drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1
- better-auth 1.7.31
- next 16.5.3, typescript 5.9.3
