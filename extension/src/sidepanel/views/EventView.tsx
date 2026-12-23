/**
 * One event and the platforms it can be listed on (the published site
 * packs). "List on <platform>":
 *   1. asks the organiser's permission for that platform's site (Chrome shows
 *      its own prompt; only the first time)
 *   2. asks the service worker to start: it opens the platform's create-event
 *      page in a new tab, and the panel switches to that listing (JobView)
 *
 * Once live, "Bring in guests" reads the platform's attendee list back into
 * Iventis (two-way, D-72): the service worker opens the attendee page in a
 * background tab, and the outcome shows here (session storage, KEYS.reads).
 *
 * Below: the organiser's own website or form (OwnSources.tsx, D-73).
 */
import { useEffect, useState } from "react";
import type { SitePackSummary } from "@iventis/site-pack";
import { hostPermissions } from "@iventis/site-pack/hosts";
import type { ExtensionEvent } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { summaryLines } from "../../shared/read-summary.ts";
import { KEYS, readKey, type ReadJob } from "../../shared/state.ts";
import { Button, Icon, Notice, Spinner, StatusPill } from "../../ui/components.tsx";
import { eventDate, timeAgo, useAction, useStored } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";
import { OwnSources } from "./OwnSources.tsx";

export function EventView({ event: given, onBack, canList }: { event: ExtensionEvent; onBack: () => void; canList: boolean }) {
  const [sites, setSites] = useState<SitePackSummary[] | null>(null);
  // The list the event came from may be old (a listing finished since), so read it again.
  const [event, setEvent] = useState(given);
  const { busy, error, run } = useAction();
  const reads = useStored<Record<string, ReadJob>>("session", KEYS.reads, {});

  useEffect(() => {
    send<SitePackSummary[]>({ type: "sites:list" }).then(setSites, () => setSites([]));
    send<ExtensionEvent[]>({ type: "events:list" }).then(
      (events) => setEvent(events.find((e) => e.id === given.id) ?? given),
      () => {},
    );
  }, [given]);

  const list = (site: SitePackSummary) =>
    run(site.id, async () => {
      // Must be asked here, straight from the click: Chrome only shows the prompt for a user action.
      const granted = await chrome.permissions.request({ origins: hostPermissions(site) });
      if (!granted) throw new Error(`Iventis needs your permission to fill ${site.name}'s form.`);
      await send({ type: "listing:start", eventId: event.id, eventTitle: event.title, platform: site.id });
    });

  const bringIn = (site: SitePackSummary) =>
    run(`guests:${site.id}`, async () => {
      const granted = await chrome.permissions.request({ origins: hostPermissions(site) });
      if (!granted) throw new Error(`Iventis needs your permission to read your guests on ${site.name}.`);
      await send({ type: "guests:read", eventId: event.id, eventTitle: event.title, platform: site.id });
    });

  return (
    <>
      <button type="button" className="back" onClick={onBack}>
        <Icon name="chevronLeft" /> Your events
      </button>
      <section className="card dark">
        <h1>{event.title}</h1>
        <span className="meta" style={{ color: "rgba(255,255,255,.75)" }}>
          <span>
            <Icon name="calendar" size={13} />
            {eventDate(event.startsAt, event.timezone)}
          </span>
          {event.venue && (
            <span>
              <Icon name="pin" size={13} />
              {event.venue}
            </span>
          )}
        </span>
      </section>

      {event.notReady && (
        <Notice tone="warn" title="Not ready to list">
          <p>{event.notReady}</p>
          <div style={{ marginTop: 8 }}>
            <Button size="sm" icon="external" onClick={() => openApp(`/events/${event.id}/edit`)}>
              Open in Iventis
            </Button>
          </div>
        </Notice>
      )}
      {!canList && <Notice tone="info">Your role can see listings but not create them. Ask an organiser or editor.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      <section className="card">
        <p className="eyebrow">List on</p>
        {!sites && <Spinner label="Loading platforms…" />}
        {sites?.length === 0 && <p className="muted">No platforms are available yet.</p>}
        {sites?.map((site) => {
          const listing = event.listings.find((l) => l.platform === site.id);
          const status = listing?.status ?? "none";
          const read = reads[readKey(event.id, site.id)];
          return (
            <div key={site.id} className="platform">
              <div className="between">
                <span className="row">
                  <span className="dot" style={{ background: site.color ?? "var(--ink-300)" }} />
                  <span className="name">{site.name}</span>
                </span>
                <StatusPill status={status} toCheck={listing?.toCheck} />
              </div>
              {site.tips?.map((t) => (
                <p key={t} className="small muted">
                  {t}
                </p>
              ))}
              {status === "live" && site.readsGuests && <GuestsFrom site={site} guests={read?.result?.guests ?? listing!.guests} read={read} />}
              <div className="btn-row">
                {listing?.url && (
                  <a className="btn secondary" href={listing.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" /> Open listing
                  </a>
                )}
                {status === "live" && site.readsGuests && (
                  <Button
                    variant="primary"
                    icon="users"
                    busy={busy === `guests:${site.id}` || read?.status === "reading"}
                    disabled={!canList || (busy !== null && busy !== `guests:${site.id}`)}
                    onClick={() => bringIn(site)}
                  >
                    Bring in guests
                  </Button>
                )}
                {status !== "live" && (
                  <Button
                    variant="primary"
                    busy={busy === site.id}
                    disabled={!!event.notReady || !canList || (busy !== null && busy !== site.id)}
                    onClick={() => list(site)}
                  >
                    {status === "none" ? `List on ${site.name}` : "Try again"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </section>
      <OwnSources event={event} canList={canList} />
      <p className="small muted">
        Iventis fills the platform's form for you. You check it and press Publish there yourself. Once it's live, Iventis brings the people who book there
        into your guest list.
      </p>
    </>
  );
}

/** How many guests came from this platform, and what the last read did. */
function GuestsFrom({ site, guests, read }: { site: SitePackSummary; guests: ExtensionEvent["listings"][number]["guests"]; read: ReadJob | undefined }) {
  const dismiss = () => read && send({ type: "guests:dismiss", key: read.key }).catch(() => {});
  return (
    <>
      <p className="guests-line">
        <Icon name="users" size={14} />
        <span>
          <b>{guests.attending}</b> {guests.attending === 1 ? "guest" : "guests"} from {site.name}
          {guests.readAt ? ` · read ${timeAgo(guests.readAt)}` : " · not read yet"}
        </span>
      </p>
      {read?.status === "reading" && <Spinner label={`Reading your guests on ${site.name}…`} />}
      {read?.status === "done" && read.result && (
        <Notice tone="good" title={read.via === "auto" ? `Brought in when you opened ${site.name}` : "Guests brought in"}>
          <ul className="lines">
            {summaryLines(read.result, site.name).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <Button size="sm" icon="external" onClick={() => openApp(`/events/${read.eventId}#guests`)}>
              See guests
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </Notice>
      )}
      {read?.status === "failed" && (
        <Notice tone="bad" title="Couldn't read the guests">
          <p>{read.error}</p>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <Button size="sm" onClick={() => chrome.tabs.update(read.tabId, { active: true }).catch(() => {})}>
              Go to that tab
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </Notice>
      )}
    </>
  );
}
