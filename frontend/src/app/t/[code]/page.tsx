/**
 * A guest's ticket: /t/<code>. Public, like a boarding pass: whoever holds the
 * link holds the ticket. The QR code holds this page's own address, so a
 * normal phone camera opens the ticket and the door scanner reads the code.
 * Never indexed by search engines.
 */
import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import qrcode from "qrcode-generator";
import { env } from "@iventis/backend/env";
import { ticketByCode } from "@iventis/backend/services/checkin";
import { coverImage } from "@/lib/covers";
import { placeLine, whenLine } from "@/lib/event-format";

export const metadata: Metadata = {
  title: { absolute: "Your ticket · Iventis" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = { params: Promise<{ code: string }> };

export default function TicketPage({ params }: Params) {
  return (
    <main className="min-h-dvh bg-forest-950 px-4 py-8 sm:py-14">
      <Suspense fallback={<div aria-hidden="true" className="mx-auto h-[640px] max-w-[420px] animate-pulse rounded-[32px] bg-white/10" />}>
        <Ticket params={params} />
      </Suspense>
    </main>
  );
}

/** A QR code as one SVG path: a 1×1 square per dark module. Error correction M survives a cracked screen. */
function qrPath(text: string) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let d = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
  }
  return { size, d };
}

async function Ticket({ params }: Params) {
  const { code } = await params;
  const t = await ticketByCode(code);
  if (!t || t.event.status === "draft") notFound();
  const url = `${env.APP_URL.replace(/\/$/, "")}/t/${t.code}`;
  const qr = qrPath(url);
  const e = t.event;
  const when = whenLine({ startsAt: e.startsAt?.toISOString() ?? null, timezone: e.timezone });
  const where = placeLine(e);
  const arrived = t.checkedInAt
    ? new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, hour: "numeric", minute: "2-digit" }).format(t.checkedInAt)
    : null;
  const cancelled = t.status === "cancelled";

  return (
    <article className="mx-auto max-w-[420px] overflow-hidden rounded-[32px] bg-white shadow-2xl">
      <div className="relative h-36">
        <Image src={coverImage(e.cover)} alt="" fill priority className="object-cover" sizes="420px" />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/80 to-transparent" />
        <p className="absolute bottom-4 left-6 flex items-center gap-2 text-sm font-semibold text-white">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-gold-400 text-forest-950">
            <i className="fa-solid fa-ticket-simple -rotate-12 text-xs" />
          </span>
          Your ticket
        </p>
      </div>
      <div className="p-6">
        <h1 className="font-display text-2xl font-bold leading-tight text-forest-900">{e.title}</h1>
        <dl className="mt-4 space-y-2 text-sm">
          {when && (
            <div className="flex gap-3">
              <dt className="w-5 text-center text-ink-300"><i className="fa-regular fa-calendar" /><span className="sr-only">When</span></dt>
              <dd className="text-forest-900">{when}</dd>
            </div>
          )}
          {where && (
            <div className="flex gap-3">
              <dt className="w-5 text-center text-ink-300"><i className="fa-regular fa-location-dot" /><span className="sr-only">Where</span></dt>
              <dd className="text-forest-900">{[where, e.format === "online" ? null : e.address].filter(Boolean).join(" · ")}</dd>
            </div>
          )}
        </dl>
      </div>
      {/* tear line */}
      <div aria-hidden="true" className="relative mx-6 border-t-2 border-dashed border-ink-100">
        <span className="absolute -left-10 -top-4 h-8 w-8 rounded-full bg-forest-950" />
        <span className="absolute -right-10 -top-4 h-8 w-8 rounded-full bg-forest-950" />
      </div>
      <div className="p-6">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-ink-500">Guest</p>
            <p className="truncate font-display text-xl font-bold text-forest-900">{t.guestName}</p>
          </div>
          {t.ticket && (
            <span className="shrink-0 rounded-full bg-gold-100 px-3 py-1 text-sm font-semibold text-gold-700">{t.ticket}</span>
          )}
        </div>
        {cancelled ? (
          <div className="mt-6 rounded-2xl bg-[#FDECEC] p-6 text-center">
            <i className="fa-regular fa-ban text-3xl text-[#B42318]" />
            <p className="mt-2 font-semibold text-[#B42318]">This registration was cancelled</p>
            <p className="mt-1 text-sm text-ink-500">The ticket can&apos;t be used. Contact the organiser if this is a mistake.</p>
          </div>
        ) : (
          <>
            <div className="mx-auto mt-6 w-full max-w-[260px] rounded-2xl bg-white p-3 ring-1 ring-ink-100">
              <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR code for this ticket" shapeRendering="crispEdges" className="h-auto w-full">
                <path d={qr.d} fill="#06201F" />
              </svg>
            </div>
            <p className="mt-4 text-center text-sm text-ink-500">
              {arrived ? (
                <span className="font-semibold text-brand-700">
                  <i className="fa-solid fa-circle-check mr-1.5" />
                  Checked in at {arrived}
                </span>
              ) : (
                "Show this at the door. Turn your screen brightness up."
              )}
            </p>
          </>
        )}
      </div>
      <p className="bg-paper px-6 py-4 text-center text-xs text-ink-500">
        Keep this link private: anyone with it can use the ticket.
      </p>
    </article>
  );
}
