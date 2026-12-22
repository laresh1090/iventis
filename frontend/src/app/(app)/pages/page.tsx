/**
 * Registration pages: where event pages live, how they look (saved for the
 * whole workspace) and every event's page with its visits and sign-ups.
 *
 * Subdomains and custom domains come in Phase 5; the Iventis link
 * (/e/<workspace>/<event>) works today.
 */
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { can as roleCan } from "@iventis/backend/auth/permissions";
import { env } from "@iventis/backend/env";
import type { PageListItemDto, PublicPageDto } from "@iventis/backend/schemas/page";
import { getPageSettings, listPages, publicPage } from "@iventis/backend/services/pages";
import { getById as getWorkspace } from "@iventis/backend/services/workspaces";
import { PageStyleEditor, type PreviewEvent } from "@/components/app/pages";
import { CopyButton, Toast } from "@/components/ui/toast";
import { coverImage } from "@/lib/covers";
import { money, placeLine, whenLine } from "@/lib/event-format";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Registration pages · Iventis" },
};

export default function PagesPage() {
  return (
    <>
      <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mx-auto max-w-[1320px]">
          <Suspense fallback={<Loading />}>
            <LivePages />
          </Suspense>
        </div>
      </main>
      <Toast initialText="Copied" />
    </>
  );
}

function Loading() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="h-16 w-2/3 animate-pulse rounded-2xl bg-white" />
      <div className="h-64 animate-pulse rounded-[28px] bg-white" />
      <div className="h-[640px] animate-pulse rounded-[28px] bg-white" />
    </div>
  );
}

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** The phone preview's content: the first live event's real page. */
function previewFrom(page: PublicPageDto | null): PreviewEvent | null {
  if (!page) return null;
  const e = page.event;
  const ticket = page.tickets.find((t) => t.saleState === "on_sale") ?? page.tickets[0] ?? null;
  return {
    title: e.title,
    when: whenLine(e),
    place: placeLine(e),
    cover: coverImage(e.cover),
    startsAt: e.startsAt,
    ticket: ticket ? { name: ticket.name, price: money(ticket.priceMinor, e.currency), left: ticket.left } : null,
    going: page.going ?? 0,
    initials: initialsOf(page.workspace.name),
  };
}

