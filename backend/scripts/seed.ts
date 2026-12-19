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
 * Events: the eight events from the design's Events page (four live, two
 * drafts, two past), dated relative to today so "live" events stay upcoming.
 * Guest and email demo data is added in the slices that create those tables.
 */
import { eq, inArray, like } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db, pool } from "../src/db/client.ts";
import { emailOutbox, invitation, rateLimit, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import type { EventFieldsInput } from "../src/schemas/event.ts";
import { createEvent, publishEvent } from "../src/services/events.ts";
import { utcToLocal } from "../src/shared/time.ts";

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
  return { workspaceId: created.id, ownerId: ids.get(owner!.email)!, owner: owner! };
}

/** "YYYY-MM-DDTHH:mm" in Lagos, `days` from today at `time`. */
function day(days: number, time: string): string {
  const date = utcToLocal(new Date(Date.now() + days * 86_400_000), "Africa/Lagos").slice(0, 10);
  return `${date}T${time}`;
}

const naira = (n: number) => n * 100;

type DemoEvent = EventFieldsInput & { publish: boolean };

const BASE: EventFieldsInput = {
  timezone: "Africa/Lagos",
  currency: "NGN",
  city: "Lagos",
  registrationForm: { phone: true, company: true },
};

const DEMO_EVENTS: DemoEvent[] = [
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #14",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(9, "18:30"),
    endsLocal: day(9, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "luma", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
    agenda: [
      { time: "18:30", title: "Doors open & networking" },
      { time: "19:00", title: "Lightning talks" },
    ],
  },
  {
    ...BASE,
    publish: true,
    title: "Lagos Product Summit 2026",
    category: "conference",
    format: "in_person",
    summary: "A day of sharp talks and real conversations with the people building African products.",
    description: "Keynotes, panels and workshops on building, launching and growing products across Africa.",
    tags: ["product", "startups"],
    startsLocal: day(17, "09:00"),
    endsLocal: day(17, "17:00"),
    venueName: "Landmark Centre",
    address: "Water Corporation Dr",
    city: "Victoria Island",
    cover: "library:keynote-screen",
    platforms: ["eventbrite", "luma", "meetup", "linkedin"],
    tickets: [
      { name: "Early bird", priceMinor: naira(15_000), capacity: 100 },
      { name: "Standard", priceMinor: naira(25_000), capacity: 350 },
      { name: "VIP", priceMinor: naira(60_000), capacity: 50 },
    ],
    agenda: [
      { time: "09:00", title: "Registration & breakfast" },
      { time: "10:00", title: "Opening keynote" },
      { time: "13:00", title: "Lunch" },
      { time: "14:00", title: "Panels and workshops" },
    ],
  },
  {
    ...BASE,
    publish: true,
    title: "Founders Supper Club",
    category: "party",
    format: "in_person",
    summary: "An intimate dinner for founders. Good food, honest conversations.",
    description: "Seated dinner for 48 founders, with a short fireside chat.",
    tags: ["founders"],
    startsLocal: day(24, "19:00"),
    endsLocal: day(24, "22:00"),
    venueName: "The Wheatbaker",
    city: "Ikoyi",
    cover: "library:dinner-social",
    platforms: ["luma"],
    tickets: [{ name: "Dinner seat", priceMinor: naira(45_000), capacity: 48 }],
    agenda: [],
  },
  {
    ...BASE,
    publish: true,
    title: "UX Workshop: Research Sprints",
    category: "workshop",
    format: "online",
    summary: "Plan and run a one-week user research sprint, hands on.",
    description: "A practical, small-group workshop. Bring a product question; leave with a research plan.",
    tags: ["design", "research"],
    startsLocal: day(31, "10:00"),
    endsLocal: day(31, "13:00"),
    city: null,
    onlineUrl: "https://zoom.us/j/1234567890",
    cover: "library:workshop-loft",
    platforms: ["luma", "eventbrite"],
    tickets: [{ name: "Workshop seat", priceMinor: naira(10_000), capacity: 30 }],
    agenda: [],
  },
  {
    ...BASE,
    publish: false,
    title: "Afro Nights Live",
    category: "concert",
    format: "in_person",
    summary: "A night of live Afrobeats and highlife.",
    startsLocal: day(38, "20:00"),
    venueName: "Eko Convention Centre",
    cover: "library:festival-phones",
    platforms: ["eventbrite"],
    tickets: [],
  },
  {
    ...BASE,
    publish: false,
    title: "Product Leaders Panel",
    category: "panel",
    format: "in_person",
    startsLocal: day(65, "17:00"),
    cover: "library:panel-gallery",
    tickets: [],
  },
  {
    ...BASE,
    publish: true,
    title: "Lagos Tech Mixer",
    category: "meetup",
    format: "in_person",
    summary: "Meet builders from across the Lagos tech scene.",
    description: "Drinks, demos and good conversation.",
    startsLocal: day(-18, "18:00"),
    endsLocal: day(-18, "22:00"),
    venueName: "Muson Centre",
    cover: "library:hall-crowd",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "Free entry", priceMinor: 0, capacity: 380 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Community Awards Night",
    category: "party",
    format: "in_person",
    summary: "Celebrating the people who make the community work.",
    description: "Awards, dinner and dancing.",
    startsLocal: day(-42, "18:00"),
    endsLocal: day(-42, "23:00"),
    venueName: "Eko Hotel",
    cover: "library:confetti",
    platforms: ["eventbrite"],
    tickets: [{ name: "Guest", priceMinor: naira(20_000), capacity: 640 }],
  },
];

async function createDemoEvents(seed: Awaited<ReturnType<typeof createDemoData>>) {
  // The same context the API would build for Amara, so events go through the normal service rules.
  const ctx: WorkspaceContext = {
    requestId: "seed",
    user: { id: seed.ownerId, email: seed.owner.email, name: seed.owner.name, image: null },
    sessionId: "seed",
    activeWorkspaceId: seed.workspaceId,
    workspace: { id: seed.workspaceId, roles: ["organiser"] },
  };
  for (const { publish, ...input } of DEMO_EVENTS) {
    const event = await createEvent(ctx, input);
    if (publish) await publishEvent(ctx, event.id);
  }
  return DEMO_EVENTS.length;
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const seed = await createDemoData();
  const eventCount = await createDemoEvents(seed);

  console.log(`\nDemo workspace "${DEMO_WORKSPACE.name}" (${seed.workspaceId}) with ${eventCount} events`);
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
