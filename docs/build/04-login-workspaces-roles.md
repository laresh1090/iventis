# 04. Login, workspaces and roles

**Goal:** people can sign up, log in (password, magic link, Google or LinkedIn), reset their password and log out. Onboarding creates their **workspace** (name, address, brand colour), and invites teammates with a role. App pages need a login. Emails are kept in a local outbox you can read at `/dev/outbox`.
**Time:** about 3 hours.
**Before you start:** guides 01–03 are done, PostgreSQL is running, and `npm run typecheck` passes.

## What you will build

```
Browser (login / signup / onboarding pages)
   │  authClient.signIn.email(...), authClient.organization.create(...)
   ▼
/api/v1/auth/*   ← frontend/src/app/api/v1/auth/[...all]/route.ts (3 lines)
   │
   ▼
backend/src/auth/auth.ts  (Better Auth config)
   ├─ tables: user, session, account, verification,
   │          workspace, membership, invitation   ← backend/src/db/schema/auth.ts (generated)
   ├─ roles:  organiser, editor, door_staff       ← backend/src/auth/permissions.ts
   └─ emails: magic link, password reset, invitation
                 └─► backend/src/email → table email_outbox → /dev/outbox

frontend/src/proxy.ts      no session cookie on an app page? → /login?next=...
<SessionGuard /> (AppShell) cookie present but session invalid → /login; no workspace yet → /onboarding
```

Words used in this guide:
- **Session:** proof that a browser is logged in. Better Auth stores it in the `session` table and gives the browser a cookie that points at it.
- **Workspace:** an organiser's account, e.g. "Lagos Founders Meetup". Better Auth calls it an *organization*; we rename the table to `workspace` (and *member* to `membership`).
- **Role:** what a person may do inside a workspace.
- **Magic link:** a one-time login link sent by email instead of typing a password.

Why **Better Auth** (decision D-05): it is open source and stores everything in our own Postgres database. It covers passwords, magic links, social login, password reset and workspaces with roles, and it has a ready-made Drizzle adapter.

---

## Step 1: Install Better Auth and its CLI

Run (in `iventis`):
```
npm install --workspace backend better-auth
npm install --workspace backend -D auth@1.7.31
```
- `better-auth` is the library.
- `auth` is its command-line tool. We use it to generate the database tables from the config. Install the **same version** as `better-auth` (check with `npm ls better-auth`). The older package `@better-auth/cli` stopped at 1.4 and does not match.

If `npm install` fails with a vague error, run it again; on Windows the first attempt sometimes fails on a locked file.

Check (in `iventis`): `npm ls better-auth auth` shows `better-auth@1.7.31` and `auth@1.7.31`.

> npm installs `better-auth` inside `backend/node_modules` rather than the root. That is fine: every file that uses it lives in the backend package. The frontend only reaches it through the backend's exports (Step 7).

## Step 2: New settings

Replace `backend/src/env.ts` with:

```ts
/**
 * Typed, validated server settings.
 * Every setting the backend needs is declared here once. If one is missing or
 * malformed, the app fails at startup with a clear message instead of failing
 * later in a confusing way.
 */
import { z } from "zod";

/** An optional setting: an empty value in .env counts as "not set". */
const optional = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Database
  DATABASE_URL: z.string().url().startsWith("postgres"),

  // Public address of the app, used in emails and login redirects
  APP_URL: z.string().url().default("http://localhost:3000"),

  // Login (Better Auth). Signs session cookies and tokens: keep it secret.
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),

  // Email: "outbox" saves emails to the database and shows them at /dev/outbox
  // (no email leaves the machine); "resend" sends real email (Phase 3).
  EMAIL_TRANSPORT: z.enum(["outbox", "resend"]).default("outbox"),
  EMAIL_FROM: z.string().default("Iventis <hello@iventis.local>"),

  // Social login: each provider is switched on only when both values are set.
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  LINKEDIN_CLIENT_ID: optional,
  LINKEDIN_CLIENT_SECRET: optional,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment variables (check the .env file in the project root):\n${problems}`);
}

export const env = parsed.data;
```

Add the new settings to **both** `iventis/.env.example` (committed) and your own `iventis/.env` (never committed). The full `.env.example` is now:

```bash
# Copy this file to .env (same folder) and fill in the values.
# .env is never committed; this example file is.

# development | test | production
NODE_ENV=development

# App database connection: postgres://USER:PASSWORD@HOST:PORT/DATABASE
# Choose any strong password; `npm run db:setup` creates the user with it.
DATABASE_URL=postgres://iventis:CHANGE_ME@localhost:5432/iventis_dev

# Database used by automated tests (same user, separate database)
TEST_DATABASE_URL=postgres://iventis:CHANGE_ME@localhost:5432/iventis_test

# Public address of the app (used in emails and login redirects)
APP_URL=http://localhost:3000

# Login secret: signs session cookies. At least 32 characters. Generate with:
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
BETTER_AUTH_SECRET=CHANGE_ME

# Email: "outbox" saves emails to the database and shows them at /dev/outbox
# (nothing is sent); "resend" sends real email (Phase 3).
EMAIL_TRANSPORT=outbox
EMAIL_FROM=Iventis <hello@iventis.local>

# Social login (optional). Leave empty to switch a provider off.
# Google: console.cloud.google.com → APIs & Services → Credentials → OAuth client (Web)
#   Authorised redirect URI: http://localhost:3000/api/v1/auth/callback/google
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# LinkedIn: linkedin.com/developers → Create app → Auth
#   Redirect URL: http://localhost:3000/api/v1/auth/callback/linkedin
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
```

In your own `.env`:
- set `BETTER_AUTH_SECRET` to the output of `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`;
- leave the Google and LinkedIn values empty for now (Step 14 explains how to switch them on).

Why the secret matters: it signs the session cookies. Anyone who knows it could forge a login, so it lives only in `.env`, and each environment has its own.

## Step 3: Roles and permissions

Create `backend/src/auth/permissions.ts`:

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
```

How to read it: `statements` lists every action that exists, and each role picks the actions it allows. Later, API routes ask "may this member do `event: write`?" and the answer comes from this file.

## Step 4: Email outbox

Create `backend/src/db/schema/email.ts`:

