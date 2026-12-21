import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppError } from "@iventis/backend/api";
import { can as roleCan } from "@iventis/backend/auth/permissions";
import { checkinStats, doorEvents } from "@iventis/backend/services/checkin";
import { getEvent } from "@iventis/backend/services/events";
import { CheckinDesk } from "@/components/app/checkin";
import { Tooltip } from "@/components/ui/Tooltip";
import { requireWorkspace } from "@/lib/workspace";
import { CheckinLoading } from "../loading-shell";

export const metadata: Metadata = {
  title: { absolute: "Check-in · Iventis" },
};

type Params = { params: Promise<{ eventId: string }> };

export default function CheckinPage({ params }: Params) {
  return (
    <>
      <Suspense fallback={<CheckinLoading />}>
        <Desk params={params} />
      </Suspense>
      <Tooltip />
    </>
  );
}

/** Loads the event (by id or slug), the event menu and the first numbers (request time). */
async function Desk({ params }: Params) {
  const [{ eventId }, ctx] = await Promise.all([params, requireWorkspace()]);
  const event = await getEvent(ctx, eventId).catch((err: unknown) => {
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  });
  if (!event) notFound();
  const [menu, stats] = await Promise.all([doorEvents(ctx), checkinStats(ctx, event.id)]);
  const here = { id: event.id, slug: event.slug, title: event.title, timezone: event.timezone, startsAt: event.startsAt };
  const roles = ctx.workspace.roles;
  return (
    <CheckinDesk
      // A new key per event, so switching events starts with that event's list and queue.
      key={event.id}
      event={here}
      events={menu.some((e) => e.id === event.id) ? menu : [here, ...menu]}
      tickets={event.tickets.map(({ id, name }) => ({ id, name }))}
      initialStats={stats}
      me={ctx.user.name}
      can={{ walkIn: roleCan(roles, { checkin: ["walk_in"] }), addStaff: roleCan(roles, { member: ["create"] }) }}
    />
  );
}
