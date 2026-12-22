/**
 * A published event's public page: /e/<workspace slug>/<event slug>.
 * Anyone can open it (no login); organisers share this link and promote it
 * themselves (Iventis is not a listing marketplace, D-12).
 *
 * The look follows the workspace's page settings (Pages screen): photo, dark
 * or light theme, button colour, and whether to show the countdown, how many
 * are going and tickets left. Drafts don't exist here (404).
 *
 * Drawn on the server at request time, so tickets left and sale dates are
 * always current. Reads params, so the content sits inside <Suspense>.
 */
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { AppError } from "@iventis/backend/api";
import { env } from "@iventis/backend/env";
import type { PublicPageDto } from "@iventis/backend/schemas/page";
import { publicPage } from "@iventis/backend/services/pages";
import { PageCountdown, RegisterPanel, ViewBeacon } from "@/components/page/event-page";
import { coverImage } from "@/lib/covers";
import { placeLine, whenLine } from "@/lib/event-format";

type Params = { params: Promise<{ workspace: string; event: string }> };

/** One database read per request, shared by the metadata and the page. */
const load = cache(async (workspace: string, event: string): Promise<PublicPageDto | null> => {
  try {
    return await publicPage(workspace, event);
  } catch (err) {
    // A bad address (404) or an invalid slug: both are "no such page".
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  }
});

const SLUG = /^[a-z0-9-]{1,100}$/;

async function pageFor({ params }: Params) {
  const { workspace, event } = await params;
  if (!SLUG.test(workspace) || !SLUG.test(event)) return null;
  return load(workspace, event);
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const page = await pageFor(props);
  if (!page) return { title: { absolute: "Event not found · Iventis" }, robots: { index: false } };
  const e = page.event;
  const cover = coverImage(e.cover);
  const image = typeof cover === "string" ? cover : cover.src;
  const description = e.summary ?? `${[whenLine(e), placeLine(e)].filter(Boolean).join(" · ")}. Hosted by ${page.workspace.name}.`;
  return {
    metadataBase: new URL(env.APP_URL),
    title: { absolute: `${e.title} · ${page.workspace.name}` },
    description,
    alternates: { canonical: `/e/${page.workspace.slug}/${e.slug}` },
    openGraph: { type: "website", title: e.title, description, images: [{ url: image }], siteName: page.workspace.name },
    twitter: { card: "summary_large_image", title: e.title, description, images: [image] },
  };
}

export default function EventPage(props: Params) {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-dvh animate-pulse bg-paper" />}>
      <Page {...props} />
    </Suspense>
  );
}

/** Readable text on the button colour: dark text on gold, white on the rest. */
const onAccent = (accent: string) => (accent === "#E8B04B" ? "#06201F" : "#FFFFFF");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

