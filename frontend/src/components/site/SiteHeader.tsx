"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const NAV = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

/** Logged-out header: frosted pill that turns solid after 40px of scroll, plus the mobile menu. */
export function SiteHeader() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const cur = (href: string) => (pathname === href ? ("page" as const) : undefined);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const close = () => setMenuOpen(false);

  return (
    <header data-header="" data-scrolled={String(scrolled)} className="group/h fixed inset-x-0 top-0 z-50 px-4 pt-4 transition-all">
      <div className="mx-auto flex h-16 max-w-site items-center justify-between rounded-full border border-white/10 bg-forest-950/40 pl-5 pr-2 backdrop-blur-xl transition-colors group-data-[scrolled=true]/h:bg-forest-950/90">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Iventis home">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950">
            <i className="fa-solid fa-ticket-simple -rotate-12" />
          </span>
          <span className="font-display text-2xl font-bold tracking-tight text-white">iventis</span>
        </Link>
        <nav className="hidden items-center gap-1 text-[15px] font-medium text-white/70 lg:flex" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={cur(n.href)} className="rounded-full px-4 py-2 transition hover:bg-white/10 hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <Link href="/login" className="hidden rounded-full px-4 py-2 text-[15px] font-medium text-white/80 transition hover:text-white sm:block">
            Sign in
          </Link>
          <Link href="/signup" className="hidden items-center gap-2 rounded-full bg-gold-400 px-5 py-3 text-[15px] font-semibold text-forest-950 transition hover:bg-gold-300 sm:inline-flex">
            Start organising <i className="fa-regular fa-arrow-right text-sm" />
          </Link>
          <button
            type="button"
            data-menu-toggle=""
            aria-expanded={menuOpen}
            aria-label="Menu"
            onClick={() => setMenuOpen((o) => !o)}
            className="group grid h-12 w-12 place-items-center rounded-full text-white hover:bg-white/10 lg:hidden"
          >
            <i className="fa-regular fa-bars text-lg group-aria-expanded:hidden" />
            <i className="fa-regular fa-xmark hidden text-xl group-aria-expanded:block" />
          </button>
        </div>
      </div>
      <div data-mobile-menu="" className={`mx-auto mt-2 ${menuOpen ? "" : "hidden "}max-w-site rounded-3xl border border-white/10 bg-forest-950/95 p-4 backdrop-blur-xl lg:hidden`}>
        <nav className="grid text-lg font-medium text-white" aria-label="Mobile">
          {[{ href: "/", label: "Home" }, ...NAV].map((n) => (
            <Link key={n.href} href={n.href} onClick={close} aria-current={cur(n.href)} className="rounded-2xl px-4 py-3 hover:bg-white/5 aria-[current=page]:text-gold-400">
              {n.label}
            </Link>
          ))}
          <Link href="/login" onClick={close} className="rounded-2xl px-4 py-3 hover:bg-white/5">
            Sign in
          </Link>
        </nav>
        <Link href="/signup" onClick={close} className="mt-3 flex items-center justify-center gap-2 rounded-full bg-gold-400 py-3.5 font-semibold text-forest-950">
          Start organising <i className="fa-regular fa-arrow-right text-sm" />
        </Link>
      </div>
    </header>
  );
}
