"use client";

/**
 * <EventBuilder />: the create-event form (UI only, no backend yet).
 * Inputs stay uncontrolled; after each edit the form is read once to derive
 * section ticks, completion, the live preview and readiness.
 */
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import ballroomSetupImg from "@/assets/images/ballroom-setup.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";
import { Toggle } from "@/components/ui/toggle";

type Format = "venue" | "online" | "hybrid";
type Snap = {
  done: Record<string, boolean>;
  pct: number;
  note: string;
  basicsReady: boolean;
  title: string;
  slug: string;
  when: string;
  datechip: string;
  venue: string;
  price: string;
};

const IVY_TEXT = (title: string) =>
  `A day of sharp talks and real conversations with the people building ${title.length < 40 ? title : "the future"}. Come curious, leave connected.`.slice(0, 140);

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

// What the form looks like before anyone types (same as reading the empty form).
const INITIAL: Snap = {
  done: { "s-basics": false, "s-when": false, "s-where": false, "s-tickets": true, "s-details": false, "s-speakers": true, "s-media": true, "s-form": true, "s-publish": false },
  pct: 44,
  note: "5 sections to go",
  basicsReady: false,
  title: "",
  slug: "your-event",
  when: "",
  datechip: "Date",
  venue: "",
  price: "₦15,000",
};

function read(form: HTMLFormElement, format: Format): Snap {
  const val = (sel: string) => (form.querySelector<HTMLInputElement>(sel)?.value ?? "").trim();
  const sections = Array.from(form.querySelectorAll<HTMLElement>("[data-section]"));

  const sectionDone = (sec: HTMLElement): boolean => {
    // the venue is only asked for when the event has a physical location
    const req = Array.from(sec.querySelectorAll<HTMLInputElement>("[data-req]")).filter((f) => !(f.id === "venue" && format === "online"));
    if (!req.length) {
      if (sec.id === "s-publish") return sec.querySelectorAll("input[type=checkbox]:checked").length > 0 && sections.filter((s) => s !== sec).every(sectionDone);
      return true;
    }
    return req.every((f) => f.value.trim() !== "");
  };

  const done: Record<string, boolean> = {};
  for (const sec of sections) done[sec.id] = sectionDone(sec);
  const count = Object.values(done).filter(Boolean).length;
  const left = sections.length - count;

  const d = val('[data-bind="date"]');
  const t = val('[data-bind="time"]');
  const date = d ? new Date(d + "T" + (t || "00:00")) : null;
  const prices = Array.from(form.querySelectorAll<HTMLInputElement>("[data-price]")).filter((i) => i.value !== "").map((i) => Number(i.value));
  const min = prices.length ? Math.min(...prices) : null;
  const title = val('[data-bind="title"]');

  return {
    done,
    pct: Math.round((count / sections.length) * 100),
    note: left === 0 ? "Ready to publish everywhere" : `${left} section${left > 1 ? "s" : ""} to go`,
    basicsReady: done["s-basics"] && done["s-when"] && done["s-where"],
    title,
    slug: slugify(title) || "your-event",
    when: date ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + (t ? " · " + date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "") : "",
    datechip: date ? date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "Date",
    venue: format === "online" ? "Online event" : [val('[data-bind="venue"]'), val('[data-bind="city"]')].filter(Boolean).join(", "),
    price: min === null ? "—" : min === 0 ? "Free" : "₦" + min.toLocaleString("en-NG"),
  };
}