async function Page(props: Params) {
  const page = await pageFor(props);
  if (!page) notFound();
  const { event: e, style, workspace: ws } = page;
  const path = `/e/${ws.slug}/${e.slug}`;
  const dark = style.theme === "dark";
  const photo = style.theme === "photo";
  const tone = {
    page: dark ? "bg-forest-950 text-white/80" : "bg-paper text-ink-700",
    card: dark ? "bg-white/5 ring-1 ring-white/10" : "bg-white ring-1 ring-forest-900/10",
    heading: dark ? "text-white" : "text-forest-900",
    muted: dark ? "text-white/60" : "text-ink-500",
    rule: dark ? "border-white/10" : "border-ink-100",
  };
  const cover = coverImage(e.cover);
  const coverProps = typeof cover === "string" ? { src: cover } : { src: cover, placeholder: "blur" as const };
  const now = new Date();
  const when = whenLine(e);
  const endTime =
    e.endsAt &&
    new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, hour: "numeric", minute: "2-digit" }).format(new Date(e.endsAt));
  const year = e.startsAt ? new Intl.DateTimeFormat("en-GB", { timeZone: e.timezone, year: "numeric" }).format(new Date(e.startsAt)) : null;
  const place = placeLine(e);
  const upcoming = e.startsAt !== null && Date.parse(e.startsAt) > now.getTime() && page.registration.open;
  const paragraphs = (e.description ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const mapQuery = [e.venueName, e.address, e.city].filter(Boolean).join(", ");

  const Badge = (
    <span className="flex min-w-0 items-center gap-2.5">
      {ws.logoUrl ? (
        <Image src={ws.logoUrl} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-xl object-cover" />
      ) : (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--accent)] font-display text-sm font-bold text-[var(--on-accent)]">
          {initials(ws.name)}
        </span>
      )}
      <span className="min-w-0 text-sm leading-tight">
        <span className="block text-xs opacity-70">Hosted by</span>
        <b className="block truncate">{ws.name}</b>
      </span>
    </span>
  );

  const Title = (
    <>
      <div className="flex flex-wrap gap-2">
        {e.format !== "in_person" && (
          <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]">
            {e.format === "online" ? "Online" : "In person & online"}
          </span>
        )}
        {e.tags.slice(0, 3).map((t) => (
          <span key={t} className={`rounded-full px-3 py-1 text-xs font-medium ${photo ? "bg-white/15 backdrop-blur" : dark ? "bg-white/10" : "bg-white ring-1 ring-forest-900/10"}`}>
            {t}
          </span>
        ))}
      </div>
      <h1 className="mt-4 max-w-3xl font-display text-[38px] font-bold leading-[1.05] tracking-tight sm:text-6xl">{e.title}</h1>
      {e.summary && <p className="mt-4 max-w-2xl text-lg opacity-80">{e.summary}</p>}
    </>
  );

  return (
    <div style={{ "--accent": style.accent, "--on-accent": onAccent(style.accent) } as React.CSSProperties} className={`min-h-dvh ${tone.page}`}>
      <ViewBeacon path={path} />
      {photo ? (
        <header className="relative isolate overflow-hidden bg-forest-950 text-white">
          <Image {...coverProps} alt="" fill priority sizes="100vw" className="-z-10 object-cover" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/60 to-forest-950/20" />
          <div className="mx-auto flex min-h-[440px] max-w-[1200px] flex-col px-4 pb-10 pt-6 sm:min-h-[520px] sm:px-6 lg:px-8">
            {Badge}
            <div className="mt-auto pt-16">{Title}</div>
          </div>
        </header>
      ) : (
        <header className={dark ? "text-white" : "text-forest-900"}>
          <div className="mx-auto max-w-[1200px] px-4 pb-8 pt-6 sm:px-6 lg:px-8">
            {Badge}
            <div className="pt-12 sm:pt-16">{Title}</div>
          </div>
        </header>
      )}

      <main className="mx-auto grid max-w-[1200px] gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10 lg:px-8 lg:py-12">
        {/* Tickets first on phones; on the right, following the reader, on wide screens */}
        <aside className="lg:col-start-2 lg:row-start-1">
          <div className={`rounded-[28px] p-6 lg:sticky lg:top-6 ${tone.card}`}>
            <dl className="space-y-3 text-sm">
              <div className="flex gap-3">
                <dt className="w-5 shrink-0 pt-0.5 text-center text-[var(--accent)]"><i className="fa-regular fa-calendar" /><span className="sr-only">When</span></dt>
                <dd className={tone.heading}>
                  <b className="block">{when ? `${when}${endTime ? ` – ${endTime}` : ""}` : "Date to be announced"}</b>
                  {year && <span className={`text-xs ${tone.muted}`}>{year} · {e.timezone.replace(/_/g, " ")} time</span>}
                </dd>
              </div>
              {place && (
                <div className="flex gap-3">
                  <dt className="w-5 shrink-0 pt-0.5 text-center text-[var(--accent)]"><i className={`fa-regular ${e.format === "online" ? "fa-video" : "fa-location-dot"}`} /><span className="sr-only">Where</span></dt>
                  <dd className={tone.heading}>
                    <b className="block">{place}</b>
                    {e.format !== "online" && e.address && <span className={`text-xs ${tone.muted}`}>{e.address}</span>}
                  </dd>
                </div>
              )}
              {page.going !== null && page.going > 0 && (
                <div className="flex gap-3">
                  <dt className="w-5 shrink-0 text-center text-[var(--accent)]"><i className="fa-regular fa-users" /><span className="sr-only">Going</span></dt>
                  <dd className={tone.heading}><b>{page.going.toLocaleString("en-GB")}</b> going</dd>
                </div>
              )}
            </dl>
            {style.showCountdown && upcoming && (
              <div className="mt-5">
                <PageCountdown startsAt={e.startsAt!} now={now.toISOString()} dark={dark} />
              </div>
            )}
            <div className={`mt-6 border-t pt-6 ${tone.rule}`}>
              <RegisterPanel
                path={path}
                tickets={page.tickets}
                currency={e.currency}
                timezone={e.timezone}
                form={e.registrationForm}
                registration={page.registration}
                payments={page.payments}
                dark={dark}
              />
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1">
          {!photo && (
            <div className="relative aspect-[16/8] overflow-hidden rounded-[28px]">
              <Image {...coverProps} alt="" fill sizes="(min-width: 1024px) 760px, 100vw" className="object-cover" />
            </div>
          )}
          {paragraphs.length > 0 && (
            <section aria-labelledby="about" className={`rounded-[28px] p-6 sm:p-8 ${tone.card}`}>
              <h2 id="about" className={`font-display text-2xl font-bold ${tone.heading}`}>About this event</h2>
              <div className="mt-4 space-y-4 leading-relaxed">
                {paragraphs.map((p, i) => (
                  <p key={i} className="whitespace-pre-line">{p}</p>
                ))}
              </div>
            </section>
          )}

          {page.agenda.length > 0 && (
            <section aria-labelledby="agenda" className={`rounded-[28px] p-6 sm:p-8 ${tone.card}`}>
              <h2 id="agenda" className={`font-display text-2xl font-bold ${tone.heading}`}>Agenda</h2>
              <ol className={`mt-4 divide-y ${dark ? "divide-white/10" : "divide-ink-100"}`}>
                {page.agenda.map((a, i) => (
                  <li key={i} className="flex gap-4 py-3">
                    <span className="w-14 shrink-0 font-mono text-sm font-semibold text-[var(--accent)]">{a.time ?? "—"}</span>
                    <span className={tone.heading}>{a.title}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {page.speakers.length > 0 && (
            <section aria-labelledby="speakers" className={`rounded-[28px] p-6 sm:p-8 ${tone.card}`}>
              <h2 id="speakers" className={`font-display text-2xl font-bold ${tone.heading}`}>Speakers &amp; hosts</h2>
              <ul className="mt-5 grid gap-5 sm:grid-cols-2">
                {page.speakers.map((s, i) => (
                  <li key={i} className="flex gap-4">
                    {s.photoUrl ? (
                      <Image src={s.photoUrl} alt="" width={64} height={64} className="h-16 w-16 shrink-0 rounded-2xl object-cover" />
                    ) : (
                      <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-[var(--accent)] font-display text-lg font-bold text-[var(--on-accent)]">
                        {initials(s.name)}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className={`font-display text-lg font-bold leading-tight ${tone.heading}`}>{s.name}</p>
                      {s.role && <p className={`text-sm ${tone.muted}`}>{s.role}</p>}
                      {s.bio && <p className="mt-2 text-sm leading-relaxed">{s.bio}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {e.format !== "online" && mapQuery && (
            <section aria-labelledby="venue" className={`rounded-[28px] p-6 sm:p-8 ${tone.card}`}>
              <h2 id="venue" className={`font-display text-2xl font-bold ${tone.heading}`}>Getting there</h2>
              <p className={`mt-3 font-semibold ${tone.heading}`}>{e.venueName ?? e.city}</p>
              {e.address && <p className={tone.muted}>{e.address}</p>}
              {e.city && e.venueName && <p className={tone.muted}>{e.city}</p>}
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent)] hover:underline"
              >
                <i className="fa-regular fa-map-location-dot" />
                Open in Maps
              </a>
              {e.format === "hybrid" && (
                <p className={`mt-4 text-sm ${tone.muted}`}>
                  <i className="fa-regular fa-video mr-1.5" />
                  You can also join online: the link is in your ticket email.
                </p>
              )}
            </section>
          )}
          {e.format === "online" && (
            <section className={`rounded-[28px] p-6 sm:p-8 ${tone.card}`}>
              <h2 className={`font-display text-2xl font-bold ${tone.heading}`}>Joining online</h2>
              <p className="mt-3">The link to join is emailed to you when you register.</p>
            </section>
          )}
        </div>
      </main>

      <footer className={`border-t ${tone.rule}`}>
        <div className={`mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs sm:px-6 lg:px-8 ${tone.muted}`}>
          <span>© {now.getFullYear()} {ws.name}</span>
          <Link href="/" className="font-semibold hover:underline">
            Registration by <span className="font-display">iventis</span>
          </Link>
        </div>
      </footer>
    </div>
  );
}
