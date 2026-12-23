"use client";

/**
 * The guest list on the event page: search, source and status filters,
 * "Show more", Export, the "Add guests" drawer (one person, or a CSV file with
 * a preview before anything is saved) and the "Manage guest" drawer (move to
 * another ticket, cancel, restore).
 *
 * The first page arrives from the server with the page; everything after that
 * talks to /api/v1/events/{id}/guests. After a change, router.refresh() updates
 * the server-rendered parts (registered count, tickets sold).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { GUEST_SOURCES, type GuestDto, type GuestSource, type ImportResult } from "@iventis/backend/schemas/guest";
import { FormAlert } from "@/components/auth/auth-forms";
import { Drawer, DrawerClose, DrawerOpen, DrawerScope, DrawerScrim, useDrawer } from "@/components/ui/drawer";
import { Toast, toast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { INPUT, initials, LABEL, SOURCE_PILL, Tab } from "./people-ui";

type Page = { data: GuestDto[]; nextCursor: string | null; total: number };
type TicketOption = { id: string; name: string; capacity: number | null; sold: number };
type Props = {
  event: { id: string; title: string; timezone: string; open: boolean };
  tickets: TicketOption[];
  initial: Page;
  can: { write: boolean; import: boolean; export: boolean };
};

type GuestStatusFilter = "registered" | "cancelled" | "all";

const PAGE_SIZE = 25;
const FILTER_SOURCES: GuestSource[] = ["page", "own_form", "eventbrite", "luma", "meetup", "linkedin", "manual", "import", "walk_in"];

export function GuestsSection({ event, tickets, initial, can }: Props) {
  const router = useRouter();
  const [page, setPage] = useState(initial);
  const [q, setQ] = useState("");
  const [source, setSource] = useState<GuestSource | "">("");
  const [status, setStatus] = useState<GuestStatusFilter>("registered");
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const filtered = q.trim() !== "" || source !== "" || status !== "registered";
  const first = useRef(true);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: event.timezone });
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: event.timezone });

  const query = (cursor?: string | null) => {
    const p = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (q.trim()) p.set("q", q.trim());
    if (source) p.set("source", source);
    if (status !== "registered") p.set("status", status);
    if (cursor) p.set("cursor", cursor);
    return `/events/${event.id}/guests?${p}`;
  };

  // Search and filter: ask the server 250 ms after the last keystroke; drop stale answers.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        setPage(await api<Page>(query(), { signal: controller.signal }));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- query() only reads q, source and status
  }, [q, source, status]);

  async function showMore() {
    setLoading(true);
    try {
      const next = await api<Page>(query(page.nextCursor));
      setPage((p) => ({ data: [...p.data, ...next.data], nextCursor: next.nextCursor, total: next.total }));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  /** After adding or importing: reload the first page and the server-rendered numbers. */
  async function changed() {
    setPage(await api<Page>(query()));
    router.refresh();
  }

  /** After a change in the Manage drawer: show the new state in place, and refresh the numbers. */
  function replaced(guest: GuestDto) {
    setPage((p) => ({ ...p, data: p.data.map((g) => (g.id === guest.id ? guest : g)) }));
    router.refresh();
  }

  const canAdd = event.open && (can.write || can.import);

  return (
    <DrawerScope>
      <section id="guests" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-forest-900">
              Guests
            </h2>
            <p className="text-sm text-ink-500">
              Everyone registered for this event, from every platform, in one list.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">
            <label className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
              <span className="sr-only">
                Search guests
              </span>
              <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search guests"
                className="h-10 w-full rounded-full bg-paper pl-11 pr-4 text-sm text-forest-900 outline-none ring-1 ring-transparent transition placeholder:text-ink-300 focus:bg-white focus:ring-brand-500"
              />
            </label>
            <select
              aria-label="Filter by source"
              value={source}
              onChange={(e) => setSource(e.target.value as GuestSource | "")}
              className="h-10 rounded-full bg-paper px-4 text-sm font-medium text-forest-900 outline-none"
            >
              <option value="">
                All sources
              </option>
              {FILTER_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {GUEST_SOURCES[s]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value as GuestStatusFilter)}
              className="h-10 rounded-full bg-paper px-4 text-sm font-medium text-forest-900 outline-none"
            >
              <option value="registered">Registered</option>
              <option value="cancelled">Cancelled</option>
              <option value="all">Everyone</option>
            </select>
            {canAdd && (
              <DrawerOpen target="add-guests" className="inline-flex h-10 items-center gap-2 rounded-full bg-gold-400 px-4 text-sm font-semibold text-forest-950 hover:bg-gold-300">
                <i className="fa-regular fa-user-plus" />
                Add guests
              </DrawerOpen>
            )}
            {can.export && (
              <a
                href={`/api/v1/events/${event.id}/guests/export`}
                download
                className="inline-flex h-10 items-center gap-2 rounded-full bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800"
              >
                <i className="fa-regular fa-arrow-down-to-line" />
                Export
              </a>
            )}
          </div>
        </div>
        {problem && (
          <div className="mt-4">
            <FormAlert>{problem}</FormAlert>
          </div>
        )}
        <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
          <table aria-busy={loading} className="w-full min-w-[820px] text-left text-sm transition-opacity aria-busy:opacity-60">
            <thead className="text-xs uppercase tracking-wider text-ink-500">
              <tr className="border-b border-ink-100">
                <th className="pb-3 font-medium">
                  Guest
                </th>
                <th className="pb-3 font-medium">
                  Ticket
                </th>
                <th className="pb-3 font-medium">
                  Source
                </th>
                <th className="pb-3 font-medium">
                  Registered
                </th>
                <th className="pb-3 font-medium">
                  Emails
                </th>
                <th className="pb-3 font-medium">
                  Check-in
                </th>
                {can.write && (
                  <th className="pb-3 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {page.data.map((g) => (
                <tr key={g.id} className={g.status === "cancelled" ? "text-ink-500 [&_b]:text-ink-500" : undefined}>
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">
                        {initials(g.name)}
                      </span>
                      <div className="min-w-0">
                        <b className="block truncate text-forest-900">
                          {g.name}
                        </b>
                        <span className="text-xs text-ink-500">
                          {g.email}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    {g.ticket?.name ?? <span className="text-ink-300">—</span>}
                  </td>
                  <td className="py-3">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${SOURCE_PILL[g.source]}`}>
                      {GUEST_SOURCES[g.source]}
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    {day.format(new Date(g.registeredAt))}
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    <i className="fa-regular fa-envelope mr-1" />
                    None yet
                  </td>
                  <td className="py-3 text-xs">
                    <div className="flex items-center gap-2">
                      {g.status === "cancelled" ? (
                        <span className="whitespace-nowrap rounded-md bg-gold-100 px-2 py-0.5 font-medium text-gold-700">
                          Cancelled
                        </span>
                      ) : g.checkedInAt ? (
                        <span className="whitespace-nowrap rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-700">
                          <i className="fa-solid fa-check mr-1 text-[10px]" />
                          {clock.format(new Date(g.checkedInAt))}
                          {g.checkinGate && ` · ${g.checkinGate}`}
                        </span>
                      ) : (
                        <span className="text-ink-500">
                          Not yet
                        </span>
                      )}
                      <a
                        href={`/t/${g.ticketCode}`}
                        target="_blank"
                        rel="noopener"
                        title="Open their ticket (QR code)"
                        aria-label={`Open ${g.name}'s ticket`}
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-paper hover:text-forest-900"
                      >
                        <i className="fa-regular fa-ticket" />
                      </a>
                    </div>
                  </td>
                  {can.write && (
                    <td className="py-3 text-right">
                      <DrawerOpen
                        target="manage-guest"
                        payload={{ id: g.id }}
                        aria-label={`Manage ${g.name}`}
                        title="Manage"
                        className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper hover:text-forest-900"
                      >
                        <i className="fa-regular fa-ellipsis-vertical" />
                      </DrawerOpen>
                    </td>
                  )}
                </tr>
              ))}
              {page.data.length === 0 && (
                <tr>
                  <td colSpan={can.write ? 7 : 6} className="py-10 text-center">
                    <i className={`fa-regular ${filtered ? "fa-magnifying-glass" : "fa-user-group"} text-3xl text-ink-300`} />
                    <p className="mt-3 font-display text-lg font-bold text-forest-900">
                      {filtered ? "No guests match" : "No guests yet"}
                    </p>
                    <p className="mt-1 text-ink-500">
                      {filtered
                        ? "Try another name or email, or change the filters."
                        : "People who register, or that you add or import, show up here."}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-ink-500">
            Showing {page.data.length} of {page.total}
            {page.nextCursor && (
              <>
                {" · "}
                <button type="button" onClick={showMore} disabled={loading} className="font-semibold text-forest-900 underline-offset-2 hover:underline disabled:opacity-60">
                  Show more
                </button>
              </>
            )}
          </span>
          <Link href="/contacts" className="font-semibold text-brand-600 hover:text-brand-700">
            Open in Contacts{" "}
            <i className="fa-regular fa-arrow-right ml-1 text-xs" />
          </Link>
        </div>
      </section>
      {/* One scrim for both drawers, so it doesn't darken twice. */}
      <DrawerScrim className="fixed inset-0 z-[55] hidden bg-forest-950/50 backdrop-blur-sm" />
      {canAdd && <AddGuestsDrawer event={event} tickets={tickets} can={can} onChanged={changed} />}
      {can.write && <ManageGuestDrawer event={event} tickets={tickets} guests={page.data} onChanged={replaced} />}
      <Toast initialText="Saved" />
    </DrawerScope>
  );
}

