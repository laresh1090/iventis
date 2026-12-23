"use client";

import Image from "next/image";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Suspense, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { AccountMenu, SessionGuard, WorkspaceBadge } from "@/components/auth/session";
import confettiImg from "@/assets/images/confetti.jpg";
import { browserLabel, useExtensionPresence } from "@/components/app/extension";

type NavItem = { href: string; label: string; icon: string; badge?: string };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Run",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "fa-grid-2" },
      { href: "/events", label: "Events", icon: "fa-calendar-star" },
      { href: "/sync", label: "Platform sync", icon: "fa-arrows-rotate" },
      { href: "/pages", label: "Registration pages", icon: "fa-globe" },
    ],
  },
  {
    group: "Engage",
    items: [
      { href: "/emails", label: "Email follow-ups", icon: "fa-envelope-open-text" },
      { href: "/contacts", label: "Contacts", icon: "fa-address-book" },
    ],
  },
  {
    group: "On the day",
    items: [
      { href: "/checkin", label: "Check-in", icon: "fa-qrcode" },
      { href: "/analytics", label: "Analytics", icon: "fa-chart-mixed" },
    ],
  },
];

/** First path segment decides the active item: /events/new and /events/[id] light up "Events". */
const section = (path: string) => path.split("/")[1] ?? "";

/** In-app chrome: sidebar (drawer on mobile) + sticky top bar around every app page. */
/**
 * The active marker reads the selected segment, which is unknown while the
 * dynamic routes' fallback shell prerenders, so it sits in its own Suspense
 * boundary; the fallback is the same link without aria-current.
 */