```ts
/**
 * email_outbox: every email the app sends is recorded here first.
 * With EMAIL_TRANSPORT=outbox nothing leaves the machine; developers read the
 * emails at /dev/outbox. With a real provider (Phase 3) this table becomes
 * the delivery log.
 */
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: text().primaryKey(),
    kind: text().notNull(), // e.g. "magic_link", "reset_password", "invitation"
    to: text().notNull(),
    from: text().notNull(),
    subject: text().notNull(),
    text: text().notNull(),
    html: text().notNull(),
    // The main link in the email, shown as a button on /dev/outbox
    actionUrl: text(),
    status: text().notNull().default("queued"), // queued | sent | failed
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_outbox_to_idx").on(t.to), index("email_outbox_created_at_idx").on(t.createdAt)],
);
```

Create `backend/src/email/index.ts`:

```ts
/**
 * Sending email. Every email goes through sendEmail(), which records it in
 * email_outbox and then hands it to the configured transport.
 */
import { randomUUID } from "node:crypto";
import { desc } from "drizzle-orm";
import { db } from "../db/client.ts";
import { emailOutbox } from "../db/schema/email.ts";
import { env } from "../env.ts";

export type EmailKind = "magic_link" | "reset_password" | "invitation";

export type Email = {
  kind: EmailKind;
  to: string;
  subject: string;
  /** Plain-text body */
  text: string;
  /** The main button: label and link */
  action?: { label: string; url: string };
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A simple branded HTML version of the email. Real templates arrive in Phase 3. */
function toHtml(email: Email): string {
  const paragraphs = email.text
    .split("\n\n")
    .map((p) => `<p style="margin:0 0 16px;line-height:1.6;color:#3d4a47">${escape(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button = email.action
    ? `<p style="margin:24px 0"><a href="${escape(email.action.url)}" style="display:inline-block;background:#06201F;color:#fff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:999px">${escape(email.action.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#F5F1E8;font-family:Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:32px 24px"><p style="font-weight:700;font-size:20px;color:#06201F;margin:0 0 24px">iventis</p><div style="background:#fff;border-radius:24px;padding:32px">${paragraphs}${button}</div></div></body></html>`;
}

export async function sendEmail(email: Email): Promise<void> {
  const text = email.action ? `${email.text}\n\n${email.action.label}: ${email.action.url}` : email.text;
  const row = {
    id: randomUUID(),
    kind: email.kind,
    to: email.to.toLowerCase(),
    from: env.EMAIL_FROM,
    subject: email.subject,
    text,
    html: toHtml(email),
    actionUrl: email.action?.url ?? null,
    status: "queued",
  };
  await db.insert(emailOutbox).values(row);

  if (env.EMAIL_TRANSPORT === "outbox") {
    console.info(`[email:outbox] ${row.kind} → ${row.to}: ${row.subject}`);
    return;
  }
  // Real delivery (Resend) is added in Phase 3.
  throw new Error(`EMAIL_TRANSPORT "${env.EMAIL_TRANSPORT}" is not set up yet`);
}

/** Latest emails, newest first. Only used by the development outbox page. */
export async function listOutbox(limit = 50) {
  return db.select().from(emailOutbox).orderBy(desc(emailOutbox.createdAt)).limit(limit);
}
```

Why an outbox: logins and resets need emails, but real sending (Resend) only arrives in Phase 3. Saving every email to a table first means developers can test without an email account. When real sending is added, the same table becomes the delivery log.

## Step 5: The Better Auth configuration

Create `backend/src/auth/auth.ts`:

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

Points worth understanding:
- `basePath: "/api/v1/auth"`: login endpoints live under our versioned API, like every other endpoint.
- `telemetry: { enabled: false }`: the library would otherwise send anonymous usage statistics.
- The lifetimes match what the pages promise: the magic link lasts 15 minutes ("It works for 15 minutes"), a reset link 30 minutes ("It expires in 30 minutes"), and a session 30 days ("Keep me logged in for 30 days").
- `creatorRole: "organiser"`: whoever creates a workspace becomes its organiser.
- `schema.organization.modelName: "workspace"` renames the table; `additionalFields.brandColor` adds the colour picked in onboarding.

Create `backend/src/auth/client.ts` (the browser side):

```ts
/**
 * Browser-side login client. Used by the login, signup, password and
 * onboarding screens. It calls the endpoints set up in auth.ts.
 */
import { createAuthClient } from "better-auth/react";
import { inferOrgAdditionalFields, magicLinkClient, organizationClient } from "better-auth/client/plugins";
import { ac, roles } from "./permissions.ts";
import type { auth } from "./auth.ts";

export const authClient = createAuthClient({
  // Same site as the app, so only the path is needed.
  basePath: "/api/v1/auth",
  plugins: [
    magicLinkClient(),
    organizationClient({ ac, roles, schema: inferOrgAdditionalFields<typeof auth>() }),
  ],
});
```

Create `backend/src/auth/session.ts`:

```ts
/**
 * Server-side session helpers for API routes and server pages.
 */
import { auth } from "./auth.ts";

/** The logged-in user and session for this request, or null. */
export async function getSession(headers: Headers) {
  return auth.api.getSession({ headers });
}
```

Create `backend/src/auth/next.ts`:

```ts
/**
 * Next.js glue: turns the auth endpoints into Route Handlers.
 * Used by frontend/src/app/api/v1/auth/[...all]/route.ts.
 */
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "./auth.ts";

export const authRouteHandlers = toNextJsHandler(auth);
```

Create `backend/src/auth/cookies.ts`:

```ts
/**
 * Fast "is there a session cookie?" check for the Next.js proxy.
 *
 * It only looks at the cookie; it does NOT check the database. That makes it
 * fast enough to run on every request, but it is only a first filter: real
 * access checks happen in the API and server code with getSession().
 */
export { getSessionCookie } from "better-auth/cookies";
```

## Step 6: Generate the login tables

Better Auth decides which tables and columns it needs from the config in Step 5. Its CLI writes them as a Drizzle schema file, so we never type them by hand.

First add the script and the new exports to `backend/package.json`. The complete file is now:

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
    "./auth/cookies": "./src/auth/cookies.ts"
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
  }
}
```

Then run (in `backend`):
```
npm run auth:generate
```
Check: it prints `Schema was generated successfully!` and the file `backend/src/db/schema/auth.ts` exists, defining `user`, `session`, `account`, `verification`, `workspace` (with `brandColor`), `membership` and `invitation`.

**Never edit `auth.ts` by hand.** To change the login tables, change `backend/src/auth/auth.ts`, then run `npm run auth:generate` again.

Now export both schema files. Replace `backend/src/db/schema/index.ts` with:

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
```

## Step 7: Create and apply the migration

A **migration** is a SQL file that changes the database from one version to the next. Drizzle compares the schema files with the previous migration and writes the difference.

Run (in `backend`):
```
npx drizzle-kit generate --name auth_and_outbox
npx drizzle-kit migrate
```
Check:
- `generate` prints `8 tables` and creates `backend/src/db/migrations/0000_auth_and_outbox.sql`, plus a `meta/` folder. **Commit all of these.** They are the history of the database.
- `migrate` prints `migrations applied successfully!`.

Confirm the tables exist (in `backend`, Git Bash):
```
node --env-file=../.env --input-type=module -e "import pg from 'pg'; const c=new pg.Client({connectionString:process.env.DATABASE_URL}); await c.connect(); console.log((await c.query(\"select table_name from information_schema.tables where table_schema='public' order by 1\")).rows.map(r=>r.table_name).join(', ')); await c.end()"
```
You should see: `account, email_outbox, invitation, membership, session, user, verification, workspace`.

Type-check the backend (in `backend`): `npx tsc --noEmit` prints nothing.

## Step 8: Connect the endpoints to Next.js

Create `frontend/src/app/api/v1/auth/[...all]/route.ts` (the folder name really is `[...all]`, which means "every path below here"):

```ts
/**
 * All login endpoints: /api/v1/auth/* (sign-up, sign-in, sign-out, sessions,
 * magic links, password reset, social login callbacks, workspaces).
 * The logic lives in the backend package; this file only connects it to Next.js.
 */
import { authRouteHandlers } from "@iventis/backend/auth/next";

export const { GET, POST } = authRouteHandlers;
```

Check: with the app running, http://localhost:3000/api/v1/auth/get-session shows `null` (nobody is logged in).

## Step 9: Protect the app pages

Create `frontend/src/proxy.ts`:

```ts
/**
 * Runs before every matching request.
 *
 *   - Organiser app pages need a login: without a session cookie, go to /login
 *     and come back afterwards (?next=...).
 *
 * This is a fast first filter that only looks at the cookie. Real checks
 * (is the session valid? may this user do this?) happen in the API and server code.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "@iventis/backend/auth/cookies";

const APP_PATHS = ["/dashboard", "/events", "/contacts", "/emails", "/analytics", "/sync", "/pages", "/checkin", "/settings", "/onboarding"];

const startsWithAny = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + "/"));

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(getSessionCookie(request));

  if (!hasSession && startsWithAny(pathname, APP_PATHS)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname + search);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  // Only page routes that need a decision; never API, static files or images.
  matcher: [
    "/dashboard/:path*", "/events/:path*", "/contacts/:path*", "/emails/:path*", "/analytics/:path*",
    "/sync/:path*", "/pages/:path*", "/checkin/:path*", "/settings/:path*", "/onboarding/:path*",
  ],
};
```

In Next.js 16, `proxy.ts` replaces the older `middleware.ts`. It must sit in `frontend/src/`, next to the `app` folder.

Why there is no "already logged in, skip the login page" redirect: the proxy only sees the cookie. If a session expires, the cookie can still be there, and such a redirect would trap the user away from the login page. The real session check happens in `<SessionGuard />` (Step 11).

## Step 10: Form components

These components connect the existing page designs to the API without changing how they look. They only add behaviour and a red error line.

Create `frontend/src/components/auth/auth-forms.tsx`:

```tsx
"use client";

/**
 * Login, sign-up and password forms connected to the auth API
 * (/api/v1/auth/*, see backend/src/auth). The visual design is unchanged;
 * these components only add the behaviour and an error line.
 */
import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";
import { authClient } from "@iventis/backend/auth/client";
import { SwapForm } from "@/components/ui/form-swap";

/** Where to go after login: the ?next= page if it is one of ours, else the dashboard. */
export function nextPath(fallback = "/dashboard"): string {
  const next = new URLSearchParams(window.location.search).get("next");
  // Only same-site paths: "/events", never "//evil.com" or "https://...".
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

/** Turns API errors into sentences a person can act on. */
export function friendlyError(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  switch (error?.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match. Try again or reset your password.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Log in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Your password needs at least 8 characters.";
    case "INVALID_TOKEN":
      return "This link has expired or was already used. Ask for a new one.";
    case "ORGANIZATION_ALREADY_EXISTS":
    case "SLUG_IS_TAKEN":
      return "That workspace address is taken. Try another one.";
  }
  if (error?.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error?.code === "PROVIDER_NOT_FOUND" || /provider not found/i.test(error?.message ?? "")) {
    return "This sign-in option isn't switched on yet. Use your email instead.";
  }
  return error?.message || "Something went wrong. Please try again.";
}

/** The red error line shown at the top of a form. */
export function FormAlert({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl bg-[#FDECEC] px-4 py-3 text-sm font-medium text-[#B42318]">
      <i className="fa-regular fa-circle-exclamation mt-0.5" />
      <span>{children}</span>
    </p>
  );
}

const PENDING = "aria-busy:[&_button[type=submit]]:pointer-events-none aria-busy:[&_button[type=submit]]:opacity-60";

/** The Google and LinkedIn buttons (login and sign-up pages). */
export function SocialButtons({ className, buttonClassName }: { className: string; buttonClassName: string }) {
  const [error, setError] = useState("");
  const go = async (provider: "google" | "linkedin") => {
    setError("");
    const { error } = await authClient.signIn.social({
      provider,
      callbackURL: nextPath(),
      newUserCallbackURL: "/onboarding",
      errorCallbackURL: "/login",
    });
    if (error) setError(friendlyError(error));
  };
  return (
    <>
      <div className={className}>
        <button type="button" onClick={() => go("google")} className={buttonClassName}>
          <i className="fa-brands fa-google text-[#4285F4]" />
          Google
        </button>
        <button type="button" onClick={() => go("linkedin")} className={buttonClassName}>
          <i className="fa-brands fa-linkedin text-[#0A66C2]" />
          LinkedIn
        </button>
      </div>
      {error ? (
        <div className="mt-3">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
    </>
  );
}

/** Sign-up: creates the account, then continues to onboarding. */
export function SignupForm({ className, children, ...props }: ComponentProps<"form">) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      {...props}
      className={`${className ?? ""} ${PENDING}`}
      aria-busy={pending}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setError("");
        setPending(true);
        const { error } = await authClient.signUp.email({
          name: `${data.get("first")} ${data.get("last")}`.trim(),
          email: String(data.get("email")),
          password: String(data.get("password")),
        });
        if (error) {
          setPending(false);
          setError(friendlyError(error));
          return;
        }
        router.push("/onboarding");
      }}
    >
      <FormAlert>{error}</FormAlert>
      {children}
    </form>
  );
}

/** Forgot password: asks for a reset email, then shows "check your inbox". */
export function ResetRequestForm(props: ComponentProps<"form">) {
  return (
    <SwapForm
      {...props}
      submit={async (form) => {
        const email = String(new FormData(form).get("email"));
        // Always show "check your inbox", whether or not the account exists,
        // so the form can't be used to find out who has an account.
        await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      }}
    />
  );
}

/** Reset password: sets the new password using the token from the email link. */
export function NewPasswordForm({ className, children, ...props }: ComponentProps<"form">) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      {...props}
      className={`${className ?? ""} ${PENDING}`}
      aria-busy={pending}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const password = String(data.get("password"));
        if (password !== String(data.get("confirm"))) {
          setError("The two passwords don't match.");
          return;
        }
        const params = new URLSearchParams(window.location.search);
        const token = params.get("token");
        if (!token || params.get("error")) {
          setError(friendlyError({ code: "INVALID_TOKEN" }));
          return;
        }
        setError("");
        setPending(true);
        const { error } = await authClient.resetPassword({ newPassword: password, token });
        if (error) {
          setPending(false);
          setError(friendlyError(error));
          return;
        }
        router.push("/login?reset=1");
      }}
    >
      <FormAlert>{error}</FormAlert>
      {children}
    </form>
  );
}
```

`frontend/src/components/ui/form-swap.tsx` (the forgot-password page's form/confirmation swap) gains an optional `submit` function. The complete file is now:

```tsx
"use client";

