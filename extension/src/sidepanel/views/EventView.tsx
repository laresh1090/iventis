/**
 * One event and the platforms it can be listed on (the published site
 * packs). "List on <platform>":
 *   1. asks the organiser's permission for that platform's site (Chrome shows
 *      its own prompt; only the first time)
 *   2. asks the service worker to start: it opens the platform's create-event
 *      page in a new tab, and the panel switches to that listing (JobView)
 */
import { useEffect, useState } from "react";
import type { SitePackSummary } from "@iventis/site-pack";
import { hostPermissions } from "@iventis/site-pack/hosts";
import type { ExtensionEvent } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { Button, Icon, Notice, Spinner, StatusPill } from "../../ui/components.tsx";
import { eventDate, useAction } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function EventView({ event: given, onBack, canList }: { event: ExtensionEvent; onBack: () => void; canList: boolean }) {
  const [sites, setSites] = useState<SitePackSummary[] | null>(null);
  // The list the event came from may be old (a listing finished since), so read it again.
  const [event, setEvent] = useState(given);
  const { busy, error, run } = useAction();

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
              <div className="btn-row">
                {listing?.url && (
                  <a className="btn secondary" href={listing.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" /> Open listing
                  </a>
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
      <p className="small muted">Iventis fills the platform's form for you. You check it and press Publish there yourself.</p>
    </>
  );
}