function ActiveLink({ href, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const active = useSelectedLayoutSegment() ?? "";
  return <Link href={href} aria-current={section(href) === active ? "page" : undefined} {...rest} />;
}

function NavLink(props: ComponentProps<typeof Link> & { href: string }) {
  return (
    <Suspense fallback={<Link {...props} />}>
      <ActiveLink {...props} />
    </Suspense>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  // the segment below (app)/layout is known at build time, even for /checkin/[eventId]
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("overflow-hidden", open);
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);


  return (
    <>
      <aside id="iv-sidebar" data-open={String(open)} className="fixed inset-y-0 left-0 z-50 flex w-[272px] -translate-x-full flex-col bg-forest-900 text-white transition-transform duration-300 data-[open=true]:translate-x-0 lg:translate-x-0">
        <div className="flex h-[72px] items-center justify-between px-5">
          <Link href="/dashboard" className="flex items-center gap-2.5" aria-label="Iventis dashboard">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950">
              <i className="fa-solid fa-ticket-simple -rotate-12" />
            </span>
            <span className="font-display text-2xl font-bold tracking-tight">iventis</span>
          </Link>
          <button type="button" data-sidebar-close="" onClick={() => setOpen(false)} aria-label="Close menu" className="grid h-9 w-9 place-items-center rounded-lg text-white/60 hover:bg-white/10 lg:hidden">
            <i className="fa-regular fa-xmark text-lg" />
          </button>
        </div>
        {/* workspace switcher */}
        <button type="button" className="mx-4 flex items-center gap-3 rounded-2xl bg-white/[.06] p-2.5 text-left ring-1 ring-white/10 transition hover:bg-white/10">
          <WorkspaceBadge />
          <i className="fa-regular fa-chevron-down text-xs text-white/40" />
        </button>
        <nav className="iv-scroll mt-6 flex-1 space-y-6 overflow-y-auto px-3" aria-label="App">
          {NAV.map((g) => (
            <div key={g.group}>
              <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-[.18em] text-white/30">{g.group}</p>
              <div className="space-y-0.5">
                {g.items.map((it) => (
                  <NavLink key={it.href} href={it.href} onClick={() => setOpen(false)} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-white/65 transition hover:bg-white/[.06] hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white">
                    <i className={`fa-regular ${it.icon} w-5 text-center text-white/45 transition group-hover:text-white group-aria-[current=page]:text-gold-400`} />
                    <span className="flex-1">{it.label}</span>
                    {it.badge && <span className="rounded-full bg-brand-500 px-2 py-0.5 text-[11px] font-bold text-white">{it.badge}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        {/* extension status: asked of the extension in this browser */}
        <ExtensionCard onNavigate={() => setOpen(false)} />
        <div className="border-t border-white/10 p-3">
          <NavLink href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-white/65 hover:bg-white/[.06] hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white">
            <i className="fa-regular fa-gear w-5 text-center text-white/45" />
            Settings
          </NavLink>
          <a href="#" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-white/65 hover:bg-white/[.06] hover:text-white">
            <i className="fa-regular fa-circle-question w-5 text-center text-white/45" />
            Help &amp; docs
          </a>
        </div>
      </aside>
      <div data-sidebar-overlay="" onClick={() => setOpen(false)} className={`fixed inset-0 z-40 ${open ? "" : "hidden "}bg-forest-950/60 backdrop-blur-sm lg:hidden`} />

      <div data-app-shell="" className="min-h-screen lg:pl-[272px]">
        <header className="sticky top-0 z-30 border-b border-forest-900/10 bg-paper/85 backdrop-blur-xl">
          <div className="flex h-[72px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button type="button" data-sidebar-open="" onClick={() => setOpen(true)} aria-label="Open menu" className="grid h-10 w-10 place-items-center rounded-xl text-forest-900 hover:bg-forest-900/5 lg:hidden">
              <i className="fa-regular fa-bars text-lg" />
            </button>
            <label className="relative hidden max-w-md flex-1 md:block">
              <span className="sr-only">Search</span>
              <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
              <input type="search" placeholder="Search events, guests, emails…" className="h-11 w-full rounded-full bg-white pl-11 pr-14 text-sm text-forest-900 outline-none ring-1 ring-forest-900/10 transition placeholder:text-ink-300 focus:ring-2 focus:ring-brand-500" />
              <kbd className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-paper px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-500 ring-1 ring-forest-900/10">Ctrl K</kbd>
            </label>
            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <button type="button" aria-label="Search" className="grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/5 md:hidden">
                <i className="fa-regular fa-magnifying-glass" />
              </button>
              <button type="button" className="hidden items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 sm:inline-flex">
                <i className="fa-solid fa-sparkles text-gold-500" />
                Ask Ivy
              </button>
              <button type="button" aria-label="Notifications" className="relative grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/5">
                <i className="fa-regular fa-bell" />
                <span className="absolute right-2.5 top-2 h-2 w-2 rounded-full bg-gold-400 ring-2 ring-paper" />
              </button>
              <Link href="/events/new" className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-800 sm:px-5">
                <i className="fa-regular fa-plus text-gold-400" />
                <span className="hidden sm:inline">Create event</span>
              </Link>
              <AccountMenu />
            </div>
          </div>
        </header>
        <SessionGuard />
        {children}
      </div>
    </>
  );
}

/**
 * The sidebar's extension card. Asks the extension in this browser whether
 * it's installed and connected (components/app/extension.tsx); leads to the
 * Sync page when it is, and to /extension/connect when it isn't.
 */
function ExtensionCard({ onNavigate }: { onNavigate: () => void }) {
  const found = useExtensionPresence();
  const connected = found.state === "found" && found.connected;
  const title = connected ? "Extension connected" : found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Extension" : "Get the extension";
  const line = connected
    ? `${browserLabel()} · v${found.version}`
    : found.state === "looking"
      ? "Checking this browser…"
      : "List events on other platforms and bring their guests back.";
  return (
    <Link href={connected ? "/sync" : "/extension/connect"} onClick={onNavigate} className="relative mx-4 mb-3 mt-4 block overflow-hidden rounded-2xl">
      <Image src={confettiImg} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" sizes="240px" />
      <div className="relative bg-gradient-to-t from-forest-950/90 to-forest-950/40 p-4">
        <p className="font-display font-bold leading-tight">{title}</p>
        <p className="mt-1 text-xs text-white/60">{line}</p>
        {connected ? (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-brand-300">
            <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
            Live
          </div>
        ) : found.state !== "looking" ? (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-gold-300">
            {found.state === "found" ? "Connect" : "Install"}
            <i className="fa-regular fa-arrow-right" />
          </div>
        ) : null}
      </div>
    </Link>
  );
}