/**
 * Forms that swap to a confirmation once submitted. <SwapForm> and <SwapDone>
 * share state through <SwapScope>. Pass `submit` to do real work first
 * (e.g. call the API); the confirmation shows when it finishes.
 */
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

const Ctx = createContext<[boolean, (done: boolean) => void]>([false, () => {}]);

export function SwapScope({ children }: { children: ReactNode }) {
  const state = useState(false);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function SwapForm({ className, submit, ...props }: ComponentProps<"form"> & { submit?: (form: HTMLFormElement) => Promise<void> }) {
  const [done, setDone] = useContext(Ctx);
  const [pending, setPending] = useState(false);
  return (
    <form
      {...props}
      className={className}
      hidden={done}
      aria-busy={pending}
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending) return;
        setPending(true);
        try {
          if (submit) await submit(e.currentTarget);
          setDone(true);
        } finally {
          setPending(false);
        }
      }}
    />
  );
}

export function SwapDone({ scroll = false, ...props }: ComponentProps<"div"> & { scroll?: boolean }) {
  const [done] = useContext(Ctx);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done && scroll) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [done, scroll]);
  return <div ref={ref} {...props} hidden={!done} />;
}

/** "Try again" style links: puts the form back. */
export function SwapReset(props: ComponentProps<"button">) {
  const [, setDone] = useContext(Ctx);
  return <button type="button" {...props} onClick={() => setDone(false)} />;
}
```

`frontend/src/components/auth/LoginForms.tsx` now logs in for real. The complete file is now:

```tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@iventis/backend/auth/client";
import { FormAlert, friendlyError, nextPath } from "./auth-forms";
import { PasswordField } from "./PasswordField";

