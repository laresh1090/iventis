import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppError } from "@iventis/backend/api";
import { getEvent } from "@iventis/backend/services/events";
import { EventBuilder } from "@/components/app/EventBuilder";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Edit event · Iventis" },
};

/** The builder, filled with a saved event. */
export default function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-screen" />}>
      <LoadedBuilder params={params} />
    </Suspense>
  );
}

async function LoadedBuilder({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, ctx] = await Promise.all([params, requireWorkspace()]);
  const event = await getEvent(ctx, id).catch((err: unknown) => {
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  });
  if (!event || event.status === "archived") notFound();
  return <EventBuilder initial={event} />;
}
