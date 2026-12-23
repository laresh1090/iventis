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
 * drafts, two past), dated relative to today so "live" events stay upcoming,
 * plus four older past events (two earlier Design Meetups, an earlier
 * Founders Supper Club and a Product Breakfast) so Ivy's insights have a
 * history to work from (guide 23): pace against past meetups, show-up rates,
 * arrival times, regulars, and an early-bird tier that sold out in a day.
 *
 * Guests: the design's numbers (412 for the summit, 96 for the design meetup,
 * ...), added through the same services as the API: the six people named in
 * the design one by one, everyone else through the CSV import. Every guest
 * email ends in .test, a domain that can never receive mail, so later email
 * features can't reach a real person by mistake.
 *
 * Check-in: every past event has arrivals, scanned by Tunde at Gate A and
 * Chloe at Gate B, so turnout, No-shows and the door's numbers have something
 * to show. Who came depends on where they signed up and what they paid, the
 * way real audiences behave (see SHOW_UP), so Ivy's Channel truth and True
 * headcount find real differences. Upcoming events have none yet.
 * Email demo data is added in the slice that creates those tables.
 *
 * Pictures: the team get the profile photos the design shows for them, and
 * the summit gets three speakers (two with photos) and ticket sale dates.
 * The photos come from frontend/src/assets/images/people and go through the
 * normal upload processing into file storage. A re-run deletes the previous
 * run's files from storage too.
 *
 * Site packs: the packs in backend/site-packs are loaded (as `npm run
 * packs:sync` does), so the extension has platforms to offer, including the
 * practice platform outside production.
 */
import { readFile } from "node:fs/promises";
import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db, pool } from "../src/db/client.ts";
import { checkinScans, contacts, emailOutbox, events, files, invitation, pageViews, rateLimit, registrations, ticketTypes, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import type { EventFieldsInput } from "../src/schemas/event.ts";
import { createEvent, publishEvent } from "../src/services/events.ts";
import { setAvatar, uploadFile } from "../src/services/files.ts";
import { storage } from "../src/storage/index.ts";
import { addGuest, importGuests } from "../src/services/guests.ts";
import { tagContacts } from "../src/services/contacts.ts";
import type { GuestSource as AnySource } from "../src/schemas/guest.ts";
// The seed never uses the practice platform as a source (its guests come from reading the platform back).
type GuestSource = Exclude<AnySource, "practice" | "own_form">;
import { toCsv } from "../src/lib/csv.ts";
import { utcToLocal } from "../src/shared/time.ts";
import { syncPacks } from "../src/services/site-packs.ts";

/** Every demo account uses this password. It is only ever used on your own computer. */
export const DEMO_PASSWORD = "iventis-demo-2026";
export const DEMO_DOMAIN = "demo.iventis.test"; // ".test" is reserved: it can never be a real address

const DEMO_WORKSPACE = { name: "Lagos Founders Meetup", slug: "lagos-founders-meetup", brandColor: "#0E8F62" };

const DEMO_PEOPLE: { name: string; email: string; role: RoleName; photo: string }[] = [
  { name: "Amara Okafor", email: `amara@${DEMO_DOMAIN}`, role: "organiser", photo: "p1" }, // creates the workspace
  { name: "Daniel Reyes", email: `daniel@${DEMO_DOMAIN}`, role: "organiser", photo: "p2" },
  { name: "Chloe Martin", email: `chloe@${DEMO_DOMAIN}`, role: "editor", photo: "p3" },
  { name: "Tunde Bakare", email: `tunde@${DEMO_DOMAIN}`, role: "door_staff", photo: "p6" },
];

/** A picture from the design's people folder, as bytes. */
const peoplePhoto = (name: string) =>
  readFile(new URL(`../../frontend/src/assets/images/people/${name}.jpg`, import.meta.url));

/** The summit's speakers. Ngozi has no photo or bio yet, so the builder and checklist show what's missing. */
const SUMMIT_SPEAKERS = [
  { name: "Marco Bianchi", role: "VP Product, Paystack", bio: "Marco leads product at Paystack, where he has shipped payments for 200,000 businesses.", photo: "p4" },
  { name: "Hannah Cole", role: "Design Lead, Flutterwave", bio: "Hannah runs design for Flutterwave's merchant tools and mentors early-career designers.", photo: "p5" },
  { name: "Ngozi Eze", role: "Host · Lagos Founders", bio: null, photo: null },
];

function refuseOutsideDevelopment() {
  const host = new URL(env.APP_URL).hostname;
  if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(host)) {
    throw new Error(`Seed refused: NODE_ENV=${env.NODE_ENV}, APP_URL=${env.APP_URL}. Demo data is for local development only.`);
  }
}