const INPUT = "h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";
const SUBMIT = "flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white transition hover:bg-forest-800";
const TAB = "rounded-full py-2.5 text-ink-500 transition aria-selected:bg-white aria-selected:text-forest-900 aria-selected:shadow-sm";

const PENDING = "aria-busy:[&_button[type=submit]]:pointer-events-none aria-busy:[&_button[type=submit]]:opacity-60";

/**
 * After a successful login: make sure a workspace is active, then continue.
 * A user without any workspace yet still has onboarding to finish.
 */
export async function continueAfterLogin(router: ReturnType<typeof useRouter>) {
  const [{ data: session }, { data: workspaces }] = await Promise.all([authClient.getSession(), authClient.organization.list()]);
  if (!workspaces?.length) {
    router.push("/onboarding");
    return;
  }
  if (!session?.session.activeOrganizationId) {
    await authClient.organization.setActive({ organizationId: workspaces[0].id });
  }
  router.push(nextPath());
}

/** <LoginMethodTabs />: password or magic link. */
export function LoginForms() {
  const router = useRouter();
  const [method, setMethod] = useState<"pw" | "magic">("pw");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <>
      <div data-tabs="login-method" role="tablist" aria-label="Login method" className="mt-8 grid grid-cols-2 rounded-full bg-paper p-1 text-sm font-semibold">
        <button type="button" role="tab" aria-selected={method === "pw"} data-panel="pw" onClick={() => setMethod("pw")} className={TAB}>
          Password
        </button>
        <button type="button" role="tab" aria-selected={method === "magic"} data-panel="magic" onClick={() => setMethod("magic")} className={TAB}>
          Email me a link
        </button>
      </div>
      {/* password form */}
      <form
        data-tab-panel="pw"
        aria-busy={pending}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setError("");
          setPending(true);
          const { error } = await authClient.signIn.email({
            email: String(data.get("email")),
            password: String(data.get("password")),
            rememberMe: data.get("remember") === "on",
          });
          if (error) {
            setPending(false);
            setError(friendlyError(error));
            return;
          }
          await continueAfterLogin(router);
        }}
        className={`mt-7 ${method === "pw" ? "" : "hidden "}space-y-5 ${PENDING}`}
      >
        <FormAlert>{error}</FormAlert>
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-forest-900">Email</label>
          <div className="relative">
            <i className="fa-regular fa-envelope pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />{" "}
            <input id="email" name="email" type="email" autoComplete="email" required placeholder="you@yourbrand.com" className={INPUT} />
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-sm font-medium text-forest-900">Password</label>
            <Link href="/forgot-password" className="text-sm font-medium text-brand-600 hover:text-brand-700">Forgot?</Link>
          </div>
          <PasswordField id="password" name="password" autoComplete="current-password" required placeholder="Your password" />
        </div>
        <label className="flex items-center gap-3 text-sm text-ink-500">
          <input type="checkbox" name="remember" defaultChecked className="h-4 w-4 rounded border-ink-300 accent-brand-500" />
          Keep me logged in for 30 days
        </label>
        <button type="submit" className={SUBMIT}>
          Log in <i className="fa-regular fa-arrow-right text-sm" />
        </button>
      </form>
      {/* magic link form */}
      <form
        data-tab-panel="magic"
        hidden={sent}
        aria-busy={pending}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setError("");
          setPending(true);
          const { error } = await authClient.signIn.magicLink({
            email: String(data.get("email")),
            callbackURL: nextPath(),
            newUserCallbackURL: "/onboarding",
            errorCallbackURL: "/login",
          });
          setPending(false);
          if (error) {
            setError(friendlyError(error));
            return;
          }
          setSent(true);
        }}
        className={`mt-7 ${method === "magic" ? "" : "hidden "}space-y-5 ${PENDING}`}
      >
        <FormAlert>{error}</FormAlert>
        <div>
          <label htmlFor="magic-email" className="mb-1.5 block text-sm font-medium text-forest-900">Email</label>
          <div className="relative">
            <i className="fa-regular fa-envelope pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />{" "}
            <input id="magic-email" name="email" type="email" autoComplete="email" required placeholder="you@yourbrand.com" className={INPUT} />
          </div>
        </div>
        <button type="submit" className={SUBMIT}>
          <i className="fa-regular fa-wand-magic-sparkles text-gold-400" /> Send me a login link
        </button>
      </form>
      <div data-magic-sent="" hidden={!sent} className="mt-7 rounded-2xl bg-brand-50 p-5 text-sm text-forest-900 ring-1 ring-brand-200">
        <p className="flex items-center gap-2 font-semibold">
          <i className="fa-regular fa-envelope-open-text text-lg text-brand-600" />
          Check your inbox
        </p>
        <p className="mt-1 text-ink-500">We sent a one-time login link. It works for 15 minutes.</p>
      </div>
    </>
  );
}
```

Page changes (design untouched):
- **`app/(auth)/login/page.tsx` and `app/(auth)/signup/page.tsx`:** the `<div>` holding the Google and LinkedIn `<button>`s is replaced by `<SocialButtons className="(the div's classes)" buttonClassName="(the buttons' classes)" />`, imported from `@/components/auth/auth-forms`.
- **`app/(auth)/signup/page.tsx`:** `<NavigateForm href="/onboarding" className="space-y-5">…</NavigateForm>` becomes `<SignupForm className="space-y-5">…</SignupForm>`. The file `components/auth/NavigateForm.tsx` is deleted. The inputs already carry `name="first"`, `name="last"`, `name="email"` and `name="password"`, which `SignupForm` reads.
- **`app/(auth)/forgot-password/page.tsx`:** `<SwapForm data-reset-form="" ...>…</SwapForm>` becomes `<ResetRequestForm data-reset-form="" ...>…</ResetRequestForm>`, and the email input gains `name="email"`.
- **New page `app/(auth)/reset-password/page.tsx`:** the page the reset email links to (`/reset-password?token=...`). It reuses the forgot-password layout, with "New password" and "Confirm new password" fields inside `<NewPasswordForm>`.

## Step 11: Session pieces inside the app

Create `frontend/src/components/auth/session.tsx`:

```tsx
"use client";

