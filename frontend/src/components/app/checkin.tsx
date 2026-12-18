"use client";

/**
 * Door check-in demo (<Scanner /> + live stats). "Simulate a scan" walks through
 * a few sample results; successful scans bump the counters and the arrivals list.
 * Later: a useScanner() hook + server mutation.
 */
import Image, { type StaticImageData } from "next/image";
import { createContext, useContext, useState, type ReactNode } from "react";
import p1 from "@/assets/images/people/p1.jpg";
import p2 from "@/assets/images/people/p2.jpg";
import p3 from "@/assets/images/people/p3.jpg";
import p4 from "@/assets/images/people/p4.jpg";
import p5 from "@/assets/images/people/p5.jpg";
import p6 from "@/assets/images/people/p6.jpg";

type ScanState = "ok" | "dupe" | "bad";
type Result = { state: ScanState; name: string; meta: string; photo: StaticImageData; label: string };
type Arrival = { id: number; name: string; meta: string; photo: StaticImageData; time: string; fresh?: boolean };

const TOTAL = 412;
const C = 2 * Math.PI * 52;
const QUEUE: Result[] = [
  { state: "ok", name: "Marco Bianchi", meta: "Speaker · via you", photo: p4, label: "Checked in" },
  { state: "dupe", name: "Amara Okafor", meta: "Already checked in at 9:46 · Gate A", photo: p1, label: "Already in" },
  { state: "ok", name: "Siobhan Kelly", meta: "Standard · via LinkedIn", photo: p5, label: "Checked in" },
  { state: "bad", name: "Ticket not found", meta: "This QR code is for a different event", photo: p6, label: "Not valid" },
];
const FIRST: Result = { state: "ok", name: "Amara Okafor", meta: "VIP · Row B · via Eventbrite", photo: p1, label: "Checked in" };
const ARRIVED: Arrival[] = [
  { id: -1, name: "Amara Okafor", meta: "VIP · Gate A", photo: p1, time: "9:46" },
  { id: -2, name: "Chloe Martin", meta: "Early bird · Gate B", photo: p3, time: "9:44" },
  { id: -3, name: "Daniel Reyes", meta: "Standard · Gate A", photo: p2, time: "9:43" },
];

type Store = { count: number; liveBar: number; result: Result; arrivals: Arrival[]; scan: () => void };
const Ctx = createContext<Store | null>(null);
const useScan = () => useContext(Ctx)!;

export function ScanScope({ children }: { children: ReactNode }) {
  const [i, setI] = useState(0);
  const [count, setCount] = useState(287);
  const [liveBar, setLiveBar] = useState(5);
  const [result, setResult] = useState(FIRST);
  const [arrivals, setArrivals] = useState(ARRIVED);

  const scan = () => {
    const g = QUEUE[i % QUEUE.length];
    setI(i + 1);
    setResult(g);
    if (g.state !== "ok") return;
    setCount((c) => c + 1);
    setLiveBar((b) => Math.min(100, b + 4));
    const now = new Date();
    const time = `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
    setArrivals((list) => [{ id: i, name: g.name, meta: g.meta.split(" · ")[0] + " · Gate A", photo: g.photo, time, fresh: true }, ...list].slice(0, 4));
  };

  return <Ctx.Provider value={{ count, liveBar, result, arrivals, scan }}>{children}</Ctx.Provider>;
}

export function ScanButton() {
  const { scan } = useScan();
  return (
    <button type="button" data-scan="" onClick={scan} className="mx-auto mt-4 flex items-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 shadow-gold hover:bg-gold-300">
      <i className="fa-regular fa-qrcode" />
      Simulate a scan
    </button>
  );
}

export function ScanResult() {
  const { result: r } = useScan();
  return (
    <div data-result="" data-state={r.state} className="group/r flex items-center gap-4 rounded-[24px] p-5 ring-2 transition data-[state=ok]:bg-brand-50 data-[state=ok]:ring-brand-500 data-[state=dupe]:bg-gold-100 data-[state=dupe]:ring-gold-400 data-[state=bad]:bg-[#FDECEC] data-[state=bad]:ring-[#E5484D]">
      <Image data-result-photo="" src={r.photo} alt="" className="h-16 w-16 rounded-2xl object-cover" sizes="64px" />
      <div className="min-w-0 flex-1">
        <p data-result-label="" className="text-xs font-bold uppercase tracking-wider text-brand-700 group-data-[state=dupe]/r:text-gold-700 group-data-[state=bad]/r:text-[#B42318]">{r.label}</p>
        <p data-result-name="" className="truncate font-display text-xl font-bold text-forest-900">{r.name}</p>
        <p data-result-meta="" className="text-sm text-ink-500">{r.meta}</p>
      </div>
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-brand-500 text-2xl text-white group-data-[state=dupe]/r:bg-gold-400 group-data-[state=dupe]/r:text-forest-950 group-data-[state=bad]/r:bg-[#E5484D]">
        <i className="fa-solid fa-check group-data-[state=dupe]/r:hidden group-data-[state=bad]/r:hidden" />
        <i className="fa-solid fa-exclamation hidden group-data-[state=dupe]/r:inline" />
        <i className="fa-solid fa-xmark hidden group-data-[state=bad]/r:inline" />
      </span>
    </div>
  );
}

export function ScanRing() {
  const { count } = useScan();
  return <circle data-ring="" cx="60" cy="60" r="52" fill="none" stroke="#E8B04B" strokeWidth="10" strokeLinecap="round" strokeDasharray="326.7" strokeDashoffset={(C * (1 - count / TOTAL)).toFixed(1)} className="transition-all duration-700" />;
}

export function ScanPct({ className }: { className: string }) {
  const { count } = useScan();
  return <p data-pct="" className={className}>{Math.round((count / TOTAL) * 100)}%</p>;
}

export function ScanCount() {
  const { count } = useScan();
  return <span data-count="">{count}</span>;
}

export function LiveBar() {
  const { liveBar } = useScan();
  return <span data-live-bar="" className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-700" style={{ height: liveBar + "%" }} />;
}

export function RecentArrivals() {
  const { arrivals } = useScan();
  return (
    <ul data-recent="" className="mt-4 space-y-2">
      {arrivals.map((a) => (
        <li key={a.id} className={`flex items-center gap-3 rounded-2xl ${a.fresh ? "bg-brand-50" : "bg-paper"} p-3`}>
          <Image src={a.photo} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm text-forest-900">{a.name}</b>
            <span className="text-xs text-ink-500">{a.meta}</span>
          </span>
          <time className="text-xs text-ink-500">{a.time}</time>
        </li>
      ))}
    </ul>
  );
}
