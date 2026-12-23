/**
 * Registrations an organiser already takes on their own website or form,
 * brought into Iventis without code (D-73). See schemas/own-source.ts for
 * the two kinds (a list on a page the extension reads; a form link).
 *
 * People from either go through exactly the same steps as people read back
 * from a platform (applyBookings in attendees.ts): they become contacts,
 * attending ones become guests with the source "own_form", nobody is added
 * twice, and their answers are kept with the booking.
 *
 * A form link's secret is 24 random bytes. Iventis looks it up by its
 * SHA-256 hash and keeps the secret itself encrypted (lib/secrets.ts), so
 * the organiser can copy the link again later but a database copy alone
 * can't be used to send people in.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { consume } from "../api/rate-limit.ts";
import { db } from "../db/client.ts";
import { events, ownSources, platformAttendees } from "../db/schema/index.ts";
import { env } from "../env.ts";
import { peopleFromDelivery } from "../lib/form-payload.ts";
import { newId } from "../lib/id.ts";
import { decryptSecret, encryptSecret } from "../lib/secrets.ts";
import type { ListingGuestsDto, SaveAttendeesResult } from "../schemas/extension.ts";
import {
  MAX_OWN_SOURCES,
  type CreateInboxInput,
  type CreateOwnPageInput,
  type InboxResult,
  type OwnPageDto,
  type OwnSourceDto,
  type SaveOwnPeopleInput,
} from "../schemas/own-source.ts";
import { applyBookings, bookingTotals, type BookingOwner } from "./attendees.ts";
import { findEventRow } from "./events.ts";

type SourceRow = typeof ownSources.$inferSelect;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const inboxUrl = (token: string) => `${env.APP_URL.replace(/\/$/, "")}/api/v1/inbox/${token}`;
const ownerOf = (row: Pick<SourceRow, "id">): BookingOwner => ({ ownSourceId: row.id, platform: "own_form", source: "own_form" });
const EMPTY: ListingGuestsDto = { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null };

function toDto(row: SourceRow, guests: ListingGuestsDto): OwnSourceDto {
  let link: string | null = null;
  if (row.kind === "inbox" && row.tokenEnc) {
    try {
      link = inboxUrl(decryptSecret(row.tokenEnc));
    } catch {
      link = null; // the server's encryption key changed: the organiser makes a new link
    }
  }
  return {
    id: row.id,
    eventId: row.eventId,
    kind: row.kind as OwnSourceDto["kind"],
    name: row.name,
    url: row.url,
    inboxUrl: link,
    guests: { ...guests, readAt: row.lastReceivedAt?.toISOString() ?? null },
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Attending / cancelled people per own source. */
async function guestsBySource(ids: string[]): Promise<Map<string, ListingGuestsDto>> {
  const out = new Map<string, ListingGuestsDto>(ids.map((id) => [id, { ...EMPTY }]));
  if (!ids.length) return out;
  const rows = await db
    .select({ id: platformAttendees.ownSourceId, status: platformAttendees.status, n: count() })
    .from(platformAttendees)
    .where(inArray(platformAttendees.ownSourceId, ids))
    .groupBy(platformAttendees.ownSourceId, platformAttendees.status);
  for (const r of rows) {
    const g = out.get(r.id!)!;
    if (r.status === "attending") g.attending = r.n;
    if (r.status === "cancelled") g.cancelled = r.n;
    if (r.status === "refunded") g.refunded = r.n;
  }
  return out;
}

/** GET /events/{id}/own-sources: the event's own websites and forms, oldest first. */
export async function listOwnSources(ctx: WorkspaceContext, eventRef: string): Promise<OwnSourceDto[]> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db.select().from(ownSources).where(eq(ownSources.eventId, event.id)).orderBy(ownSources.createdAt);
  const guests = await guestsBySource(rows.map((r) => r.id));
  return rows.map((r) => toDto(r, guests.get(r.id)!));
}

async function assertRoom(eventId: string) {
  const [{ n }] = (await db.select({ n: count() }).from(ownSources).where(eq(ownSources.eventId, eventId))) as [{ n: number }];
  if (n >= MAX_OWN_SOURCES) {
    throw errors.businessRule("too_many_own_sources", `An event can bring people in from ${MAX_OWN_SOURCES} websites and forms at most. Remove one you no longer use.`);
  }
}