/**
 * Logged-in pieces of the organiser app: the session guard, the active
 * workspace badge, the account menu and the user's first name.
 * They read the session from the auth API (/api/v1/auth/get-session).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@iventis/backend/auth/client";

const initials = (name: string, fallback = "?") =>
  (name.trim().match(/\b[a-z0-9]/gi) ?? [fallback]).slice(0, 2).join("").toUpperCase();

/**
 * Keeps the app consistent with the real session:
 *   - no valid session (e.g. it expired) → log in again
 *   - logged in but no workspace yet → finish onboarding
 *   - workspaces exist but none is active → activate the first one
 * The proxy already blocks visitors without a session cookie; this also
 * catches cookies that are present but no longer valid.
 */
export function SessionGuard() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const { data: workspaces, isPending: workspacesPending } = authClient.useListOrganizations();

  useEffect(() => {
    if (isPending) return;
    if (!session) {
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (workspacesPending || !workspaces) return;
    if (workspaces.length === 0) {
      router.replace("/onboarding");
      return;
    }
    if (!session.session.activeOrganizationId) {
      void authClient.organization.setActive({ organizationId: workspaces[0].id });
    }
  }, [isPending, session, workspacesPending, workspaces, router]);

  return null;
}

/** Sidebar workspace switcher content: initials tile, name and plan. */
export function WorkspaceBadge() {
  const { data: workspace } = authClient.useActiveOrganization();
  return (
    <>
      <span
        className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 font-display text-sm font-bold"
        style={workspace?.brandColor ? { backgroundColor: workspace.brandColor } : undefined}
      >
        {workspace ? initials(workspace.name, "I") : ""}
      </span>
      <span className="min-w-0 flex-1">
        {workspace ? (
          <b className="block truncate text-sm">{workspace.name}</b>
        ) : (
          <b className="block h-4 w-28 animate-pulse rounded bg-white/10" aria-label="Loading workspace" />
        )}
        <span className="text-xs text-white/50">Organiser plan</span>
      </span>
    </>
  );
}

