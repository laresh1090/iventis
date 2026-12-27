# 03. Workspace, backend package and health check

**Goal:** the repository is an npm **workspace** with two packages, `frontend` (the Next.js app) and `backend` (database and business logic). The app answers `GET /api/v1/health` with the database status.
**Time:** about 1 hour.
**Before you start:** [01 Repository and Git](01-repository-and-git.md). For the order of guides 02 and 03, see the note at the top of [02 Local PostgreSQL](02-local-postgres.md).

## What you will build

```
iventis/
  package.json            ← workspace root: lists the packages, shortcut scripts
  package-lock.json       ← ONE lockfile for all packages (exact versions)
  .env / .env.example     ← settings (see guide 02)
  backend/                ← package "@iventis/backend"
    package.json
    tsconfig.json
    drizzle.config.ts     ← migration tool settings
    scripts/setup-db.ts   ← database setup (guide 02)
    src/
      env.ts              ← validated settings
      health.ts           ← database health check
      db/client.ts        ← the one database connection
      db/schema/index.ts  ← all tables (empty for now)
  frontend/               ← package "iventis-frontend" (Next.js)
    src/app/api/v1/health/route.ts   ← GET /api/v1/health
```

How the pieces connect:

```
browser ──GET /api/v1/health──► frontend/src/app/api/v1/health/route.ts
                                   │ import { checkHealth } from "@iventis/backend/health"
                                   ▼
                                backend/src/health.ts ──► db/client.ts ──► PostgreSQL
```

Why a separate `backend` package inside one Next.js app:
- **Clear split:** the database, rules and integrations live in `backend/`, and `frontend/` only shows things and exposes the API.
- **One deploy:** Next.js compiles the backend code together with the app, so we still run and deploy a single app (decision D-01).
- **Reuse:** the browser extension and background jobs will use the same backend code later.

Why **npm workspaces**: one `npm install` installs every package, and the frontend imports the backend by name (`@iventis/backend`) as if it came from npm. Locally it is a link to the `backend/` folder, so changes appear instantly.

---

## Step 1: Create the workspace root

Create `iventis/package.json`:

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
    "db:setup": "npm run db:setup --workspace backend",
    "db:generate": "npm run db:generate --workspace backend",
    "db:migrate": "npm run db:migrate --workspace backend",
    "db:studio": "npm run db:studio --workspace backend"
  }
}
```

- `"private": true` stops the root from ever being published to npm by mistake.
- `"workspaces"` lists the package folders.
- The scripts are shortcuts. `npm run dev` in the root runs `dev` inside `frontend`, and so on.

If `frontend/package-lock.json` exists (from create-next-app), **move** it to the root as `iventis/package-lock.json` rather than deleting it. It holds the exact versions the frontend was built and tested with, and npm reuses them.

Then delete `frontend/node_modules` if it exists. From now on, packages are installed once in `iventis/node_modules`.

Make sure the whitelist at the top of `iventis/.gitignore` includes these lines (guide 01 shows the full file):
```
!/package.json
!/package-lock.json
!/.env.example
```

## Step 2: Create the backend package

Create `backend/package.json`:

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
    "./health": "./src/health.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "db:setup": "node --env-file-if-exists=../.env scripts/setup-db.ts",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "db:studio": "drizzle-kit studio"
  },
  "dependencies": {
    "drizzle-orm": "^0.45.4",
    "pg": "^8.23.1",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/node": "^20.19.43",
    "@types/pg": "^8.23.1",
    "drizzle-kit": "^0.31.11",
    "typescript": "^5.9.3"
  }
}
```

- `"name": "@iventis/backend"`: the name the frontend imports. The `@iventis/` prefix groups all our packages.
- `"type": "module"`: modern `import`/`export` syntax everywhere.
- `"exports"`: the only files other packages may import. Anything not listed is private to the backend. Each entry points at a **TypeScript source file**; the frontend compiles it (Step 6).
- The `dependencies` blocks are added by the install commands in Step 3. Don't type them by hand.