export function EventBuilder() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [snap, setSnap] = useState<Snap>(INITIAL);
  const [format, setFormat] = useState<Format>("venue");
  const [summary, setSummary] = useState("");
  const [tags, setTags] = useState(["product", "startups"]);
  const [tickets, setTickets] = useState([{ id: 0 }]);
  const [agenda, setAgenda] = useState([
    { id: 0, time: "18:00", session: "Doors open & networking" },
    { id: 1, time: "18:45", session: "Keynote" },
  ]);
  const [cover, setCover] = useState<StaticImageData>(ballroomSetupImg);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [edits, setEdits] = useState(0);
  const [saving, setSaving] = useState(false);
  const [ivyBusy, setIvyBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [spy, setSpy] = useState<string | null>(null);
  const nextId = useRef(2);

  const bump = () => setEdits((n) => n + 1);

  // re-read the form after every edit (once the DOM has the new rows/values)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      if (!formRef.current) return;
      setSnap(read(formRef.current, format));
      if (edits > 0) {
        setSaving(true);
        timer = setTimeout(() => setSaving(false), 700);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [edits, format, summary, tickets, agenda]);

  // scrollspy for the section nav
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) if (en.isIntersecting) setSpy(en.target.id);
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    formRef.current?.querySelectorAll("[data-section]").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  function addTag(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    const v = e.currentTarget.value.trim().replace(/,$/, "");
    if (!v) return;
    setTags((t) => [...t, v]);
    e.currentTarget.value = "";
  }

  function addTicket() {
    const id = nextId.current++;
    setTickets((t) => [...t, { id }]);
    setFocusId(id);
  }

  function addSession() {
    const id = nextId.current++;
    setAgenda((a) => [...a, { id, time: "", session: "" }]);
    setFocusId(id);
  }

  // "Write with Ivy" (scripted demo): types a summary from the title
  function ivyWrite() {
    const title = (formRef.current?.querySelector<HTMLInputElement>('[data-bind="title"]')?.value ?? "").trim() || "this event";
    const text = IVY_TEXT(title);
    setIvyBusy(true);
    let i = 0;
    const type = () => {
      setSummary(text.slice(0, ++i));
      bump();
      if (i < text.length) setTimeout(type, 12);
      else setIvyBusy(false);
    };
    type();
  }

  function publish(e: FormEvent) {
    e.preventDefault();
    setPublishing(true);
    setTimeout(() => router.push("/events"), 1200);
  }

  return (
      <form ref={formRef} data-builder="" onSubmit={publish} onInput={bump} onChange={bump} className="px-4 pb-32 pt-8 sm:px-6 lg:px-8 lg:pt-10">
        <div className="mx-auto max-w-[1320px]">
          {/* header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Link href="/events" className="inline-flex items-center gap-2 text-sm font-medium text-ink-500 hover:text-forest-900">
                <i className="fa-regular fa-arrow-left text-xs" />
                Events
              </Link>
              <h1 className="mt-2 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
                Create event
              </h1>
              <p className="mt-1 flex items-center gap-2 text-sm text-ink-500">
                <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-700">
                  Draft
                </span>
                <span data-autosave="">{saving ? "Saving…" : "All changes saved"}</span>
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 xl:hidden">
                <i className="fa-regular fa-eye" />
                Preview
              </button>
              <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
                <i className="fa-regular fa-wand-magic-sparkles text-gold-500" />
                Import from a link
              </button>
            </div>
          </div>
          <div className="mt-8 grid gap-6 lg:grid-cols-[220px_1fr] xl:grid-cols-[220px_1fr_340px]">
            {/* ============ <SectionNav /> ============ */}
            <nav aria-label="Event sections" className="iv-noscroll -mx-4 flex gap-2 overflow-x-auto px-4 lg:sticky lg:top-24 lg:mx-0 lg:flex-col lg:gap-0.5 lg:self-start lg:overflow-visible lg:px-0">
              <a href="#s-basics" data-nav-link="" data-done={String(snap.done["s-basics"])} aria-current={spy === null ? undefined : spy === "s-basics" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Basics
              </a>
              <a href="#s-when" data-nav-link="" data-done={String(snap.done["s-when"])} aria-current={spy === null ? undefined : spy === "s-when" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Date &amp; time
              </a>
              <a href="#s-where" data-nav-link="" data-done={String(snap.done["s-where"])} aria-current={spy === null ? undefined : spy === "s-where" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Location
              </a>
              <a href="#s-tickets" data-nav-link="" data-done={String(snap.done["s-tickets"])} aria-current={spy === null ? undefined : spy === "s-tickets" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Tickets
              </a>
              <a href="#s-details" data-nav-link="" data-done={String(snap.done["s-details"])} aria-current={spy === null ? undefined : spy === "s-details" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Details &amp; agenda
              </a>
              <a href="#s-speakers" data-nav-link="" data-done={String(snap.done["s-speakers"])} aria-current={spy === null ? undefined : spy === "s-speakers" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Speakers
              </a>
              <a href="#s-media" data-nav-link="" data-done={String(snap.done["s-media"])} aria-current={spy === null ? undefined : spy === "s-media" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Media
              </a>
              <a href="#s-form" data-nav-link="" data-done={String(snap.done["s-form"])} aria-current={spy === null ? undefined : spy === "s-form" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Registration form
              </a>
              <a href="#s-publish" data-nav-link="" data-done={String(snap.done["s-publish"])} aria-current={spy === null ? undefined : spy === "s-publish" ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                  <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                </span>
                Publish &amp; sync
              </a>
            </nav>
            {/* ============ form sections ============ */}
            <div className="min-w-0 space-y-6">
              {/* 1. Basics */}
              <section id="s-basics" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Basics
                </h2>
                <p className="text-sm text-ink-500">
                  The essentials every platform asks for.
                </p>
                <div className="mt-6 space-y-5">
                  <div>
                    <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Event title{" "}
                      <span className="text-gold-700">
                        *
                      </span>
                    </label>
                    <input id="title" data-bind="title" data-req="" maxLength={75} placeholder="e.g. Lagos Product Summit 2026" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-lg font-medium text-forest-900 outline-none transition placeholder:font-normal placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    <p className="mt-1.5 text-xs text-ink-500">
                      Eventbrite allows 75 characters, so we keep you inside that.
                    </p>
                  </div>
                  <div className="grid gap-5 @xl:grid-cols-2">
                    <div>
                      <label htmlFor="category" className="mb-1.5 block text-sm font-medium text-forest-900">
                        Category{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <select id="category" data-req="" className="h-12 w-full rounded-xl border border-ink-100 bg-white px-4 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15">
                        <option value="">
                          Choose a category
                        </option>
                        <option>
                          Conference
                        </option>
                        <option>
                          Meetup / networking
                        </option>
                        <option>
                          Workshop / class
                        </option>
                        <option>
                          Concert / performance
                        </option>
                        <option>
                          Party / social
                        </option>
                        <option>
                          Panel / talk
                        </option>
                      </select>
                    </div>
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-forest-900">
                        Format
                      </span>
                      <div data-single="" data-format="" role="radiogroup" aria-label="Format" className="grid h-12 grid-cols-3 rounded-xl bg-paper p-1 text-sm font-semibold">
                        <button type="button" role="radio" aria-checked={format === "venue"} onClick={() => setFormat("venue")} data-value="venue" className="rounded-lg text-ink-500 transition aria-checked:bg-white aria-checked:text-forest-900 aria-checked:shadow-sm">
                          <i className="fa-regular fa-location-dot mr-1.5" />
                          In person
                        </button>
                        <button type="button" role="radio" aria-checked={format === "online"} onClick={() => setFormat("online")} data-value="online" className="rounded-lg text-ink-500 transition aria-checked:bg-white aria-checked:text-forest-900 aria-checked:shadow-sm">
                          <i className="fa-regular fa-video mr-1.5" />
                          Online
                        </button>
                        <button type="button" role="radio" aria-checked={format === "hybrid"} onClick={() => setFormat("hybrid")} data-value="hybrid" className="rounded-lg text-ink-500 transition aria-checked:bg-white aria-checked:text-forest-900 aria-checked:shadow-sm">
                          Hybrid
                        </button>
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="summary" className="text-sm font-medium text-forest-900">
                        Summary{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <button type="button" data-ivy-write="" onClick={ivyWrite} disabled={ivyBusy} className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-800">
                        <i className="fa-solid fa-sparkles text-gold-400" />
                        Write with Ivy
                      </button>
                    </div>
                    <textarea id="summary" data-bind="summary" data-req="" data-count="140" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={140} rows={3} placeholder="One or two lines that make people want to come." className="w-full resize-none rounded-xl border border-ink-100 px-4 py-3 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    <p className="mt-1 text-right text-xs text-ink-500">
                      <span data-count-out="">{summary.length}</span>
                      {" "}/ 140
                    </p>
                  </div>
                  <div>
                    <label htmlFor="tag-input" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Tags
                    </label>
                    <div data-tags="" className="flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
                      {tags.map((t, i) => (
                        <span key={t + i} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
                          {t}
                          <button type="button" data-remove="" onClick={() => setTags(tags.filter((_, j) => j !== i))} aria-label="Remove tag" className="text-brand-500 hover:text-forest-900">
                            <i className="fa-regular fa-xmark text-xs" />
                          </button>
                        </span>
                      ))}
                      <input id="tag-input" data-tag-input="" onKeyDown={addTag} placeholder="Add a tag and press Enter" className="min-w-[160px] flex-1 bg-transparent py-1 text-sm text-forest-900 outline-none placeholder:text-ink-300" />
                    </div>
                  </div>
                </div>
              </section>
              {/* 2. Date & time */}
              <section id="s-when" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Date &amp; time
                </h2>
                <p className="text-sm text-ink-500">
                  Shown in each guest&apos;s local time on platforms that support it.
                </p>
                <div className="mt-6 grid gap-5 @xl:grid-cols-2">
                  <div>
                    <label htmlFor="start-date" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Starts{" "}
                      <span className="text-gold-700">
                        *
                      </span>
                    </label>
                    <div className="grid grid-cols-[1fr_120px] gap-2">
                      <input id="start-date" type="date" data-bind="date" data-req="" className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      <input type="time" data-bind="time" data-req="" defaultValue="18:00" aria-label="Start time" className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="end-date" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Ends
                    </label>
                    <div className="grid grid-cols-[1fr_120px] gap-2">
                      <input id="end-date" type="date" className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      <input type="time" defaultValue="21:00" aria-label="End time" className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="tz" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Time zone
                    </label>
                    <select id="tz" className="h-12 w-full rounded-xl border border-ink-100 bg-white px-4 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15">
                      <option>
                        (GMT+1) West Africa Time · Lagos
                      </option>
                      <option>
                        (GMT+0) London
                      </option>
                      <option>
                        (GMT+3) Nairobi
                      </option>
                      <option>
                        (GMT-5) New York
                      </option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <Toggle initial={false} data-toggle="" className="group flex h-12 w-full items-center justify-between rounded-xl border border-ink-100 px-4 text-left text-forest-900 transition aria-pressed:border-brand-500">
                      <span className="text-sm font-medium">
                        <i className="fa-regular fa-repeat mr-2 text-ink-500" />
                        Repeats
                      </span>
                      <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                      </span>
                    </Toggle>
                  </div>
                </div>
              </section>
              {/* 3. Location */}
              <section id="s-where" data-section="" data-format-target={format} className="@container group/loc scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Location
                </h2>
                <p className="text-sm text-ink-500">
                  Where guests need to be, in person or online.
                </p>
                <div className="mt-6 grid gap-6 @2xl:grid-cols-[1fr_220px]">
                  <div className="space-y-5">
                    <div className="group-data-[format-target=online]/loc:hidden">
                      <label htmlFor="venue" className="mb-1.5 block text-sm font-medium text-forest-900">
                        Venue name{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <div className="relative">
                        <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                        {" "}
                        <input id="venue" data-bind="venue" data-req="" placeholder="Search for a venue" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                    </div>
                    <div className="grid gap-5 @xl:grid-cols-2 group-data-[format-target=online]/loc:hidden">
                      <div>
                        <label htmlFor="addr" className="mb-1.5 block text-sm font-medium text-forest-900">
                          Street address
                        </label>
                        <input id="addr" placeholder="1 Water Corporation Dr" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                      <div>
                        <label htmlFor="city" className="mb-1.5 block text-sm font-medium text-forest-900">
                          City
                        </label>
                        <input id="city" data-bind="city" placeholder="Lagos" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                    </div>
                    <div className="hidden group-data-[format-target=hybrid]/loc:block group-data-[format-target=online]/loc:block">
                      <label htmlFor="link" className="mb-1.5 block text-sm font-medium text-forest-900">
                        Online link{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <div className="relative">
                        <i className="fa-regular fa-video pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                        {" "}
                        <input id="link" type="url" placeholder="https://zoom.us/j/…" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                      <p className="mt-1.5 text-xs text-ink-500">
                        <i className="fa-regular fa-lock mr-1" />
                        Only sent to registered guests, never shown on listings.
                      </p>
                    </div>
                  </div>
                  {/* stylised map */}
                  <div className="relative h-48 overflow-hidden rounded-2xl bg-[#E7EFE9] @2xl:h-auto group-data-[format-target=online]/loc:hidden">
                    <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(#fff_2px,transparent_2px),linear-gradient(90deg,#fff_2px,transparent_2px)] bg-[size:36px_36px] opacity-70" />
                    <div aria-hidden="true" className="absolute -left-6 top-1/2 h-10 w-[140%] -rotate-12 bg-white/90" />
                    <div aria-hidden="true" className="absolute bottom-0 right-6 h-24 w-24 rounded-full bg-[#CFE3F5]" />
                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full text-3xl text-forest-900 drop-shadow">
                      <i className="fa-solid fa-location-dot" />
                    </span>
                    {" "}
                    <span className="absolute bottom-3 left-3 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-forest-900 shadow-sm">
                      Map preview
                    </span>
                  </div>
                </div>
              </section>
              {/* 4. Tickets */}
              <section id="s-tickets" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-forest-900">
                      Tickets
                    </h2>
                    <p className="text-sm text-ink-500">
                      Free, paid or invite-only. Prices sync to every platform.
                    </p>
                  </div>
                  <select aria-label="Currency" className="h-10 rounded-full border border-ink-100 bg-white px-4 text-sm font-medium text-forest-900 outline-none focus:border-brand-500">
                    <option>
                      NGN ₦
                    </option>
                    <option>
                      USD $
                    </option>
                    <option>
                      GBP £
                    </option>
                    <option>
                      KES KSh
                    </option>
                  </select>
                </div>
                <div data-tickets="" className="mt-6 space-y-3">
                  {tickets.map((t) =>
                    t.id === 0 ? (
                      <div key={t.id} data-ticket="" className="iv-ticket grid gap-3 rounded-2xl bg-paper p-4 @lg:grid-cols-[1.4fr_1fr_1fr_auto] @lg:items-end @lg:px-6" style={{ "--r": "10px", "--notch": "50%" }}>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink-500">
                            Ticket name
                          </label>
                          <input data-req="" defaultValue="Early bird" autoFocus={t.id === focusId} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm font-medium text-forest-900 outline-none focus:border-brand-500" />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink-500">
                            Price (₦)
                          </label>
                          <input data-price="" type="number" min="0" defaultValue="15000" className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink-500">
                            Quantity
                          </label>
                          <input type="number" min="1" defaultValue="100" className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                        </div>
                        <button type="button" data-remove-row="" onClick={() => tickets.length > 1 && setTickets(tickets.filter((x) => x.id !== t.id))} aria-label="Remove ticket" className="grid h-11 w-11 place-items-center rounded-lg text-ink-500 hover:bg-white hover:text-forest-900">
                          <i className="fa-regular fa-trash-can" />
                        </button>
                      </div>
                    ) : (
                      <div key={t.id} data-ticket="" className="iv-ticket grid gap-3 rounded-2xl bg-paper p-4 @lg:grid-cols-[1.4fr_1fr_1fr_auto] @lg:items-end @lg:px-6" style={{ "--r": "10px", "--notch": "50%" }}>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink-500">
                            Ticket name
                          </label>
                          <input placeholder="e.g. Standard" autoFocus={t.id === focusId} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm font-medium text-forest-900 outline-none focus:border-brand-500" />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink-500">
                            Price (₦)
                          </label>
                          <input data-price="" type="number" min="0" placeholder="0 = free" className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink-500">
                            Quantity
                          </label>
                          <input type="number" min="1" placeholder="100" className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                        </div>
                        <button type="button" data-remove-row="" onClick={() => tickets.length > 1 && setTickets(tickets.filter((x) => x.id !== t.id))} aria-label="Remove ticket" className="grid h-11 w-11 place-items-center rounded-lg text-ink-500 hover:bg-white hover:text-forest-900">
                          <i className="fa-regular fa-trash-can" />
                        </button>
                      </div>
                    ),
                  )}
                </div>
                <button type="button" data-add-ticket="" onClick={addTicket} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest-900/15 py-3.5 text-sm font-semibold text-forest-900 transition hover:border-brand-400 hover:bg-brand-50/50">
                  <i className="fa-regular fa-plus" />
                  Add ticket type
                </button>
                <div className="mt-6 grid gap-3 @xl:grid-cols-2">
                  <Toggle initial={true} data-toggle="" className="group flex items-center justify-between gap-3 rounded-2xl border border-ink-100 p-4 text-left transition aria-pressed:border-brand-500">
                    <span>
                      <b className="block text-sm text-forest-900">
                        Show tickets left
                      </b>
                      <span className="text-xs text-ink-500">
                        Creates urgency when under 20%
                      </span>
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                  <Toggle initial={false} data-toggle="" className="group flex items-center justify-between gap-3 rounded-2xl border border-ink-100 p-4 text-left transition aria-pressed:border-brand-500">
                    <span>
                      <b className="block text-sm text-forest-900">
                        Absorb platform fees
                      </b>
                      <span className="text-xs text-ink-500">
                        Guests pay the ticket price only
                      </span>
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                </div>
              </section>
              {/* 5. Details & agenda */}
              <section id="s-details" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Details &amp; agenda
                </h2>
                <p className="text-sm text-ink-500">
                  The full story. Formatting carries over to every listing.
                </p>
                <div className="mt-6 overflow-hidden rounded-xl border border-ink-100 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
                  <div className="flex flex-wrap items-center gap-1 border-b border-ink-100 bg-paper px-2 py-1.5 text-ink-500">
                    <button type="button" aria-label="Bold" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-bold" />
                    </button>
                    <button type="button" aria-label="Italic" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-italic" />
                    </button>
                    <button type="button" aria-label="Heading" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-heading" />
                    </button>
                    <span className="mx-1 h-5 w-px bg-ink-100" />
                    <button type="button" aria-label="Bullet list" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-list-ul" />
                    </button>
                    <button type="button" aria-label="Link" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-link-simple" />
                    </button>
                    <button type="button" aria-label="Image" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-image" />
                    </button>
                  </div>
                  <textarea data-req="" rows={6} aria-label="Event description" placeholder="What will guests learn, see or do? Who is it for?" className="block w-full resize-y px-4 py-3 text-forest-900 outline-none placeholder:text-ink-300" />
                </div>
                <h3 className="mt-8 font-display text-lg font-bold text-forest-900">
                  Agenda
                </h3>
                <ol data-agenda="" className="mt-3 space-y-2">
                  {agenda.map((r) => (
                    <li key={r.id} data-agenda-row="" className="grid grid-cols-[96px_1fr_auto] items-center gap-2">
                      <input type="time" defaultValue={r.time} autoFocus={r.id === focusId} aria-label="Time" className="h-11 rounded-lg border border-ink-100 px-2 text-sm text-forest-900 outline-none focus:border-brand-500" />
                      <input defaultValue={r.session} aria-label="Session" className="h-11 min-w-0 rounded-lg border border-ink-100 px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                      <button type="button" data-remove-row="" onClick={() => agenda.length > 1 && setAgenda(agenda.filter((x) => x.id !== r.id))} aria-label="Remove session" className="grid h-11 w-11 place-items-center rounded-lg text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-xmark" />
                      </button>
                    </li>
                  ))}
                </ol>
                <button type="button" data-add-agenda="" onClick={addSession} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
                  <i className="fa-regular fa-plus" />
                  Add session
                </button>
              </section>
              {/* 6. Speakers */}
              <section id="s-speakers" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-forest-900">
                      Speakers &amp; hosts
                    </h2>
                    <p className="text-sm text-ink-500">
                      Optional. Great speakers sell tickets.
                    </p>
                  </div>
                  <button type="button" className="inline-flex items-center gap-2 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-forest-900 hover:bg-paper-200">
                    <i className="fa-regular fa-paper-plane-top" />
                    Request bios by email
                  </button>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-3 @md:grid-cols-3 @2xl:grid-cols-4">
                  <div className="group relative overflow-hidden rounded-2xl bg-paper p-3 text-center">
                    <Image src={peopleP1Img} alt="" className="mx-auto h-20 w-20 rounded-full object-cover" sizes="80px" />
                    <b className="mt-2 block truncate text-sm text-forest-900">
                      Ngozi Eze
                    </b>
                    <span className="block truncate text-xs text-ink-500">
                      Host · Lagos Founders
                    </span>
                  </div>
                  <div className="group relative overflow-hidden rounded-2xl bg-paper p-3 text-center">
                    <Image src={peopleP4Img} alt="" className="mx-auto h-20 w-20 rounded-full object-cover" sizes="80px" />
                    <b className="mt-2 block truncate text-sm text-forest-900">
                      Marco Bianchi
                    </b>
                    <span className="block truncate text-xs text-ink-500">
                      VP Product, Paystack
                    </span>
                  </div>
                  <button type="button" className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-forest-900/15 p-3 text-sm font-semibold text-forest-900 transition hover:border-brand-400 hover:bg-brand-50/50">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-forest-900 text-gold-400">
                      <i className="fa-regular fa-plus" />
                    </span>
                    <span className="mt-2">
                      Add speaker
                    </span>
                  </button>
                </div>
              </section>
              {/* 7. Media */}
              <section id="s-media" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Cover &amp; photos
                </h2>
                <p className="text-sm text-ink-500">
                  We resize your cover for each platform automatically (2160×1080 for Eventbrite, square for Luma).
                </p>
                <div className="relative mt-6 h-56 overflow-hidden rounded-2xl sm:h-72">
                  <Image data-cover="" src={cover} alt="Event cover" className="h-full w-full object-cover" sizes="100vw" />
                  <div className="absolute inset-0 bg-gradient-to-t from-forest-950/60 to-transparent" />
                  <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-forest-900">
                      Cover image
                    </span>
                    <label className="cursor-pointer rounded-full bg-white px-4 py-2 text-sm font-semibold text-forest-900 hover:bg-gold-300">
                      <i className="fa-regular fa-arrows-rotate mr-1.5" />
                      Replace
                      <input type="file" accept="image/*" className="sr-only" />
                    </label>
                  </div>
                </div>
                <p className="mt-5 text-sm font-medium text-forest-900">
                  Or pick from our library
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  <button type="button" data-cover-pick="ballroom-setup" onClick={() => setCover(ballroomSetupImg)} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === ballroomSetupImg ? "ring-brand-500" : "ring-transparent"}`}>
                    <Image src={ballroomSetupImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  </button>
                  <button type="button" data-cover-pick="keynote-screen" onClick={() => setCover(keynoteScreenImg)} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === keynoteScreenImg ? "ring-brand-500" : "ring-transparent"} hover:ring-brand-300`}>
                    <Image src={keynoteScreenImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  </button>
                  <button type="button" data-cover-pick="meetup-audience" onClick={() => setCover(meetupAudienceImg)} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === meetupAudienceImg ? "ring-brand-500" : "ring-transparent"} hover:ring-brand-300`}>
                    <Image src={meetupAudienceImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  </button>
                  <button type="button" data-cover-pick="festival-phones" onClick={() => setCover(festivalPhonesImg)} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === festivalPhonesImg ? "ring-brand-500" : "ring-transparent"} hover:ring-brand-300`}>
                    <Image src={festivalPhonesImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  </button>
                  <button type="button" data-cover-pick="workshop-loft" onClick={() => setCover(workshopLoftImg)} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === workshopLoftImg ? "ring-brand-500" : "ring-transparent"} hover:ring-brand-300`}>
                    <Image src={workshopLoftImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  </button>
                  <button type="button" data-cover-pick="dinner-social" onClick={() => setCover(dinnerSocialImg)} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === dinnerSocialImg ? "ring-brand-500" : "ring-transparent"} hover:ring-brand-300`}>
                    <Image src={dinnerSocialImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  </button>
                </div>
              </section>
              {/* 8. Registration form */}
              <section id="s-form" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Registration form
                </h2>
                <p className="text-sm text-ink-500">
                  What you ask guests on your page. Answers from other platforms are mapped where possible.
                </p>
                <ul className="mt-6 space-y-2">
                  <li className="flex items-center gap-3 rounded-xl bg-paper px-4 py-3 text-sm">
                    <i className="fa-regular fa-lock text-ink-300" />
                    <span className="flex-1 font-medium text-forest-900">
                      Full name
                    </span>
                    <span className="text-xs text-ink-500">
                      Always required
                    </span>
                  </li>
                  <li className="flex items-center gap-3 rounded-xl bg-paper px-4 py-3 text-sm">
                    <i className="fa-regular fa-lock text-ink-300" />
                    <span className="flex-1 font-medium text-forest-900">
                      Email
                    </span>
                    <span className="text-xs text-ink-500">
                      Always required
                    </span>
                  </li>
                  <li>
                    <Toggle initial={true} data-toggle="" className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                      <i className="fa-regular fa-phone text-ink-500" />
                      <span className="flex-1 font-medium text-forest-900">
                        Phone number
                      </span>
                      <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                      </span>
                    </Toggle>
                  </li>
                  <li>
                    <Toggle initial={true} data-toggle="" className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                      <i className="fa-regular fa-building text-ink-500" />
                      <span className="flex-1 font-medium text-forest-900">
                        Company &amp; job title
                      </span>
                      <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                      </span>
                    </Toggle>
                  </li>
                  <li className="flex items-center gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/50 px-4 py-3 text-sm">
                    <i className="fa-regular fa-message-question text-brand-600" />
                    <span className="flex-1 font-medium text-forest-900">
                      “What do you hope to get out of the summit?”
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs text-ink-500">
                      Custom · optional
                    </span>
                  </li>
                </ul>
                <button type="button" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
                  <i className="fa-regular fa-plus" />
                  Add a question
                </button>
              </section>
              {/* 9. Publish & sync */}
              <section id="s-publish" data-section="" className="@container scroll-mt-28 overflow-hidden rounded-[28px] bg-forest-900 p-6 text-white sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold">
                      Publish &amp; sync
                    </h2>
                    <p className="text-sm text-white/60">
                      Choose where this event goes. The extension does the typing.
                    </p>
                  </div>
                  <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium">
                    <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                    Extension connected
                  </span>
                </div>
                <ul className="mt-6 space-y-2.5">
                  <li className="flex items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500">
                      <i className="fa-regular fa-globe" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block text-sm">
                        Your registration page
                      </b>
                      <span className="block truncate text-xs text-white/55">
                        lagos-founders-meetup.iventis.co/
                        <span data-preview="slug">{snap.slug}</span>
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-brand-300">
                      Always on
                    </span>
                  </li>
                  <li>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F05537] text-xs font-bold">
                        eb
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          Eventbrite
                        </b>
                        <span className="text-xs text-white/55">
                          All required fields mapped
                        </span>
                      </span>
                      <input type="checkbox" defaultChecked className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                  <li>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-950 text-xs font-bold ring-1 ring-white/20">
                        lu
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          Luma
                        </b>
                        <span className="text-xs text-white/55">
                          All required fields mapped
                        </span>
                      </span>
                      <input type="checkbox" defaultChecked className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                  <li>
                    <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C40]">
                        <i className="fa-brands fa-meetup" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          Meetup
                        </b>
                        <span className="text-xs text-gold-300">
                          <i className="fa-regular fa-triangle-exclamation mr-1" />
                          Pick which group to post in
                        </span>
                      </span>
                      <select aria-label="Meetup group" className="h-9 rounded-lg bg-white/10 px-2 text-xs text-white outline-none ring-1 ring-white/20">
                        <option className="text-forest-900">
                          Choose group
                        </option>
                        <option className="text-forest-900">
                          Lagos Product People
                        </option>
                        <option className="text-forest-900">
                          Founders Lagos
                        </option>
                      </select>
                      <input type="checkbox" className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                  <li>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#0A66C2]">
                        <i className="fa-brands fa-linkedin-in" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          LinkedIn Events
                        </b>
                        <span className="text-xs text-white/55">
                          Posts from your company page
                        </span>
                      </span>
                      <input type="checkbox" className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                </ul>
                <p className="mt-5 flex items-start gap-2 text-xs text-white/55">
                  <i className="fa-regular fa-shield-check mt-0.5 text-brand-300" />
                  You&apos;ll review each listing in its own tab before it goes live. Registrations from every platform come back to this event.
                </p>
              </section>
            </div>
            {/* ============ <LivePreview /> (xl only) ============ */}
            <aside className="hidden xl:sticky xl:top-24 xl:block xl:self-start">
              <p className="mb-3 text-xs font-bold uppercase tracking-widest text-ink-500">
                Live preview
              </p>
              <div className="overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-forest-900/10">
                <div className="relative h-52">
                  <Image data-cover="" src={cover} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  <div className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/20 to-transparent" />
                  <span className="absolute left-4 top-4 rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950" data-preview="datechip">{snap.datechip}</span>
                  <div className="absolute inset-x-4 bottom-4 text-white">
                    <p className="font-display text-2xl font-bold leading-tight" data-preview="title" data-fallback="Your event title">{snap.title || "Your event title"}</p>
                  </div>
                </div>
                <div className="p-5">
                  <p className="flex items-center gap-2 text-sm text-ink-500">
                    <i className="fa-regular fa-calendar w-4 text-brand-500" />
                    <span data-preview="when" data-fallback="Pick a date">{snap.when || "Pick a date"}</span>
                  </p>
                  <p className="mt-1.5 flex items-center gap-2 text-sm text-ink-500">
                    <i className="fa-regular fa-location-dot w-4 text-brand-500" />
                    <span data-preview="venue" data-fallback="Add a venue">{snap.venue || "Add a venue"}</span>
                  </p>
                  <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-ink-700" data-preview="summary" data-fallback="Your summary will appear here.">{summary.trim() || "Your summary will appear here."}</p>
                  <div className="mt-5 flex items-center justify-between border-t border-dashed border-ink-100 pt-4">
                    <span>
                      <span className="block text-xs text-ink-500">
                        From
                      </span>
                      <b className="font-display text-xl text-forest-900" data-preview="price">{snap.price}</b>
                    </span>
                    <span className="rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white">
                      Register
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-4 rounded-2xl bg-white p-4 ring-1 ring-forest-900/10">
                <p className="text-xs font-bold uppercase tracking-widest text-ink-500">
                  Ready for
                </p>
                <ul className="mt-3 space-y-2 text-sm">
                  <li className="flex items-center justify-between">
                    <span className="text-forest-900">
                      Your page
                    </span>
                    <span data-ready="" className={`text-xs font-semibold ${snap.basicsReady ? "text-brand-600" : "text-ink-500"}`}>{snap.basicsReady ? "Ready" : "Needs basics"}</span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-forest-900">
                      Eventbrite
                    </span>
                    <span data-ready="" className={`text-xs font-semibold ${snap.basicsReady ? "text-brand-600" : "text-ink-500"}`}>{snap.basicsReady ? "Ready" : "Needs basics"}</span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-forest-900">
                      Luma
                    </span>
                    <span data-ready="" className={`text-xs font-semibold ${snap.basicsReady ? "text-brand-600" : "text-ink-500"}`}>{snap.basicsReady ? "Ready" : "Needs basics"}</span>
                  </li>
                </ul>
              </div>
            </aside>
          </div>
        </div>
        {/* ============ <PublishBar /> ============ */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-forest-900/10 bg-white/95 backdrop-blur lg:left-[272px]">
          <div className="mx-auto flex max-w-[1320px] items-center gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-sm">
                <b className="text-forest-900">
                  Listing{" "}
                  <span data-completion="">{snap.pct}</span>
                  % ready
                </b>
                <span className="hidden text-ink-500 sm:inline" data-completion-note="">{snap.note}</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper">
                <div data-completion-bar="" className="h-full rounded-full bg-gradient-to-r from-brand-500 to-gold-400 transition-all duration-500" style={{ width: snap.pct + "%" }} />
              </div>
            </div>
            <button type="button" className="hidden rounded-full px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 transition hover:ring-forest-900/40 sm:block">
              Save draft
            </button>
            <button type="submit" className="inline-flex items-center gap-2 rounded-full bg-gold-400 px-5 py-3 text-sm font-semibold text-forest-950 shadow-gold transition hover:bg-gold-300 sm:px-6">
              {publishing ? (
                <>
                  <i className="fa-regular fa-rotate fa-spin" />
                  Publishing…
                </>
              ) : (
                <>
                  <i className="fa-regular fa-rocket-launch" />
                  Publish &amp; sync
                </>
              )}
            </button>
          </div>
        </div>
      </form>
  );
}
