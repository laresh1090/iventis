/**
 * Event pages: the public page of a published event, and registering on it.
 *
 * Address: /e/<workspace slug>/<event slug>. Both slugs are fixed once the
 * event is published (services/events.ts), so shared links keep working.
 *
 * Rules for guests registering themselves (organisers are not held to the
 * sale-date rules, D-47):
 *   - only published events take registrations, and only until the event ends;
 *   - only visible tickets (hidden ones are for the team to give);
 *   - only tickets on sale now: inside their sale dates and not sold out;
 *   - only free tickets until online payments are connected (D-52);
 *   - the questions the organiser turned on (phone, company) must be answered;
 *   - a person already registered gets their ticket by email, never on screen,
 *     so nobody can fetch someone else's ticket by typing their email (D-53).
 *
 * Everything here works without a login. Nothing private leaves the server:
 * no guest names, no online link (that goes to registered guests only), no
 * hidden tickets.
 */
import { and, asc, count, desc, eq, inArray, sql, sum } from "drizzle-orm";
import { db } from "../db/client.ts";
import { events, pageSettings, pageViews, registrations, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { consume } from "../api/rate-limit.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { refToUrl } from "../schemas/file.ts";
import {
  DEFAULT_PAGE_SETTINGS,
  type OrganiserPageDto,
  type PageListItemDto,
  type PageSettingsDto,
  type PublicPageDto,
  type RegisterOnPageInput,
  type RegisterOnPageResult,
  type UpdatePageSettingsInput,
} from "../schemas/page.ts";
import { saleState } from "../shared/tickets.ts";
import { childrenOf, phaseOf } from "./events.ts";
import { assertCapacity, lockTickets, register } from "./guests.ts";
import { upsertContacts } from "./people.ts";

type EventRow = typeof events.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;

/** The page's address on this site. */
export const eventPagePath = (workspaceSlug: string, eventSlug: string) => `/e/${workspaceSlug}/${eventSlug}`;

// ---------------------------------------------------------------- style

function toSettings(row: typeof pageSettings.$inferSelect | undefined): PageSettingsDto {
  if (!row) return { ...DEFAULT_PAGE_SETTINGS };
  return {
    theme: row.theme as PageSettingsDto["theme"],
    accent: row.accent as PageSettingsDto["accent"],
    showCountdown: row.showCountdown,
    showGoing: row.showGoing,
    showTicketsLeft: row.showTicketsLeft,
  };
}

async function settingsOf(workspaceId: string): Promise<PageSettingsDto> {
  const [row] = await db.select().from(pageSettings).where(eq(pageSettings.workspaceId, workspaceId)).limit(1);
  return toSettings(row);
}

/** GET /workspaces/current/page-settings */
export async function getPageSettings(ctx: WorkspaceContext): Promise<PageSettingsDto> {
  return settingsOf(ctx.workspace.id);
}

/** PATCH /workspaces/current/page-settings: changes only the fields sent. */
export async function updatePageSettings(ctx: WorkspaceContext, input: UpdatePageSettingsInput): Promise<PageSettingsDto> {
  const [row] = await db
    .insert(pageSettings)
    .values({ workspaceId: ctx.workspace.id, ...DEFAULT_PAGE_SETTINGS, ...input })
    .onConflictDoUpdate({ target: pageSettings.workspaceId, set: { ...input, updatedAt: sql`now()` } })
    .returning();
  return toSettings(row);
}

/**
 * GET /pages: every event's page with its visits and sign-ups. Live events
 * first (soonest first), then drafts, then past ones; archived events are left out.
 */
export async function listPages(ctx: WorkspaceContext): Promise<PageListItemDto[]> {
  const [ws] = await db.select({ slug: workspace.slug }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), inArray(events.status, ["draft", "published"])));
  const ids = rows.map((r) => r.id);
  const [visits, signups] = ids.length
    ? await Promise.all([
        db
          .select({ eventId: pageViews.eventId, n: sum(pageViews.views).mapWith(Number) })
          .from(pageViews)
          .where(inArray(pageViews.eventId, ids))
          .groupBy(pageViews.eventId),
        db
          .select({ eventId: registrations.eventId, n: count() })
          .from(registrations)
          .where(
            and(
              inArray(registrations.eventId, ids),
              eq(registrations.source, "page"),
              eq(registrations.status, "registered"),
            ),
          )
          .groupBy(registrations.eventId),
      ])
    : [[], []];
  const visitsOf = new Map(visits.map((v) => [v.eventId, v.n]));
  const signupsOf = new Map(signups.map((v) => [v.eventId, v.n]));
  const order = { live: 0, draft: 1, past: 2, archived: 3 } as const;
  const time = (r: EventRow) => r.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return rows
    .map((r) => ({ row: r, phase: phaseOf(r) }))
    .sort((a, b) =>
      order[a.phase] - order[b.phase] ||
      (a.phase === "past" ? time(b.row) - time(a.row) : time(a.row) - time(b.row)),
    )
    .map(({ row, phase }) => ({
      eventId: row.id,
      title: row.title,
      status: row.status as PageListItemDto["status"],
      phase,
      cover: row.cover,
      path: eventPagePath(ws!.slug, row.slug),
      visits: visitsOf.get(row.id) ?? 0,
      pageSignups: signupsOf.get(row.id) ?? 0,
    }));
}

