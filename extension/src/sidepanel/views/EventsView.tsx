/**
 * Your events that can be listed, soonest first (GET /extension/events via
 * the service worker), each with its listings' status per platform.
 * Pick one to see its platforms (EventView).
 */
import { useEffect, useState } from "react";
import type { SitePackSummary } from "@iventis/site-pack";
import type { ExtensionEvent } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { Button, Icon, Mark, Notice, Spinner, StatusPill } from "../../ui/components.tsx";
import { eventDate } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function EventsView({ onOpen, recorder, onRecord }: { onOpen: (e: ExtensionEvent) => void; recorder: boolean; onRecord: () => void }) {
  const [events, setEvents] = useState<ExtensionEvent[] | null>(null);
  const [sites, setSites] = useState<SitePackSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    Promise.all([send<ExtensionEvent[]>({ type: "events:list" }), send<SitePackSummary[]>({ type: "sites:list" })]).then(
      ([e, s]) => {
        setEvents(e);
        setSites(s);
      },
      (err: Error) => setError(err.message),
    );
  };
  useEffect(load, []);

  const nameOf = (id: string) => sites.find((s) => s.id === id)?.name ?? id;

  return (
    <>
      <div className="between">
        <h1>Your events</h1>
        <button type="button" className="icon-btn" aria-label="Refresh" title="Refresh" onClick={load}>
          <Icon name="refresh" />
        </button>
      </div>
      {error && <Notice tone="bad" title="Couldn't load your events">{error}</Notice>}
      {!events && !error && <Spinner label="Loading your events…" />}
      {events?.length === 0 && (
        <section className="card">
          <div className="empty">
            <Mark size={44} />
            <h2>No events to list yet</h2>
            <p className="muted">Create and publish an event in Iventis, then list it on other platforms from here.</p>
          </div>
          <Button variant="primary" block icon="external" onClick={() => openApp("/events/new")}>
            Create an event
          </Button>
        </section>
      )}
      {events?.map((e) => (
        <button key={e.id} type="button" className="card" onClick={() => onOpen(e)}>
          <span className="between">
            <h2 style={{ fontSize: 15 }}>{e.title}</h2>
            <Icon name="chevronRight" />
          </span>
          <span className="meta">
            <span>
              <Icon name="calendar" size={13} />
              {eventDate(e.startsAt, e.timezone)}
            </span>
            {e.venue && (
              <span>
                <Icon name="pin" size={13} />
                {e.venue}
              </span>
            )}
          </span>
          {e.notReady ? (
            <span className="small muted">{e.status === "draft" ? "Draft: publish it in Iventis to list it" : e.notReady}</span>
          ) : e.listings.length ? (
            <span className="chips">
              {e.listings.map((l) => (
                <span key={l.platform} className="row small" style={{ gap: 6 }}>
                  {nameOf(l.platform)} <StatusPill status={l.status} toCheck={l.toCheck} />
                </span>
              ))}
            </span>
          ) : (
            <span className="small muted">Not listed anywhere yet</span>
          )}
        </button>
      ))}
      {recorder && (
        <Button variant="ghost" icon="record" onClick={onRecord}>
          Record a new platform
        </Button>
      )}
    </>
  );
}
