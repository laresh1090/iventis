# 02. Local PostgreSQL database

**Goal:** a PostgreSQL server runs on your computer with an `iventis` login and two empty databases: `iventis_dev` (for building) and `iventis_test` (for automated tests).
**Time:** about 30 minutes (longer if you need to install PostgreSQL).
**Before you start:** [01 Repository and Git](01-repository-and-git.md) and [03 Workspace and backend package](03-workspace-and-backend.md) Steps 1–4. The setup script in this guide lives in the backend package and needs its packages installed.

> Why this order: guide numbers follow the order things were *decided*. The database user is created by a script inside `backend/`, so the backend package must exist first. If you are rebuilding from scratch, do guide 03 Steps 1–4, then this guide, then guide 03 from Step 5.

## What you will build

```
PostgreSQL 17 server (Windows service "postgresql-x64-17", localhost:5432)
 ├─ role "postgres"      superuser: used ONCE by the setup script, never by the app
 ├─ role "iventis"       the app's login: owns the two databases below
 ├─ database iventis_dev
 ├─ database iventis_test
 └─ (other projects' databases on the same server are not touched)
```

Why a separate `iventis` login: the app should never connect as the superuser. If the app's password ever leaks, the damage is limited to Iventis's own databases.

---

## Step 1: Install PostgreSQL (skip if already installed)

Check first. Open PowerShell and run:
```
Get-Service *postgres*
```
If you see a service such as `postgresql-x64-17` with Status `Running`, PostgreSQL is installed. Skip to Step 2.

Otherwise:
1. Download the **PostgreSQL 17** Windows installer from https://www.postgresql.org/download/windows/ (the EDB installer).
2. Run it and accept the defaults: port **5432**, locale default.
3. When asked for a password for the `postgres` superuser, choose a strong one and **store it in your password manager**. You need it once, in Step 4.
4. You can untick "Stack Builder" at the end; we don't need it.

Check: `Get-Service *postgres*` shows the service as `Running`.

> On the reference machine, PostgreSQL 17 is installed at `C:\PostgreSQL\17` and the superuser password is kept in `C:\PostgreSQL\17\CREDENTIALS.txt`. That file is private to the machine. Never copy it into the repository or the docs.

## Step 2: Create the `.env` file

Why: every setting and password the app needs lives in one file, `iventis/.env`. Git ignores it, so it never leaves your computer. The repository contains a template, `iventis/.env.example`:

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
```

Run (in `iventis`):
```
copy .env.example .env
```
(macOS/Linux: `cp .env.example .env`)

Then open `.env` and replace **both** `CHANGE_ME` values with the **same** new strong password. This is the password for the `iventis` login; the setup script creates the login with it. Generate one with:
```
node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"
```
Use only the characters this command prints (letters, digits, `-`, `_`). Other characters such as `@`, `:` or `/` would break the URL format.

Check: `iventis/.env` exists, contains no `CHANGE_ME`, and `git status` does **not** list it.

## Step 3: Understand the setup script

The script `backend/scripts/setup-db.ts` (created in guide 03) does the work. It is safe to run any number of times: it skips whatever already exists.

```ts
/**
 * One-time database setup. Safe to run again: it skips anything that exists.
 *
 * Creates (from the values in DATABASE_URL and TEST_DATABASE_URL):
 *   - the app's login role, e.g. "iventis"
 *   - the development database, e.g. "iventis_dev"
 *   - the test database, e.g. "iventis_test"
 *
 * Needs a superuser connection for this run only. Pass it on the command line,
 * never save it in .env:
 *   DATABASE_ADMIN_URL="postgres://postgres:PASSWORD@localhost:5432/postgres" npm run db:setup
 */
