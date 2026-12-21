import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { doorEvents } from "@iventis/backend/services/checkin";
import { requireWorkspace } from "@/lib/workspace";
import { CheckinLoading } from "./loading-shell";

export const metadata: Metadata = {
  title: { absolute: "Check-in · Iventis" },
};

/** /checkin opens the event that is on today, or the next one. */
export default function CheckinIndex() {
  return (
    <Suspense fallback={<CheckinLoading />}>
      <Pick />
    </Suspense>
  );
}

async function Pick() {
  const ctx = await requireWorkspace();
  const [first] = await doorEvents(ctx);
  if (first) redirect(`/checkin/${first.slug}`);
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">Check-in</h1>
        <div className="mt-8 rounded-[28px] bg-white p-10 text-center ring-1 ring-forest-900/10">
          <i className="fa-regular fa-qrcode text-3xl text-ink-300" />
          <p className="mt-3 font-display text-lg font-bold text-forest-900">No published events yet</p>
          <p className="mt-1 text-ink-500">Publish an event and its guests can be checked in here.</p>
          <Link href="/events" className="mt-5 inline-flex rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
            Go to events
          </Link>
        </div>
      </div>
    </main>
  );
}
