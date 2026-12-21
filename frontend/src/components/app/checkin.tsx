"use client";

/**
 * The check-in desk: scanner, result card, find-by-name, walk-ins and the live
 * numbers, for one event.
 *
 * Offline: the guest list ("roster") and unsent scans live on the phone
 * (lib/door-store.ts). A scan made with no connection is judged from the
 * roster, shown at once, queued, and sent when the connection is back; the
 * server's answer then wins, and anything that came out differently (say, the
 * same ticket used at another gate first) is listed under "Needs a look".
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ticketCodeFrom, type CheckinStats, type Roster, type RosterGuest, type ScanOutcome } from "@iventis/backend/schemas/checkin";
import { FormAlert } from "@/components/auth/auth-forms";
import { initials, INPUT, LABEL } from "@/components/app/people-ui";
import { useQrCamera } from "@/components/app/qr-camera";
import { api, ApiError } from "@/lib/api";
import { fingerprint, load, mergeRoster, save, scanKey, type QueuedScan, type StoredRoster } from "@/lib/door-store";

export type DeskEvent = { id: string; slug: string; title: string; timezone: string; startsAt: string | null };
type Props = {
  event: DeskEvent;
  events: DeskEvent[];
  tickets: { id: string; name: string }[];
  initialStats: CheckinStats;
  me: string;
  can: { walkIn: boolean; addStaff: boolean };
};

type Shown = {
  state: "ok" | "dupe" | "bad";
  label: string;
  name: string;
  meta: string;
  guestId?: string;
  /** Set when this phone checked the guest in, so it can be undone. */
  undoKey?: string;
};

const C = 2 * Math.PI * 52;
const GATES = ["Gate A", "Gate B", "Gate C", "Gate D", "Main door", "VIP door"];
const STATS_EVERY = 5_000;
const ROSTER_EVERY = 30_000;
const SYNC_EVERY = 10_000;

