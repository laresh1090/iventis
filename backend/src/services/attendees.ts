/**
 * Reading guests back from the platforms (two-way listing, D-72).
 *
 * The extension reads an event's attendee list on a platform (Eventbrite,
 * the practice platform...) while the organiser is signed in there, and
 * sends the people here in parts of up to 500. For each person:
 *
 *   1. they become a contact (found by email; known contacts keep their
 *      details, empty ones are filled in: upsertContacts, D-30)
 *   2. while the platform says "attending", they are a guest of the event,
 *      with the platform as the source, so the door scanner and the guest
 *      list include them. Someone already on the list (registered on the
 *      event page too, say) is not added twice.
 *   3. the platform's own record is kept in platform_attendees: ticket,
 *      answers to the organiser's questions, order date, amount paid, status.
 *
 * Changes on the platform follow, but only when the platform's status
 * CHANGES (so an organiser's own decision in Iventis isn't undone by the
 * next read):
 *   attending -> cancelled/refunded  the guest is taken off the list, unless
 *                                    they were checked in already, came from
 *                                    another source, or hold another booking
 *   cancelled -> attending           they are put back on the list
 *
 * Iventis sends no ticket email to these guests: the platform already gave
 * them their ticket. Capacity isn't enforced either: the platform sold the
 * place, so refusing it here would only make the guest list wrong.
 */