/** Removes the demo data from a previous run. Memberships, sessions and accounts go with their user (cascade). */
async function removeDemoData() {
  // Pictures: the rows go with the workspace (cascade), but the bytes live in file storage.
  const demoUsers = db.select({ id: user.id }).from(user).where(like(user.email, `%@${DEMO_DOMAIN}`));
  const demoWorkspace = db.select({ id: workspace.id }).from(workspace).where(eq(workspace.slug, DEMO_WORKSPACE.slug));
  const old = await db
    .delete(files)
    .where(or(inArray(files.workspaceId, demoWorkspace), and(isNull(files.workspaceId), inArray(files.uploadedBy, demoUsers))))
    .returning({ key: files.key });
  for (const f of old) await storage.remove(f.key);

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
    // Their profile photo, through the same upload code as Settings > Your profile.
    await setAvatar(
      { requestId: "seed", user: { id: result.user.id, email: person.email, name: person.name, image: null }, sessionId: "seed", via: "session", activeWorkspaceId: null },
      await peoplePhoto(person.photo),
    );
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
      // Early bird sold until a week ago; Standard stops the night before.
      { name: "Early bird", priceMinor: naira(15_000), capacity: 100, salesStartLocal: day(-40, "09:00"), salesEndLocal: day(-7, "23:59") },
      { name: "Standard", priceMinor: naira(25_000), capacity: 350, salesEndLocal: day(16, "23:59") },
      { name: "VIP", priceMinor: naira(60_000), capacity: 50 },
      { name: "Speakers & guests", priceMinor: 0, capacity: 20, hidden: true }, // invite only: not on the event page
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
  // Older past events: the history Ivy's insights learn from (guide 23).
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #13",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(-37, "18:30"),
    endsLocal: day(-37, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Founders Supper Club: Harmattan Edition",
    category: "party",
    format: "in_person",
    summary: "An intimate dinner for founders. Good food, honest conversations.",
    description: "Seated dinner for 40 founders, with a short fireside chat.",
    tags: ["founders"],
    startsLocal: day(-63, "19:00"),
    endsLocal: day(-63, "22:00"),
    venueName: "The Wheatbaker",
    city: "Ikoyi",
    cover: "library:dinner-social",
    platforms: ["luma"],
    tickets: [{ name: "Dinner seat", priceMinor: naira(40_000), capacity: 40 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #12",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(-72, "18:30"),
    endsLocal: day(-72, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Product Breakfast: Pricing in Naira",
    category: "conference",
    format: "in_person",
    summary: "A morning on pricing products for Nigerian customers.",
    description: "Two talks and a panel on pricing, discounts and inflation, with breakfast.",
    tags: ["product", "pricing"],
    startsLocal: day(-95, "08:30"),
    endsLocal: day(-95, "12:00"),
    venueName: "Radisson Blu",
    address: "38/40 Isaac John St",
    city: "Ikeja GRA",
    cover: "library:keynote-screen",
    platforms: ["eventbrite", "luma"],
    tickets: [
      // Early bird sold out within a day of opening (Ivy's Ticket coach spots it).
      { name: "Early bird", priceMinor: naira(8_000), capacity: 60, salesStartLocal: day(-125, "09:00") },
      { name: "Standard", priceMinor: naira(15_000), capacity: 200 },
      { name: "VIP", priceMinor: naira(40_000), capacity: 40 },
    ],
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
    via: "session",
    activeWorkspaceId: seed.workspaceId,
    workspace: { id: seed.workspaceId, roles: ["organiser"] },
  };
  const speakers: EventFieldsInput["speakers"] = [];
  for (const { photo, ...speaker } of SUMMIT_SPEAKERS) {
    const file = photo ? await uploadFile(ctx, "speaker", await peoplePhoto(photo)) : null;
    speakers.push({ ...speaker, photo: file?.ref ?? null });
  }
  const created = new Map<string, Awaited<ReturnType<typeof createEvent>>>();
  for (const { publish, ...input } of DEMO_EVENTS) {
    const event = await createEvent(ctx, input.title === "Lagos Product Summit 2026" ? { ...input, speakers } : input);
    if (publish) await publishEvent(ctx, event.id);
    created.set(event.title, event);
  }
  return { ctx, created };
}

// ---------------------------------------------------------------- guests

/** A small seeded random generator (mulberry32), so every seed run makes the same people. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Adaeze", "Bola", "Chidi", "Damilola", "Emeka", "Funmi", "Gbenga", "Halima", "Ifeoma", "Jide", "Kemi", "Lanre", "Musa", "Ngozi", "Obinna", "Precious", "Rotimi", "Sade", "Tolu", "Uche", "Wale", "Yemi", "Zainab", "Kofi", "Ama", "Wanjiru", "Otieno", "Thandi", "Sipho", "Fatou", "Moussa", "Leila", "Omar", "Sarah", "James", "Grace", "David", "Mary", "Peter", "Ruth"];
const LAST = ["Adeyemi", "Balogun", "Chukwu", "Danjuma", "Eze", "Fashola", "Garba", "Hassan", "Ibrahim", "Johnson", "Kalu", "Lawal", "Mohammed", "Nwosu", "Obi", "Okeke", "Olawale", "Onyeka", "Salami", "Tijani", "Udoh", "Yusuf", "Mensah", "Asante", "Kamau", "Ndlovu", "Diallo", "Traore", "Mwangi", "Owusu"];
const COMPANIES = ["Paystack", "Flutterwave", "Andela", "Kuda", "Moniepoint", "Piggyvest", "Interswitch", "Cowrywise", "Konga", "Jumia", "Studio Nine", "Bloom Design", "Helium Health", "54gene", ""];

/** A pool of 900 made-up people; events pick from it, so some people come to several events. */
const POOL = (() => {
  const rnd = random(2026);
  const people: { name: string; email: string; company: string }[] = [];
  for (let i = 0; people.length < 900; i++) {
    const first = FIRST[Math.floor(rnd() * FIRST.length)]!;
    const last = LAST[Math.floor(rnd() * LAST.length)]!;
    people.push({
      name: `${first} ${last}`,
      email: `${first}.${last}.${i}@guests.demo.iventis.test`.toLowerCase(),
      company: COMPANIES[Math.floor(rnd() * COMPANIES.length)]!,
    });
  }
  return people;
})();

/** The six guests the design shows by name in the summit's guest table. */
const NAMED_GUESTS: { name: string; email: string; company: string; ticket: string; source: GuestSource }[] = [
  { name: "Amara Okafor", email: "amara.okafor@guests.demo.iventis.test", company: "Paystack", ticket: "VIP", source: "eventbrite" },
  { name: "Daniel Reyes", email: "daniel.reyes@guests.demo.iventis.test", company: "Flutterwave", ticket: "Standard", source: "page" },
  { name: "Chloe Martin", email: "chloe.martin@guests.demo.iventis.test", company: "Studio Nine", ticket: "Early bird", source: "luma" },
  { name: "Tunde Bakare", email: "tunde.bakare@guests.demo.iventis.test", company: "", ticket: "Standard", source: "meetup" },
  { name: "Marco Bianchi", email: "marco.bianchi@guests.demo.iventis.test", company: "Paystack", ticket: "Speakers & guests", source: "manual" },
  { name: "Siobhan Kelly", email: "siobhan.kelly@guests.demo.iventis.test", company: "", ticket: "Standard", source: "linkedin" },
];

/** How many guests each event gets, per ticket type, and where they came from. */
const GUEST_PLAN: Record<string, { tickets: Record<string, number>; offset: number }> = {
  "Lagos Product Summit 2026": { tickets: { "Early bird": 100, Standard: 260, VIP: 40, "Speakers & guests": 12 }, offset: 0 },
  "Design Meetup #14": { tickets: { General: 96 }, offset: 380 },
  "Founders Supper Club": { tickets: { "Dinner seat": 42 }, offset: 120 },
  "UX Workshop: Research Sprints": { tickets: { "Workshop seat": 18 }, offset: 470 },
  "Lagos Tech Mixer": { tickets: { "Free entry": 300 }, offset: 200 },
  "Community Awards Night": { tickets: { Guest: 520 }, offset: 340 },
  // Older past events. Offsets overlap the events above, so some people come again and again (Ivy's regulars).
  "Design Meetup #13": { tickets: { General: 88 }, offset: 400 },
  "Founders Supper Club: Harmattan Edition": { tickets: { "Dinner seat": 40 }, offset: 125 },
  "Design Meetup #12": { tickets: { General: 74 }, offset: 420 },
  "Product Breakfast: Pricing in Naira": { tickets: { "Early bird": 60, Standard: 130, VIP: 6 }, offset: 0 },
};

/** Share of sign-ups per source, as on the dashboard ("Where sign-ups come from"). */
const SOURCE_MIX: [GuestSource, number][] = [["page", 0.46], ["eventbrite", 0.31], ["luma", 0.15], ["meetup", 0.08]];

/**
 * Guests who signed up on the organiser's own page. That page arrives in a
 * later phase and the API doesn't let organisers set "page" themselves, so the
 * seed adds them another way and then changes the source here.
 */
async function markFromPage(where: ReturnType<typeof sql>) {
  await db.update(registrations).set({ source: "page" }).where(where);
}

async function createDemoGuests(ctx: WorkspaceContext, created: Map<string, Awaited<ReturnType<typeof createEvent>>>) {
  let total = 0;
  for (const [title, plan] of Object.entries(GUEST_PLAN)) {
    const event = created.get(title)!;
    const rows: { person: (typeof POOL)[number]; ticket: string }[] = [];
    const named = title === "Lagos Product Summit 2026" ? NAMED_GUESTS : [];
    let next = plan.offset;
    for (const [ticket, n] of Object.entries(plan.tickets)) {
      const own = named.filter((g) => g.ticket === ticket).length;
      for (let i = 0; i < n - own; i++) rows.push({ person: POOL[next++ % POOL.length]!, ticket });
    }

    // The named guests first, one by one (like "Add guest" in the app).
    for (const g of named) {
      const guest = await addGuest(ctx, event.id, {
        email: g.email,
        name: g.name,
        company: g.company || null,
        ticketTypeId: event.tickets.find((t) => t.name === g.ticket)!.id,
        source: g.source === "page" ? "manual" : g.source,
      });
      if (g.source === "page") await markFromPage(sql`${registrations.id} = ${guest.id}`);
    }

    // Everyone else through the CSV import, one file per source.
    let start = 0;
    for (const [i, [source, share]] of SOURCE_MIX.entries()) {
      const end = i === SOURCE_MIX.length - 1 ? rows.length : start + Math.round(rows.length * share);
      const part = rows.slice(start, end);
      start = end;
      if (part.length === 0) continue;
      const csv = toCsv([["Name", "Email", "Company", "Ticket"], ...part.map((r) => [r.person.name, r.person.email, r.person.company, r.ticket])]);
      await importGuests(ctx, event.id, { csv, source: source === "page" ? "import" : source, dryRun: false });
      if (source === "page") {
        await markFromPage(sql`${registrations.eventId} = ${event.id} and ${registrations.source} = 'import'`);
      }
    }
    total += rows.length + named.length;
  }

  // Spread registration times over the four weeks before each event (or before today),
  // more of them close to the end, as sign-ups pick up when an event gets near.
  await db.execute(sql`
    update ${registrations} r
    set created_at = least(now(), coalesce(e.starts_at, now())) - (power(random(), 1.6) * interval '28 days') - interval '20 minutes'
    from ${events} e
    where e.id = r.event_id and e.workspace_id = ${ctx.workspace.id}
  `);
  // The Product Breakfast's early bird sold out within 30 hours of opening.
  const breakfast = created.get("Product Breakfast: Pricing in Naira")!;
  await db.execute(sql`
    update ${registrations} r
    set created_at = t.sales_start + ((abs(hashtext(r.id)) % 1000) / 1000.0) * interval '30 hours'
    from ${ticketTypes} t
    where t.id = r.ticket_type_id and r.event_id = ${breakfast.id} and t.name = 'Early bird'
  `);
  // Each published event went live the day before its first sign-up (not "just now", when the seed ran).
  await db.execute(sql`
    update ${events} e
    set published_at = (select min(r.created_at) from ${registrations} r where r.event_id = e.id) - interval '1 day'
    where e.workspace_id = ${ctx.workspace.id} and e.published_at is not null
      and exists (select 1 from ${registrations} r where r.event_id = e.id)
  `);
  return total;
}

/** Tags from the design's Contacts page, contact dates and a few unsubscribes. */
async function finishDemoContacts(ctx: WorkspaceContext) {
  const idOf = async (email: string) =>
    (await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, email)))[0]!.id;
  const tagged: [string, string[]][] = [
    ["amara.okafor@guests.demo.iventis.test", ["VIP", "fintech"]],
    ["daniel.reyes@guests.demo.iventis.test", ["product"]],
    ["chloe.martin@guests.demo.iventis.test", ["design"]],
    ["marco.bianchi@guests.demo.iventis.test", ["speaker", "VIP"]],
    ["tunde.bakare@guests.demo.iventis.test", ["door staff"]],
  ];
  for (const [email, add] of tagged) await tagContacts(ctx, { ids: [await idOf(email)], add });

  // Everyone holding a speaker ticket is tagged "speaker" (the "Speakers & hosts" segment).
  const speakers = await db
    .select({ id: registrations.contactId })
    .from(registrations)
    .innerJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(eq(ticketTypes.name, "Speakers & guests"));
  if (speakers.length) await tagContacts(ctx, { ids: speakers.map((s) => s.id), add: ["speaker"] });

  // A contact exists since their first registration; about 1.2% have unsubscribed (as in the design).
  await db.execute(sql`
    update ${contacts} c
    set created_at = coalesce((select min(r.created_at) from ${registrations} r where r.contact_id = c.id), c.created_at),
        unsubscribed_at = case when abs(hashtext(c.email)) % 1000 < 12 then now() - interval '3 days' end
    where c.workspace_id = ${ctx.workspace.id}
  `);
}

/**
 * The chance a guest shows up, as real audiences behave: people from the
 * organiser's own page and people added by hand come most, platform sign-ups
 * less (Eventbrite least); paying makes people come; signing up more than a
 * week ahead makes them forget a little. Ivy is never told these numbers: it
 * finds them again from the check-ins (guide 23).
 */
const SHOW_UP = sql`(
  case r.source when 'page' then 0.84 when 'luma' then 0.74 when 'meetup' then 0.62 when 'eventbrite' then 0.55 else 0.80 end
  + case when t.price_minor > 0 then 0.10 else 0 end
  - case when e.starts_at - r.created_at >= interval '7 days' then 0.06 else 0 end
)`;

/**
 * Arrivals for the past events: guests picked by a hash of their id against
 * SHOW_UP (so the same people every run), arriving from 25 minutes before the
 * start to 55 minutes after, most around 15 minutes late (the sum of two
 * random numbers), and one in ten another 45 minutes later. Odd ones at Gate A
 * by Tunde, even ones at Gate B by Chloe; each arrival is also in the scan log.
 */
async function createDemoCheckins(ctx: WorkspaceContext, created: Map<string, Awaited<ReturnType<typeof createEvent>>>) {
  const staff = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(inArray(user.email, [`tunde@${DEMO_DOMAIN}`, `chloe@${DEMO_DOMAIN}`]));
  const tunde = staff.find((u) => u.email.startsWith("tunde"))!.id;
  const chloe = staff.find((u) => u.email.startsWith("chloe"))!.id;
  const past = [...created.values()].filter((e) => e.startsAt && new Date(e.startsAt).getTime() < Date.now()).map((e) => e.id);
  const came = await db.execute(sql`
    update ${registrations} r
    set checked_in_at = e.starts_at - interval '25 minutes'
          + (((abs(hashtext(r.id || 'when')) % 1000) + (abs(hashtext(r.id || 'late')) % 1000)) / 1000.0) * interval '40 minutes'
          + case when abs(hashtext(r.id || 'tail')) % 10 = 0 then interval '45 minutes' else interval '0 minutes' end,
        checkin_gate = case when abs(hashtext(r.id)) % 2 = 1 then 'Gate A' else 'Gate B' end,
        checked_in_by = case when abs(hashtext(r.id)) % 2 = 1 then ${tunde} else ${chloe} end
    from ${events} e, ${ticketTypes} t
    where e.id = r.event_id and t.id = r.ticket_type_id and r.status = 'registered'
      and r.event_id in (${sql.join(past.map((id) => sql`${id}`), sql`, `)})
      and (abs(hashtext(r.id || 'came')) % 1000) < 1000 * ${SHOW_UP}
  `);
  const total = came.rowCount ?? 0;
  await db.execute(sql`
    insert into ${checkinScans} (id, workspace_id, event_id, scan_key, registration_id, user_id, gate, method, result, scanned_at)
    select 'scn_' || substr(md5(r.id || 'scan'), 1, 20), r.workspace_id, r.event_id, 'seed-' || r.id, r.id,
           r.checked_in_by, r.checkin_gate, 'qr', 'checked_in', r.checked_in_at
    from ${registrations} r
    where r.workspace_id = ${ctx.workspace.id} and r.checked_in_at is not null
  `);
  return total;
}

/**
 * Visits to each published event's page over the last weeks, so the Pages
 * screen shows "visits" and "signed up" (sign-ups ÷ visits) like the design:
 * the summit converts about 7.1%, the others 5–8%.
 */
async function createDemoPageViews(ctx: WorkspaceContext) {
  const rows = await db
    .select({ id: events.id, title: events.title, publishedAt: events.publishedAt, startsAt: events.startsAt, endsAt: events.endsAt })
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), eq(events.status, "published")));
  const rand = random(2026);
  const dayMs = 86_400_000;
  for (const e of rows) {
    const [{ n } = { n: 0 }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(registrations)
      .where(and(eq(registrations.eventId, e.id), eq(registrations.source, "page"), eq(registrations.status, "registered")));
    const rate = e.title === "Lagos Product Summit 2026" ? 0.071 : 0.05 + rand() * 0.03;
    const total = n > 0 ? Math.round(n / rate) : 40 + Math.floor(rand() * 160);
    // Spread over up to 30 days before the event (or before today), more visits close to the date.
    const last = Math.min(Date.now(), (e.endsAt ?? e.startsAt ?? new Date()).getTime());
    const days = 30;
    const weights = Array.from({ length: days }, (_, i) => 1 + i / 6 + rand());
    const sum = weights.reduce((a, b) => a + b, 0);
    let left = total;
    const values = weights.map((w, i) => {
      const views = i === days - 1 ? left : Math.min(left, Math.round((total * w) / sum));
      left -= views;
      const day = new Date(last - (days - 1 - i) * dayMs).toISOString().slice(0, 10);
      return { workspaceId: ctx.workspace.id, eventId: e.id, day, views };
    });
    await db.insert(pageViews).values(values.filter((v) => v.views > 0));
  }
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const seed = await createDemoData();
  const { ctx, created } = await createDemoEvents(seed);
  const guestCount = await createDemoGuests(ctx, created);
  await finishDemoContacts(ctx);
  const arrived = await createDemoCheckins(ctx, created);
  await createDemoPageViews(ctx);
  const packs = await syncPacks();
  const bad = packs.filter((p) => p.outcome === "invalid");
  if (bad.length) throw new Error(`Invalid site packs: ${bad.map((p) => p.file).join(", ")} (run npm run packs:sync for details)`);

  console.log(
    `\nDemo workspace "${DEMO_WORKSPACE.name}" (${seed.workspaceId}) with ${created.size} events, ${guestCount} guests, ${arrived} checked in`,
  );
  console.table(DEMO_PEOPLE.map((p) => ({ name: p.name, email: p.email, role: p.role })));
  console.log(`Site packs: ${packs.filter((p) => p.outcome === "synced").map((p) => ("id" in p ? p.id : p.file)).join(", ")}`);
  console.log(`Password for every demo account: ${DEMO_PASSWORD}`);
  console.log(`Log in at ${env.APP_URL}/login`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
