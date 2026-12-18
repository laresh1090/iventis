import Link from "next/link";
import { NoSubmitForm } from "@/components/ui/NoSubmitForm";

const COLS: { title: string; links: [string, string][] }[] = [
  {
    title: "Product",
    links: [
      ["Platform sync", "/features#sync"],
      ["Registration pages", "/features#pages"],
      ["Email follow-ups", "/features#emails"],
      ["Contacts", "/features#contacts"],
      ["Check-in & analytics", "/features#day"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About", "/about"],
      ["Pricing", "/pricing"],
      ["Contact", "/contact"],
      ["Book a demo", "/contact?topic=demo"],
    ],
  },
];

const SOCIAL = [
  ["Instagram", "fa-instagram"],
  ["LinkedIn", "fa-linkedin-in"],
  ["Twitter", "fa-twitter"],
];

export function SiteFooter() {
  return (
    <footer className="overflow-hidden bg-white px-4 pb-4">
      <div className="overflow-hidden rounded-[44px] bg-forest-900 px-6 pt-16 text-white sm:px-12">
        <div className="mx-auto grid max-w-site gap-12 sm:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div className="sm:col-span-3 lg:col-span-1">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-gold-400 text-forest-950">
                <i className="fa-solid fa-ticket-simple -rotate-12" />
              </span>
              <span className="font-display text-3xl font-bold">iventis</span>
            </Link>
            <p className="mt-5 max-w-xs text-white/55">The event operating system. Create once, list everywhere, follow up forever.</p>
            <NoSubmitForm className="mt-7 flex max-w-sm rounded-full bg-white/[.07] p-1.5 ring-1 ring-white/10">
              <label htmlFor="news" className="sr-only">Email address</label>
              <input id="news" type="email" placeholder="Get organiser tips" className="min-w-0 flex-1 bg-transparent px-4 text-sm text-white outline-none placeholder:text-white/40" />
              <button className="rounded-full bg-gold-400 px-5 py-2.5 text-sm font-semibold text-forest-950 hover:bg-gold-300">Subscribe</button>
            </NoSubmitForm>
          </div>
          {COLS.map((c) => (
            <div key={c.title}>
              <h4 className="text-sm font-bold uppercase tracking-widest text-brand-300">{c.title}</h4>
              <ul className="mt-5 space-y-3 text-white/65">
                {c.links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="flex items-center gap-2 hover:text-white">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h4 className="text-sm font-bold uppercase tracking-widest text-brand-300">Extension</h4>
            <ul className="mt-5 space-y-3 text-white/65">
              <li>
                <a href="#" className="flex items-center gap-2 hover:text-white"><i className="fa-brands fa-chrome" />Chrome</a>
              </li>
              <li>
                <a href="#" className="flex items-center gap-2 hover:text-white"><i className="fa-brands fa-edge" />Edge</a>
              </li>
            </ul>
            <div className="mt-7 flex gap-2">
              {SOCIAL.map(([label, icon]) => (
                <a key={label} href="#" aria-label={label} className="grid h-10 w-10 place-items-center rounded-full bg-white/[.07] hover:bg-gold-400 hover:text-forest-950">
                  <i className={`fa-brands ${icon}`} />
                </a>
              ))}
            </div>
          </div>
        </div>
        <div className="mx-auto mt-14 flex max-w-site flex-col justify-between gap-2 border-t border-white/10 py-6 text-sm text-white/45 sm:flex-row">
          <p>© 2026 Iventis. All rights reserved.</p>
          <p className="flex gap-6">
            <a href="#" className="hover:text-white">Privacy</a>
            <a href="#" className="hover:text-white">Terms</a>
          </p>
        </div>
        <p aria-hidden="true" className="iv-outline -mb-[0.22em] select-none text-center font-display text-[22vw] font-bold leading-none tracking-tighter">
          iventis
        </p>
      </div>
    </footer>
  );
}