/** POST /events/{id}/own-sources: a new form link. */
export async function createInbox(ctx: WorkspaceContext, eventRef: string, input: CreateInboxInput): Promise<OwnSourceDto> {
  const event = await findEventRow(ctx, eventRef);
  await assertRoom(event.id);
  const token = randomBytes(24).toString("base64url");
  const [row] = await db
    .insert(ownSources)
    .values({
      id: newId("own"),
      workspaceId: ctx.workspace.id,
      eventId: event.id,
      kind: "inbox",
      name: input.name,
      tokenHash: hashToken(token),
      tokenEnc: encryptSecret(token),
      createdBy: ctx.user.id,
    })
    .returning();
  return toDto(row!, EMPTY);
}

/** The same page, whatever its #hash: a list taught again replaces the one taught before. */
const samePage = (a: string, b: string) => {
  const strip = (u: string) => {
    const url = new URL(u);
    url.hash = /^#gid=/.test(url.hash) ? url.hash : "";
    return url.href;
  };
  return strip(a) === strip(b);
};

/** POST /extension/events/{id}/own-sources: a list the organiser confirmed on one of their pages (taught again = replaced). */
export async function createOwnPage(ctx: WorkspaceContext, eventRef: string, input: CreateOwnPageInput): Promise<OwnSourceDto> {
  const event = await findEventRow(ctx, eventRef);
  const pages = await db
    .select()
    .from(ownSources)
    .where(and(eq(ownSources.eventId, event.id), eq(ownSources.kind, "page")));
  const known = pages.find((p) => p.url && samePage(p.url, input.url));
  if (known) {
    const [row] = await db
      .update(ownSources)
      .set({ name: input.name, url: input.url, reader: input.reader, lastError: null })
      .where(eq(ownSources.id, known.id))
      .returning();
    return toDto(row!, (await guestsBySource([known.id])).get(known.id)!);
  }
  await assertRoom(event.id);
  const [row] = await db
    .insert(ownSources)
    .values({
      id: newId("own"),
      workspaceId: ctx.workspace.id,
      eventId: event.id,
      kind: "page",
      name: input.name,
      url: input.url,
      reader: input.reader,
      createdBy: ctx.user.id,
    })
    .returning();
  return toDto(row!, EMPTY);
}

async function findSource(ctx: WorkspaceContext, eventRef: string, sourceId: string): Promise<SourceRow> {
  const event = await findEventRow(ctx, eventRef);
  const [row] = await db
    .select()
    .from(ownSources)
    .where(and(eq(ownSources.id, sourceId), eq(ownSources.eventId, event.id)))
    .limit(1);
  if (!row) throw errors.notFound("own_source_not_found", "That website or form isn't connected to this event.");
  return row;
}

/**
 * DELETE /events/{id}/own-sources/{sourceId}: stop bringing people in from it.
 * The form link stops working at once. Guests it brought in stay on the
 * guest list (they registered); only the record of what the form said goes.
 */
export async function deleteOwnSource(ctx: WorkspaceContext, eventRef: string, sourceId: string): Promise<void> {
  const row = await findSource(ctx, eventRef, sourceId);
  await db.delete(ownSources).where(eq(ownSources.id, row.id));
}

/** POST /extension/events/{id}/own-sources/{sourceId}/people: what the extension read from the organiser's page. */
export async function saveOwnPeople(ctx: WorkspaceContext, eventRef: string, sourceId: string, input: SaveOwnPeopleInput): Promise<SaveAttendeesResult> {
  const source = await findSource(ctx, eventRef, sourceId);
  if (source.kind !== "page") throw errors.businessRule("not_a_page", "People come into a form link by themselves.");
  const event = await findEventRow(ctx, eventRef);
  const now = new Date();
  return db.transaction(async (tx) => {
    await tx.select({ id: ownSources.id }).from(ownSources).where(eq(ownSources.id, source.id)).for("update");
    const people = [...new Map(input.attendees.map((a) => [a.ref, a])).values()];
    const counts = await applyBookings(tx, { workspaceId: ctx.workspace.id, userId: ctx.user.id }, event, ownerOf(source), people, now);
    await tx.update(ownSources).set({ lastReceivedAt: now, lastError: null }).where(eq(ownSources.id, source.id));
    return { ...counts, guests: await bookingTotals(tx, ownerOf(source), now) };
  });
}