// ---------------------------------------------------------------- the public page

/** A published (or archived) event by its two slugs. Drafts don't exist for the public. */
async function findPageEvent(workspaceSlug: string, eventSlug: string): Promise<{ event: EventRow; ws: WorkspaceRow }> {
  const [row] = await db
    .select({ event: events, ws: workspace })
    .from(events)
    .innerJoin(workspace, eq(workspace.id, events.workspaceId))
    .where(
      and(
        eq(workspace.slug, workspaceSlug),
        eq(events.slug, eventSlug),
        inArray(events.status, ["published", "archived"]),
      ),
    )
    .limit(1);
  if (!row) throw errors.notFound("page_not_found", "This event page doesn't exist, or isn't published yet.");
  return row;
}

/** Why registration is closed, or null while it is open. */
function closedReason(event: EventRow, now: Date): PublicPageDto["registration"]["closedReason"] {
  if (event.status === "archived") return "archived";
  const end = event.endsAt ?? event.startsAt;
  return end && now >= end ? "event_over" : null;
}

/** GET /pages/{workspace}/{event}: everything the public page shows. */
export async function publicPage(workspaceSlug: string, eventSlug: string, now = new Date()): Promise<PublicPageDto> {
  const { event, ws } = await findPageEvent(workspaceSlug, eventSlug);
  const [style, children] = await Promise.all([settingsOf(ws.id), childrenOf([event.id], db, true)]);
  const tickets = children.tickets.get(event.id) ?? [];
  const guests = children.guests.get(event.id);
  const sold = (id: string) => guests?.byTicket.get(id) ?? 0;
  const showLeft = style.showTicketsLeft && event.showTicketsLeft;
  const reason = closedReason(event, now);
  return {
    workspace: { name: ws.name, slug: ws.slug, logoUrl: ws.logo },
    style,
    event: {
      title: event.title,
      slug: event.slug,
      category: event.category,
      format: event.format as PublicPageDto["event"]["format"],
      summary: event.summary,
      description: event.description,
      tags: event.tags,
      startsAt: event.startsAt?.toISOString() ?? null,
      endsAt: event.endsAt?.toISOString() ?? null,
      timezone: event.timezone,
      venueName: event.venueName,
      address: event.address,
      city: event.city,
      cover: event.cover,
      currency: event.currency,
      registrationForm: event.registrationForm,
    },
    going: style.showGoing ? (guests?.total ?? 0) : null,
    tickets: tickets
      .filter((t) => !t.hidden)
      .map((t) => ({
        id: t.id,
        name: t.name,
        priceMinor: t.priceMinor,
        saleState: saleState({ ...t, sold: sold(t.id) }, event.endsAt ?? event.startsAt, now),
        salesStart: t.salesStart?.toISOString() ?? null,
        salesEnd: t.salesEnd?.toISOString() ?? null,
        left: showLeft && t.capacity !== null ? Math.max(0, t.capacity - sold(t.id)) : null,
      })),
    agenda: (children.agenda.get(event.id) ?? []).map((a) => ({ time: a.time, title: a.title })),
    speakers: (children.speakers.get(event.id) ?? []).map((s) => ({
      name: s.name,
      role: s.role,
      bio: s.bio,
      photoUrl: refToUrl(s.photo),
    })),
    registration: { open: reason === null, closedReason: reason },
  };
}

