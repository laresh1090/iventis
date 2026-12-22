/**
 * One card on the events page, in the three designs from the original HTML:
 * live (registrations bar + platforms), draft (listing-ready bar + Continue)
 * and past (attendance + Duplicate). The grid/list switch is pure CSS
 * (group-data-[view=list]/v), so the markup is identical for both views.
 */
import Image from "next/image";
import Link from "next/link";
import type { EventSummaryDto } from "@iventis/backend/schemas/event";
import { EventFilterItem } from "@/components/app/EventFilterItem";
import { DuplicateButton } from "@/components/app/event-board";
import { coverImage } from "@/lib/covers";
import { dateChip, placeLine, whenLine } from "@/lib/event-format";

const CARD =
  "group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl";
const MEDIA =
  "relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32";
const BODY =
  "flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0";
const FOOT =
  "mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0";

/** Platform badges, as in the design. Listing status arrives with the extension (Phase 2). */
const PLATFORM_BADGE: Record<string, { name: string; className: string; content: React.ReactNode }> = {
  eventbrite: { name: "Eventbrite", className: "bg-[#F05537] text-[9px] font-bold", content: "eb" },
  luma: { name: "Luma", className: "bg-forest-950 text-[9px] font-bold", content: "lu" },
  meetup: { name: "Meetup", className: "bg-[#ED1C40] text-[11px]", content: <i className="fa-brands fa-meetup" /> },
  linkedin: { name: "LinkedIn", className: "bg-[#0A66C2] text-[11px]", content: <i className="fa-brands fa-linkedin-in" /> },
};

/** Four segments for "Listing ready": full, half or empty. */
function readySegments(pct: number) {
  return [0, 1, 2, 3].map((i) => {
    const fill = Math.min(1, Math.max(0, pct / 25 - i));
    return fill >= 0.75 ? "bg-gold-400" : fill >= 0.25 ? "bg-gold-400/50" : "bg-paper";
  });
}

export function EventCard({
  event: e,
  nextUp = false,
  eager = false,
}: {
  event: EventSummaryDto;
  nextUp?: boolean;
  /** First row of the grid: visible on arrival, so load the cover straight away. */
  eager?: boolean;
}) {
  const href = e.phase === "draft" ? `/events/${e.id}/edit` : `/events/${e.slug}`;
  const chip = dateChip(e);
  const place = placeLine(e);
  const status = e.phase === "past" ? "past" : e.phase === "draft" ? "draft" : "live";

  return (
    <EventFilterItem status={status} className={CARD}>
      <Link href={href} className={MEDIA}>
        <Image
          src={coverImage(e.cover)}
          alt=""
          width={640}
          height={384}
          className={`h-full w-full object-cover ${e.phase === "draft" ? "grayscale-[40%] " : ""}transition duration-700 group-hover/c:scale-105`}
          sizes="(min-width: 1280px) 400px, (min-width: 768px) 50vw, 100vw"
          loading={eager ? "eager" : "lazy"}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
        {e.phase === "live" && (
          <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-700 group-data-[view=list]/v:hidden">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
            Live
          </span>
        )}
        {e.phase === "live" && nextUp && (
          <span className="absolute right-4 top-4 rounded-full bg-gold-400 px-2.5 py-1 text-xs font-bold text-forest-950 group-data-[view=list]/v:hidden">
            Next up
          </span>
        )}
        {e.phase === "draft" && (
          <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-forest-950/80 px-2.5 py-1 text-xs font-bold text-white backdrop-blur group-data-[view=list]/v:hidden">
            <i className="fa-regular fa-pen text-[10px]" />
            Draft
          </span>
        )}
        {e.phase === "past" && (
          <span className="absolute left-4 top-4 rounded-full bg-ink-100 px-2.5 py-1 text-xs font-bold text-ink-700 group-data-[view=list]/v:hidden">
            Ended
          </span>
        )}
        {chip && (
          <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
            <b className="block font-display text-xl text-forest-900">{chip.day}</b>
            <span className="text-[10px] font-bold uppercase text-ink-500">{chip.month}</span>
          </span>
        )}
      </Link>
      <div className={BODY}>
        <div className="min-w-0 flex-1">
          <p className={`text-xs font-bold uppercase tracking-wider ${e.phase === "live" ? "text-brand-600" : "text-ink-500"}`}>
            {whenLine(e, e.phase !== "past") ?? "Date not set"}
          </p>
          <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
            <Link href={href} className="hover:text-brand-600">
              {e.title}
            </Link>
          </h2>
          <p className="mt-0.5 truncate text-sm text-ink-500">
            <i className="fa-regular fa-location-dot mr-1" />
            {place ?? "Venue not set"}
          </p>
        </div>

        {e.phase === "live" && <LiveStats event={e} />}
        {e.phase === "draft" && <DraftStats event={e} href={href} />}
        {e.phase === "past" && <PastStats event={e} />}
      </div>
    </EventFilterItem>
  );
}

