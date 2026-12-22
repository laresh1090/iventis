/**
 * An organiser's own page: /e/<workspace slug>. Their published events, upcoming
 * first, in their page style. Only this organiser's events: Iventis has no
 * browsing across organisers (D-12).
 */
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { AppError } from "@iventis/backend/api";
import { env } from "@iventis/backend/env";
import type { OrganiserPageDto } from "@iventis/backend/schemas/page";
import { organiserPage } from "@iventis/backend/services/pages";
import { coverImage } from "@/lib/covers";
import { dateChip, placeLine, whenLine } from "@/lib/event-format";

type Params = { params: Promise<{ workspace: string }> };

const load = cache(async (slug: string): Promise<OrganiserPageDto | null> => {
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) return null;
  try {
    return await organiserPage(slug);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  }
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const page = await load((await params).workspace);
  if (!page) return { title: { absolute: "Organiser not found · Iventis" }, robots: { index: false } };
  const description = `Upcoming events by ${page.workspace.name}.`;
  return {
    metadataBase: new URL(env.APP_URL),
    title: { absolute: `${page.workspace.name} · Events` },
    description,
    alternates: { canonical: `/e/${page.workspace.slug}` },
    openGraph: { type: "website", title: page.workspace.name, description },
  };
}

export default function OrganiserPage(props: Params) {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-dvh animate-pulse bg-paper" />}>
      <Organiser {...props} />
    </Suspense>
  );
}

const onAccent = (accent: string) => (accent === "#E8B04B" ? "#06201F" : "#FFFFFF");
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

async function Organiser({ params }: Params) {
  const page = await load((await params).workspace);
  if (!page) notFound();
  const { workspace: ws, style } = page;
  const dark = style.theme === "dark";
  const tone = {
    page: dark ? "bg-forest-950 text-white/80" : "bg-paper text-ink-700",
    card: dark ? "bg-white/5 ring-1 ring-white/10 hover:ring-white/30" : "bg-white ring-1 ring-forest-900/10 hover:ring-forest-900/30",
    heading: dark ? "text-white" : "text-forest-900",
    muted: dark ? "text-white/60" : "text-ink-500",
  };
  const vars = { "--accent": style.accent, "--on-accent": onAccent(style.accent) } as React.CSSProperties;
  type Card = OrganiserPageDto["upcoming"][number];
  const href = (e: Card) => `/e/${ws.slug}/${e.slug}`;

  return (
    <div style={vars} className={`min-h-dvh ${tone.page}`}>
      <header className="mx-auto max-w-[1200px] px-4 pb-6 pt-10 sm:px-6 sm:pt-16 lg:px-8">
        {ws.logoUrl ? (
          <Image src={ws.logoUrl} alt="" width={64} height={64} className="h-16 w-16 rounded-2xl object-cover" />
        ) : (
          <span className="grid h-16 w-16 place-items-center rounded-2xl bg-[var(--accent)] font-display text-xl font-bold text-[var(--on-accent)]">
            {initials(ws.name)}
          </span>
        )}
        <h1 className={`mt-6 font-display text-4xl font-bold tracking-tight sm:text-5xl ${tone.heading}`}>{ws.name}</h1>
        <p className={`mt-2 ${tone.muted}`}>
          {page.upcoming.length === 0
            ? "No upcoming events right now. Check back soon."
            : page.upcoming.length === 1
              ? "1 upcoming event"
              : `${page.upcoming.length} upcoming events`}
        </p>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-6 lg:px-8">
        {page.upcoming.length > 0 && (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {page.upcoming.map((e) => {
              const chip = dateChip(e);
              const cover = coverImage(e.cover);
              return (
                <li key={e.slug}>
                  <Link href={href(e)} className={`group block overflow-hidden rounded-[28px] transition ${tone.card}`}>
                    <div className="relative aspect-[16/10]">
                      <Image src={cover} alt="" fill sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
                      {chip && (
                        <span className="absolute left-4 top-4 grid h-14 w-14 place-items-center rounded-2xl bg-white text-center leading-none text-forest-900 shadow">
                          <span>
                            <b className="block font-display text-xl">{chip.day}</b>
                            <span className="text-[11px] font-semibold uppercase">{chip.month}</span>
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="p-5">
                      <h2 className={`font-display text-xl font-bold leading-tight ${tone.heading}`}>{e.title}</h2>
                      <p className={`mt-2 text-sm ${tone.muted}`}>{[whenLine(e), placeLine(e)].filter(Boolean).join(" · ")}</p>
                      {e.summary && <p className="mt-2 line-clamp-2 text-sm">{e.summary}</p>}
                      <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">
                        Register <i className="fa-regular fa-arrow-right text-xs" />
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {page.past.length > 0 && (
          <section aria-labelledby="past" className="mt-14">
            <h2 id="past" className={`font-display text-2xl font-bold ${tone.heading}`}>Past events</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {page.past.map((e) => (
                <li key={e.slug}>
                  <Link href={href(e)} className={`flex items-center gap-4 rounded-2xl p-3 transition ${tone.card}`}>
                    <span className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl">
                      <Image src={coverImage(e.cover)} alt="" fill sizes="80px" className="object-cover grayscale-[40%]" />
                    </span>
                    <span className="min-w-0">
                      <b className={`block truncate ${tone.heading}`}>{e.title}</b>
                      <span className={`block truncate text-sm ${tone.muted}`}>{whenLine(e, false)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <footer className={`border-t ${dark ? "border-white/10" : "border-ink-100"}`}>
        <div className={`mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs sm:px-6 lg:px-8 ${tone.muted}`}>
          <span>{ws.name}</span>
          <Link href="/" className="font-semibold hover:underline">
            Registration by <span className="font-display">iventis</span>
          </Link>
        </div>
      </footer>
    </div>
  );
}
