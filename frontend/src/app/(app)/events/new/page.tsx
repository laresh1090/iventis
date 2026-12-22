import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrent } from "@iventis/backend/services/workspaces";
import { EventBuilder } from "@/components/app/EventBuilder";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Create event · Iventis" },
};

export default function CreateEventPage() {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-screen" />}>
      <NewBuilder />
    </Suspense>
  );
}

/** A new event starts in the workspace's time zone and currency (Settings > Workspace). */
async function NewBuilder() {
  const workspace = await getCurrent(await requireWorkspace());
  return <EventBuilder defaults={{ timezone: workspace.timezone, currency: workspace.currency }} />;
}
