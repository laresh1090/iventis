"use client";

/**
 * Days, hours and minutes until an event starts, for the dashboard's "Next up"
 * card. The first render uses the server's clock (`now`), so the server and the
 * browser draw the same numbers; after that it follows the browser's clock and
 * updates every 20 seconds.
 */
import { useEffect, useState } from "react";

const BOX = "w-[68px] rounded-2xl bg-white/10 py-3 text-center ring-1 ring-white/10 backdrop-blur";

export function Countdown({ startsAt, now }: { startsAt: string; now: string }) {
  const start = Date.parse(startsAt);
  const [left, setLeft] = useState(() => Math.max(0, start - Date.parse(now)));
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, start - Date.now()));
    const timer = setInterval(tick, 20_000);
    return () => clearInterval(timer);
  }, [start]);

  const minutes = Math.floor(left / 60_000);
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "days"],
    [Math.floor(minutes / 60) % 24, "hours"],
    [minutes % 60, "mins"],
  ];
  return (
    <div className="mt-7 flex gap-2 sm:gap-3" role="timer" aria-label={`Starts in ${parts.map(([n, u]) => `${n} ${u}`).join(", ")}`}>
      {parts.map(([n, unit], i) => (
        <div key={unit} className={BOX}>
          <p className="font-display text-3xl font-bold">{i === 0 ? n : String(n).padStart(2, "0")}</p>
          <p className="text-[11px] uppercase tracking-wider text-white/50">{unit}</p>
        </div>
      ))}
    </div>
  );
}