/** GET /extension/own-pages: the workspace's pages the extension reads (at most 200, newest first). */
export async function ownPages(ctx: WorkspaceContext): Promise<OwnPageDto[]> {
  const rows = await db
    .select({ source: ownSources, eventTitle: events.title })
    .from(ownSources)
    .innerJoin(events, eq(events.id, ownSources.eventId))
    .where(and(eq(ownSources.workspaceId, ctx.workspace.id), eq(ownSources.kind, "page"), ne(events.status, "archived")))
    .orderBy(desc(ownSources.createdAt))
    .limit(200);
  return rows
    .filter((r) => r.source.url && r.source.reader)
    .map(({ source: s, eventTitle }) => ({
      id: s.id,
      eventId: s.eventId,
      eventTitle,
      name: s.name,
      url: s.url!,
      reader: s.reader!,
      lastReceivedAt: s.lastReceivedAt?.toISOString() ?? null,
    }));
}

// ---------------------------------------------------------------------------
// Form links: what a form tool sends (POST /inbox/{token}, no login)
// ---------------------------------------------------------------------------

/** Largest delivery read (a registration is a few kB; files are sent as links). */
const MAX_DELIVERY_BYTES = 512_000;

/** The delivery's body as an object: JSON, a urlencoded form, or a multipart form (Jotform). */
export async function readDelivery(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_DELIVERY_BYTES) throw errors.businessRule("delivery_too_big", "That's too much for one registration.");
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await request.formData();
    const out: Record<string, string> = {};
    for (const [key, value] of form.entries()) if (typeof value === "string") out[key] = key in out ? `${out[key]}, ${value}` : value;
    return out;
  }
  const raw = await request.text();
  if (raw.length > MAX_DELIVERY_BYTES) throw errors.businessRule("delivery_too_big", "That's too much for one registration.");
  if (/^\s*[[{]/.test(raw)) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw errors.invalidInput("That isn't valid JSON.");
    }
  }
  const out: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(raw)) out[key] = key in out ? `${out[key]}, ${value}` : value;
  return out;
}

/**
 * POST /inbox/{token}: one delivery from the organiser's form tool. The
 * people in it join the event's guest list (same steps as any other list).
 * A delivery with nobody usable in it is refused with a reason the tool
 * shows, and the reason is kept for the event page ("Last delivery: ...").
 */
export async function receiveInbox(token: string, body: unknown, now = new Date()): Promise<InboxResult> {
  const [source] = await db
    .select()
    .from(ownSources)
    .where(and(eq(ownSources.tokenHash, hashToken(token)), eq(ownSources.kind, "inbox")))
    .limit(1);
  if (!source) throw errors.notFound("form_link_not_found", "This Iventis form link isn't in use any more. Copy the current link from the event in Iventis.");
  const limit = await consume(`inbox:${source.id}`, { max: 60, window: 60 });
  if (!limit.allowed) throw errors.rateLimited(limit.resetSeconds);
  const [event] = await db.select().from(events).where(eq(events.id, source.eventId)).limit(1);
  if (!event) throw errors.notFound("form_link_not_found", "This Iventis form link isn't in use any more.");

  const { attendees } = peopleFromDelivery(body);
  if (!attendees.length) {
    const reason = "Nothing in what the form sent is an email address. Add an email question to the form (Iventis finds people by their email).";
    await db.update(ownSources).set({ lastError: reason }).where(eq(ownSources.id, source.id));
    throw errors.businessRule("no_email", reason);
  }
  return db.transaction(async (tx) => {
    await tx.select({ id: ownSources.id }).from(ownSources).where(eq(ownSources.id, source.id)).for("update");
    const counts = await applyBookings(tx, { workspaceId: source.workspaceId, userId: null }, event, ownerOf(source), attendees, now);
    await tx.update(ownSources).set({ lastReceivedAt: now, lastError: null, updatedAt: sql`now()` }).where(eq(ownSources.id, source.id));
    return { ok: true as const, received: counts.received, newGuests: counts.newGuests };
  });
}
