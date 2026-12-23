/**
 * Ticket coach (research/02 §3.7): what the organiser's own ticket sales say
 * about prices and tiers, plus what Paystack takes and when salaries land.
 *
 * Findings (D-75), from past events (not drafts, over) and this event:
 *
 *   sold_fast  a tier with a capacity sold out within 48 hours of going on
 *              sale (sales start, else when the event was published):
 *              demand was there for a higher price or more places
 *   slow       a past tier sold under a quarter of its places: too dear, or
 *              one tier too many
 *
 * Fees (NGN only, Paystack's local pricing in shared/paystack-fee.ts): for
 * each paid tier of this event, the fee and who pays it, and the guest's total.
 *
 * Payday: the share of the organiser's paid sign-ups that came between the
 * 25th and the 3rd, against the share of days that window covers (9 of ~30).
 * Shown only with 100 or more paid sign-ups behind it.
 */
import { feeForGuest, paystackFee } from "../shared/paystack-fee.ts";
import { utcToLocal } from "../shared/time.ts";
import { DAY, hasEnded, holdsPlace, pct, type HistoryEvent, type HistoryTicket } from "./history.ts";

const FAST_HOURS = 48;
const SLOW_SHARE = 0.25;
const PAYDAY_MIN = 100;
/** Days 25..31 and 1..3: 9 days in a 30-day month. */
const PAYDAY_DAYS_SHARE = 9 / 30.44;

export type TierFinding = {
  kind: "sold_fast" | "slow";
  eventId: string;
  eventTitle: string;
  thisEvent: boolean;
  tier: string;
  priceMinor: number;
  currency: string;
  capacity: number;
  sold: number;
  /** sold_fast: hours from going on sale to the last place */
  hours: number | null;
};

export type TierFee = { tier: string; priceMinor: number; feeMinor: number; whoPays: "guest" | "organiser"; guestPaysMinor: number; organiserGetsMinor: number };

export type TicketCoach = {
  status: "ready";
  findings: TierFinding[];
  fees: TierFee[];
  currency: string;
  /** Share of paid sign-ups between the 25th and the 3rd, and how many times what an even spread would give. */
  payday: { share: number; lift: number; paidSignups: number } | null;
  /** The next 25th (local date) before the event, when it has paid tickets: a good day to push sales. */
  nextPayday: string | null;
  pastEvents: number;
};

function onSale(t: HistoryTicket, e: HistoryEvent): Date | null {
  return t.salesStart ?? e.publishedAt;
}

/** When the last place of a tier went: the capacity-th sign-up that still holds its place. */
function soldOutAt(t: HistoryTicket, e: HistoryEvent): Date | null {
  if (t.capacity === null || t.capacity <= 0) return null;
  const sales = e.guests
    .filter((g) => holdsPlace(g) && g.ticketTypeId === t.id)
    .map((g) => g.registeredAt.getTime())
    .sort((a, b) => a - b);
  return sales.length >= t.capacity ? new Date(sales[t.capacity - 1]!) : null;
}

export function ticketCoach(event: HistoryEvent, all: HistoryEvent[], now: Date): TicketCoach {
  const past = all.filter((e) => e.id !== event.id && e.status !== "draft" && hasEnded(e, now));
  const findings: TierFinding[] = [];

  for (const e of [event, ...past]) {
    const thisEvent = e.id === event.id;
    for (const t of e.tickets) {
      if (t.hidden || t.capacity === null) continue;
      const sold = e.guests.filter((g) => holdsPlace(g) && g.ticketTypeId === t.id).length;
      const base = { eventId: e.id, eventTitle: e.title, thisEvent, tier: t.name, priceMinor: t.priceMinor, currency: e.currency, capacity: t.capacity, sold };
      const start = onSale(t, e);
      const out = soldOutAt(t, e);
      if (start && out) {
        const hours = Math.max(0, (out.getTime() - start.getTime()) / 3_600_000);
        if (hours <= FAST_HOURS) findings.push({ ...base, kind: "sold_fast", hours: Math.round(hours) });
      } else if (!thisEvent && sold < t.capacity * SLOW_SHARE) {
        findings.push({ ...base, kind: "slow", hours: null });
      }
    }
  }

  const fees: TierFee[] =
    event.currency === "NGN"
      ? event.tickets
          .filter((t) => t.priceMinor > 0)
          .map((t) => {
            const guestFee = feeForGuest(t.priceMinor, event.currency, event.absorbFees);
            const whoPays = event.absorbFees ? "organiser" : "guest";
            const feeMinor = whoPays === "guest" ? guestFee : paystackFee(t.priceMinor);
            return {
              tier: t.name,
              priceMinor: t.priceMinor,
              feeMinor,
              whoPays,
              guestPaysMinor: t.priceMinor + guestFee,
              organiserGetsMinor: whoPays === "guest" ? t.priceMinor : t.priceMinor - feeMinor,
            } satisfies TierFee;
          })
      : [];

  // Payday, over every paid sign-up the organiser has had (past events and this one so far).
  const paid = [event, ...past].flatMap((e) =>
    e.guests.filter((g) => holdsPlace(g) && g.priceMinor > 0 && g.registeredAt.getTime() <= now.getTime()).map((g) => ({ g, tz: e.timezone })),
  );
  let payday: TicketCoach["payday"] = null;
  if (paid.length >= PAYDAY_MIN) {
    const inWindow = paid.filter(({ g, tz }) => {
      const dom = Number(utcToLocal(g.registeredAt, tz).slice(8, 10));
      return dom >= 25 || dom <= 3;
    }).length;
    const share = inWindow / paid.length;
    payday = { share: pct(inWindow, paid.length), lift: Math.round((share / PAYDAY_DAYS_SHARE) * 10) / 10, paidSignups: paid.length };
  }

  findings.sort((a, b) => Number(b.thisEvent) - Number(a.thisEvent) || (a.kind === b.kind ? 0 : a.kind === "sold_fast" ? -1 : 1));
  const sells = event.tickets.some((t) => t.priceMinor > 0 && !t.hidden) && !hasEnded(event, now);
  return {
    status: "ready",
    findings: findings.slice(0, 8),
    fees,
    currency: event.currency,
    payday,
    nextPayday: sells ? nextPayday(event, now) : null,
    pastEvents: past.length,
  };
}

/** The next payday window (the 25th, local) after `now` and before the event, for "open sales on the 25th". */
export function nextPayday(event: HistoryEvent, now: Date): string | null {
  if (!event.startsAt) return null;
  for (let t = now.getTime(); t < event.startsAt.getTime(); t += DAY) {
    const local = utcToLocal(new Date(t), event.timezone).slice(0, 10);
    if (local.endsWith("-25")) return local;
  }
  return null;
}