import pg from "pg";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. See the database guide.`);
    process.exit(1);
  }
  return value;
}

const adminUrl = required("DATABASE_ADMIN_URL");
const app = new URL(required("DATABASE_URL"));
const test = new URL(required("TEST_DATABASE_URL"));

const role = decodeURIComponent(app.username);
const password = decodeURIComponent(app.password);
const databases = [app.pathname.slice(1), test.pathname.slice(1)];

// Identifiers cannot be passed as query parameters, so validate them strictly.
for (const name of [role, ...databases]) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    console.error(`Unsafe name "${name}": use lowercase letters, digits and _ only.`);
    process.exit(1);
  }
}

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();

const roleExists = await admin.query("select 1 from pg_roles where rolname = $1", [role]);
const quotedPassword = (await admin.query("select quote_literal($1) as q", [password])).rows[0].q;
if (roleExists.rowCount) {
  await admin.query(`alter role ${role} with login password ${quotedPassword}`);
  console.log(`✓ role "${role}" exists (password refreshed)`);
} else {
  await admin.query(`create role ${role} with login password ${quotedPassword}`);
  console.log(`✓ role "${role}" created`);
}

for (const name of databases) {
  const exists = await admin.query("select 1 from pg_database where datname = $1", [name]);
  if (exists.rowCount) {
    console.log(`✓ database "${name}" exists`);
  } else {
    await admin.query(`create database ${name} owner ${role} encoding 'UTF8' template template0`);
    console.log(`✓ database "${name}" created (owner ${role})`);
  }
}

await admin.end();

// Prove the app role can log in to each database.
for (const url of [app, test]) {
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const { rows } = await client.query("select current_user, current_database(), version()");
  console.log(`✓ connected as ${rows[0].current_user} to ${rows[0].current_database}`);
  await client.end();
}

console.log("Database setup complete.");
```

How it works:
- It reads the login name, password and database names from `DATABASE_URL` and `TEST_DATABASE_URL` in `.env`, so names are written in one place only.
- It connects with the superuser URL you pass on the command line (**never** saved in `.env`).
- Database and role names cannot be sent as query parameters, so the script only accepts names made of lowercase letters, digits and `_`. This rules out SQL injection.
- The password is escaped by Postgres itself (`quote_literal`).
- At the end it logs in as `iventis` to both databases, proving everything works.

The npm script that runs it (from `backend/package.json`):
```
"db:setup": "node --env-file-if-exists=../.env scripts/setup-db.ts"
```
`--env-file-if-exists=../.env` loads the root `.env` into `process.env`. Node 24 runs `.ts` files directly by stripping the types, so no build step is needed.

## Step 4: Run the setup

Run (in `iventis`), in **Git Bash**, replacing `SUPERUSER_PASSWORD` with the `postgres` password from Step 1:
```
DATABASE_ADMIN_URL="postgres://postgres:SUPERUSER_PASSWORD@localhost:5432/postgres" npm run db:setup
```
PowerShell equivalent:
```
$env:DATABASE_ADMIN_URL="postgres://postgres:SUPERUSER_PASSWORD@localhost:5432/postgres"; npm run db:setup; Remove-Item Env:DATABASE_ADMIN_URL
```
If the superuser password contains special characters (`@ : / ? # %`), URL-encode it first:
```
node -e "console.log(encodeURIComponent(process.argv[1]))" "the-password"
```

Check: you see exactly this (the first run says "created"; later runs say "exists"):
```
✓ role "iventis" created
✓ database "iventis_dev" created (owner iventis)
✓ database "iventis_test" created (owner iventis)
✓ connected as iventis to iventis_dev
✓ connected as iventis to iventis_test
Database setup complete.
```

## Step 5: Run it again (to prove it is safe to repeat)

Run the same command again. Check: every line now says `exists` (the role line says `exists (password refreshed)`), and the run still ends with `Database setup complete.`

Tip: if you ever change the password in `.env`, run the setup again and it updates the `iventis` login to match.

## Verify the whole guide
- [ ] The PostgreSQL service is running
- [ ] `iventis/.env` exists, is not listed by `git status`, and contains no `CHANGE_ME`
- [ ] `npm run db:setup` ends with `Database setup complete.`
- [ ] The superuser password appears nowhere in the project folder

## Troubleshooting
- **`password authentication failed for user "postgres"`:** the superuser password in `DATABASE_ADMIN_URL` is wrong, or not URL-encoded.
- **`ECONNREFUSED 127.0.0.1:5432`:** PostgreSQL is not running. Start it in PowerShell (as Administrator): `Start-Service postgresql-x64-17`.
- **`Missing DATABASE_URL`:** `iventis/.env` doesn't exist, or you ran the command outside the `iventis` folder.
- **`Unsafe name`:** a user or database name in `.env` contains characters other than lowercase letters, digits and `_`.
- **`permission denied to create role`:** `DATABASE_ADMIN_URL` points to a user that is not a superuser.

## Versions used
- PostgreSQL 17 (Windows service `postgresql-x64-17`, port 5432)
- pg (node-postgres) 8.23.1
