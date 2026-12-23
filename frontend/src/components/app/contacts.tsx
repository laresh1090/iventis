"use client";

/**
 * The Contacts page: numbers, segments, the table (search, filters, sort,
 * page numbers, selection), the bulk bar (tag, export), the contact drawer
 * (profile, tags, notes, event history), Add contact and Import.
 *
 * The server renders the first page with the page; after that this component
 * talks to /api/v1/contacts.
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CONTACT_SORTS,
  type ContactDto,
  type ContactPage,
  type ContactSegment,
  type ContactsOverview,
  type ContactSort,
  type ImportContactsResult,
} from "@iventis/backend/schemas/contact";
import { GUEST_SOURCES, type GuestSource } from "@iventis/backend/schemas/guest";
import { FormAlert } from "@/components/auth/auth-forms";
import { Drawer, DrawerClose, DrawerOpen, DrawerScope, DrawerScrim, useDrawer } from "@/components/ui/drawer";
import { Toast, toast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { coverImage } from "@/lib/covers";
import { INPUT, initials, LABEL, SOURCE_PILL, TagChip } from "./people-ui";

type Filters = { q: string; source: GuestSource | ""; eventId: string; segment: ContactSegment; sort: ContactSort; page: number };
type Props = {
  overview: ContactsOverview;
  initial: ContactPage;
  /** The search the page opened with (?q=), already applied to `initial`. */
  initialQuery?: string;
  events: { id: string; title: string }[];
  can: { write: boolean; export: boolean };
};

const FILTER_SOURCES: GuestSource[] = ["page", "eventbrite", "luma", "meetup", "linkedin", "import", "manual"];
const SEGMENT_ICON: Partial<Record<ContactSegment, { className: string; text: string }>> = {
  eventbrite: { className: "bg-[#F05537] text-[10px] text-white", text: "eb" },
};
const number = (n: number) => n.toLocaleString("en-GB");
const queryOf = (f: Filters, extra: Record<string, string> = {}) => {
  const p = new URLSearchParams(extra);
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.source) p.set("source", f.source);
  if (f.eventId) p.set("eventId", f.eventId);
  if (f.segment !== "all") p.set("segment", f.segment);
  p.set("sort", f.sort);
  return p;
};

