"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import micImg from "@/assets/images/mic.jpg";

/** Pricing page estimate: hours saved per month and the best-fit plan. */
export function TimeSaved() {
  const [events, setEvents] = useState(3);
  const [platforms, setPlatforms] = useState(3);
  const [rate, setRate] = useState(20);

  const hours = Math.round(events * (platforms * 1.5 + 2) * 0.85);
  const agency = events > 10;
  const starter = events <= 1 && platforms <= 2;

  const slider = (id: string, label: string, out: string, input: React.ComponentProps<"input">) => (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="font-semibold text-forest-900">{label}</label>
        <output data-out={id.slice(5)} className="font-display text-3xl font-bold text-forest-900">{out}</output>
      </div>
      <input id={id} data-in={id.slice(5)} type="range" className="mt-3 w-full accent-brand-500" {...input} />
    </div>
  );

  return (
    <div data-calc="" className="iv-reveal grid overflow-hidden rounded-[40px] bg-white ring-1 ring-forest-900/10 lg:grid-cols-[1.1fr_1fr]">
      <div className="p-8 sm:p-12">
        <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">Is it worth it?</p>
        <h2 className="mt-4 text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">Count the hours you get back</h2>
        <div className="mt-10 space-y-9">
          {slider("calc-events", "Events a month", String(events), { min: 1, max: 20, value: events, onChange: (e) => setEvents(+e.target.value) })}
          {slider("calc-platforms", "Platforms you list on", String(platforms), { min: 1, max: 6, value: platforms, onChange: (e) => setPlatforms(+e.target.value) })}
          {slider("calc-rate", "Your time is worth (per hour)", "$" + rate, { min: 5, max: 100, step: 5, value: rate, onChange: (e) => setRate(+e.target.value) })}
        </div>
      </div>
      <div className="relative isolate flex flex-col justify-between gap-10 overflow-hidden bg-forest-900 p-8 text-white sm:p-12">
        <Image src={micImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-20" sizes="(min-width: 1024px) 600px, 100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-br from-forest-900 via-forest-900/90 to-brand-700/70" />
        <div>
          <p className="text-sm uppercase tracking-widest text-white/55">Every month you save about</p>
          <p className="mt-2 font-display text-7xl font-bold text-gold-400 sm:text-8xl">
            <span data-out="hours">{hours}</span>
            <span className="text-4xl text-white/70">h</span>
          </p>
          <p className="mt-2 text-lg text-white/70">
            worth{" "}
            <b data-out="value" className="text-white">${(hours * rate).toLocaleString("en-US")}</b>{" "}
            of your time
          </p>
        </div>
        <div className="rounded-3xl bg-white/10 p-5 backdrop-blur">
          <p className="text-sm text-white/60">Best fit</p>
          <p className="mt-1 flex items-center justify-between font-display text-2xl font-bold">
            <span data-out="plan">{agency ? "Agency" : starter ? "Starter" : "Organiser"}</span>
            <span data-out="price" className="text-gold-400">{agency ? "$99/mo" : starter ? "Free" : "$29/mo"}</span>
          </p>
          <Link href="/signup" className="mt-4 flex items-center justify-center gap-2 rounded-full bg-gold-400 py-3 font-semibold text-forest-950 hover:bg-gold-300">
            Start organising <i className="fa-regular fa-arrow-right text-sm" />
          </Link>
        </div>
        <p className="text-xs text-white/40">A rough estimate: about 1.5 h per platform listing and 2 h of list-merging and emails per event.</p>
      </div>
    </div>
  );
}
