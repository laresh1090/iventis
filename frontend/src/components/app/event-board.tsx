"use client";

/** Small interactive pieces of the events page. */
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useChoice } from "@/components/ui/choice";

/** The empty state, shown when the selected tab has no events. */
export function EmptyForStatus({ counts, className, children }: { counts: Record<string, number>; className?: string; children: ReactNode }) {
  const [status] = useChoice("status");
  return (
    <div data-empty="" className={className} hidden={(counts[status] ?? 0) > 0}>
      {children}
    </div>
  );
}

/** "Duplicate": copies the event into a new draft and opens it in the builder. */
export function DuplicateButton({ eventId, className }: { eventId: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function duplicate() {
    setBusy(true);
    const res = await fetch(`/api/v1/events/${eventId}/duplicate`, { method: "POST" });
    if (res.ok) {
      const copy = (await res.json()) as { id: string };
      router.push(`/events/${copy.id}/edit`);
    } else {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={duplicate} disabled={busy} aria-busy={busy} className={className}>
      <i className={`fa-regular ${busy ? "fa-rotate fa-spin" : "fa-copy"} mr-1`} />
      Duplicate
    </button>
  );
}