async function LivePages() {
  const ctx = await requireWorkspace();
  const [workspace, settings, pages] = await Promise.all([getWorkspace(ctx.workspace.id), getPageSettings(ctx), listPages(ctx)]);
  const slug = workspace?.slug ?? "";
  const live = pages.find((p) => p.phase === "live");
  const sample = live ? await publicPage(slug, live.path.split("/").pop()!).catch(() => null) : null;
  const base = env.APP_URL.replace(/\/$/, "");
  const host = base.replace(/^https?:\/\//, "");
  const canEdit = roleCan(ctx.workspace.roles, { organization: ["update"] });

  return (
    <>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">Registration pages</h1>
          <p className="mt-1 text-ink-500">Your own sign-up pages. Every registration lands straight in Iventis.</p>
        </div>
        <a
          href={`/e/${slug}`}
          target="_blank"
          rel="noopener"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30"
        >
          <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
          View your organiser page
        </a>
      </div>

      {/* ============ where pages live ============ */}
      <section className="mt-8 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
        <h2 className="text-xl font-bold text-forest-900">Where your pages live</h2>
        <p className="text-sm text-ink-500">Your pages are live on your Iventis link. Your own address comes in a later update.</p>
        <div role="radiogroup" aria-label="Page address" className="mt-6 grid gap-3 md:grid-cols-3">
          <div role="radio" aria-checked="true" className="rounded-2xl bg-forest-900 p-5 text-white ring-1 ring-forest-900">
            <div className="flex items-center justify-between">
              <i className="fa-regular fa-link-simple text-xl text-gold-400" />
              <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-gold-400">
                <span className="h-2 w-2 rounded-full bg-gold-400" />
              </span>
            </div>
            <p className="mt-4 font-display text-lg font-bold">Iventis link</p>
            <p className="mt-1 truncate font-mono text-xs opacity-70">{host}/e/{slug}/…</p>
            <p className="mt-3 text-xs opacity-60">Free · live now</p>
          </div>
          {[
            { icon: "fa-sitemap", title: "Subdomain", example: `${slug}.iventis.co`, note: "All events on one address" },
            { icon: "fa-globe", title: "Your own domain", example: "events.yourcompany.com", note: "Organiser plan · SSL included" },
          ].map((o) => (
            <div key={o.title} role="radio" aria-checked="false" aria-disabled="true" className="rounded-2xl p-5 text-left opacity-70 ring-1 ring-forest-900/10">
              <div className="flex items-center justify-between">
                <i className={`fa-regular ${o.icon} text-xl text-ink-300`} />
                <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-ink-500">Coming later</span>
              </div>
              <p className="mt-4 font-display text-lg font-bold text-forest-900">{o.title}</p>
              <p className="mt-1 truncate font-mono text-xs text-ink-500">{o.example}</p>
              <p className="mt-3 text-xs text-ink-500">{o.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ============ page style + phone preview ============ */}
      <PageStyleEditor initial={settings} canEdit={canEdit} preview={previewFrom(sample)} now={new Date().toISOString()} />

      {/* ============ every event's page ============ */}
      <section className="mt-6 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
        <h2 className="text-xl font-bold text-forest-900">Your pages</h2>
        {pages.length === 0 ? (
          <p className="mt-4 text-sm text-ink-500">
            No events yet.{" "}
            <Link href="/events/new" className="font-semibold text-brand-600 hover:text-brand-700">
              Create an event
            </Link>{" "}
            and its page appears here when you publish it.
          </p>
        ) : (
          <ul className="mt-5 divide-y divide-ink-100">
            {pages.map((p) => (
              <PageRow key={p.eventId} page={p} link={`${base}${p.path}`} host={host} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

const STATUS: Record<PageListItemDto["phase"], { label: string; className: string }> = {
  live: { label: "Live", className: "bg-brand-50 text-brand-700" },
  draft: { label: "Draft", className: "bg-ink-100 text-ink-700" },
  past: { label: "Ended", className: "bg-gold-100 text-gold-700" },
  archived: { label: "Archived", className: "bg-ink-100 text-ink-700" },
};

function PageRow({ page: p, link, host }: { page: PageListItemDto; link: string; host: string }) {
  const draft = p.phase === "draft";
  const rate = p.visits > 0 ? `${((p.pageSignups / p.visits) * 100).toFixed(1)}%` : "—";
  const status = STATUS[p.phase];
  return (
    <li className="flex flex-wrap items-center gap-4 py-4">
      <span className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl">
        <Image src={coverImage(p.cover)} alt="" fill sizes="80px" className={`object-cover ${p.phase === "past" || draft ? "grayscale-[40%]" : ""}`} />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <Link href={draft ? `/events/${p.eventId}/edit` : `/events/${p.eventId}`} className="block truncate font-bold text-forest-900 hover:text-brand-600">
          {p.title}
        </Link>
        <span className="block truncate font-mono text-xs text-ink-500">
          {host}
          {p.path}
        </span>
      </div>
      {!draft && (
        <div className="flex gap-6 text-sm">
          <span>
            <b className="block font-display text-lg text-forest-900">{p.visits.toLocaleString("en-GB")}</b>
            <span className="text-xs text-ink-500">visits</span>
          </span>
          <span title={`${p.pageSignups} registered on the page`}>
            <b className="block font-display text-lg text-forest-900">{rate}</b>
            <span className="text-xs text-ink-500">signed up</span>
          </span>
        </div>
      )}
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
      {draft ? (
        <Link href={`/events/${p.eventId}/edit`} className="rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
          Finish event
        </Link>
      ) : (
        <div className="flex gap-1">
          <CopyButton text={link} aria-label="Copy link" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
            <i className="fa-regular fa-copy" />
          </CopyButton>
          <a href={p.path} target="_blank" rel="noopener" aria-label="Open page" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
            <i className="fa-regular fa-arrow-up-right-from-square text-sm" />
          </a>
        </div>
      )}
    </li>
  );
}
