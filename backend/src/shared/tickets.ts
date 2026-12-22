/**
 * Is a ticket type on sale right now? Used by the API (each ticket's
 * `saleState`) and, later, by event pages to decide what guests can pick.
 *
 * Pure code (no database, no Node APIs), so the browser can import it too.
 *
 *   ended      after its sales end; with no end set, once the event is over
 *   scheduled  before its sales start
 *   sold_out   every place is taken
 *   on_sale    otherwise
 *
 * Organisers adding guests by hand, importing them or registering walk-ins
 * are not held to these windows (D-47): only guests registering themselves are.
 */
export type SaleState = "scheduled" | "on_sale" | "sold_out" | "ended";

type When = Date | string | null | undefined;
const ms = (v: When) => (v ? new Date(v).getTime() : null);

export function saleState(
  ticket: { salesStart: When; salesEnd: When; capacity: number | null; sold: number },
  eventEnd: When,
  now: Date = new Date(),
): SaleState {
  const t = now.getTime();
  const end = ms(ticket.salesEnd) ?? ms(eventEnd);
  if (end !== null && t >= end) return "ended";
  const start = ms(ticket.salesStart);
  if (start !== null && t < start) return "scheduled";
  if (ticket.capacity !== null && ticket.sold >= ticket.capacity) return "sold_out";
  return "on_sale";
}
