import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { eventBoard } from "@iventis/backend/services/events";
import { EventCard } from "@/components/app/EventCard";
import { EventFilterItem } from "@/components/app/EventFilterItem";
import { EmptyForStatus } from "@/components/app/event-board";
import { ChoiceAttr, ChoiceOption, ChoiceScope } from "@/components/ui/choice";
import { SearchInput, SearchScope } from "@/components/ui/search";
import { Tooltip } from "@/components/ui/Tooltip";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Events · Iventis" },
};

const TAB =
  "shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white";

export default function EventsPage() {
  return (
    <>
    <ChoiceScope name="status" initial="all">
    <ChoiceScope name="view" initial="grid">
    <SearchScope>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Events
            </h1>
            <p className="mt-1 text-ink-500">
              Everything you run, in one place. Iventis keeps every listing in sync.
            </p>
          </div>
          <Link href="/events/new" className="inline-flex items-center justify-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 shadow-gold transition hover:bg-gold-300">
            <i className="fa-regular fa-plus" />
            Create event
          </Link>
        </div>
        <Suspense fallback={<Board counts={null} />}>
          <LiveBoard />
        </Suspense>
      </div>
    </main>
    </SearchScope>
    </ChoiceScope>
    </ChoiceScope>
    <Tooltip />
    </>
  );
}

/** Loads the workspace's events (request time) and renders the board. */
async function LiveBoard() {
  const ctx = await requireWorkspace();
  const { events, counts } = await eventBoard(ctx);
  const nextUpId = events.find((e) => e.phase === "live")?.id;
  return (
    <Board counts={counts}>
      {events.map((e, i) => (
        <EventCard key={e.id} event={e} nextUp={e.id === nextUpId} eager={i < 3} />
      ))}
    </Board>
  );
}

/**
 * Toolbar, grid and empty state. With counts = null it is the loading
 * placeholder: same layout, numbers blank, three pulsing cards.
 */
function Board({ counts, children }: { counts: Record<"all" | "live" | "draft" | "past", number> | null; children?: React.ReactNode }) {
  const count = (k: keyof NonNullable<typeof counts>) => (
    <span className="ml-1 opacity-60">{counts ? counts[k] : "·"}</span>
  );
  return (
    <>
      {/* toolbar */}
      <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div data-tabs="status" role="tablist" aria-label="Filter events" className="iv-noscroll -mx-4 flex gap-1 overflow-x-auto px-4 text-sm font-semibold sm:mx-0 sm:px-0">
          <ChoiceOption scope="status" value="all" role="tab" data-status="all" className={TAB}>
            All {count("all")}
          </ChoiceOption>
          <ChoiceOption scope="status" value="live" role="tab" data-status="live" className={TAB}>
            Live {count("live")}
          </ChoiceOption>
          <ChoiceOption scope="status" value="draft" role="tab" data-status="draft" className={TAB}>
            Drafts {count("draft")}
          </ChoiceOption>
          <ChoiceOption scope="status" value="past" role="tab" data-status="past" className={TAB}>
            Past {count("past")}
          </ChoiceOption>
        </div>
        <div className="flex gap-2">
          <label className="relative flex-1 lg:w-72 lg:flex-none">
            {" "}
            <span className="sr-only">
              Search events
            </span>
            {" "}
            <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
            {" "}
            <SearchInput type="search" placeholder="Search events" className="h-11 w-full rounded-full bg-white pl-11 pr-4 text-sm text-forest-900 outline-none ring-1 ring-forest-900/10 transition placeholder:text-ink-300 focus:ring-2 focus:ring-brand-500" />
            {" "}
          </label>
          <div data-tabs="view" role="tablist" aria-label="View" className="flex rounded-full bg-white p-1 ring-1 ring-forest-900/10">
            <ChoiceOption scope="view" value="grid" role="tab" data-view="grid" aria-label="Grid view" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
              <i className="fa-regular fa-grid-2" />
            </ChoiceOption>
            <ChoiceOption scope="view" value="list" role="tab" data-view="list" aria-label="List view" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
              <i className="fa-regular fa-list" />
            </ChoiceOption>
          </div>
        </div>
      </div>
      {/* ============ <EventGrid /> ============ */}
      <ChoiceAttr scope="view" attr="data-view" data-view-root="" className="group/v mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 data-[view=list]:!grid-cols-1 data-[view=list]:gap-3">
        {counts
          ? children
          : [0, 1, 2].map((i) => (
              <div key={i} aria-hidden="true" className="h-[340px] animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10 group-data-[view=list]/v:h-24" />
            ))}
        {/* create tile (grid only) */}
        <EventFilterItem href="/events/new" status="all-only" className="group/n flex min-h-[320px] flex-col items-center justify-center rounded-[28px] border-2 border-dashed border-forest-900/15 p-8 text-center transition hover:border-brand-400 hover:bg-white group-data-[view=list]/v:hidden">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-forest-900 text-2xl text-gold-400 transition group-hover/n:scale-110">
            <i className="fa-regular fa-plus" />
          </span>
          <b className="mt-5 font-display text-xl text-forest-900">
            Create an event
          </b>
          <span className="mt-1 max-w-[220px] text-sm text-ink-500">
            Fill it in once and list it on every platform
          </span>
        </EventFilterItem>
      </ChoiceAttr>
      {/* empty state */}
      {counts && (
        <EmptyForStatus counts={counts} className="mt-6 rounded-[28px] bg-white p-12 text-center ring-1 ring-forest-900/10">
          <i className="fa-regular fa-calendar-xmark text-4xl text-ink-300" />
          <p className="mt-4 font-display text-xl font-bold text-forest-900">
            Nothing here yet
          </p>
          <p className="mt-1 text-ink-500">
            Events in this group will show up here.
          </p>
        </EmptyForStatus>
      )}
    </>
  );
}