// ---------------------------------------------------------------- managing one guest

/**
 * Move a guest to another ticket, cancel their place, or give it back. The
 * guest comes from the rows already on screen (the drawer's payload is the id).
 */
function ManageGuestDrawer({
  event,
  tickets,
  guests,
  onChanged,
}: Pick<Props, "event" | "tickets"> & { guests: GuestDto[]; onChanged: (guest: GuestDto) => void }) {
  const { openId, payload } = useDrawer();
  const guest = openId === "manage-guest" ? guests.find((g) => g.id === payload.id) : undefined;
  return (
    <>
      <Drawer
        id="manage-guest"
        aria-label="Manage guest"
        className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md translate-x-full flex-col overflow-y-auto bg-white shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0"
      >
        {guest && <ManageGuest key={guest.id} event={event} tickets={tickets} guest={guest} onChanged={onChanged} />}
      </Drawer>
    </>
  );
}

function ManageGuest({
  event,
  tickets,
  guest: g,
  onChanged,
}: Pick<Props, "event" | "tickets"> & { guest: GuestDto; onChanged: (guest: GuestDto) => void }) {
  const [ticketId, setTicketId] = useState(g.ticket?.id ?? "none");
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<"" | "move" | "cancel" | "restore">("");
  const [problem, setProblem] = useState("");
  const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: event.timezone });
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: event.timezone });
  const cancelled = g.status === "cancelled";
  const current = g.ticket?.id ?? "none";

  async function run(kind: "move" | "cancel" | "restore") {
    setPending(kind);
    setProblem("");
    try {
      const base = `/events/${event.id}/guests/${g.id}`;
      const next =
        kind === "move"
          ? await api<GuestDto>(base, { method: "PATCH", body: { ticketTypeId: ticketId === "none" ? null : ticketId } })
          : await api<GuestDto>(`${base}/${kind}`, { method: "POST" });
      onChanged(next);
      setConfirming(false);
      setTicketId(next.ticket?.id ?? "none");
      toast(
        kind === "move"
          ? `${next.name} moved to ${next.ticket?.name ?? "no ticket"}`
          : kind === "cancel"
            ? `${next.name}'s place cancelled`
            : `${next.name} is back on the list`,
      );
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setPending("");
    }
  }

  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-right font-medium text-forest-900">{value}</dd>
    </div>
  );

  return (
    <>
      <div className="flex items-start justify-between gap-4 border-b border-ink-100 px-6 py-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold-100 text-sm font-bold text-gold-700">
            {initials(g.name)}
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-bold text-forest-900">{g.name}</h2>
            <p className="truncate text-sm text-ink-500">{g.email}</p>
          </div>
        </div>
        <DrawerClose aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 hover:bg-ink-100">
          <i className="fa-regular fa-xmark" />
        </DrawerClose>
      </div>
      <div className="flex flex-1 flex-col gap-6 px-6 py-5">
        <dl className="divide-y divide-ink-100 text-sm">
          {fact(
            "Status",
            cancelled ? (
              <span className="rounded-md bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-700">
                Cancelled{g.cancelledAt && ` · ${when.format(new Date(g.cancelledAt))}`}
              </span>
            ) : (
              <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Registered</span>
            ),
          )}
          {fact("Ticket", g.ticket?.name ?? "No ticket")}
          {fact("Signed up", `${when.format(new Date(g.registeredAt))} · ${GUEST_SOURCES[g.source]}`)}
          {fact(
            "Check-in",
            g.checkedInAt ? `${clock.format(new Date(g.checkedInAt))}${g.checkinGate ? ` · ${g.checkinGate}` : ""}` : "Not yet",
          )}
          {fact(
            "Their ticket",
            <a href={`/t/${g.ticketCode}`} target="_blank" rel="noopener" className="text-brand-600 hover:text-brand-700">
              Open QR code <i className="fa-regular fa-arrow-up-right-from-square ml-1 text-xs" />
            </a>,
          )}
        </dl>

        {!cancelled && tickets.length > 0 && (
          <div>
            <label htmlFor="manage-ticket" className={LABEL}>
              Move to another ticket
            </label>
            <div className="flex gap-2">
              <select id="manage-ticket" value={ticketId} onChange={(e) => setTicketId(e.target.value)} className={INPUT}>
                {tickets.map((t) => {
                  const left = t.capacity === null ? null : t.capacity - t.sold;
                  const full = left !== null && left <= 0 && t.id !== current;
                  return (
                    <option key={t.id} value={t.id} disabled={full}>
                      {t.name}
                      {t.id === current ? " · current" : left === null ? "" : left <= 0 ? " · sold out" : ` · ${left} left`}
                    </option>
                  );
                })}
                <option value="none">No ticket{current === "none" ? " · current" : ""}</option>
              </select>
              <button
                type="button"
                onClick={() => run("move")}
                disabled={ticketId === current || pending !== ""}
                className="inline-flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-forest-900 px-5 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-40"
              >
                {pending === "move" && <i className="fa-regular fa-spinner-third animate-spin" />}
                Move
              </button>
            </div>
          </div>
        )}

        <FormAlert>{problem}</FormAlert>

        <div className="mt-auto border-t border-ink-100 pt-5">
          {cancelled ? (
            <>
              <p className="text-sm text-ink-500">
                Give {g.name.split(" ")[0]} their place back{g.ticket ? ` on ${g.ticket.name}` : ""}. Their ticket and QR code stay the same.
              </p>
              <button
                type="button"
                onClick={() => run("restore")}
                disabled={pending !== "" || !event.open}
                className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
              >
                {pending === "restore" ? <i className="fa-regular fa-spinner-third animate-spin" /> : <i className="fa-regular fa-arrow-rotate-left" />}
                Restore registration
              </button>
            </>
          ) : confirming ? (
            <div className="rounded-2xl bg-gold-100 p-4 ring-1 ring-gold-300">
              <p className="text-sm font-semibold text-forest-900">Cancel {g.name}&apos;s place?</p>
              <p className="mt-1 text-sm text-ink-700">
                Their place goes back on sale and their QR code stops working at the door.
                {g.checkedInAt && " They have already checked in."} You can restore them later.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => setConfirming(false)} className="h-10 flex-1 rounded-full bg-white text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => run("cancel")}
                  disabled={pending !== ""}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#B42318] text-sm font-semibold text-white hover:bg-[#912018] disabled:opacity-60"
                >
                  {pending === "cancel" && <i className="fa-regular fa-spinner-third animate-spin" />}
                  Yes, cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-paper font-semibold text-[#B42318] hover:bg-ink-100"
            >
              <i className="fa-regular fa-user-xmark" />
              Cancel registration
            </button>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the drawer

function AddGuestsDrawer({
  event,
  tickets,
  can,
  onChanged,
}: Pick<Props, "event" | "tickets" | "can"> & { onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<"one" | "file">(can.write ? "one" : "file");
  const { openId } = useDrawer();
  return (
    <>
      <Drawer
        id="add-guests"
        aria-label="Add guests"
        className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md translate-x-full flex-col overflow-y-auto bg-white shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0"
      >
        <div className="flex items-start justify-between gap-4 border-b border-ink-100 px-6 py-5">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold text-forest-900">
              Add guests
            </h2>
            <p className="truncate text-sm text-ink-500">
              To {event.title}
            </p>
          </div>
          <DrawerClose aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 hover:bg-ink-100">
            <i className="fa-regular fa-xmark" />
          </DrawerClose>
        </div>
        <div className="px-6 pt-5">
          <div role="tablist" className="inline-flex rounded-full bg-paper p-1 text-sm font-semibold">
            {can.write && (
              <Tab on={tab === "one"} onClick={() => setTab("one")}>
                One person
              </Tab>
            )}
            {can.import && (
              <Tab on={tab === "file"} onClick={() => setTab("file")}>
                Import a file
              </Tab>
            )}
          </div>
        </div>
        {/* Remount on every opening, so the forms start empty. */}
        {openId === "add-guests" &&
          (tab === "one" ? (
            <AddOne event={event} tickets={tickets} onChanged={onChanged} />
          ) : (
            <ImportFile event={event} tickets={tickets} onChanged={onChanged} />
          ))}
      </Drawer>
    </>
  );
}

/** Ticket choices; sold-out ones can't be picked. Default: the first with places left. */
function TicketSelect({ id, tickets, label }: { id: string; tickets: TicketOption[]; label: string }) {
  if (tickets.length === 0) return null;
  const left = (t: TicketOption) => (t.capacity === null ? null : t.capacity - t.sold);
  const firstOpen = tickets.find((t) => left(t) === null || left(t)! > 0);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <select id={id} name="ticketTypeId" defaultValue={firstOpen?.id ?? "none"} className={INPUT}>
        {tickets.map((t) => {
          const n = left(t);
          return (
            <option key={t.id} value={t.id} disabled={n !== null && n <= 0}>
              {t.name}
              {n === null ? "" : n <= 0 ? " · sold out" : ` · ${n} left`}
            </option>
          );
        })}
        <option value="none">
          No ticket
        </option>
      </select>
    </div>
  );
}

const ticketValue = (form: FormData) => {
  const v = form.get("ticketTypeId");
  return v === null ? undefined : v === "none" ? null : String(v);
};

function AddOne({ event, tickets, onChanged }: Pick<Props, "event" | "tickets"> & { onChanged: () => Promise<void> }) {
  const { close } = useDrawer();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "");
    setPending(true);
    setProblem("");
    setErrors({});
    try {
      const guest = await api<GuestDto>(`/events/${event.id}/guests`, {
        method: "POST",
        body: {
          name: text("name"),
          email: text("email"),
          phone: text("phone"),
          company: text("company"),
          jobTitle: text("jobTitle"),
          ticketTypeId: ticketValue(form),
          source: text("source"),
        },
      });
      await onChanged();
      close();
      toast(`${guest.name} added`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) setErrors(err.fieldErrors);
      else setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div>
      <label htmlFor={`guest-${name}`} className={LABEL}>
        {label}
        {props.required && <span className="text-gold-700"> *</span>}
      </label>
      <input
        id={`guest-${name}`}
        name={name}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `guest-${name}-error` : undefined}
        className={INPUT}
        {...props}
      />
      {errors[name] && (
        <p id={`guest-${name}-error`} className="mt-1 text-xs font-medium text-[#B42318]">
          {errors[name]}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4 px-6 py-5">
      {field("name", "Full name", { required: true, autoComplete: "off", maxLength: 120 })}
      {field("email", "Email", { required: true, type: "email", autoComplete: "off", maxLength: 254 })}
      <div className="grid grid-cols-2 gap-3">
        {field("phone", "Phone", { type: "tel", maxLength: 40 })}
        {field("company", "Company", { maxLength: 120 })}
      </div>
      {field("jobTitle", "Job title", { maxLength: 120 })}
      <TicketSelect id="guest-ticket" tickets={tickets} label="Ticket" />
      <div>
        <label htmlFor="guest-source" className={LABEL}>
          How they signed up
        </label>
        <select id="guest-source" name="source" defaultValue="manual" className={INPUT}>
          <option value="manual">Added by you</option>
          <option value="walk_in">Walk-in</option>
          <option value="eventbrite">Eventbrite</option>
          <option value="luma">Luma</option>
          <option value="meetup">Meetup</option>
          <option value="linkedin">LinkedIn</option>
        </select>
      </div>
      <FormAlert>{problem}</FormAlert>
      <div className="mt-auto pt-2">
        <button type="submit" disabled={pending} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
          {pending ? <i className="fa-regular fa-spinner-third animate-spin" /> : <i className="fa-regular fa-user-plus" />}
          Add guest
        </button>
      </div>
    </form>
  );
}

const SAMPLE_CSV =
  "data:text/csv;charset=utf-8," +
  encodeURIComponent("Name,Email,Phone,Company,Job title,Ticket\r\nAmara Okafor,amara@example.com,+234 803 555 0142,Paystack,Head of Growth,VIP\r\n");

const COLUMN_LABEL: Record<keyof ImportResult["columns"], string> = {
  email: "Email",
  name: "Name",
  firstName: "First name",
  lastName: "Last name",
  phone: "Phone",
  company: "Company",
  jobTitle: "Job title",
  city: "City",
  ticket: "Ticket",
};

function ImportFile({ event, tickets, onChanged }: Pick<Props, "event" | "tickets"> & { onChanged: () => Promise<void> }) {
  const { close } = useDrawer();
  const formRef = useRef<HTMLFormElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);

  const options = () => {
    const form = new FormData(formRef.current!);
    return { ticketTypeId: ticketValue(form), source: String(form.get("source") ?? "import") };
  };

  async function run(dryRun: boolean, current = file) {
    if (!current) return;
    setPending(true);
    setProblem("");
    try {
      const result = await api<ImportResult>(`/events/${event.id}/guests/import`, {
        method: "POST",
        body: { csv: current.text, dryRun, ...options() },
      });
      if (dryRun) {
        setPreview(result);
      } else {
        await onChanged();
        close();
        toast(`${result.added} ${result.added === 1 ? "guest" : "guests"} imported`);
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
    if (chosen.size > 3_000_000) {
      setFile(null);
      return setProblem("The file is too big. Split it into files under 3 MB.");
    }
    const next = { name: chosen.name, text: await chosen.text() };
    setFile(next);
    await run(true, next);
  }

  const found = preview
    ? (Object.entries(preview.columns) as [keyof ImportResult["columns"], string | null][]).filter(([, h]) => h)
    : [];

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        void run(false);
      }}
      onChange={(e) => {
        // Changing the ticket or source re-checks the file.
        if ((e.target as HTMLElement).tagName === "SELECT") void run(true);
      }}
      className="flex flex-1 flex-col gap-4 px-6 py-5"
    >
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-ink-100 bg-paper px-4 py-8 text-center hover:border-brand-500 focus-within:border-brand-500">
        <i className="fa-regular fa-file-csv text-3xl text-brand-600" />
        <span className="font-semibold text-forest-900">
          {file ? file.name : "Choose a CSV file"}
        </span>
        <span className="text-xs text-ink-500">
          Exports from Eventbrite, Luma or any spreadsheet. We find the columns by their names.
        </span>
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      <a href={SAMPLE_CSV} download="iventis-guests-sample.csv" className="-mt-2 text-xs font-semibold text-brand-600 hover:text-brand-700">
        <i className="fa-regular fa-arrow-down-to-line mr-1" />
        Download a sample file
      </a>
      <TicketSelect id="import-ticket" tickets={tickets} label="Ticket for rows without one" />
      <div>
        <label htmlFor="import-source" className={LABEL}>
          Where is this file from?
        </label>
        <select id="import-source" name="source" defaultValue="import" className={INPUT}>
          <option value="import">A spreadsheet</option>
          <option value="eventbrite">Eventbrite</option>
          <option value="luma">Luma</option>
          <option value="meetup">Meetup</option>
          <option value="linkedin">LinkedIn</option>
        </select>
      </div>

      {preview && (
        <div className="rounded-2xl bg-paper p-4 text-sm" aria-live="polite">
          <p className="font-semibold text-forest-900">
            {preview.rows} {preview.rows === 1 ? "row" : "rows"} in the file
          </p>
          <ul className="mt-2 space-y-1 text-ink-500">
            <li>
              <b className="text-brand-700">{preview.added}</b> will be added
              {preview.newContacts > 0 && ` (${preview.newContacts} new to your contacts)`}
            </li>
            {preview.alreadyRegistered > 0 && (
              <li>
                <b className="text-forest-900">{preview.alreadyRegistered}</b> already on the list
              </li>
            )}
            {preview.skippedCount > 0 && (
              <li>
                <b className="text-[#B42318]">{preview.skippedCount}</b> skipped
              </li>
            )}
          </ul>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {found.map(([field, header]) => (
              <span key={field} title={`From the column "${header}"`} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-forest-900 ring-1 ring-ink-100">
                <i className="fa-regular fa-check mr-1 text-brand-600" />
                {COLUMN_LABEL[field]}
              </span>
            ))}
          </div>
          {preview.skipped.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-forest-900">
                See skipped rows
              </summary>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-ink-500">
                {preview.skipped.map((s) => (
                  <li key={s.row}>
                    Row {s.row}: {s.reason}
                  </li>
                ))}
                {preview.skippedCount > preview.skipped.length && <li>and {preview.skippedCount - preview.skipped.length} more</li>}
              </ul>
            </details>
          )}
        </div>
      )}
      <FormAlert>{problem}</FormAlert>
      <div className="mt-auto pt-2">
        <button
          type="submit"
          disabled={pending || !preview || preview.added === 0}
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
        >
          {pending && <i className="fa-regular fa-spinner-third animate-spin" />}
          {preview && preview.added > 0
            ? `Import ${preview.added} ${preview.added === 1 ? "guest" : "guests"}`
            : "Import guests"}
        </button>
      </div>
    </form>
  );
}