/**
 * POST /pages/{workspace}/{event}/views: counts one visit. The page calls it
 * once per browser tab session, from the browser, so link previews and most
 * bots (which don't run scripts) aren't counted.
 */
export async function recordView(workspaceSlug: string, eventSlug: string): Promise<void> {
  const { event } = await findPageEvent(workspaceSlug, eventSlug);
  await db
    .insert(pageViews)
    .values({ workspaceId: event.workspaceId, eventId: event.id, day: sql`(now() at time zone 'utc')::date`, views: 1 })
    .onConflictDoUpdate({ target: [pageViews.eventId, pageViews.day], set: { views: sql`${pageViews.views} + 1` } });
}

/**
 * GET /pages/{workspace}: the organiser's own page, with their published events.
 * Only their events: Iventis has no browsing across organisers (D-12).
 */
export async function organiserPage(workspaceSlug: string, now = new Date()): Promise<OrganiserPageDto> {
  const [ws] = await db.select().from(workspace).where(eq(workspace.slug, workspaceSlug)).limit(1);
  if (!ws) throw errors.notFound("page_not_found", "This organiser page doesn't exist.");
  const end = sql`coalesce(${events.endsAt}, ${events.startsAt})`;
  const published = and(eq(events.workspaceId, ws.id), eq(events.status, "published"));
  const [style, upcoming, past] = await Promise.all([
    settingsOf(ws.id),
    db.select().from(events).where(and(published, sql`(${end} is null or ${end} > ${now})`)).orderBy(asc(events.startsAt)).limit(50),
    db.select().from(events).where(and(published, sql`${end} <= ${now}`)).orderBy(desc(events.startsAt)).limit(6),
  ]);
  const card = (e: EventRow) => ({
    title: e.title,
    slug: e.slug,
    summary: e.summary,
    format: e.format as OrganiserPageDto["upcoming"][number]["format"],
    startsAt: e.startsAt?.toISOString() ?? null,
    timezone: e.timezone,
    venueName: e.venueName,
    city: e.city,
    cover: e.cover,
  });
  return {
    workspace: { name: ws.name, slug: ws.slug, logoUrl: ws.logo },
    style,
    upcoming: upcoming.map(card),
    past: past.map(card),
  };
}

// ---------------------------------------------------------------- registering

const dateFmt = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(at);

function notOnSale(name: string, state: ReturnType<typeof saleState>, salesStart: Date | null, timeZone: string) {
  if (state === "scheduled" && salesStart) {
    return errors.businessRule("ticket_not_on_sale", `"${name}" goes on sale ${dateFmt(salesStart, timeZone)}.`, { saleState: state });
  }
  if (state === "sold_out") return errors.businessRule("sold_out", `"${name}" is sold out.`, { saleState: state });
  return errors.businessRule("ticket_not_on_sale", `Sales for "${name}" have ended.`, { saleState: state });
}

const ticketUrl = (code: string) => `${env.APP_URL.replace(/\/$/, "")}/t/${code}`;

