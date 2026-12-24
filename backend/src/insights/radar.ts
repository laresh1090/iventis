/**
 * Guest radar (research/02 §3.5): who to invite to this event from the
 * organiser's own contacts, and who on the list may not come.
 *
 * The groups (D-75), from past events with a door record (history.ts):
 *
 *   regulars  came to 2 or more past events, not signed up for this one yet
 *   quiet     regulars who missed the last 3 events (needs 4 past events)
 *   similar   came once, to a past event of the same kind (category) as this one
 *   doubtful  signed up for this event, signed up for 2+ past events and never came:
 *             send them a "still coming?" note, not a second ticket
 *
 * Contacts who unsubscribed are never suggested for an invite (they stay in
 * "doubtful", which is about a place already taken).
 */
import { came, doorHistory, hasEnded, holdsPlace, type HistoryEvent, type NotApplicable, type NotEnough } from "./history.ts";

export const RADAR_MIN_EVENTS = 2;
const QUIET_AFTER = 3;
const LIST = 25;

export type RadarPerson = { contactId: string; name: string; email: string; came: number; signedUp: number; lastCameAt: string | null };
export type RadarGroup = { count: number; people: RadarPerson[] };

export type GuestRadar =
  | { status: "ready"; regulars: RadarGroup; quiet: RadarGroup | null; similar: RadarGroup | null; doubtful: RadarGroup; events: number }
  | NotEnough
  | NotApplicable;

export type Contact = { name: string; email: string; unsubscribed: boolean };

/** `limit`: how many people each group lists (the count is always complete). Ask Ivy's tag action asks for everyone. */
export function guestRadar(event: HistoryEvent, all: HistoryEvent[], contacts: Map<string, Contact>, now: Date, limit = LIST): GuestRadar {
  if (hasEnded(event, now)) return { status: "not_applicable", reason: "This event is over." };
  const past = doorHistory(all, now, event.id);
  if (past.length < RADAR_MIN_EVENTS) {
    return { status: "not_enough", have: past.length, need: RADAR_MIN_EVENTS, reason: "Ivy finds regulars from past events where guests were checked in." };
  }

  type Record = { came: number; signedUp: number; lastCame: Date | null; kinds: Set<string> };
  const record = new Map<string, Record>();
  for (const e of past) {
    for (const g of e.guests.filter(holdsPlace)) {
      const r = record.get(g.contactId) ?? { came: 0, signedUp: 0, lastCame: null, kinds: new Set<string>() };
      r.signedUp++;
      if (came(g)) {
        r.came++;
        if (!r.lastCame || e.startsAt! > r.lastCame) r.lastCame = e.startsAt!;
        if (e.category) r.kinds.add(e.category);
      }
      record.set(g.contactId, r);
    }
  }

  const coming = new Set(event.guests.filter(holdsPlace).map((g) => g.contactId));
  const person = (id: string, r: Record): RadarPerson | null => {
    const c = contacts.get(id);
    return c ? { contactId: id, name: c.name, email: c.email, came: r.came, signedUp: r.signedUp, lastCameAt: r.lastCame?.toISOString() ?? null } : null;
  };
  const group = (ids: [string, Record][]): RadarGroup => {
    const people = ids
      .sort(([, a], [, b]) => b.came - a.came || (b.lastCame?.getTime() ?? 0) - (a.lastCame?.getTime() ?? 0))
      .map(([id, r]) => person(id, r))
      .filter((p): p is RadarPerson => p !== null);
    return { count: people.length, people: people.slice(0, limit) };
  };
  const invitable = ([id]: [string, Record]) => !coming.has(id) && contacts.get(id)?.unsubscribed === false;

  const entries = [...record.entries()];
  const regulars = entries.filter(([, r]) => r.came >= 2).filter(invitable);
  // "Missed the last 3": their last arrival is before the 3rd most recent past event.
  const cutoff = past.length > QUIET_AFTER ? past[QUIET_AFTER - 1]!.startsAt! : null;
  const quiet = cutoff ? regulars.filter(([, r]) => r.lastCame !== null && r.lastCame < cutoff) : null;
  const similar = event.category
    ? entries.filter(([, r]) => r.came === 1 && r.kinds.has(event.category!)).filter(invitable)
    : null;
  const doubtful = entries.filter(([id, r]) => coming.has(id) && r.signedUp >= 2 && r.came === 0);

  return {
    status: "ready",
    regulars: group(regulars),
    quiet: quiet ? group(quiet) : null,
    similar: similar ? group(similar) : null,
    doubtful: group(doubtful),
    events: past.length,
  };
}
