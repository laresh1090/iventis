/**
 * "Ivy is watching" (guide 27): what Ivy's daily look found, on the dashboard
 * (every event) and on an event's page (that event only). A server component:
 * it reads the list straight from the service (which looks again first if the
 * last look is over an hour old), and NudgeList handles the clicks.
 *
 * On the dashboard it always shows, with a quiet line when nothing needs the
 * organiser; on an event page it shows only when there is something.
 */
import type { WorkspaceContext } from "@iventis/backend/api";
import { can } from "@iventis/backend/auth/permissions";
import { listNudges } from "@iventis/backend/services/ivy-watch";
import { NudgeList } from "./ivy-nudges";

export async function IvyWatching({ ctx, eventId, timezone }: { ctx: WorkspaceContext; eventId?: string; timezone: string }) {
  const result = await listNudges(ctx, eventId ? { eventId } : {});
  if (eventId && result.nudges.length === 0) return null;
  const looked = result.lookedAt
    ? new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(result.lookedAt))
    : null;
  const count = result.nudges.length;
  return (
    <section id="ivy-watching" aria-labelledby="ivy-watching-title" className="mt-6 scroll-mt-40">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-forest-900 text-gold-400">
            <i className="fa-solid fa-eye" />
          </span>
          <div>
            <h2 id="ivy-watching-title" className="text-lg font-bold leading-tight text-forest-900">
              {eventId ? "Ivy noticed" : count ? `Ivy noticed ${count} ${count === 1 ? "thing" : "things"}` : "Ivy is watching"}
            </h2>
            <p className="text-xs text-ink-500">
              {looked
                ? `Looked at ${eventId ? "this event" : `your ${result.events} upcoming ${result.events === 1 ? "event" : "events"}`} at ${looked}. Worked out from your own events, no AI.`
                : "Ivy looks at every upcoming event once a day."}
            </p>
          </div>
        </div>
      </div>
      <NudgeList nudges={result.nudges} canDismiss={can(ctx.workspace.roles, { event: ["write"] })} />
    </section>
  );
}

export function IvyWatchingLoading() {
  return <div aria-hidden="true" className="mt-6 h-[150px] animate-pulse rounded-3xl bg-forest-950/5" />;
}