/** Top-bar avatar with a small menu: who is logged in, settings, log out. */
export function AccountMenu() {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const user = session?.user;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const logOut = async () => {
    await authClient.signOut();
    router.push("/login");
  };

  return (
    <div ref={ref} className="relative ml-1">
      <button
        type="button"
        aria-label="Account"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-forest-900 font-display text-sm font-bold text-gold-400 ring-2 ring-white"
      >
        {user?.image ? (
          // External profile photos (e.g. Google) are shown as-is.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.image} alt="" className="h-10 w-10 object-cover" referrerPolicy="no-referrer" />
        ) : (
          user ? initials(user.name || user.email) : ""
        )}
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-12 z-50 w-64 overflow-hidden rounded-2xl bg-white p-2 shadow-lift ring-1 ring-forest-900/10">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-forest-900">{user?.name || "Your account"}</p>
            <p className="truncate text-xs text-ink-500">{user?.email}</p>
          </div>
          <div className="my-1 h-px bg-ink-100" />
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-forest-900 hover:bg-paper">
            <i className="fa-regular fa-gear w-4 text-ink-500" />
            Settings
          </Link>
          <button role="menuitem" type="button" onClick={logOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-forest-900 hover:bg-paper">
            <i className="fa-regular fa-arrow-right-from-bracket w-4 text-ink-500" />
            Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The logged-in user's first name (empty until the session loads). */
export function FirstName({ fallback = "" }: { fallback?: string }) {
  const { data: session } = authClient.useSession();
  const first = session?.user.name?.trim().split(/\s+/)[0];
  return <>{first || fallback}</>;
}
```

Changes in `frontend/src/components/app/AppShell.tsx`:
- add `import { AccountMenu, SessionGuard, WorkspaceBadge } from "@/components/auth/session";`;
- in the sidebar workspace button, replace the hard-coded `LF` tile and the "Lagos Founders Meetup / Organiser plan" text with `<WorkspaceBadge />`;
- in the top bar, replace the `<button aria-label="Account">` with the stock photo by `<AccountMenu />`, and remove the now-unused `p1Img` import;
- put `<SessionGuard />` directly before `{children}`.

## Step 12: Onboarding creates the workspace

`frontend/src/components/auth/onboarding.tsx`: the wizard root now holds the brand (name, address, colour) and the invite rows, and "Finish setup" calls `authClient.organization.create`, makes the workspace active and sends the invites. The name and address now start **empty** (with the old values as placeholders), so nobody accidentally saves the demo brand. The complete file is now:

```tsx
"use client";

/**
 * <OnboardingWizard /> pieces. The step, the brand (step 2) and the invites
 * (step 4) live in context at the wizard root; each part that changes reads
 * it, while the step content itself stays server-rendered.
 *
 * "Finish setup" (end of step 4) creates the workspace through the auth API
 * (name, address, brand colour), makes it active and sends the invitations.
 */
import { createContext, useContext, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { authClient } from "@iventis/backend/auth/client";
import type { RoleName } from "@iventis/backend/auth/permissions";
import { FormAlert, friendlyError } from "./auth-forms";

const TOTAL = 5;
const FINISH_STEP = TOTAL - 1;
type WizardState = { step: number; go: (n: number) => void; next: () => void; busy: boolean; error: string };
const Wizard = createContext<WizardState>({ step: 1, go: () => {}, next: () => {}, busy: false, error: "" });

// ---------- step 2 state: brand name → address + live preview ----------
const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
type Brand = { name: string; slug: string; accent: string; setName: (v: string) => void; setSlug: (v: string) => void; setAccent: (v: string) => void };
const BrandCtx = createContext<Brand | null>(null);
const useBrand = () => useContext(BrandCtx)!;

// ---------- step 4 state: team invite rows ----------
type InviteRow = { id: number; email: string; role: RoleName };
type Invites = { rows: InviteRow[]; update: (id: number, patch: Partial<InviteRow>) => void; add: () => void };
const InvitesCtx = createContext<Invites | null>(null);
const ROLE_OPTIONS: { value: RoleName; label: string }[] = [
  { value: "organiser", label: "Organiser" },
  { value: "editor", label: "Editor" },
  { value: "door_staff", label: "Door staff" },
];

export function WizardRoot({ className, children }: { className: string; children: ReactNode }) {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // brand
  const [name, setNameRaw] = useState("");
  const [slug, setSlugRaw] = useState("");
  const [accent, setAccent] = useState("#0E8F62");
  const slugEdited = useRef(false);
  const setName = (v: string) => {
    setNameRaw(v);
    if (!slugEdited.current) setSlugRaw(slugify(v.trim()));
  };
  const setSlug = (v: string) => {
    slugEdited.current = true;
    setSlugRaw(slugify(v));
  };

  // invites
  const [rows, setRows] = useState<InviteRow[]>([{ id: 0, email: "", role: "organiser" }]);
  const invites: Invites = {
    rows,
    update: (id, patch) => setRows((r) => r.map((row) => (row.id === id ? { ...row, ...patch } : row))),
    add: () => setRows((r) => [...r, { id: r.length, email: "", role: "organiser" }]),
  };

  const go = (n: number) => {
    setError("");
    setStep(Math.max(1, Math.min(TOTAL, n)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Creates the workspace and sends invites; on success shows the last step. */
  const finish = async () => {
    if (!name.trim() || !slug) {
      setError("Give your workspace a name and address first.");
      go(2);
      return;
    }
    setBusy(true);
    setError("");
    const { data: workspace, error: createError } = await authClient.organization.create({
      name: name.trim(),
      slug,
      brandColor: accent,
    });
    if (createError || !workspace) {
      setBusy(false);
      setError(friendlyError(createError));
      if (createError?.code === "ORGANIZATION_ALREADY_EXISTS" || createError?.code === "SLUG_IS_TAKEN") go(2);
      return;
    }
    await authClient.organization.setActive({ organizationId: workspace.id });
    const emails = rows.filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim()));
    await Promise.all(
      emails.map((r) => authClient.organization.inviteMember({ email: r.email.trim(), role: r.role, organizationId: workspace.id })),
    );
    setBusy(false);
    go(TOTAL);
  };

  const next = () => (step === FINISH_STEP ? void finish() : go(step + 1));

  return (
    <Wizard.Provider value={{ step, go, next, busy, error }}>
      <BrandCtx.Provider value={{ name, slug, accent, setName, setSlug, setAccent }}>
        <InvitesCtx.Provider value={invites}>
          <div data-onboarding="" data-step={step} className={className}>
            {children}
          </div>
        </InvitesCtx.Provider>
      </BrandCtx.Provider>
    </Wizard.Provider>
  );
}

export function StepItem({ n, ...rest }: ComponentProps<"li"> & { n: number }) {
  const { step } = useContext(Wizard);
  return <li data-step-item={n} aria-current={n === step ? "step" : undefined} data-done={String(n < step)} {...rest} />;
}

export function StepNum() {
  return <span data-step-num="">{useContext(Wizard).step}</span>;
}

export function WizardProgress() {
  const { step } = useContext(Wizard);
  return <div data-progress="" className="h-full bg-brand-500 transition-all duration-500" style={{ width: (step / TOTAL) * 100 + "%" }} />;
}

export function StepPanel({ n, children }: { n: number; children: ReactNode }) {
  const { step } = useContext(Wizard);
  return (
    <section data-step-panel={n} hidden={n !== step}>
      {children}
    </section>
  );
}

export function WizardFooter() {
  const { step, go, next, busy, error } = useContext(Wizard);
  return (
    <footer data-actions="" hidden={step === TOTAL} className="sticky bottom-0 z-20 border-t border-forest-900/10 bg-paper/95 backdrop-blur">
      {error ? (
        <div className="mx-auto max-w-4xl px-5 pt-4 sm:px-8 lg:px-0">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-4 sm:px-8 lg:px-0">
        <button type="button" data-back="" onClick={() => go(step - 1)} className={`${step === 1 ? "invisible " : ""}inline-flex items-center gap-2 rounded-full px-4 py-3 font-medium text-forest-900 transition hover:bg-forest-900/5`}>
          <i className="fa-regular fa-arrow-left text-sm" />
          Back
        </button>
        <div className="flex items-center gap-2">
          <button type="button" data-skip="" onClick={next} className={`rounded-full px-4 py-3 text-sm font-medium text-ink-500 transition hover:text-forest-900${step === 1 || step === TOTAL ? " hidden" : ""}`}>
            Skip
          </button>
          <button type="button" data-next="" onClick={next} disabled={busy} aria-busy={busy} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-7 py-3.5 font-semibold text-white transition hover:bg-forest-800 disabled:opacity-60">
            <span data-next-label="">{step === FINISH_STEP ? (busy ? "Setting up…" : "Finish setup") : "Continue"}</span>
            <i className={`fa-regular ${busy ? "fa-spinner-third animate-spin" : "fa-arrow-right"} text-sm`} />
          </button>
        </div>
      </div>
    </footer>
  );
}

// ---------- step 2: brand fields and preview ----------
export function BrandNameInput(props: ComponentProps<"input">) {
  const { name, setName } = useBrand();
  return <input data-slug-source="" {...props} value={name} onChange={(e) => setName(e.target.value)} />;
}

export function SlugInput(props: ComponentProps<"input">) {
  const { slug, setSlug } = useBrand();
  return <input data-slug-out="" {...props} value={slug} onChange={(e) => setSlug(e.target.value)} />;
}

export function SlugPreview() {
  return <span data-slug-preview="">{useBrand().slug || "your-brand"}</span>;
}

export function BrandInitials({ className }: { className: string }) {
  const name = useBrand().name.trim();
  return (
    <span className={className} data-brand-initials="">
      {(name.match(/\b[a-z0-9]/gi) ?? ["Y"]).slice(0, 2).join("").toUpperCase()}
    </span>
  );
}

export function BrandName({ className }: { className: string }) {
  return (
    <p className={className} data-brand-name="">
      {useBrand().name.trim() || "Your brand"}
    </p>
  );
}

export function BrandPreview(props: ComponentProps<"div">) {
  return <div data-brand-preview="" style={{ "--accent": useBrand().accent }} {...props} />;
}

export function Swatch({ value, ...rest }: ComponentProps<"input"> & { value: string }) {
  const { accent, setAccent } = useBrand();
  return <input type="radio" data-swatch="" {...rest} value={value} checked={accent === value} onChange={() => setAccent(value)} />;
}

// ---------- step 3: fake extension install ----------
const ExtCtx = createContext<[boolean, () => void]>([false, () => {}]);

export function ExtCard({ className, children }: { className: string; children: ReactNode }) {
  const [installed, setInstalled] = useState(false);
  return (
    <ExtCtx.Provider value={[installed, () => setInstalled(true)]}>
      <div data-ext="" data-installed={String(installed)} className={className}>
        {children}
      </div>
    </ExtCtx.Provider>
  );
}

export function ExtInstall(props: ComponentProps<"button">) {
  const [, install] = useContext(ExtCtx);
  return <button type="button" data-ext-install="" {...props} onClick={install} />;
}

// ---------- step 4: team invite rows ----------
export function Invites() {
  const { rows, update, add } = useContext(InvitesCtx)!;
  return (
    <>
      <div data-invites="" className="mt-5 space-y-3">
        {rows.map((row) => (
          <div key={row.id} data-invite-row="" className="flex gap-2">
            <input type="email" value={row.email} onChange={(e) => update(row.id, { email: e.target.value })} autoFocus={row.id > 0 && row.id === rows[rows.length - 1].id} placeholder="teammate@email.com" aria-label="Teammate email" className="h-11 min-w-0 flex-1 rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
            <select value={row.role} onChange={(e) => update(row.id, { role: e.target.value as RoleName })} aria-label="Role" className="h-11 rounded-xl border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500">
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <button type="button" data-invite-add="" onClick={add} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
        <i className="fa-regular fa-plus" />
        Add another
      </button>
    </>
  );
}
```

In `app/(auth)/onboarding/page.tsx`:
- remove the `<BrandScope>` wrapper around step 2 (its state moved into `WizardRoot`), and remove `BrandScope` from the import;
- add `placeholder="Lagos Founders Meetup" autoComplete="organization"` to `<BrandNameInput>`, and `placeholder="lagos-founders-meetup"` plus `placeholder:text-ink-300` (in its className) to `<SlugInput>`;
- in step 5, replace the hard-coded name `Amara` with `<FirstName />` (imported from `@/components/auth/session`).

## Step 13: The development outbox page

Create `frontend/src/app/dev/outbox/page.tsx`:

```tsx
/**
 * /dev/outbox: development-only mailbox.
 * Shows the emails the app "sent" while EMAIL_TRANSPORT=outbox (magic links,
 * password resets, invitations), so you can click them without a real inbox.
 *
 * Safety: it answers 404 unless EMAIL_TRANSPORT is "outbox" AND APP_URL points
 * at this computer (localhost), because these emails contain login links.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { listOutbox } from "@iventis/backend/email";
import { env } from "@iventis/backend/env";

export const metadata: Metadata = {
  title: { absolute: "Dev outbox · Iventis" },
  robots: { index: false, follow: false },
};

const isLocal = () => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.APP_URL).hostname);

export default function DevOutboxPage() {
  return (
    <main className="min-h-screen bg-paper px-5 py-10">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm font-semibold text-brand-600">Development only</p>
        <h1 className="mt-1 font-display text-3xl font-bold text-forest-900">Outbox</h1>
        <p className="mt-2 text-ink-500">
          Emails are saved here instead of being sent. Newest first; refresh to see new ones.
        </p>
        <Suspense fallback={<p className="mt-8 text-ink-500">Loading…</p>}>
          <Emails />
        </Suspense>
      </div>
    </main>
  );
}

async function Emails() {
  await connection();
  if (env.EMAIL_TRANSPORT !== "outbox" || !isLocal()) notFound();
  const emails = await listOutbox(50);
  if (emails.length === 0) {
    return <p className="mt-8 rounded-2xl bg-white p-6 text-ink-500 ring-1 ring-forest-900/10">No emails yet.</p>;
  }
  return (
    <ul className="mt-8 space-y-4">
      {emails.map((e) => (
        <li key={e.id} className="rounded-2xl bg-white p-5 ring-1 ring-forest-900/10">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700">{e.kind.replace("_", " ")}</span>
            <time dateTime={e.createdAt.toISOString()}>{e.createdAt.toLocaleString("en-GB")}</time>
          </div>
          <p className="mt-3 font-semibold text-forest-900">{e.subject}</p>
          <p className="text-sm text-ink-500">To: {e.to}</p>
          <p className="mt-3 whitespace-pre-line text-sm text-ink-700 [overflow-wrap:anywhere]">{e.text}</p>
          {e.actionUrl ? (
            <a href={e.actionUrl} className="mt-4 inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
              Open link <i className="fa-regular fa-arrow-right text-xs" />
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
```

**Safety:** this page shows login links, so it answers "not found" unless `EMAIL_TRANSPORT=outbox` **and** `APP_URL` is a localhost address. Never use `EMAIL_TRANSPORT=outbox` on a real server.

## Step 14 (optional): Switch on Google and LinkedIn

Without keys, the Google and LinkedIn buttons show "This sign-in option isn't switched on yet."

- **Google:**
  1. Go to https://console.cloud.google.com → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
  2. Under Authorised redirect URIs, add `http://localhost:3000/api/v1/auth/callback/google`.
  3. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
- **LinkedIn:**
  1. Go to https://www.linkedin.com/developers → Create app → Auth tab.
  2. Add the redirect URL `http://localhost:3000/api/v1/auth/callback/linkedin`.
  3. Under Products, add "Sign In with LinkedIn using OpenID Connect".
  4. Copy the keys into `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`.

Restart the app after changing `.env`.

## Verify the whole guide

Build and start (in `frontend`): `npx next build`, then `npx next start -p 3000`. The route list must include `ƒ /api/v1/auth/[...all]`, `○ /reset-password`, `◐ /dev/outbox` and `ƒ Proxy (Middleware)`.

Then check in a browser:
- [ ] http://localhost:3000/dashboard while logged out goes to `/login?next=%2Fdashboard`
- [ ] Sign up at `/signup` → you land on `/onboarding`
- [ ] Onboarding: the name starts empty and the preview says "Your brand"; typing a name fills the address; pick a colour; add a teammate email with role Editor; **Finish setup** → step 5 says "You're all set, (your first name)"
- [ ] `/dashboard`: the sidebar shows your workspace name, initials and colour; the avatar shows your initials; its menu shows your name, email and **Log out**
- [ ] Signing up again with the same email shows "An account with this email already exists."
- [ ] Log out → you are on `/login`
- [ ] Login with a wrong password shows "That email and password don't match…"
- [ ] "Email me a link" → "Check your inbox"; `/dev/outbox` lists the login link; **Open link** logs you in
- [ ] `/forgot-password` → "Check your inbox"; open the reset email from `/dev/outbox`; set a new password → `/login`; the old password fails and the new one works
- [ ] The invitation email for your teammate is in `/dev/outbox`

API spot-checks (in Git Bash):
```
curl -s -X POST http://localhost:3000/api/v1/auth/sign-in/email -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -d '{"email":"nobody@example.com","password":"wrong-pass-1"}' -w " [%{http_code}]"
```
This must print `{"message":"Invalid email or password","code":"INVALID_EMAIL_OR_PASSWORD"} [401]`.

## Troubleshooting
- **`Invalid environment variables ... BETTER_AUTH_SECRET`:** it is missing from `.env` or shorter than 32 characters.
- **`relation "user" does not exist`:** the migration wasn't applied. Run `npx drizzle-kit migrate` in `backend`.
- **`npm run auth:generate` cannot load the config:** run it from `backend`, and check that `.env` exists in `iventis`; the config needs `DATABASE_URL` to load.
- **A request is refused with "Invalid origin" (403):** the browser address must match `APP_URL`. Use `http://localhost:3000`, not `127.0.0.1:3000`, unless you change `APP_URL` too.
- **Logged in, but the app goes back to `/onboarding`:** this user has no workspace yet; finish onboarding.
- **`/dev/outbox` shows 404:** `EMAIL_TRANSPORT` is not `outbox`, or `APP_URL` is not localhost.

## Versions used
- better-auth 1.7.31, auth (CLI) 1.7.31
- drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1, zod 4.6.7
- next 16.5.3, react 19.3.1