export function CheckinDesk({ event, events, tickets, initialStats, me, can }: Props) {
  const router = useRouter();
  const tz = event.timezone;
  const clock = useMemo(() => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }), [tz]);
  const shortClock = useMemo(() => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: false }), [tz]);

  const [stats, setStats] = useState(initialStats);
  const [roster, setRoster] = useState<StoredRoster | null>(null);
  const [queue, setQueue] = useState<QueuedScan[]>([]);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [attention, setAttention] = useState<string[]>([]);
  const [shown, setShown] = useState<Shown | null>(null);
  const [gate, setGateState] = useState("Gate A");
  const [doorMode, setDoorMode] = useState(false);
  const [busy, setBusy] = useState(false);

  const rosterKey = `roster:${event.id}`;
  const queueKey = `queue:${event.id}`;
  const rosterRef = useRef(roster);
  const queueRef = useRef(queue);
  useEffect(() => {
    rosterRef.current = roster;
  }, [roster]);

  const byHash = useMemo(() => new Map((roster?.guests ?? []).map((g) => [g.codeHash, g])), [roster]);
  const byId = useMemo(() => new Map((roster?.guests ?? []).map((g) => [g.id, g])), [roster]);

  // ------------------------------------------------------------ storage helpers

  const putQueue = useCallback(
    (next: QueuedScan[]) => {
      queueRef.current = next;
      setQueue(next);
      void save(queueKey, next);
    },
    [queueKey],
  );

  /** Puts guests the server (or this phone) just changed into the roster. */
  const patchRoster = useCallback(
    (changed: RosterGuest[]) => {
      if (changed.length === 0) return;
      setRoster((current) => {
        const next = mergeRoster(current ?? undefined, { asOf: current?.asOf ?? new Date(0).toISOString(), full: false, guests: changed });
        void save(rosterKey, next);
        return next;
      });
    },
    [rosterKey],
  );

  /** Wraps an API call: a network failure means "offline" (status 0). */
  const call = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      const out = await fn();
      setOnline(true);
      return out;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        setOnline(false);
        return null;
      }
      throw err;
    }
  }, []);

  const refreshStats = useCallback(async () => {
    const next = await call(() => api<CheckinStats>(`/events/${event.id}/checkin/stats`)).catch(() => null);
    if (next) setStats(next);
  }, [call, event.id]);

  const refreshRoster = useCallback(async () => {
    const since = rosterRef.current?.asOf;
    const reply = await call(() =>
      api<Roster>(`/events/${event.id}/checkin/roster${since ? `?since=${encodeURIComponent(since)}` : ""}`),
    ).catch(() => null);
    if (!reply) return;
    setRoster((current) => {
      const next = mergeRoster(current ?? undefined, reply);
      void save(rosterKey, next);
      return next;
    });
  }, [call, event.id, rosterKey]);

  /** Sends every queued scan; the server's answers replace what the phone guessed. */
  const sync = useCallback(async () => {
    const pending = queueRef.current;
    if (pending.length === 0) return;
    setSyncing(true);
    try {
      const batch = pending.slice(0, 200);
      const reply = await call(() =>
        api<{ results: ScanOutcome[] }>(`/events/${event.id}/checkin/scans`, {
          method: "POST",
          body: { scans: batch.map(({ key, code, guestId, scannedAt, gate }) => ({ key, code, guestId, scannedAt, gate })) },
        }),
      );
      if (!reply) return;
      const sent = new Set(batch.map((s) => s.key));
      putQueue(queueRef.current.filter((s) => !sent.has(s.key)));
      patchRoster(reply.results.flatMap((r) => (r.guest ? [r.guest] : [])));
      const notes: string[] = [];
      for (const r of reply.results) {
        const local = batch.find((s) => s.key === r.key)!;
        const who = r.guest?.name ?? local.name ?? "A ticket";
        if (local.local === "checked_in" && r.result === "already_in" && r.firstCheckin) {
          notes.push(`${who} had already been checked in at ${r.firstCheckin.gate ?? "another door"}, ${clock.format(new Date(r.firstCheckin.at))}.`);
        } else if (r.result === "not_found") {
          notes.push(`A ticket scanned at ${clock.format(new Date(local.scannedAt))} isn't valid for this event.`);
        } else if (r.result === "other_event") {
          notes.push(`A ticket scanned at ${clock.format(new Date(local.scannedAt))} is for ${r.otherEvent?.title ?? "another event"}.`);
        } else if (r.result === "cancelled" && local.local !== "cancelled") {
          notes.push(`${who}'s registration was cancelled.`);
        } else if (r.result === "checked_in" && local.local === "unknown") {
          notes.push(`${who} was on the list after all, and is now checked in.`);
        }
      }
      if (notes.length) setAttention((a) => [...notes, ...a].slice(0, 20));
      void refreshStats();
    } catch {
      // A server error: keep the queue and try again on the next round.
    } finally {
      setSyncing(false);
    }
  }, [call, clock, event.id, patchRoster, putQueue, refreshStats]);

  // ------------------------------------------------------------ start-up and timers

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [storedRoster, storedQueue] = await Promise.all([load<StoredRoster>(rosterKey), load<QueuedScan[]>(queueKey)]);
      if (!alive) return;
      const savedGate = localStorage.getItem("iventis-gate");
      if (savedGate) setGateState(savedGate);
      setOnline(navigator.onLine);
      if (storedRoster) setRoster(storedRoster);
      rosterRef.current = storedRoster ?? null;
      if (storedQueue?.length) putQueue(storedQueue);
      await refreshRoster();
      await sync();
    })();
    return () => {
      alive = false;
    };
  }, [putQueue, queueKey, refreshRoster, rosterKey, sync]);

  useEffect(() => {
    const visible = () => document.visibilityState === "visible";
    const statsTimer = setInterval(() => visible() && void refreshStats(), STATS_EVERY);
    const rosterTimer = setInterval(() => visible() && void refreshRoster(), ROSTER_EVERY);
    const syncTimer = setInterval(() => void sync(), SYNC_EVERY);
    const back = () => {
      setOnline(true);
      void sync().then(refreshRoster).then(refreshStats);
    };
    const gone = () => setOnline(false);
    window.addEventListener("online", back);
    window.addEventListener("offline", gone);
    return () => {
      clearInterval(statsTimer);
      clearInterval(rosterTimer);
      clearInterval(syncTimer);
      window.removeEventListener("online", back);
      window.removeEventListener("offline", gone);
    };
  }, [refreshRoster, refreshStats, sync]);

  const setGate = (value: string) => {
    setGateState(value);
    localStorage.setItem("iventis-gate", value);
  };

  // ------------------------------------------------------------ scanning

  const describe = useCallback(
    (g: RosterGuest | null) => (g ? [g.ticket ?? "No ticket type", g.company].filter(Boolean).join(" · ") : ""),
    [],
  );

  /** Shows the server's answer to one scan. */
  const showOutcome = useCallback(
    (r: ScanOutcome, key: string) => {
      const g = r.guest;
      switch (r.result) {
        case "checked_in":
          setShown({ state: "ok", label: "Checked in", name: g!.name, meta: describe(g), guestId: g!.id, undoKey: key });
          break;
        case "already_in": {
          const first = r.firstCheckin;
          const where = first ? ` at ${clock.format(new Date(first.at))}${first.gate ? ` · ${first.gate}` : ""}` : "";
          setShown({ state: "dupe", label: "Already in", name: g!.name, meta: `Already checked in${where}`, guestId: g!.id });
          break;
        }
        case "cancelled":
          setShown({ state: "bad", label: "Cancelled", name: g?.name ?? "Cancelled ticket", meta: "This registration was cancelled. Check with an organiser." });
          break;
        case "other_event":
          setShown({ state: "bad", label: "Wrong event", name: "Ticket for another event", meta: r.otherEvent?.title ?? "This QR code is for a different event" });
          break;
        default:
          setShown({ state: "bad", label: "Not valid", name: "Ticket not found", meta: "This QR code isn't a ticket for this event" });
      }
    },
    [clock, describe],
  );

  /**
   * One scan, from the camera, the search box or the guest list. Online: the
   * server decides. Offline (or if the request fails on the network): the
   * roster decides, and the scan waits in the queue.
   */
  const submit = useCallback(
    async (input: { code?: string; guestId?: string }) => {
      const item = { key: scanKey(), ...input, scannedAt: new Date().toISOString(), gate };
      const hash = input.code ? await fingerprint(input.code) : null;
      const known = input.guestId ? byId.get(input.guestId) : hash ? byHash.get(hash) : undefined;

      const reply = online
        ? await call(() =>
            api<{ results: ScanOutcome[] }>(`/events/${event.id}/checkin/scans`, { method: "POST", body: { scans: [item] } }),
          ).catch((err: unknown) => {
            setShown({ state: "bad", label: "Couldn't check", name: "Something went wrong", meta: err instanceof Error ? err.message : "Try again." });
            return undefined;
          })
        : null;
      if (reply === undefined) return;
      if (reply) {
        const r = reply.results[0]!;
        if (r.guest) patchRoster([r.guest]);
        showOutcome(r, item.key);
        void refreshStats();
        return;
      }

      // Offline: judge from the roster, keep the scan for later.
      let local: QueuedScan["local"] = "unknown";
      if (known?.status === "cancelled") local = "cancelled";
      else if (known?.checkedInAt) local = "already_in";
      else if (known) local = "checked_in";
      putQueue([...queueRef.current, { ...item, gate, local, name: known?.name ?? null }]);
      const later = "Saved on this phone · will sync";
      if (local === "checked_in") {
        patchRoster([{ ...known!, checkedInAt: item.scannedAt, gate }]);
        setShown({ state: "ok", label: "Checked in", name: known!.name, meta: `${describe(known!)} · ${later}`, guestId: known!.id, undoKey: item.key });
      } else if (local === "already_in") {
        const at = clock.format(new Date(known!.checkedInAt!));
        setShown({ state: "dupe", label: "Already in", name: known!.name, meta: `Already checked in at ${at}${known!.gate ? ` · ${known!.gate}` : ""}`, guestId: known!.id });
      } else if (local === "cancelled") {
        setShown({ state: "bad", label: "Cancelled", name: known!.name, meta: "This registration was cancelled. Check with an organiser." });
      } else {
        setShown({
          state: "bad",
          label: "Not on the list",
          name: "Ticket not found",
          meta: hash === null && input.code ? "Can't check tickets offline on this connection · will check when back online" : "Not on this phone's guest list · will check again when back online",
        });
      }
    },
    [byHash, byId, call, clock, describe, event.id, gate, online, patchRoster, putQueue, refreshStats, showOutcome],
  );

  // The camera sees the same code many times a second: act on a code once every 3 seconds.
  const lastSeen = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const onCameraCode = useCallback(
    (text: string) => {
      const now = Date.now();
      if (text === lastSeen.current.text && now - lastSeen.current.at < 3_000) return;
      lastSeen.current = { text, at: now };
      navigator.vibrate?.(60);
      const code = ticketCodeFrom(text);
      if (!code) {
        setShown({ state: "bad", label: "Not valid", name: "Not an Iventis ticket", meta: "This QR code isn't a ticket" });
        return;
      }
      void submit({ code });
    },
    [submit],
  );
  const { videoRef, state: cameraState, start: startCamera, stop: stopCamera } = useQrCamera(onCameraCode);

  const undo = async () => {
    if (!shown?.undoKey || !shown.guestId) return;
    const guest = byId.get(shown.guestId);
    // Still on this phone: just forget the scan.
    if (queueRef.current.some((s) => s.key === shown.undoKey)) {
      putQueue(queueRef.current.filter((s) => s.key !== shown.undoKey));
      if (guest) patchRoster([{ ...guest, checkedInAt: null, gate: null }]);
      setShown({ state: "bad", label: "Check-in undone", name: shown.name, meta: "Scan the right ticket when ready" });
      return;
    }
    setBusy(true);
    try {
      const r = await call(() =>
        api<ScanOutcome>(`/events/${event.id}/checkin/undo`, { method: "POST", body: { key: scanKey(), guestId: shown.guestId, gate } }),
      );
      if (!r) {
        setShown({ ...shown, meta: "Undo needs a connection. Try again in a moment." });
        return;
      }
      if (r.guest) patchRoster([r.guest]);
      setShown({ state: "bad", label: "Check-in undone", name: shown.name, meta: "Scan the right ticket when ready" });
      void refreshStats();
    } catch (err) {
      setShown({ ...shown, meta: err instanceof Error ? err.message : "Couldn't undo." });
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------------------------------ door mode

  useEffect(() => {
    const onChange = () => !document.fullscreenElement && setDoorMode(false);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleDoorMode = () => {
    if (doorMode) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setDoorMode(false);
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
      setDoorMode(true);
      if (cameraState === "off") void startCamera();
    }
  };

  // ------------------------------------------------------------ numbers shown

  const waitingIn = queue.filter((s) => s.local === "checked_in");
  const count = stats.checkedIn + waitingIn.length;
  const total = stats.registered;
  const pct = total ? Math.min(100, Math.round((count / total) * 100)) : 0;
  const phase = phaseLine(event);

  return (
    <main className={`px-4 py-8 sm:px-6 lg:px-8 lg:py-10 ${doorMode ? "fixed inset-0 z-[60] overflow-y-auto bg-paper" : ""}`}>
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className={`flex items-center gap-2 text-sm font-semibold ${phase.today ? "text-brand-600" : "text-ink-500"}`}>
              {phase.today && <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-500" />}
              {phase.text}
            </p>
            <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Check-in
            </h1>
            <label className="mt-2 inline-flex max-w-full items-center gap-2 text-ink-500">
              <span className="sr-only">Event</span>
              <select
                value={event.slug}
                onChange={(e) => router.push(`/checkin/${e.target.value}`)}
                className="max-w-full truncate rounded-full bg-white py-1.5 pl-3 pr-8 text-sm font-medium text-forest-900 outline-none ring-1 ring-forest-900/10"
              >
                {events.map((e) => (
                  <option key={e.id} value={e.slug}>
                    {e.title}
                    {e.startsAt ? ` · ${dayLabel(e)}` : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex shrink-0 flex-nowrap items-center gap-2">
            <span
              role="status"
              className={`inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium ring-1 ${online ? "bg-white text-forest-900 ring-forest-900/10" : "bg-gold-100 text-forest-900 ring-gold-400"}`}
            >
              <i className={`fa-regular ${online ? (syncing ? "fa-arrows-rotate fa-spin text-brand-600" : "fa-wifi text-brand-600") : "fa-wifi-slash text-gold-600"}`} />
              {online ? "Online" : "Offline"} ·{" "}
              <b>{queue.length}</b> waiting to sync
            </span>
            <button
              type="button"
              onClick={toggleDoorMode}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-forest-900 text-sm font-semibold text-white hover:bg-forest-800 sm:w-auto sm:px-5"
            >
              <i className={`fa-regular ${doorMode ? "fa-compress" : "fa-expand"} text-gold-400`} />
              <span className="sr-only sm:not-sr-only">{doorMode ? "Leave door mode" : "Door mode"}</span>
            </button>
          </div>
        </div>

        <div className={`mt-8 grid gap-6 ${doorMode ? "mx-auto max-w-[640px]" : "xl:grid-cols-[1fr_1.05fr]"}`}>
          {/* ============ scanner ============ */}
          <section className="min-w-0 space-y-4">
            <div className="relative isolate overflow-hidden rounded-[32px] bg-forest-950 p-5 text-white sm:p-6">
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_30%_20%,rgba(111,224,180,.18),transparent_55%)]" />
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 backdrop-blur">
                  <i className="fa-regular fa-camera" />
                  {CAMERA_LABEL[cameraState]}
                </span>
                <label className="flex min-w-0 items-center gap-1 rounded-full bg-white/10 py-1.5 pl-3 pr-1 backdrop-blur">
                  <span className="sr-only">Gate</span>
                  <select value={gate} onChange={(e) => setGate(e.target.value)} className="bg-transparent font-medium text-white outline-none [&>option]:text-forest-900">
                    {GATES.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                  <span className="truncate pr-2 text-white/70">· {me.split(" ")[0]}</span>
                </label>
              </div>
              {/* viewfinder */}
              <div className="relative mx-auto my-8 aspect-square w-full max-w-[300px]">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  aria-label="Camera"
                  className={`absolute inset-[6%] h-[88%] w-[88%] rounded-2xl object-cover ${cameraState === "on" ? "" : "hidden"}`}
                />
                <span className="absolute left-0 top-0 h-12 w-12 rounded-tl-3xl border-l-4 border-t-4 border-gold-400" />
                <span className="absolute right-0 top-0 h-12 w-12 rounded-tr-3xl border-r-4 border-t-4 border-gold-400" />
                <span className="absolute bottom-0 left-0 h-12 w-12 rounded-bl-3xl border-b-4 border-l-4 border-gold-400" />
                <span className="absolute bottom-0 right-0 h-12 w-12 rounded-br-3xl border-b-4 border-r-4 border-gold-400" />
                {cameraState === "on" ? (
                  <span className="iv-scanline absolute left-[8%] right-[8%] h-0.5 rounded-full bg-brand-300 shadow-[0_0_18px_4px_rgba(111,224,180,.6)]" />
                ) : (
                  <i className="fa-regular fa-qrcode absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-7xl text-white/15" />
                )}
              </div>
              <p className="text-center text-white/70">{CAMERA_HINT[cameraState]}</p>
              {cameraState === "on" ? (
                <button type="button" onClick={stopCamera} className="mx-auto mt-4 flex items-center gap-2 rounded-full bg-white/10 px-6 py-3 font-semibold text-white hover:bg-white/15">
                  <i className="fa-regular fa-video-slash" />
                  Stop camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={cameraState === "starting"}
                  className="mx-auto mt-4 flex items-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 shadow-gold hover:bg-gold-300 disabled:opacity-60"
                >
                  <i className="fa-regular fa-qrcode" />
                  {cameraState === "starting" ? "Starting camera…" : "Start scanning"}
                </button>
              )}
            </div>

            {/* result card */}
            {shown ? <ResultCard shown={shown} busy={busy} onUndo={undo} /> : <ReadyCard />}

            {attention.length > 0 && (
              <div className="rounded-[24px] bg-gold-100 p-5 ring-1 ring-gold-400">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-forest-900">
                    <i className="fa-regular fa-triangle-exclamation mr-2 text-gold-700" />
                    Needs a look after syncing
                  </p>
                  <button type="button" onClick={() => setAttention([])} className="text-sm font-semibold text-gold-700 hover:text-forest-900">
                    Clear
                  </button>
                </div>
                <ul className="mt-2 space-y-1 text-sm text-forest-900">
                  {attention.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            )}

            <FindGuest roster={roster} clock={clock} onScan={submit} canWalkIn={can.walkIn} online={online} event={event} tickets={tickets} gate={gate} onWalkedIn={(r) => {
              if (r.guest) patchRoster([r.guest]);
              showOutcome(r, "");
              void refreshStats();
            }} />
          </section>

          {/* ============ live numbers ============ */}
          {!doorMode && (
            <section className="min-w-0 space-y-4">
              <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
                {/* ring */}
                <div className="flex items-center gap-5 rounded-[28px] bg-forest-900 p-6 text-white sm:flex-col sm:justify-center">
                  <div className="relative h-36 w-36 shrink-0">
                    <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                      <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="10" />
                      <circle cx="60" cy="60" r="52" fill="none" stroke="#E8B04B" strokeWidth="10" strokeLinecap="round" strokeDasharray={C.toFixed(1)} strokeDashoffset={(C * (1 - pct / 100)).toFixed(1)} className="transition-all duration-700" />
                    </svg>
                    <div className="absolute inset-0 grid place-items-center text-center">
                      <div>
                        <p className="font-display text-3xl font-bold">{pct}%</p>
                        <p className="text-[11px] uppercase tracking-wider text-white/50">arrived</p>
                      </div>
                    </div>
                  </div>
                  <div className="sm:text-center">
                    <p className="whitespace-nowrap font-display text-3xl font-bold">
                      {count}{" "}
                      <span className="text-lg font-medium text-white/50">/ {total}</span>
                    </p>
                    <p className="text-sm text-white/55">checked in</p>
                  </div>
                </div>
                <ArrivalsChart arrivals={stats.arrivals} now={stats.now} clock={clock} shortClock={shortClock} />
              </div>

              {/* recent arrivals */}
              <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-forest-900">Just arrived</h2>
                  <Link href={`/events/${event.slug}#guests`} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                    All guests
                  </Link>
                </div>
                <RecentArrivals stats={stats} waiting={waitingIn} clock={clock} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* by ticket */}
                <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
                  <h2 className="text-lg font-bold text-forest-900">By ticket</h2>
                  {stats.byTicket.length === 0 ? (
                    <p className="mt-4 text-sm text-ink-500">This event has no ticket types.</p>
                  ) : (
                    <ul className="mt-4 space-y-3.5 text-sm">
                      {stats.byTicket.map((t) => (
                        <li key={t.id}>
                          <div className="flex justify-between gap-3">
                            <span className="truncate text-forest-900">{t.name}</span>
                            <span className="shrink-0 text-ink-500">
                              <b className="text-forest-900">{t.checkedIn}</b> / {t.registered}
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 rounded-full bg-paper">
                            <div className="h-full rounded-full bg-brand-500 transition-all duration-700" style={{ width: `${t.registered ? Math.round((t.checkedIn / t.registered) * 100) : 0}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {/* staff */}
                <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
                  <h2 className="text-lg font-bold text-forest-900">On the door</h2>
                  <ul className="mt-4 space-y-3 text-sm">
                    {stats.staff.map((s) => {
                      const active = Date.parse(stats.now) - Date.parse(s.lastScanAt) < 15 * 60_000;
                      return (
                        <li key={s.userId} className="flex items-center gap-3">
                          <span className="relative">
                            {s.image ? (
                              // eslint-disable-next-line @next/next/no-img-element -- profile pictures come from other sites
                              <img src={s.image} alt="" className="h-10 w-10 rounded-full object-cover" />
                            ) : (
                              <span className="grid h-10 w-10 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">{initials(s.name)}</span>
                            )}
                            <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full ring-2 ring-white ${active ? "bg-brand-500" : "bg-ink-300"}`} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <b className="block truncate text-forest-900">{shortName(s.name)}</b>
                            <span className="text-xs text-ink-500">
                              {s.gate ? `${s.gate} · ` : ""}
                              {s.scans} {s.scans === 1 ? "scan" : "scans"}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                    {stats.staff.length === 0 && <li className="text-ink-500">Nobody has scanned yet.</li>}
                    {can.addStaff && (
                      <li className="flex items-center gap-3">
                        <span className="grid h-10 w-10 place-items-center rounded-full bg-paper text-xs font-bold text-ink-500">+</span>
                        <span className="flex-1">
                          <Link href="/settings#team" className="font-semibold text-brand-600">
                            Add door staff
                          </Link>
                        </span>
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------- pieces

const CAMERA_LABEL = {
  off: "Camera off",
  starting: "Starting…",
  on: "Back camera",
  blocked: "Camera blocked",
  unavailable: "No camera",
} as const;

const CAMERA_HINT = {
  off: "Start the camera, then point it at the guest's QR ticket",
  starting: "Allow the camera if your phone asks",
  on: "Point at the guest's QR ticket",
  blocked: "Camera access is blocked. Allow it in the browser's site settings, or find guests by name below.",
  unavailable: "No camera here (it needs a secure https page). Find guests by name below.",
} as const;

function ReadyCard() {
  return (
    <div className="flex items-center gap-4 rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10">
      <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-paper text-2xl text-ink-300">
        <i className="fa-regular fa-ticket" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Ready</p>
        <p className="font-display text-xl font-bold text-forest-900">Waiting for the first scan</p>
        <p className="text-sm text-ink-500">Each result shows here, big enough to read at arm&apos;s length.</p>
      </div>
    </div>
  );
}

function ResultCard({ shown: r, busy, onUndo }: { shown: Shown; busy: boolean; onUndo: () => void }) {
  return (
    <div
      role="status"
      aria-live="assertive"
      data-state={r.state}
      className="group/r flex items-center gap-4 rounded-[24px] p-5 ring-2 transition data-[state=ok]:bg-brand-50 data-[state=ok]:ring-brand-500 data-[state=dupe]:bg-gold-100 data-[state=dupe]:ring-gold-400 data-[state=bad]:bg-[#FDECEC] data-[state=bad]:ring-[#E5484D]"
    >
      <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white font-display text-xl font-bold text-forest-900">
        {r.guestId ? initials(r.name) : <i className="fa-regular fa-ticket text-ink-300" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wider text-brand-700 group-data-[state=dupe]/r:text-gold-700 group-data-[state=bad]/r:text-[#B42318]">{r.label}</p>
        <p className="truncate font-display text-xl font-bold text-forest-900">{r.name}</p>
        <p className="text-sm text-ink-500">{r.meta}</p>
        {r.undoKey && (
          <button type="button" onClick={onUndo} disabled={busy} className="mt-1 text-sm font-semibold text-brand-700 underline-offset-2 hover:underline disabled:opacity-60">
            Undo
          </button>
        )}
      </div>
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-brand-500 text-2xl text-white group-data-[state=dupe]/r:bg-gold-400 group-data-[state=dupe]/r:text-forest-950 group-data-[state=bad]/r:bg-[#E5484D]">
        <i className={`fa-solid ${r.state === "ok" ? "fa-check" : r.state === "dupe" ? "fa-exclamation" : "fa-xmark"}`} />
      </span>
    </div>
  );
}

type FindProps = {
  roster: StoredRoster | null;
  clock: Intl.DateTimeFormat;
  onScan: (input: { code?: string; guestId?: string }) => Promise<void>;
  canWalkIn: boolean;
  online: boolean;
  event: DeskEvent;
  tickets: { id: string; name: string }[];
  gate: string;
  onWalkedIn: (r: ScanOutcome) => void;
};

/** "No QR code? Find the guest": searches the phone's roster, so it works offline. A pasted ticket link scans it. */
function FindGuest({ roster, clock, onScan, canWalkIn, online, event, tickets, gate, onWalkedIn }: FindProps) {
  const [q, setQ] = useState("");
  const [walkIn, setWalkIn] = useState(false);
  const term = q.trim().toLowerCase();
  const asCode = ticketCodeFrom(q);
  const matches = useMemo(() => {
    if (term.length < 2 || asCode) return [];
    return (roster?.guests ?? [])
      .filter((g) => g.name.toLowerCase().includes(term) || g.email.includes(term) || (g.company ?? "").toLowerCase().includes(term))
      .sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled") || a.name.localeCompare(b.name))
      .slice(0, 6);
  }, [asCode, roster, term]);

  const find = (e: FormEvent) => {
    e.preventDefault();
    if (asCode) {
      void onScan({ code: asCode });
      setQ("");
    } else if (matches.length === 1 && matches[0]!.status === "registered" && !matches[0]!.checkedInAt) {
      void onScan({ guestId: matches[0]!.id });
      setQ("");
    }
  };

  return (
    <div className="rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10">
      <form onSubmit={find}>
        <label htmlFor="find" className="text-sm font-medium text-forest-900">
          No QR code? Find the guest
        </label>
        <div className="mt-2 flex gap-2">
          <div className="relative flex-1">
            <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
            <input
              id="find"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoComplete="off"
              placeholder="Name, email or ticket link"
              className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
            />
          </div>
          <button type="submit" className="rounded-xl bg-forest-900 px-5 font-semibold text-white hover:bg-forest-800">
            {asCode ? "Check" : "Find"}
          </button>
        </div>
      </form>
      {term.length >= 2 && !asCode && (
        <ul className="mt-3 divide-y divide-ink-100">
          {matches.map((g) => (
            <li key={g.id} className="flex items-center gap-3 py-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">{initials(g.name)}</span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-sm text-forest-900">{g.name}</b>
                <span className="block truncate text-xs text-ink-500">
                  {[g.ticket, g.email].filter(Boolean).join(" · ")}
                </span>
              </span>
              {g.status === "cancelled" ? (
                <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-500">Cancelled</span>
              ) : g.checkedInAt ? (
                <span className="whitespace-nowrap rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                  In · {clock.format(new Date(g.checkedInAt))}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void onScan({ guestId: g.id });
                    setQ("");
                  }}
                  className="whitespace-nowrap rounded-full bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600"
                >
                  Check in
                </button>
              )}
            </li>
          ))}
          {matches.length === 0 && (
            <li className="py-3 text-sm text-ink-500">
              {roster ? "Nobody on the list matches." : "Loading the guest list…"}
            </li>
          )}
        </ul>
      )}
      {canWalkIn &&
        (walkIn ? (
          <WalkInForm event={event} tickets={tickets} gate={gate} online={online} prefill={asCode ? "" : q} onDone={(r) => {
            setWalkIn(false);
            setQ("");
            onWalkedIn(r);
          }} onCancel={() => setWalkIn(false)} onScan={onScan} />
        ) : (
          <button type="button" onClick={() => setWalkIn(true)} className="mt-3 text-sm font-semibold text-brand-600 hover:text-brand-700">
            <i className="fa-regular fa-user-plus mr-1.5" />
            Register a walk-in
          </button>
        ))}
    </div>
  );
}

function WalkInForm({
  event,
  tickets,
  gate,
  online,
  prefill,
  onDone,
  onCancel,
  onScan,
}: Pick<FindProps, "event" | "tickets" | "gate" | "online" | "onScan"> & {
  prefill: string;
  onDone: (r: ScanOutcome) => void;
  onCancel: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const looksLikeEmail = prefill.includes("@");

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setErrors({});
    setProblem(null);
    setExisting(null);
    try {
      const r = await api<ScanOutcome>(`/events/${event.id}/checkin/walk-in`, {
        method: "POST",
        body: {
          key: scanKey(),
          name: String(form.get("name") ?? ""),
          email: String(form.get("email") ?? ""),
          ticketTypeId: tickets.length ? String(form.get("ticket") ?? "") || null : null,
          gate,
        },
      });
      onDone(r);
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) setErrors(err.fieldErrors);
      else if (err instanceof ApiError && err.code === "already_registered") {
        setExisting(String(err.details?.guestId ?? ""));
        setProblem(err.message);
      } else setProblem(err instanceof Error ? err.message : "Couldn't add them.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} aria-busy={pending} className="mt-4 space-y-3 rounded-2xl bg-paper p-4">
      <p className="font-semibold text-forest-900">Register a walk-in</p>
      {!online && <FormAlert>Adding a walk-in needs a connection (to check the ticket isn&apos;t sold out).</FormAlert>}
      <div>
        <label htmlFor="walk-name" className={LABEL}>Name</label>
        <input id="walk-name" name="name" required defaultValue={looksLikeEmail ? "" : prefill} aria-invalid={!!errors.name} className={INPUT} />
        {errors.name && <p className="mt-1 text-sm text-[#B42318]">{errors.name}</p>}
      </div>
      <div>
        <label htmlFor="walk-email" className={LABEL}>Email</label>
        <input id="walk-email" name="email" type="email" required defaultValue={looksLikeEmail ? prefill : ""} aria-invalid={!!errors.email} className={INPUT} />
        {errors.email && <p className="mt-1 text-sm text-[#B42318]">{errors.email}</p>}
      </div>
      {tickets.length > 0 && (
        <div>
          <label htmlFor="walk-ticket" className={LABEL}>Ticket</label>
          <select id="walk-ticket" name="ticket" className={INPUT} defaultValue={tickets[0]!.id}>
            {tickets.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      )}
      <FormAlert>{problem}</FormAlert>
      {existing && (
        <button
          type="button"
          onClick={() => {
            void onScan({ guestId: existing });
            onCancel();
          }}
          className="rounded-full bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-600"
        >
          Check them in instead
        </button>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={!online || pending} className="rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
          {pending ? "Adding…" : "Add and check in"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-full px-5 py-2.5 text-sm font-semibold text-ink-500 hover:text-forest-900">
          Cancel
        </button>
      </div>
    </form>
  );
}

type ChartProps = { arrivals: CheckinStats["arrivals"]; now: string; clock: Intl.DateTimeFormat; shortClock: Intl.DateTimeFormat };

function ArrivalsChart({ arrivals, now, clock, shortClock }: ChartProps) {
  const max = Math.max(1, ...arrivals.map((a) => a.count));
  const peak = arrivals.reduce<CheckinStats["arrivals"][number] | null>((best, a) => (!best || a.count > best.count ? a : best), null);
  const current = arrivals.length > 0 && Date.parse(now) - Date.parse(arrivals[arrivals.length - 1]!.start) < 15 * 60_000;
  const busy = arrivals.filter((a) => a.count > 0).length >= 3 && peak;
  return (
    <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
      <h2 className="text-lg font-bold text-forest-900">Arrivals every 15 minutes</h2>
      <p className="text-xs text-ink-500">
        {arrivals.length === 0
          ? "Bars fill in as guests arrive"
          : busy
            ? `Busiest at ${clock.format(new Date(peak.start))} · open more gates around then next time`
            : `First arrivals at ${clock.format(new Date(arrivals[0]!.start))}`}
      </p>
      {arrivals.length === 0 ? (
        <div className="mt-6 grid h-36 place-items-center rounded-2xl bg-paper text-sm text-ink-500">No arrivals yet</div>
      ) : (
        <>
          <div
            className="mt-6 flex h-36 items-end gap-[2px] sm:gap-1.5"
            role="img"
            aria-label={`Arrivals per 15 minutes from ${shortClock.format(new Date(arrivals[0]!.start))}${peak ? `, peaking at ${peak.count} at ${shortClock.format(new Date(peak.start))}` : ""}`}
          >
            {arrivals.map((a, i) => {
              const last = i === arrivals.length - 1;
              const isPeak = a === peak && a.count > 0 && arrivals.length > 1;
              return (
                <button
                  key={a.start}
                  type="button"
                  data-tip={`${shortClock.format(new Date(a.start))} · ${a.count} ${a.count === 1 ? "guest" : "guests"}${last && current ? " so far" : ""}${isPeak ? " (peak)" : ""}`}
                  className="group relative flex h-full max-w-14 flex-1 items-end"
                >
                  {isPeak && (
                    <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded-md bg-forest-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {a.count}
                    </span>
                  )}
                  <span
                    className={`w-full rounded-t-[4px] transition-all duration-700 group-hover:bg-brand-700 ${last && current ? "bg-brand-200" : "bg-brand-500"}`}
                    style={{ height: `${Math.max(a.count ? 4 : 0, Math.round((a.count / max) * 100))}%` }}
                  />
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-ink-500">
            <span>{shortClock.format(new Date(arrivals[0]!.start))}</span>
            {peak && peak !== arrivals[0] && peak !== arrivals[arrivals.length - 1] && <span>{shortClock.format(new Date(peak.start))}</span>}
            <span>{current ? "Now" : shortClock.format(new Date(arrivals[arrivals.length - 1]!.start))}</span>
          </div>
        </>
      )}
    </div>
  );
}

function RecentArrivals({ stats, waiting, clock }: { stats: CheckinStats; waiting: QueuedScan[]; clock: Intl.DateTimeFormat }) {
  const rows = [
    ...waiting
      .slice()
      .reverse()
      .map((s) => ({ id: s.key, name: s.name ?? "Guest", meta: `${s.gate ?? ""} · waiting to sync`, time: s.scannedAt, fresh: true })),
    ...stats.recent.map((r) => ({
      id: r.guestId,
      name: r.name,
      meta: [r.ticket, r.gate].filter(Boolean).join(" · "),
      time: r.checkedInAt,
      fresh: Date.parse(stats.now) - Date.parse(r.checkedInAt) < 60_000,
    })),
  ].slice(0, 4);
  if (rows.length === 0) {
    return <p className="mt-4 rounded-2xl bg-paper p-4 text-sm text-ink-500">Guests show here the moment they&apos;re scanned.</p>;
  }
  return (
    <ul className="mt-4 space-y-2">
      {rows.map((a) => (
        <li key={a.id} className={`flex items-center gap-3 rounded-2xl ${a.fresh ? "bg-brand-50" : "bg-paper"} p-3`}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-forest-900">{initials(a.name)}</span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm text-forest-900">{a.name}</b>
            <span className="text-xs text-ink-500">{a.meta.replace(/^ · /, "")}</span>
          </span>
          <time dateTime={a.time} className="text-xs text-ink-500">{clock.format(new Date(a.time))}</time>
        </li>
      ))}
    </ul>
  );
}

/** "Tunde Bakare" -> "Tunde B." */
const shortName = (name: string) => {
  const [first, ...rest] = name.split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : (first ?? name);
};

/** "Sat 28 Nov" in the event's time zone. */
function dayLabel(e: DeskEvent) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: e.timezone, weekday: "short", day: "numeric", month: "short" }).format(new Date(e.startsAt!));
}

/** The line above the title: event day, coming up, or finished. */
function phaseLine(e: DeskEvent): { today: boolean; text: string } {
  if (!e.startsAt) return { today: false, text: "No date set" };
  const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: e.timezone }).format(d);
  const today = ymd(new Date());
  const day = ymd(new Date(e.startsAt));
  if (day === today) return { today: true, text: "Doors open · event day" };
  return day > today ? { today: false, text: `Coming up · ${dayLabel(e)}` } : { today: false, text: `Finished · ${dayLabel(e)}` };
}
