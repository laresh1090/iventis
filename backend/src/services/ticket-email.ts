/**
 * The email that carries a guest's ticket: sent when someone registers on the
 * event page, pays for a ticket, or asks for their ticket again.
 * It comes from the organiser's own Brevo sender when linked, else from
 * "<Workspace> via Iventis" (email/index.ts). Designed templates: slice 22.
 */
import type { events } from "../db/schema/index.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { CURRENCIES } from "../schemas/event.ts";

type EventRow = typeof events.$inferSelect;

export const dateFmt = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(at);

export const appUrl = (path: string) => `${env.APP_URL.replace(/\/$/, "")}${path}`;

export function moneyText(minor: number, currency: string) {
  const symbol = CURRENCIES[currency as keyof typeof CURRENCIES] ?? `${currency} `;
  return symbol + (minor / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

export async function emailTicket(
  to: string,
  name: string,
  event: EventRow,
  code: string,
  options: { again?: boolean; paid?: { amountMinor: number; currency: string; reference: string } } = {},
) {
  const when = event.startsAt ? dateFmt(event.startsAt, event.timezone) : null;
  const where = event.format === "online" ? "Online" : [event.venueName, event.city].filter(Boolean).join(", ") || null;
  const first = name.split(/\s+/)[0] || name;
  await sendEmail({
    kind: "ticket",
    workspaceId: event.workspaceId,
    eventId: event.id,
    to,
    subject: `Your ticket: ${event.title}`,
    text: [
      options.again
        ? `Hi ${first}, you asked for your ticket to ${event.title} again. Here it is.`
        : `Hi ${first}, you're registered for ${event.title}.`,
      [when, where].filter(Boolean).join("\n"),
      options.paid
        ? `Paid: ${moneyText(options.paid.amountMinor, options.paid.currency)} (reference ${options.paid.reference}).`
        : "",
      event.onlineUrl && event.format !== "in_person" ? `Join online: ${event.onlineUrl}` : "",
      event.format === "online"
        ? "Keep this email: the link above is only for registered guests."
        : "Show the QR code on your ticket at the door. Keep the link private: anyone with it can use the ticket.",
      options.again ? "If this wasn't you, you can ignore this email." : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    action: { label: "View your ticket", url: appUrl(`/t/${code}`) },
  });
}