import { and, asc, count, desc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { db } from "../db/client.ts";
import { events, listingActivity, listings, platformAttendees, registrations, ticketTypes } from "../db/schema/index.ts";
import { newId } from "../lib/id.ts";
import type { AttendeeRecord } from "@iventis/site-pack";
import type {
  ListingGuestsDto,
  LiveListingDto,
  PlatformAttendeeDto,
  SaveAttendeesInput,
  SaveAttendeesResult,
} from "../schemas/extension.ts";
import { platformSource, type GuestSource } from "../schemas/guest.ts";
import { findEventRow } from "./events.ts";
import { register, type AddedBy } from "./guests.ts";
import type { EventRow, Tx } from "./events.ts";
import { upsertContacts } from "./people.ts";
import { findPack } from "./packs.ts";

type AttendeeRow = typeof platformAttendees.$inferSelect;

const EMPTY_GUESTS: ListingGuestsDto = { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null };

/** Name of a ticket as people type it: lower-case, single spaces. */
const ticketKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Per listing: how many people the platform shows as attending, cancelled
 * and refunded, and what the attending ones paid. Keyed by listing id.
 */
export async function guestsByListing(listingRows: Array<{ id: string; attendeesReadAt: Date | null }>): Promise<Map<string, ListingGuestsDto>> {
  const out = new Map<string, ListingGuestsDto>();
  for (const l of listingRows) out.set(l.id, { ...EMPTY_GUESTS, readAt: l.attendeesReadAt?.toISOString() ?? null });
  if (!listingRows.length) return out;
  const rows = await db
    .select({
      listingId: platformAttendees.listingId,
      status: platformAttendees.status,
      n: count(),
      paid: sql<number>`coalesce(sum(${platformAttendees.amountPaidMinor}), 0)::int`,
      currency: sql<string | null>`max(${platformAttendees.currency})`,
    })
    .from(platformAttendees)
    .where(inArray(platformAttendees.listingId, listingRows.map((l) => l.id)))
    .groupBy(platformAttendees.listingId, platformAttendees.status);
  for (const r of rows) {
    const g = out.get(r.listingId!)!;
    if (r.status === "attending") Object.assign(g, { attending: r.n, paidMinor: r.paid, currency: r.currency });
    if (r.status === "cancelled") g.cancelled = r.n;
    if (r.status === "refunded") g.refunded = r.n;
  }
  return out;
}

/** GET /extension/listings?platform=: this workspace's live listings on a platform with the platform's id for each (newest first, at most 200). */
export async function liveListings(ctx: WorkspaceContext, platform: string): Promise<LiveListingDto[]> {
  const rows = await db
    .select({
      id: listings.id,
      eventId: listings.eventId,
      eventTitle: events.title,
      platform: listings.platform,
      externalId: listings.externalId,
      url: listings.url,
      attendeesReadAt: listings.attendeesReadAt,
    })
    .from(listings)
    .innerJoin(events, eq(events.id, listings.eventId))
    .where(
      and(
        eq(listings.workspaceId, ctx.workspace.id),
        eq(listings.platform, platform),
        eq(listings.status, "live"),
        isNotNull(listings.externalId),
        ne(events.status, "archived"),
      ),
    )
    .orderBy(desc(listings.publishedAt))
    .limit(200);
  return rows.map((r) => ({ ...r, externalId: r.externalId!, attendeesReadAt: r.attendeesReadAt?.toISOString() ?? null }));
}

/** One line for the activity log, or null when nothing changed (quiet automatic reads leave no trace). */
function activityLine(r: SaveAttendeesResult, platformName: string, skipped: number): string | null {
  const parts: string[] = [];
  if (r.newGuests) parts.push(`${r.newGuests} new guest${r.newGuests === 1 ? "" : "s"}`);
  if (r.cancelled) parts.push(`${r.cancelled} cancelled`);
  if (r.keptOnList) parts.push(`${r.keptOnList} cancelled there but kept (checked in or registered another way)`);
  if (!parts.length) return null;
  const skip = skipped ? `; ${skipped} row${skipped === 1 ? "" : "s"} without a usable email skipped` : "";
  return `Brought in from ${platformName}: ${parts.join(", ")}${skip}`;
}

/** Where bookings are kept: one platform listing, or one of the organiser's own websites or forms (D-73). */
export type BookingOwner =
  | { listingId: string; ownSourceId?: undefined; platform: string; source: GuestSource }
  | { ownSourceId: string; listingId?: undefined; platform: "own_form"; source: "own_form" };

const ownedBy = (owner: BookingOwner) =>
  owner.listingId !== undefined ? eq(platformAttendees.listingId, owner.listingId) : eq(platformAttendees.ownSourceId, owner.ownSourceId);

export type BookingCounts = Omit<SaveAttendeesResult, "guests">;

/**
 * Steps 1 to 4 at the top of this file, for people read from one place (a
 * platform listing, or an organiser's own website or form). `people` must
 * have one entry per ref. Returns what changed.
 */
export async function applyBookings(tx: Tx, by: AddedBy, event: EventRow, owner: BookingOwner, people: AttendeeRecord[], now: Date): Promise<BookingCounts> {
  const result: BookingCounts = { received: people.length, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0 };
  if (!people.length) return result;
  const { source } = owner;
  const before = new Map(
    (
      await tx
        .select()
        .from(platformAttendees)
        .where(and(ownedBy(owner), inArray(platformAttendees.ref, people.map((p) => p.ref))))
    ).map((r) => [r.ref, r]),
  );

  // 1. Everyone becomes a contact (cancelled bookings too: they are still people who wanted to come).
  //    One entry per email: a person with two bookings is one contact (the first phone number seen is kept).
  const byEmail = new Map<string, { email: string; name: string; phone: string | null }>();
  for (const p of people) {
    const seen = byEmail.get(p.email);
    if (!seen) byEmail.set(p.email, { email: p.email, name: p.name, phone: p.phone });
    else if (!seen.phone && p.phone) seen.phone = p.phone;
  }
  const contacts = await upsertContacts(tx, by.workspaceId, [...byEmail.values()], source);
  result.newContacts = [...byEmail.keys()].filter((e) => contacts.get(e)?.created).length;
  const contactOf = (email: string) => contacts.get(email)!.id;

  // 2. Attending people who are new, or were cancelled before, go on the guest list.
  const tickets = await tx.select().from(ticketTypes).where(eq(ticketTypes.eventId, event.id)).orderBy(asc(ticketTypes.position));
  const byName = new Map(tickets.map((t) => [ticketKey(t.name), t.id]));
  const ticketFor = (name: string | null) => (name ? byName.get(ticketKey(name)) : undefined) ?? (tickets.length === 1 ? tickets[0]!.id : null);
  const joining = people.filter((p) => {
    const was = before.get(p.ref);
    return p.status === "attending" && (!was || was.status !== "attending" || !was.registrationId);
  });
  const added = await register(
    tx,
    by,
    event,
    [...new Map(joining.map((p) => [contactOf(p.email), { contactId: contactOf(p.email), ticketTypeId: ticketFor(p.ticket) }])).values()],
    source,
  );
  result.newGuests = added.size;
  result.alreadyGuests = new Set(joining.map((p) => contactOf(p.email)).filter((id) => !added.has(id))).size;

  // The guest (registration) of each person, whoever added them.
  const contactIds = [...new Set(people.map((p) => contactOf(p.email)))];
  const regs = new Map(
    (
      await tx
        .select({ id: registrations.id, contactId: registrations.contactId, source: registrations.source, status: registrations.status, checkedInAt: registrations.checkedInAt })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), inArray(registrations.contactId, contactIds)))
    ).map((r) => [r.contactId, r]),
  );

  // 3. Bookings that became cancelled or refunded take the guest off the list,
  //    unless they still hold another booking here, came another way, or were checked in already.
  const stillBooked = new Set(people.filter((p) => p.status === "attending").map((p) => contactOf(p.email)));
  const leaving = people.filter((p) => p.status !== "attending" && (!before.has(p.ref) || before.get(p.ref)!.status === "attending"));
  if (leaving.length) {
    const otherBookings = await tx
      .select({ contactId: platformAttendees.contactId })
      .from(platformAttendees)
      .where(
        and(
          ownedBy(owner),
          eq(platformAttendees.status, "attending"),
          inArray(platformAttendees.contactId, leaving.map((p) => contactOf(p.email))),
          notInArray(platformAttendees.ref, people.map((p) => p.ref)),
        ),
      );
    for (const r of otherBookings) stillBooked.add(r.contactId);
  }
  const cancelIds = new Set<string>();
  for (const p of leaving) {
    const reg = regs.get(contactOf(p.email));
    if (!reg || reg.status !== "registered" || stillBooked.has(reg.contactId)) continue;
    if (reg.source === source && !reg.checkedInAt) cancelIds.add(reg.id);
    else if (before.get(p.ref)?.status === "attending") result.keptOnList++;
  }
  if (cancelIds.size) {
    await tx.update(registrations).set({ status: "cancelled", cancelledAt: now }).where(inArray(registrations.id, [...cancelIds]));
  }
  result.cancelled = cancelIds.size;

  // 4. The record of each booking, as the platform (or the organiser's form) last showed it.
  const values = people.map((p) => {
    const contactId = contactOf(p.email);
    const reg = regs.get(contactId);
    const linked = p.status === "attending" || (reg && cancelIds.has(reg.id)) ? (reg?.id ?? null) : (before.get(p.ref)?.registrationId ?? null);
    return {
      id: newId("pat"),
      workspaceId: by.workspaceId,
      listingId: owner.listingId ?? null,
      ownSourceId: owner.ownSourceId ?? null,
      eventId: event.id,
      platform: owner.platform,
      ref: p.ref,
      contactId,
      registrationId: linked,
      email: p.email,
      name: p.name,
      phone: p.phone,
      ticketName: p.ticket,
      status: p.status,
      amountPaidMinor: p.amountPaid,
      currency: p.currency ?? (p.amountPaid !== null ? event.currency : null),
      orderedAt: p.orderedAt ? new Date(p.orderedAt) : null,
      answers: p.answers,
      lastSeenAt: now,
    };
  });
  const target = owner.listingId !== undefined ? [platformAttendees.listingId, platformAttendees.ref] : [platformAttendees.ownSourceId, platformAttendees.ref];
  for (let i = 0; i < values.length; i += 250) {
    await tx
      .insert(platformAttendees)
      .values(values.slice(i, i + 250))
      .onConflictDoUpdate({
        target,
        set: {
          contactId: sql`excluded.contact_id`,
          registrationId: sql`excluded.registration_id`,
          email: sql`excluded.email`,
          name: sql`excluded.name`,
          phone: sql`excluded.phone`,
          ticketName: sql`excluded.ticket_name`,
          status: sql`excluded.status`,
          amountPaidMinor: sql`excluded.amount_paid_minor`,
          currency: sql`excluded.currency`,
          orderedAt: sql`excluded.ordered_at`,
          answers: sql`excluded.answers`,
          lastSeenAt: sql`excluded.last_seen_at`,
          updatedAt: now,
        },
      });
  }
  return result;
}