Create `backend/tsconfig.json`:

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
    "verbatimModuleSyntax": true,
    "types": ["node"]
  },
  "include": ["src", "scripts", "drizzle.config.ts"]
}
```

Why `allowImportingTsExtensions`: inside the backend, imports end in `.ts` (for example `import { env } from "../env.ts"`). Node 24 can then run backend scripts directly, with no build step.

## Step 3: Install packages

Run (in `iventis`):
```
npm install
npm install --workspace backend drizzle-orm pg zod
npm install --workspace backend -D drizzle-kit @types/pg @types/node typescript
npm install --workspace frontend @iventis/backend@0.1.0
```
What each one is:
| Package | Why |
|---------|-----|
| `drizzle-orm` | Typed SQL query builder; our tables become TypeScript objects |
| `pg` | The PostgreSQL driver (node-postgres) Drizzle uses to talk to the database |
| `zod` | Validates settings and, later, every API request |
| `drizzle-kit` | Command-line tool that creates and applies migrations (database changes) |
| `@types/pg`, `@types/node` | TypeScript type definitions |
| `@iventis/backend` (in frontend) | Links our own backend package into the frontend |

Check (in `iventis`):
```
npm ls next react tailwindcss drizzle-orm pg zod @iventis/backend
```
Every package is listed with the versions in "Versions used" below, and `@iventis/backend` shows `-> .\backend`, a link rather than a download.

## Step 4: Settings validation and setup script

Create `backend/src/env.ts`:

```ts
/**
 * Typed, validated server settings.
 * Every setting the backend needs is declared here once. If one is missing or
 * malformed, the app fails at startup with a clear message instead of failing
 * later in a confusing way.
 */
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().startsWith("postgres"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment variables (check the .env file in the project root):\n${problems}`);
}

export const env = parsed.data;
```

Create `backend/scripts/setup-db.ts` with the content shown in [guide 02, Step 3](02-local-postgres.md#step-3-understand-the-setup-script).

**Now do guide 02** (create `.env` and run the database setup), then come back to Step 5.

## Step 5: Database connection and schema

Create `backend/src/db/schema/index.ts`:

```ts
/**
 * Database schema: every table, re-exported from one place.
 * Each area gets its own file (auth.ts, events.ts, ...) added in later guides.
 */
export {};
```

It is empty for now. Login tables arrive in the next guide.

Create `backend/src/db/client.ts`:

```ts
/**
 * The single database connection for the whole app.
 *
 * A connection pool keeps a few open connections and reuses them.
 * In development, Next.js reloads modules on every change; we keep the pool
 * on `globalThis` so each reload reuses it instead of opening new connections
 * until Postgres runs out.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../env.ts";
import * as schema from "./schema/index.ts";

const globalForDb = globalThis as unknown as { iventisPool?: Pool };

export const pool =
  globalForDb.iventisPool ??
  new Pool({
    connectionString: env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
  });

if (env.NODE_ENV !== "production") globalForDb.iventisPool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });
export type Db = typeof db;
```

- `casing: "snake_case"`: we write `createdAt` in TypeScript and the database column is `created_at`. Drizzle converts between the two automatically.
- `max: 10`: at most 10 open connections from this app.

Create `backend/drizzle.config.ts`:

```ts
/**
 * drizzle-kit settings: where the schema lives, where migration files go,
 * and which database to apply them to.
 * Settings come from the .env file in the project root.
 */
import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

if (existsSync("../.env")) process.loadEnvFile("../.env");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});
```

Migrations (generated SQL files that change the database step by step) will be written to `backend/src/db/migrations/` and committed to Git. The first ones come in the next guide.

## Step 6: Health check

Create `backend/src/health.ts`:

```ts
/**
 * Health check: proves the app can reach the database.
 * Used by GET /api/v1/health and by uptime monitoring.
 */
import { sql } from "drizzle-orm";
import { db } from "./db/client.ts";

export type Health = {
  status: "ok" | "error";
  database: "up" | "down";
  latencyMs: number;
  checkedAt: string;
};

export async function checkHealth(): Promise<Health> {
  const started = performance.now();
  try {
    await db.execute(sql`select 1`);
    return { status: "ok", database: "up", latencyMs: Math.round(performance.now() - started), checkedAt: new Date().toISOString() };
  } catch {
    return { status: "error", database: "down", latencyMs: Math.round(performance.now() - started), checkedAt: new Date().toISOString() };
  }
}
```

It runs the cheapest possible query (`select 1`). If that works, the app can reach the database. It never throws; it reports `down` instead.

Create `frontend/src/app/api/v1/health/route.ts`:

```ts
/**
 * GET /api/v1/health
 * Returns 200 when the app and database are up, 503 when the database is down.
 */
import { connection } from "next/server";
import { checkHealth } from "@iventis/backend/health";

export async function GET() {
  // Always run at request time; never serve a cached health result.
  await connection();
  const health = await checkHealth();
  return Response.json(health, {
    status: health.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
```

- In Next.js, a file named `route.ts` inside `src/app/...` is an API endpoint. Its folder path is the URL: `api/v1/health` → `/api/v1/health`.
- `await connection()` tells Next.js this route must run fresh on every request. Without it, Next.js may compute the answer once at build time and serve that copy forever.
- `503` means "service unavailable", the standard status for monitoring tools.

## Step 7: Teach Next.js about the backend and the root `.env`

Edit `frontend/next.config.ts`.

At the very top, **replace** the line:
```ts
import type { NextConfig } from "next";
```
with:
```ts
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Settings live in one .env file in the project root, shared with the backend
// scripts. Values already set by the host (e.g. in production) are not overridden.
const rootEnv = resolve(process.cwd(), "../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
```
Why: by default Next.js only reads `.env` files inside `frontend/`. We keep one shared file in the root instead, so the backend scripts and the app always use the same settings.

Inside `const nextConfig: NextConfig = { ... }`, **after** the line `poweredByHeader: false,`, add:
```ts
  // The backend package ships TypeScript source; Next compiles it with the app.
  transpilePackages: ["@iventis/backend"],
  // node-postgres is a server-only Node library; load it at runtime, never bundle it.
  serverExternalPackages: ["pg"],
```

Edit `frontend/tsconfig.json`. Inside `"compilerOptions"`, directly **after** the line `"noEmit": true,`, add:
```json
    "allowImportingTsExtensions": true,
```
Why: the frontend type-checks the backend's files too, and those use `.ts` import endings (Step 2).

## Step 8: Check everything

Run (in `iventis`):
```
npm run typecheck
```
Check: it finishes with no errors.

Run (in `frontend`):
```
npx next build
```
Check: the build succeeds, and the route list contains:
```
├ ƒ /api/v1/health
```
`ƒ` means the route runs on every request, which is what we want.

Start the app (in `frontend`):
```
npx next start -p 3000
```
Open http://localhost:3000/api/v1/health in a browser. You should see something like:
```json
{"status":"ok","database":"up","latencyMs":12,"checkedAt":"2026-12-18T18:01:18.456Z"}
```
The first request can take about half a second while the connection pool opens; later ones take a few milliseconds.

Test the failure path (in `backend`, Git Bash):
```
DATABASE_URL="postgres://iventis:wrong@localhost:5432/iventis_dev" node --input-type=module -e "const {checkHealth}=await import('./src/health.ts'); console.log(await checkHealth()); process.exit(0)"
```
Check: it prints `status: 'error', database: 'down'`.

## Verify the whole guide
- [ ] `npm run typecheck` passes
- [ ] `npx next build` passes and lists `ƒ /api/v1/health`
- [ ] http://localhost:3000/api/v1/health shows `"database":"up"` with HTTP 200
- [ ] A wrong password reports `"database":"down"`
- [ ] All 20 UI pages still load (for example http://localhost:3000 and http://localhost:3000/dashboard)

## Troubleshooting
- **`Invalid environment variables ... DATABASE_URL`:** the root `.env` is missing or the URL is malformed. Re-check guide 02, Step 2.
- **`An import path can only end with a '.ts' extension`:** the `allowImportingTsExtensions` line is missing from `frontend/tsconfig.json` (Step 7) or `backend/tsconfig.json` (Step 2).
- **`Module not found: Can't resolve '@iventis/backend/health'`:** run `npm install` in `iventis`, and check that `exports` in `backend/package.json` lists `./health`.
- **Health shows `down` but the database is running:** the password in `.env` differs from the one the setup script last set. Run `npm run db:setup` again (guide 02, Step 4).
- **Changes to `.env` are ignored:** restart `next dev` / `next start`. Settings are only read at startup.

## Versions used
- Node.js 24.12.0, npm 11.6.2
- next 16.5.3, react 19.3.1, typescript 5.9.3
- drizzle-orm 0.45.4, drizzle-kit 0.31.11
- pg 8.23.1, @types/pg 8.23.1
- zod 4.6.7