function LiveStats({ event: e }: { event: EventSummaryDto }) {
  const pct = e.capacity ? Math.min(100, Math.round((e.registered / e.capacity) * 100)) : 0;
  return (
    <>
      <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
        <div className="flex justify-between text-xs">
          <span className="text-ink-500">
            <b className="text-forest-900">{e.registered}</b>
            {e.capacity ? ` / ${e.capacity} registered` : " registered"}
          </span>
          <span className="text-ink-500">{e.capacity ? `${pct}%` : "No limit"}</span>
        </div>
        <div className="mt-1.5 h-2 rounded-full bg-paper">
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className={FOOT}>
        {e.platforms.length > 0 ? (
          <div className="flex -space-x-1.5">
            {e.platforms.map((p) => {
              const badge = PLATFORM_BADGE[p];
              if (!badge) return null;
              return (
                <span
                  key={p}
                  title={`${badge.name} · not listed yet`}
                  className={`grid h-7 w-7 place-items-center rounded-full text-white opacity-50 ring-2 ring-white ${badge.className}`}
                >
                  {badge.content}
                </span>
              );
            })}
          </div>
        ) : (
          <span className="text-xs text-ink-500">Your page only</span>
        )}
        <button type="button" aria-label="More actions" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper md:group-data-[view=list]/v:ml-4">
          <i className="fa-regular fa-ellipsis" />
        </button>
      </div>
    </>
  );
}

function DraftStats({ event: e, href }: { event: EventSummaryDto; href: string }) {
  const missing = e.readiness.missing.filter((m) => m !== "platforms").slice(0, 3);
  return (
    <>
      <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
        <div className="flex justify-between text-xs">
          <span className="text-ink-500">Listing ready</span>
          <span className="font-semibold text-forest-900">{e.readiness.pct}%</span>
        </div>
        <div className="mt-1.5 flex gap-1">
          {readySegments(e.readiness.pct).map((cls, i) => (
            <span key={i} className={`h-2 flex-1 rounded-full ${cls}`} />
          ))}
        </div>
      </div>
      <div className={FOOT}>
        <span className="text-xs text-ink-500">{missing.length ? `Missing: ${missing.join(", ")}` : "Ready to publish"}</span>
        <Link href={href} className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800 md:group-data-[view=list]/v:ml-4">
          Continue
        </Link>
      </div>
    </>
  );
}

function PastStats({ event: e }: { event: EventSummaryDto }) {
  // Turnout only means something if the door used check-in.
  const turnout = e.registered && e.checkedIn ? `${Math.round((e.checkedIn / e.registered) * 100)}%` : "—";
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-2 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
        <div className="rounded-xl bg-paper px-3 py-2">
          <b className="block font-display text-lg text-forest-900">{e.checkedIn.toLocaleString("en-GB")}</b>
          <span className="text-[11px] text-ink-500">attended</span>
        </div>
        <div className="rounded-xl bg-paper px-3 py-2">
          <b className="block font-display text-lg text-forest-900">{turnout}</b>
          <span className="text-[11px] text-ink-500">turnout</span>
        </div>
      </div>
      <div className={FOOT}>
        <span className="flex items-center gap-1.5 text-xs text-ink-500">
          <i className="fa-regular fa-envelope-open-text text-brand-500" />
          No follow-up yet
        </span>
        <DuplicateButton
          eventId={e.id}
          className="rounded-full bg-paper px-3.5 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200 md:group-data-[view=list]/v:ml-4"
        />
      </div>
    </>
  );
}
