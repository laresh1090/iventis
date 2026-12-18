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
