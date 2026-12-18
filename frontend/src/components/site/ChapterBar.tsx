"use client";

import { useEffect, useRef, useState } from "react";

const CHAPTERS = [
  ["create", "Build"],
  ["sync", "Sync"],
  ["pages", "Pages"],
  ["emails", "Emails"],
  ["contacts", "Contacts"],
  ["day", "On the day"],
  ["team", "Team & Ivy"],
] as const;

/** Features page: sticky chapter pills that follow the section in view. */
export function ChapterBar() {
  const [active, setActive] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    document.querySelectorAll("[data-chapter]").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  // keep the active pill centred in the scrollable bar
  useEffect(() => {
    const nav = navRef.current;
    const a = nav?.querySelector<HTMLAnchorElement>('[aria-current="true"]');
    if (nav && a) nav.scrollLeft = a.offsetLeft - nav.clientWidth / 2 + a.offsetWidth / 2;
  }, [active]);

  return (
    <nav ref={navRef} data-chapters="" aria-label="Jump to chapter" className="iv-noscroll relative mx-auto -mt-7 flex max-w-max gap-1 overflow-x-auto rounded-full bg-white p-1.5 text-sm font-semibold text-forest-900 shadow-lift ring-1 ring-forest-900/10">
      {CHAPTERS.map(([id, label]) => (
        <a key={id} href={`#${id}`} aria-current={active === null ? undefined : active === id} className="shrink-0 rounded-full px-4 py-2 transition hover:bg-paper aria-[current=true]:bg-forest-900 aria-[current=true]:text-white">
          {label}
        </a>
      ))}
    </nav>
  );
}
