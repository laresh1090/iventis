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
