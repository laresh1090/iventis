/**
 * "Ivy noticed" on the Analytics page: Channel truth for the whole workspace
 * (backend/src/insights/channels.ts, guide 23). Which channels bring people
 * who come, from the organiser's own check-ins. Server component; no AI.
 */
import Link from "next/link";
import { workspaceInsights } from "@iventis/backend/services/insights";
import { requireWorkspace } from "@/lib/workspace";
import { channelName, channelPhrase } from "./ivy-insights";

const CARD = "rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10";

export async function IvyNoticed() {
  const ctx = await requireWorkspace();
  const { channels: c } = await workspaceInsights(ctx);
  if (c.status !== "ready") {
    return (
      <div className={CARD}>
        <p className="font-semibold text-forest-900">Nothing to report yet</p>
        <p className="mt-1 text-sm text-ink-500">
          Once your in-person events have about {c.need} guests checked in at the door (now {c.have}), Ivy shows which channels bring people who actually come.
        </p>
      </div>
    );
  }
  const best = c.channels.find((x) => x.channel === c.best);
  return (
    <>
      {c.leaky && (
        <div className={CARD}>
          <p className="font-semibold text-forest-900">{channelName(c.leaky.channel)} guests show up less</p>
          <p className="mt-1 text-sm text-ink-500">
            {channelName(c.leaky.channel)} brought {c.leaky.signupShare}% of your sign-ups but only {c.leaky.cameShare}% of the people who came.
          </p>
        </div>
      )}
      {best && (
        <div className={CARD}>
          <p className="font-semibold text-forest-900">{channelName(best.channel)} brings people who come</p>
          <p className="mt-1 text-sm text-ink-500">
            {best.showRate}% of sign-ups from {channelPhrase(best.channel)} came, against {c.overallShowRate}% overall.
          </p>
        </div>
      )}
      <div className="rounded-[24px] bg-gold-100 p-5 ring-1 ring-gold-300">
        <p className="font-semibold text-forest-900">Who came, by channel</p>
        <ul className="mt-3 space-y-2 text-sm">
          {c.channels.map((x) => (
            <li key={x.channel} className="flex justify-between gap-3 text-ink-700">
              <span>
                {channelName(x.channel)}
                {x.small && <span className="text-ink-500"> (few)</span>}
              </span>
              <span className="shrink-0">
                <b className="text-forest-900">{x.came}</b> of {x.signups} · {x.showRate}%
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-500">
          Your last {c.basis.events.length} in-person events, {c.basis.guests.toLocaleString("en-US")} guests.
        </p>
        <Link href="/events" className="mt-3 inline-block rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
          See each event&apos;s forecast
        </Link>
      </div>
    </>
  );
}