export function ContactsBoard({ overview: initialOverview, initial, initialQuery = "", events, can }: Props) {
  const [overview, setOverview] = useState(initialOverview);
  const [page, setPage] = useState(initial);
  const [filters, setFilters] = useState<Filters>({ q: initialQuery, source: "", eventId: "", segment: "all", sort: "events", page: 1 });
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reloads, setReloads] = useState(0);
  const first = useRef(true);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, page: 1, ...change }));

  // Load the list whenever the filters change (search waits for a pause in typing).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const query = queryOf(filters, { page: String(filters.page) });
        setPage(await api<ContactPage>(`/contacts?${query}`, { signal: controller.signal }));
        setProblem("");
      } catch (err) {
        if (!controller.signal.aborted) setProblem(err instanceof Error ? err.message : String(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters, reloads]);

  /** After adding, importing or tagging: reload the numbers and the current page. */
  async function changed() {
    setOverview(await api<ContactsOverview>("/contacts/overview"));
    setReloads((n) => n + 1);
  }

  const ids = page.data.map((c) => c.id);
  const allOnPage = ids.length > 0 && ids.every((id) => selected.has(id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <DrawerScope>
      <main className="px-4 pb-28 pt-8 sm:px-6 lg:px-8 lg:pt-10">
        <div className="mx-auto max-w-[1320px]">
          {/* header */}
          <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
                Contacts
              </h1>
              <p className="mt-1 text-ink-500">
                Every guest from every platform, in one list you own. Use it to fill your next event.
              </p>
            </div>
            <div className="flex shrink-0 flex-nowrap items-center gap-2">
              {can.write && (
                <>
                  <DrawerOpen target="import-contacts" className="inline-flex h-12 w-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30 sm:w-auto sm:px-5">
                    <i className="fa-regular fa-file-import" />
                    <span className="sr-only sm:not-sr-only">Import</span>
                  </DrawerOpen>
                  <DrawerOpen target="add-contact" className="inline-flex h-12 w-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30 sm:w-auto sm:px-5">
                    <i className="fa-regular fa-user-plus" />
                    <span className="sr-only sm:not-sr-only">Add contact</span>
                  </DrawerOpen>
                </>
              )}
              <Link href="/emails" className="inline-flex h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-gold-400 px-5 text-sm font-semibold text-forest-950 shadow-gold hover:bg-gold-300">
                <i className="fa-regular fa-paper-plane-top" />
                Invite to an event
              </Link>
            </div>
          </div>
          {/* ============ stats ============ */}
          <dl className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
            <div className="col-span-2 rounded-3xl bg-forest-900 p-5 text-white sm:p-6 lg:col-span-1">
              <dt className="text-sm text-white/60">
                Total contacts
              </dt>
              <dd className="mt-3 font-display text-4xl font-bold">
                {number(overview.total)}
              </dd>
              <dd className="mt-1 text-xs text-brand-300">
                <i className="fa-solid fa-arrow-up text-[10px]" />
                {" "}{number(overview.newThisMonth)} this month
              </dd>
            </div>
            <Stat label="Came back" value={`${Math.round(overview.cameBack.pct)}%`} note="registered for 2+ events" />
            {overview.turnout ? (
              <Stat
                label="Avg. turnout"
                value={`${Math.round(overview.turnout.pct)}%`}
                note={`across ${overview.turnout.events} past ${overview.turnout.events === 1 ? "event" : "events"}`}
              />
            ) : (
              <Stat label="Avg. turnout" value="—" note="shows after check-in" />
            )}
            <Stat label="Email opens" value="—" note="once emails are sent" />
            <Stat
              label="Unsubscribed"
              value={`${Math.round(overview.unsubscribed.pct)}%`}
              note={`${number(overview.unsubscribed.count)} ${overview.unsubscribed.count === 1 ? "person" : "people"}`}
            />
          </dl>
          {/* ============ <Segments /> ============ */}
          <section className="mt-8">
            <div className="flex items-end justify-between">
              <h2 className="text-xl font-bold text-forest-900">
                Segments
              </h2>
            </div>
            <div className="iv-noscroll -mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
              {overview.segments.map((s) => {
                const on = filters.segment === s.key;
                const icon = SEGMENT_ICON[s.key];
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ segment: s.key })}
                    className={`w-[230px] shrink-0 snap-start rounded-[24px] p-5 text-left transition ${on ? "bg-forest-900 text-white" : "bg-white ring-1 ring-forest-900/10 hover:ring-forest-900/30"}`}
                  >
                    <div className="flex h-8 -space-x-2">
                      {icon ? (
                        <span className={`grid h-8 w-8 place-items-center rounded-full font-bold ring-2 ${on ? "ring-forest-900" : "ring-white"} ${icon.className}`}>
                          {icon.text}
                        </span>
                      ) : (
                        s.initials.map((i, n) => (
                          <span key={n} className={`grid h-8 w-8 place-items-center rounded-full bg-gold-100 text-[10px] font-bold text-gold-700 ring-2 ${on ? "ring-forest-900" : "ring-white"}`}>
                            {i}
                          </span>
                        ))
                      )}
                    </div>
                    <p className={`mt-4 font-display text-lg font-bold ${on ? "" : "text-forest-900"}`}>
                      {s.label}
                    </p>
                    <p className={`text-sm ${on ? "text-white/55" : "text-ink-500"}`}>
                      {SEGMENT_NOTE[s.key]}
                      {number(s.count)}
                      {s.key === "all" ? " people" : ""}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
          {/* ============ <ContactsTable /> ============ */}
          <section className="mt-6 rounded-[28px] bg-white p-5 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <label className="relative lg:w-80">
                <span className="sr-only">
                  Search contacts
                </span>
                <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                <input
                  type="search"
                  value={filters.q}
                  onChange={(e) => set({ q: e.target.value })}
                  placeholder="Search name, email or company"
                  className="h-11 w-full rounded-full bg-paper pl-11 pr-4 text-sm text-forest-900 outline-none ring-1 ring-transparent transition placeholder:text-ink-300 focus:bg-white focus:ring-brand-500"
                />
              </label>
              <div className="flex flex-wrap gap-2 text-sm">
                <select aria-label="Source" value={filters.source} onChange={(e) => set({ source: e.target.value as GuestSource | "" })} className="h-11 rounded-full bg-paper px-4 font-medium text-forest-900 outline-none">
                  <option value="">Any source</option>
                  {FILTER_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {GUEST_SOURCES[s]}
                    </option>
                  ))}
                </select>
                <select aria-label="Attended" value={filters.eventId} onChange={(e) => set({ eventId: e.target.value })} className="h-11 max-w-[16rem] rounded-full bg-paper px-4 font-medium text-forest-900 outline-none">
                  <option value="">Any event</option>
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </select>
                <select aria-label="Sort" value={filters.sort} onChange={(e) => set({ sort: e.target.value as ContactSort })} className="h-11 rounded-full bg-paper px-4 font-medium text-forest-900 outline-none">
                  {(Object.entries(CONTACT_SORTS) as [ContactSort, string][]).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {problem && (
              <div className="mt-4">
                <FormAlert>{problem}</FormAlert>
              </div>
            )}
            <div className="iv-scroll -mx-5 mt-5 overflow-x-auto px-5 sm:-mx-7 sm:px-7">
              <table aria-busy={loading} className="w-full min-w-[880px] text-left text-sm transition-opacity aria-busy:opacity-60">
                <thead className="text-xs uppercase tracking-wider text-ink-500">
                  <tr className="border-b border-ink-100">
                    <th className="w-10 pb-3">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        checked={allOnPage}
                        onChange={() =>
                          setSelected((s) => {
                            const next = new Set(s);
                            for (const id of ids) {
                              if (allOnPage) next.delete(id);
                              else next.add(id);
                            }
                            return next;
                          })
                        }
                        className="h-4 w-4 accent-brand-500"
                      />
                    </th>
                    <th className="pb-3 font-medium">Contact</th>
                    <th className="pb-3 font-medium">Events</th>
                    <th className="pb-3 font-medium">First found via</th>
                    <th className="pb-3 font-medium">Tags</th>
                    <th className="pb-3 font-medium">Opens</th>
                    <th className="pb-3">
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {page.data.map((c) => (
                    <tr key={c.id} className="group hover:bg-paper/60">
                      <td className="py-3">
                        <input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="py-3">
                        <DrawerOpen target="contact-drawer" payload={{ id: c.id }} className="flex items-center gap-3 text-left">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">
                            {initials(c.name)}
                          </span>
                          <span className="min-w-0">
                            <b className="block text-forest-900 group-hover:text-brand-700">
                              {c.name}
                            </b>
                            <span className="text-xs text-ink-500">
                              {c.email}
                              {c.company && ` · ${c.company}`}
                            </span>
                          </span>
                        </DrawerOpen>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <b className="font-display text-lg text-forest-900">
                            {c.events}
                          </b>
                          <span className="flex gap-0.5">
                            {Array.from({ length: Math.min(c.events, 5) }, (_, i) => (
                              <i key={i} className="h-2 w-2 rounded-full bg-brand-500" />
                            ))}
                          </span>
                        </div>
                      </td>
                      <td className="py-3">
                        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${SOURCE_PILL[c.firstSource]}`}>
                          {GUEST_SOURCES[c.firstSource]}
                        </span>
                      </td>
                      <td className="py-3">
                        {c.tags.length === 0 ? (
                          <span className="text-xs text-ink-300">No tags</span>
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {c.tags.slice(0, 3).map((t) => (
                              <TagChip key={t} tag={t} />
                            ))}
                            {c.tags.length > 3 && <span className="text-xs text-ink-500">+{c.tags.length - 3}</span>}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-ink-500">
                        —
                        {c.unsubscribed && (
                          <>
                            {" · "}
                            <span className="text-xs">unsubscribed</span>
                          </>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <DrawerOpen target="contact-drawer" payload={{ id: c.id }} aria-label={`Open ${c.name}`} className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                          <i className="fa-regular fa-chevron-right text-xs" />
                        </DrawerOpen>
                      </td>
                    </tr>
                  ))}
                  {page.data.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center">
                        <i className="fa-regular fa-address-book text-3xl text-ink-300" />
                        <p className="mt-3 font-display text-lg font-bold text-forest-900">
                          {overview.total === 0 ? "No contacts yet" : "No contacts match"}
                        </p>
                        <p className="mt-1 text-ink-500">
                          {overview.total === 0
                            ? "Everyone who registers for your events lands here. You can also import a list."
                            : "Try another search, or clear the filters."}
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-ink-500">
                Showing {number(page.data.length)} of {number(page.total)}
              </span>
              <Pages page={page.page} count={page.pageCount} go={(n) => setFilters((f) => ({ ...f, page: n }))} />
            </div>
          </section>
        </div>
      </main>
      {/* ============ <BulkBar /> ============ */}
      {selected.size > 0 && (
        <BulkBar ids={[...selected]} can={can} clear={() => setSelected(new Set())} onChanged={changed} />
      )}
      <DrawerScrim className="fixed inset-0 z-[55] hidden bg-forest-950/50 backdrop-blur-sm" />
      <ContactDrawer canWrite={can.write} onChanged={changed} />
      {can.write && <AddContactDrawer onChanged={changed} />}
      {can.write && <ImportContactsDrawer onChanged={changed} />}
      <Toast initialText="Saved" />
    </DrawerScope>
  );
}

/** "Regulars" card text: "Came to 2+ events · 1,212". */
const SEGMENT_NOTE: Record<ContactSegment, string> = {
  all: "",
  regulars: "Registered for 2+ events · ",
  vip: "Bought a VIP ticket · ",
  eventbrite: "First source · ",
  speakers: "Tagged speaker · ",
  no_shows: "Missed their last event · ",
};

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
      <dt className="text-sm text-ink-500">{label}</dt>
      <dd className="mt-3 whitespace-nowrap font-display text-3xl font-bold text-forest-900 sm:text-4xl lg:text-3xl xl:text-4xl">{value}</dd>
      <dd className="mt-1 text-xs text-ink-500">{note}</dd>
    </div>
  );
}

/** Previous, up to five page numbers around the current one, next. */
function Pages({ page, count, go }: { page: number; count: number; go: (n: number) => void }) {
  const start = Math.max(1, Math.min(page - 2, count - 4));
  const numbers = Array.from({ length: Math.min(5, count) }, (_, i) => start + i);
  return (
    <div className="flex gap-1">
      <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)} className="grid h-9 w-9 place-items-center rounded-full text-forest-900 hover:bg-paper disabled:text-ink-300 disabled:hover:bg-transparent">
        <i className="fa-regular fa-chevron-left text-xs" />
      </button>
      {numbers.map((n) => (
        <button
          key={n}
          type="button"
          aria-current={n === page ? "page" : undefined}
          onClick={() => go(n)}
          className={`h-9 min-w-9 rounded-full px-2 text-sm font-semibold ${n === page ? "bg-forest-900 text-white" : "text-forest-900 hover:bg-paper"}`}
        >
          {n}
        </button>
      ))}
      <button type="button" aria-label="Next page" disabled={page >= count} onClick={() => go(page + 1)} className="grid h-9 w-9 place-items-center rounded-full text-forest-900 hover:bg-paper disabled:text-ink-300 disabled:hover:bg-transparent">
        <i className="fa-regular fa-chevron-right text-xs" />
      </button>
    </div>
  );
}

function BulkBar({ ids, can, clear, onChanged }: { ids: string[]; can: Props["can"]; clear: () => void; onChanged: () => Promise<void> }) {
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState("");

  async function addTag(e: FormEvent) {
    e.preventDefault();
    if (!tag.trim()) return;
    try {
      const { updated } = await api<{ updated: number }>("/contacts/tag", { method: "POST", body: { ids, add: [tag.trim()] } });
      toast(`Tagged ${updated} ${updated === 1 ? "contact" : "contacts"} "${tag.trim()}"`);
      setTag("");
      setTagging(false);
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="fixed inset-x-4 bottom-5 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-full bg-forest-900 py-2 pl-5 pr-2 text-sm text-white shadow-poster lg:left-[272px]">
      <b className="mr-auto">
        {ids.length} selected
      </b>
      {can.write &&
        (tagging ? (
          <form onSubmit={addTag} className="flex items-center gap-1">
            <input
              autoFocus
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              maxLength={30}
              placeholder="Tag name"
              aria-label="Tag name"
              className="h-9 w-32 rounded-full bg-white/10 px-3 text-white outline-none placeholder:text-white/50 focus:ring-2 focus:ring-gold-400"
            />
            <button type="submit" className="rounded-full px-3 py-2 font-semibold text-gold-400 hover:bg-white/10">
              Add
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setTagging(true)} className="rounded-full px-3 py-2 font-medium hover:bg-white/10">
            <i className="fa-regular fa-tag mr-1.5" />
            Tag
          </button>
        ))}
      {can.export && (
        <a href={`/api/v1/contacts/export?ids=${ids.join(",")}`} download className="hidden rounded-full px-3 py-2 font-medium hover:bg-white/10 sm:block">
          <i className="fa-regular fa-arrow-down-to-line mr-1.5" />
          Export
        </a>
      )}
      <Link href="/emails" className="rounded-full bg-gold-400 px-4 py-2 font-semibold text-forest-950 hover:bg-gold-300">
        <i className="fa-regular fa-paper-plane-top mr-1.5" />
        Invite
      </Link>
      <button type="button" aria-label="Clear selection" onClick={clear} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10">
        <i className="fa-regular fa-xmark" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- contact drawer

const DRAWER =
  "fixed inset-y-0 right-0 z-[60] flex w-full max-w-md translate-x-full flex-col overflow-y-auto bg-white shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0";

function ContactDrawer({ canWrite, onChanged }: { canWrite: boolean; onChanged: () => Promise<void> }) {
  const { openId, payload } = useDrawer();
  const open = openId === "contact-drawer";
  return (
    <Drawer id="contact-drawer" aria-label="Contact profile" className={DRAWER}>
      {open && payload.id ? (
        <ContactProfile key={payload.id} id={payload.id} canWrite={canWrite} onChanged={onChanged} />
      ) : null}
    </Drawer>
  );
}

const STATUS_PILL = {
  cancelled: { text: "Cancelled", className: "bg-ink-100 text-ink-500" },
  registered: { text: "Registered", className: "bg-paper text-forest-900" },
  attended: { text: "Attended", className: "bg-brand-50 text-brand-700" },
  missed: { text: "Didn't come", className: "bg-gold-100 text-gold-700" },
};

/** Cancelled, attended or missed (finished events that used check-in), else registered. */
const visit = (h: ContactDto["history"][number]): keyof typeof STATUS_PILL =>
  h.status === "cancelled" ? "cancelled" : h.checkedInAt ? "attended" : h.tracked ? "missed" : "registered";

function ContactProfile({ id, canWrite, onChanged }: { id: string; canWrite: boolean; onChanged: () => Promise<void> }) {
  const [contact, setContact] = useState<ContactDto | null>(null);
  const [problem, setProblem] = useState("");
  const [notes, setNotes] = useState<{ text: string; state: "idle" | "saving" | "saved" }>({ text: "", state: "idle" });
  const [newTag, setNewTag] = useState<string | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    api<ContactDto>(`/contacts/${id}`, { signal: controller.signal })
      .then((c) => {
        setContact(c);
        setNotes({ text: c.notes ?? "", state: "idle" });
        loaded.current = true;
      })
      .catch((err) => !controller.signal.aborted && setProblem(err instanceof Error ? err.message : String(err)));
    return () => controller.abort();
  }, [id]);

  // Notes save themselves 800 ms after the last keystroke.
  useEffect(() => {
    if (!loaded.current || notes.state !== "saving") return;
    const timer = setTimeout(async () => {
      try {
        await api<ContactDto>(`/contacts/${id}`, { method: "PATCH", body: { notes: notes.text } });
        setNotes((n) => ({ ...n, state: "saved" }));
      } catch (err) {
        setProblem(err instanceof Error ? err.message : String(err));
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [id, notes]);

  async function saveTags(tags: string[]) {
    try {
      setContact(await api<ContactDto>(`/contacts/${id}`, { method: "PATCH", body: { tags } }));
      await onChanged();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  }

  if (!contact) {
    return (
      <div className="p-6">
        <div className="flex justify-end">
          <DrawerClose aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-paper text-forest-900 hover:bg-ink-100">
            <i className="fa-regular fa-xmark" />
          </DrawerClose>
        </div>
        {problem ? <FormAlert>{problem}</FormAlert> : <div aria-hidden="true" className="mt-4 h-64 animate-pulse rounded-3xl bg-paper" />}
      </div>
    );
  }

  const latest = contact.history[0];
  const vip = contact.tags.some((t) => t.toLowerCase() === "vip");
  const role = [contact.jobTitle, contact.company].filter(Boolean).join(", ");
  const day = (iso: string | null, tz: string) =>
    iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: tz }).format(new Date(iso)) : "Date to be set";

  return (
    <>
      <div className="relative h-36 shrink-0">
        <Image src={coverImage(latest?.event.cover ?? null)} alt="" fill className="object-cover" sizes="448px" />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/80 to-forest-950/20" />
        <DrawerClose aria-label="Close" className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25">
          <i className="fa-regular fa-xmark" />
        </DrawerClose>
      </div>
      <div className="-mt-12 px-6 pb-6">
        <span className="relative grid h-24 w-24 place-items-center rounded-3xl bg-gold-100 font-display text-3xl font-bold text-gold-700 ring-4 ring-white">
          {initials(contact.name)}
        </span>
        <div className="mt-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold text-forest-900">
              {contact.name}
            </h2>
            {role && <p className="text-sm text-ink-500">{role}</p>}
          </div>
          {vip && <span className="rounded-full bg-gold-100 px-2.5 py-1 text-xs font-bold text-gold-700">VIP</span>}
        </div>
        <div className="mt-4 space-y-1.5 text-sm">
          <p className="flex items-center gap-2.5 break-all text-forest-900">
            <i className="fa-regular fa-envelope w-4 text-ink-500" />
            {contact.email}
          </p>
          {contact.phone && (
            <p className="flex items-center gap-2.5 text-forest-900">
              <i className="fa-regular fa-phone w-4 text-ink-500" />
              {contact.phone}
            </p>
          )}
          {contact.city && (
            <p className="flex items-center gap-2.5 text-forest-900">
              <i className="fa-regular fa-location-dot w-4 text-ink-500" />
              {contact.city}
            </p>
          )}
          {contact.unsubscribed && (
            <p className="flex items-center gap-2.5 text-ink-500">
              <i className="fa-regular fa-bell-slash w-4" />
              Unsubscribed from emails
            </p>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {contact.tags.map((t) => (
            <TagChip key={t} tag={t}>
              {canWrite && (
                <button type="button" aria-label={`Remove tag ${t}`} onClick={() => saveTags(contact.tags.filter((x) => x !== t))} className="-mr-0.5 opacity-60 hover:opacity-100">
                  <i className="fa-regular fa-xmark text-[10px]" />
                </button>
              )}
            </TagChip>
          ))}
          {canWrite &&
            (newTag === null ? (
              <button type="button" onClick={() => setNewTag("")} className="rounded-full border border-dashed border-ink-300 px-2.5 py-1 text-xs font-medium text-ink-500 hover:text-forest-900">
                <i className="fa-regular fa-plus mr-1" />
                Tag
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newTag.trim()) void saveTags([...contact.tags, newTag.trim()]);
                  setNewTag(null);
                }}
              >
                <input
                  autoFocus
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onBlur={() => setNewTag(null)}
                  maxLength={30}
                  aria-label="New tag"
                  placeholder="New tag"
                  className="h-7 w-28 rounded-full border border-ink-300 px-2.5 text-xs text-forest-900 outline-none focus:border-brand-500"
                />
              </form>
            ))}
        </div>
        <dl className="mt-6 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-paper py-3">
            <dd className="font-display text-2xl font-bold text-forest-900">{contact.events}</dd>
            <dt className="text-[11px] text-ink-500">{contact.events === 1 ? "event" : "events"}</dt>
          </div>
          <div className="rounded-2xl bg-paper py-3">
            {contact.turnout.of ? (
              <dd className="font-display text-2xl font-bold text-forest-900">
                {Math.round((contact.turnout.attended / contact.turnout.of) * 100)}%
              </dd>
            ) : (
              <dd className="font-display text-2xl font-bold text-ink-300">—</dd>
            )}
            <dt className="text-[11px] text-ink-500">turnout</dt>
          </div>
          <div className="rounded-2xl bg-paper py-3">
            <dd className="font-display text-2xl font-bold text-ink-300">—</dd>
            <dt className="text-[11px] text-ink-500">opens</dt>
          </div>
        </dl>
        <h3 className="mt-7 font-display text-lg font-bold text-forest-900">
          Event history
        </h3>
        {contact.history.length === 0 ? (
          <p className="mt-2 text-sm text-ink-500">Not registered for an event yet.</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {contact.history.map((h) => {
              const pill = STATUS_PILL[visit(h)];
              return (
                <li key={h.guestId} className="flex items-center gap-3">
                  <Image src={coverImage(h.event.cover)} alt="" width={48} height={48} className="h-12 w-12 rounded-xl object-cover" sizes="48px" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/events/${h.event.slug}`} className="block truncate text-sm font-bold text-forest-900 hover:text-brand-700">
                      {h.event.title}
                    </Link>
                    <span className="text-xs text-ink-500">
                      {day(h.event.startsAt, h.event.timezone)}
                      {h.ticket && ` · ${h.ticket}`}
                      {" · via "}
                      {h.source === "page" ? "your page" : GUEST_SOURCES[h.source]}
                    </span>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pill.className}`}>{pill.text}</span>
                </li>
              );
            })}
          </ol>
        )}
        <div className="mt-7 flex items-baseline justify-between">
          <h3 className="font-display text-lg font-bold text-forest-900">
            Notes
          </h3>
          <span aria-live="polite" className="text-xs text-ink-500">
            {notes.state === "saving" ? "Saving…" : notes.state === "saved" ? "Saved" : ""}
          </span>
        </div>
        <textarea
          rows={3}
          aria-label="Notes"
          placeholder="Add a private note…"
          value={notes.text}
          readOnly={!canWrite}
          maxLength={2000}
          onChange={(e) => setNotes({ text: e.target.value, state: "saving" })}
          className="mt-2 w-full resize-none rounded-xl border border-ink-100 px-3.5 py-3 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
        />
        {problem && <FormAlert>{problem}</FormAlert>}
      </div>
      <div className="sticky bottom-0 mt-auto flex gap-2 border-t border-ink-100 bg-white p-4">
        <a href={`mailto:${contact.email}`} className="flex-1 rounded-full py-3 text-center text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40">
          <i className="fa-regular fa-envelope mr-1.5" />
          Email
        </a>
        <Link href="/emails" className="flex-1 rounded-full bg-forest-900 py-3 text-center text-sm font-semibold text-white hover:bg-forest-800">
          <i className="fa-regular fa-paper-plane-top mr-1.5 text-gold-400" />
          Invite to event
        </Link>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- add and import

function DrawerHead({ title, note }: { title: string; note: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-ink-100 px-6 py-5">
      <div>
        <h2 className="font-display text-2xl font-bold text-forest-900">{title}</h2>
        <p className="text-sm text-ink-500">{note}</p>
      </div>
      <DrawerClose aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 hover:bg-ink-100">
        <i className="fa-regular fa-xmark" />
      </DrawerClose>
    </div>
  );
}

const splitTags = (text: string) => text.split(",").map((t) => t.trim()).filter(Boolean);

function AddContactDrawer({ onChanged }: { onChanged: () => Promise<void> }) {
  const { openId } = useDrawer();
  return (
    <Drawer id="add-contact" aria-label="Add contact" className={DRAWER}>
      <DrawerHead title="Add contact" note="Someone you met who hasn't registered yet." />
      {openId === "add-contact" && <AddContactForm onChanged={onChanged} />}
    </Drawer>
  );
}

function AddContactForm({ onChanged }: { onChanged: () => Promise<void> }) {
  const { close, open } = useDrawer();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ text: string; contactId?: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "");
    setPending(true);
    setErrors({});
    setProblem(null);
    try {
      const contact = await api<ContactDto>("/contacts", {
        method: "POST",
        body: {
          name: text("name"),
          email: text("email"),
          phone: text("phone"),
          company: text("company"),
          jobTitle: text("jobTitle"),
          city: text("city"),
          tags: splitTags(text("tags")),
        },
      });
      await onChanged();
      close();
      toast(`${contact.name} added`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) setErrors(err.fieldErrors);
      else if (err instanceof ApiError && err.code === "contact_exists") setProblem({ text: err.message, contactId: String(err.details?.contactId ?? "") });
      else setProblem({ text: err instanceof Error ? err.message : String(err) });
    } finally {
      setPending(false);
    }
  }

  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div>
      <label htmlFor={`contact-${name}`} className={LABEL}>
        {label}
        {props.required && <span className="text-gold-700"> *</span>}
      </label>
      <input id={`contact-${name}`} name={name} aria-invalid={errors[name] ? true : undefined} className={INPUT} autoComplete="off" {...props} />
      {errors[name] && <p className="mt-1 text-xs font-medium text-[#B42318]">{errors[name]}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4 px-6 py-5">
      {field("name", "Full name", { required: true, maxLength: 120 })}
      {field("email", "Email", { required: true, type: "email", maxLength: 254 })}
      <div className="grid grid-cols-2 gap-3">
        {field("phone", "Phone", { type: "tel", maxLength: 40 })}
        {field("city", "City", { maxLength: 120 })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {field("company", "Company", { maxLength: 120 })}
        {field("jobTitle", "Job title", { maxLength: 120 })}
      </div>
      {field("tags", "Tags", { placeholder: "VIP, fintech" })}
      {problem && (
        <div>
          <FormAlert>{problem.text}</FormAlert>
          {problem.contactId && (
            <button type="button" onClick={() => open("contact-drawer", { id: problem.contactId! })} className="mt-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
              Open their profile
            </button>
          )}
        </div>
      )}
      <div className="mt-auto pt-2">
        <button type="submit" disabled={pending} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
          {pending ? <i className="fa-regular fa-spinner-third animate-spin" /> : <i className="fa-regular fa-user-plus" />}
          Add contact
        </button>
      </div>
    </form>
  );
}

function ImportContactsDrawer({ onChanged }: { onChanged: () => Promise<void> }) {
  const { openId } = useDrawer();
  return (
    <Drawer id="import-contacts" aria-label="Import contacts" className={DRAWER}>
      <DrawerHead title="Import contacts" note="From a spreadsheet or another platform's export." />
      {openId === "import-contacts" && <ImportContactsForm onChanged={onChanged} />}
    </Drawer>
  );
}

function ImportContactsForm({ onChanged }: { onChanged: () => Promise<void> }) {
  const { close } = useDrawer();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [tags, setTags] = useState("");
  const [preview, setPreview] = useState<ImportContactsResult | null>(null);
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);

  async function run(dryRun: boolean, current = file) {
    if (!current) return;
    setPending(true);
    setProblem("");
    try {
      const result = await api<ImportContactsResult>("/contacts/import", {
        method: "POST",
        body: { csv: current.text, tags: splitTags(tags), dryRun },
      });
      if (dryRun) {
        setPreview(result);
      } else {
        await onChanged();
        close();
        toast(`${result.added} new, ${result.updated} updated`);
      }
    } catch (err) {
      setPreview(null);
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  async function pick(chosen: File | undefined) {
    setPreview(null);
    setProblem("");
    if (!chosen) return setFile(null);
    if (chosen.size > 3_000_000) return setProblem("The file is too big. Split it into files under 3 MB.");
    const next = { name: chosen.name, text: await chosen.text() };
    setFile(next);
    await run(true, next);
  }

  const changes = preview ? preview.added + preview.updated : 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(false);
      }}
      className="flex flex-1 flex-col gap-4 px-6 py-5"
    >
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-ink-100 bg-paper px-4 py-8 text-center hover:border-brand-500 focus-within:border-brand-500">
        <i className="fa-regular fa-file-csv text-3xl text-brand-600" />
        <span className="font-semibold text-forest-900">{file ? file.name : "Choose a CSV file"}</span>
        <span className="text-xs text-ink-500">We find Email, Name, Phone, Company, Job title and City by their column names.</span>
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      <div>
        <label htmlFor="import-tags" className={LABEL}>
          Tag everyone in this file
        </label>
        <input id="import-tags" value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => void run(true)} placeholder="e.g. newsletter, 2026" className={INPUT} />
      </div>
      {preview && (
        <div className="rounded-2xl bg-paper p-4 text-sm" aria-live="polite">
          <p className="font-semibold text-forest-900">
            {preview.rows} {preview.rows === 1 ? "row" : "rows"} in the file
          </p>
          <ul className="mt-2 space-y-1 text-ink-500">
            <li><b className="text-brand-700">{preview.added}</b> new {preview.added === 1 ? "contact" : "contacts"}</li>
            {preview.updated > 0 && <li><b className="text-forest-900">{preview.updated}</b> already in your contacts (only empty details are filled in)</li>}
            {preview.skippedCount > 0 && <li><b className="text-[#B42318]">{preview.skippedCount}</b> skipped</li>}
          </ul>
          {preview.skipped.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-forest-900">See skipped rows</summary>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-ink-500">
                {preview.skipped.map((s) => (
                  <li key={s.row}>Row {s.row}: {s.reason}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <FormAlert>{problem}</FormAlert>
      <div className="mt-auto pt-2">
        <button type="submit" disabled={pending || changes === 0} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
          {pending && <i className="fa-regular fa-spinner-third animate-spin" />}
          {changes > 0 ? `Import ${changes} ${changes === 1 ? "contact" : "contacts"}` : "Import contacts"}
        </button>
      </div>
    </form>
  );
}