/** The people kept for one listing or own source, as they stand now (inside the transaction, so they include its changes). */
export async function bookingTotals(tx: Tx, owner: BookingOwner, readAt: Date | null): Promise<ListingGuestsDto> {
  const [totals] = await tx
    .select({
      attending: sql<number>`count(*) filter (where ${platformAttendees.status} = 'attending')::int`,
      cancelled: sql<number>`count(*) filter (where ${platformAttendees.status} = 'cancelled')::int`,
      refunded: sql<number>`count(*) filter (where ${platformAttendees.status} = 'refunded')::int`,
      paid: sql<number>`coalesce(sum(${platformAttendees.amountPaidMinor}) filter (where ${platformAttendees.status} = 'attending'), 0)::int`,
      currency: sql<string | null>`max(${platformAttendees.currency})`,
    })
    .from(platformAttendees)
    .where(ownedBy(owner));
  return {
    attending: totals!.attending,
    cancelled: totals!.cancelled,
    refunded: totals!.refunded,
    paidMinor: totals!.paid,
    currency: totals!.currency,
    readAt: readAt?.toISOString() ?? null,
  };
}

/**
 * POST /extension/events/{id}/listings/{platform}/attendees: saves the
 * people the extension read from the platform (see the top of this file).
 */
export async function saveAttendees(ctx: WorkspaceContext, eventRef: string, platform: string, input: SaveAttendeesInput): Promise<SaveAttendeesResult> {
  const pack = await findPack(platform);
  const source = platformSource(pack.id);
  if (!pack.attendees || !source) throw errors.businessRule("cant_read_guests", `Iventis can't read guests from ${pack.name} yet.`);
  const event = await findEventRow(ctx, eventRef);
  const now = new Date();

  return db.transaction(async (tx) => {
    const [listing] = await tx
      .select()
      .from(listings)
      .where(and(eq(listings.eventId, event.id), eq(listings.platform, pack.id)))
      .for("update");
    if (!listing || listing.status !== "live") {
      throw errors.businessRule("listing_not_live", `Publish the event on ${pack.name} with the extension first, then bring its guests in.`);
    }
    const owner: BookingOwner = { listingId: listing.id, platform: pack.id, source };

    // The same booking twice in one request: the last one wins (a later page of the list is newer).
    const people = [...new Map(input.attendees.map((a) => [a.ref, a])).values()];

    // A complete export of attending people (Eventbrite leaves cancelled bookings out): whoever was
    // attending here before and is missing from it has cancelled, and goes through step 3 like any
    // cancellation (kept on the list when checked in or registered another way).
    if (input.attendingRefs) {
      const present = new Set([...input.attendingRefs, ...people.map((p) => p.ref)]);
      const gone = (
        await tx
          .select()
          .from(platformAttendees)
          .where(and(ownedBy(owner), eq(platformAttendees.status, "attending")))
      ).filter((r) => !present.has(r.ref));
      for (const r of gone) {
        people.push({
          ref: r.ref,
          name: r.name,
          email: r.email,
          phone: r.phone,
          ticket: r.ticketName,
          orderedAt: r.orderedAt?.toISOString() ?? null,
          amountPaid: r.amountPaidMinor,
          currency: r.currency,
          status: "cancelled",
          answers: r.answers,
        });
      }
    }

    const counts = await applyBookings(tx, { workspaceId: ctx.workspace.id, userId: ctx.user.id }, event, owner, people, now);
    const result: SaveAttendeesResult = { ...counts, received: new Set(input.attendees.map((a) => a.ref)).size, guests: EMPTY_GUESTS };

    await tx.update(listings).set({ attendeesReadAt: now }).where(eq(listings.id, listing.id));
    const line = activityLine(result, pack.name, input.skipped ?? 0);
    if (line) {
      await tx.insert(listingActivity).values({
        id: newId("lac"),
        workspaceId: ctx.workspace.id,
        listingId: listing.id,
        eventId: event.id,
        platform: pack.id,
        kind: "guests",
        message: line,
        actorId: ctx.user.id,
      });
    }
    result.guests = await bookingTotals(tx, owner, now);
    return result;
  });
}

const attendeeDto = (r: AttendeeRow): PlatformAttendeeDto => ({
  id: r.id,
  platform: r.platform,
  ownSourceId: r.ownSourceId,
  name: r.name,
  email: r.email,
  phone: r.phone,
  ticket: r.ticketName,
  status: r.status as PlatformAttendeeDto["status"],
  amountPaidMinor: r.amountPaidMinor,
  currency: r.currency,
  orderedAt: r.orderedAt?.toISOString() ?? null,
  answers: r.answers,
  guestId: r.registrationId,
  lastSeenAt: r.lastSeenAt.toISOString(),
});

/** GET /events/{id}/platform-attendees: everyone read back from the platforms for one event, newest booking first. */
export async function eventPlatformAttendees(ctx: WorkspaceContext, eventRef: string, platform?: string): Promise<PlatformAttendeeDto[]> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db
    .select()
    .from(platformAttendees)
    .where(and(eq(platformAttendees.eventId, event.id), platform ? eq(platformAttendees.platform, platform) : undefined))
    .orderBy(sql`${platformAttendees.orderedAt} desc nulls last`, desc(platformAttendees.createdAt))
    .limit(2000);
  return rows.map(attendeeDto);
}
