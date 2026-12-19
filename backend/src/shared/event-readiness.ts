/**
 * Is an event ready to publish? The same rules are used by:
 *   - the event builder (section ticks and the "Listing 72% ready" bar),
 *   - the events list ("Missing: venue, tickets"),
 *   - the server, which refuses to publish an event that is not ready.
 *
 * Pure code (no database, no Node APIs), so the browser can import it too.
 */

export type ReadinessInput = {
  title: string | null;
  category: string | null;
  summary: string | null;
  description: string | null;
  format: "in_person" | "online" | "hybrid";
  startsAt: string | Date | null;
  venueName: string | null;
  cover: string | null;
  platforms: readonly string[];
  tickets: readonly { name: string | null }[];
};

/** The builder's sections, in page order. */
export const SECTIONS = [
  { key: "basics", label: "basics", requiredToPublish: true },
  { key: "when", label: "date", requiredToPublish: true },
  { key: "where", label: "venue", requiredToPublish: true },
  { key: "tickets", label: "tickets", requiredToPublish: true },
  { key: "details", label: "description", requiredToPublish: true },
  { key: "speakers", label: "speakers", requiredToPublish: false },
  { key: "media", label: "cover", requiredToPublish: false },
  { key: "form", label: "registration form", requiredToPublish: false },
  { key: "publish", label: "platforms", requiredToPublish: false },
] as const;

export type SectionKey = (typeof SECTIONS)[number]["key"];

export type Readiness = {
  sections: Record<SectionKey, boolean>;
  /** 0–100, share of sections complete (the builder's progress bar). */
  pct: number;
  /** Labels of incomplete sections, e.g. ["venue", "tickets"]. */
  missing: string[];
  /** True when every section needed to publish is complete. */
  canPublish: boolean;
  /** Labels of incomplete sections that block publishing. */
  blocking: string[];
};

const filled = (v: string | null | undefined) => !!v && v.trim() !== "";

export function readiness(e: ReadinessInput): Readiness {
  const s = {
    basics: filled(e.title) && filled(e.category) && filled(e.summary),
    when: !!e.startsAt,
    // A venue is only needed when people come in person.
    where: e.format === "online" || filled(e.venueName),
    tickets: e.tickets.length > 0 && filled(e.tickets[0]!.name),
    details: filled(e.description),
    speakers: true, // optional
    media: filled(e.cover),
    form: true, // name and email are always asked
    publish: false,
  } as Record<SectionKey, boolean>;
  s.publish = e.platforms.length > 0 && SECTIONS.every((x) => x.key === "publish" || s[x.key]);

  const done = SECTIONS.filter((x) => s[x.key]).length;
  const missing = SECTIONS.filter((x) => !s[x.key]).map((x) => x.label);
  const blocking = SECTIONS.filter((x) => x.requiredToPublish && !s[x.key]).map((x) => x.label);
  return {
    sections: s,
    pct: Math.round((done / SECTIONS.length) * 100),
    missing,
    canPublish: blocking.length === 0,
    blocking,
  };
}