async function emailTicket(to: string, name: string, event: EventRow, code: string, again: boolean) {
  const when = event.startsAt ? dateFmt(event.startsAt, event.timezone) : null;
  const where = event.format === "online" ? "Online" : [event.venueName, event.city].filter(Boolean).join(", ") || null;
  const first = name.split(/\s+/)[0] || name;
  await sendEmail({
    kind: "ticket",
    to,
    subject: `Your ticket: ${event.title}`,
    text: [
      again
        ? `Hi ${first}, you asked for your ticket to ${event.title} again. Here it is.`
        : `Hi ${first}, you're registered for ${event.title}.`,
      [when, where].filter(Boolean).join("\n"),
      event.onlineUrl && event.format !== "in_person" ? `Join online: ${event.onlineUrl}` : "",
      event.format === "online"
        ? "Keep this email: the link above is only for registered guests."
        : "Show the QR code on your ticket at the door. Keep the link private: anyone with it can use the ticket.",
      again ? "If this wasn't you, you can ignore this email." : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    action: { label: "View your ticket", url: ticketUrl(code) },
  });
}

/** POST /pages/{workspace}/{event}/registrations: a guest registers themselves. */
export async function registerOnPage(
  workspaceSlug: string,
  eventSlug: string,
  input: RegisterOnPageInput,
  now = new Date(),
): Promise<RegisterOnPageResult> {
  const checkEmail: RegisterOnPageResult = {
    status: "already_registered",
    ticketPath: null,
    message: `You're already registered. We've emailed your ticket to ${input.email}.`,
  };
  // Honeypot filled in: a bot. Answer like a normal repeat so it learns nothing.
  if (input.website) return checkEmail;

  const { event } = await findPageEvent(workspaceSlug, eventSlug);
  if (closedReason(event, now)) {
    throw errors.businessRule("registration_closed", "Registration for this event has closed.");
  }
  const missing = [
    event.registrationForm.phone && !input.phone ? { path: "phone", message: "Enter your phone number." } : null,
    event.registrationForm.company && !input.company ? { path: "company", message: "Enter your company." } : null,
  ].filter((m) => m !== null);
  if (missing.length) throw errors.invalidInput("Some fields are not valid.", { in: "body", issues: missing });

  const outcome = await db.transaction(async (tx) => {
    const tickets = await lockTickets(tx, event.id);
    const ticket = tickets.find((t) => t.id === input.ticketTypeId && !t.hidden);
    if (!ticket) throw errors.businessRule("ticket_not_found", "That ticket isn't available. Refresh the page and pick again.");
    if (ticket.priceMinor > 0) {
      throw errors.businessRule(
        "payment_not_available",
        `"${ticket.name}" can't be bought online yet. Contact the organiser to get a place.`,
      );
    }
    const [taken] = await tx
      .select({ n: count() })
      .from(registrations)
      .where(and(eq(registrations.ticketTypeId, ticket.id), eq(registrations.status, "registered")));
    const state = saleState({ ...ticket, sold: taken?.n ?? 0 }, event.endsAt ?? event.startsAt, now);
    if (state !== "on_sale") throw notOnSale(ticket.name, state, ticket.salesStart, event.timezone);

    const people = await upsertContacts(
      tx,
      event.workspaceId,
      [{ email: input.email, name: input.name, phone: input.phone, company: input.company, jobTitle: input.jobTitle }],
      "page",
    );
    const contactId = people.get(input.email)!.id;
    const added = await register(tx, { workspaceId: event.workspaceId, userId: null }, event, [
      { contactId, ticketTypeId: ticket.id },
    ], "page");
    if (added.size) await assertCapacity(tx, event.id, tickets);
    const [reg] = await tx
      .select({ code: registrations.ticketCode, status: registrations.status })
      .from(registrations)
      .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
    return { added: added.size > 0, code: reg!.code };
  });

  if (!outcome.added) {
    // Re-sending is limited per address, so the form can't be used to flood someone's inbox.
    const resend = await consume(`page:resend:${event.id}:${input.email}`, { max: 3, window: 3600 });
    if (resend.allowed) {
      await emailTicket(input.email, input.name, event, outcome.code, true).catch((err) =>
        console.error("[pages] could not email ticket again:", err),
      );
    }
    return checkEmail;
  }
  // The registration is saved; a failed email must not undo it (the ticket is on screen).
  await emailTicket(input.email, input.name, event, outcome.code, false).catch((err) =>
    console.error("[pages] could not email ticket:", err),
  );
  return {
    status: "registered",
    ticketPath: `/t/${outcome.code}`,
    message: `You're in! We've also emailed your ticket to ${input.email}.`,
  };
}
