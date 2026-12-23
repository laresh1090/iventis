/**
 * "From your own website or form" on an event in the side panel (D-73).
 *
 *   Read a list on a page   the organiser's registrations already show on one
 *                           of their pages (their website's admin list, a
 *                           Google Sheet their form fills). In the tab they're
 *                           on, or at an address they paste, Iventis asks for
 *                           that site (Chrome's prompt, from the click), then
 *                           puts the list picker on the page (content/own.ts)
 *   Bring in again          a page taught before, read again in a background tab
 *   form links              made and managed in the Iventis app (event page);
 *                           shown here with how many came in, and any problem
 *
 * The outcome of each read is in session storage (KEYS.own).
 */
import { useCallback, useEffect, useState } from "react";
import { APP_URL } from "../../config.ts";
import type { ExtensionEvent, OwnSource } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { ownOrigins } from "../../shared/own.ts";
import { summaryLines } from "../../shared/read-summary.ts";
import { KEYS, type OwnRead } from "../../shared/state.ts";
import { Button, Icon, Notice, Spinner } from "../../ui/components.tsx";
import { timeAgo, useAction, useStored } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

const appOrigin = new URL(APP_URL).origin;
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export function OwnSources({ event, canList }: { event: ExtensionEvent; canList: boolean }) {
  const [sources, setSources] = useState<OwnSource[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [address, setAddress] = useState("");
  const reads = useStored<Record<string, OwnRead>>("session", KEYS.own, {});
  const { busy, error, setError, run } = useAction();

  const load = useCallback(() => send<OwnSource[]>({ type: "own:list", eventId: event.id }).then(setSources, () => setSources([])), [event.id]);
  // Load again when a read finishes (a page taught or read in another tab).
  const finished = Object.values(reads).filter((r) => r.eventId === event.id && r.status !== "reading").map((r) => r.finishedAt).join();
  useEffect(() => {
    load();
  }, [load, finished]);

  /** The list on the page in this window's tab; when that tab is Iventis (or can't be seen), ask for the address. */
  const readHere = () =>
    run("pick", async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = tab?.url;
      if (!tab?.id || !url || !/^https?:/.test(url) || new URL(url).origin === appOrigin) {
        setAsking(true);
        return;
      }
      const granted = await chrome.permissions.request({ origins: ownOrigins(url) });
      if (!granted) throw new Error(`Iventis needs your permission to read the list on ${hostOf(url)}.`);
      await send({ type: "own:pick", tabId: tab.id, eventId: event.id, eventTitle: event.title });
    });

  const openAddress = () =>
    run("open", async () => {
      let url: URL;
      try {
        url = new URL(address.trim());
      } catch {
        throw new Error("Paste the page's full address, starting with https://");
      }
      const granted = await chrome.permissions.request({ origins: ownOrigins(url.href) });
      if (!granted) throw new Error(`Iventis needs your permission to read the list on ${hostOf(url.href)}.`);
      await send({ type: "own:pick", url: url.href, eventId: event.id, eventTitle: event.title });
      setAsking(false);
      setAddress("");
    });

  const again = (s: OwnSource) =>
    run(`again:${s.id}`, async () => {
      const granted = await chrome.permissions.request({ origins: ownOrigins(s.url!) });
      if (!granted) throw new Error(`Iventis needs your permission to read ${hostOf(s.url!)}.`);
      await send({ type: "own:read", sourceId: s.id, eventId: event.id });
    });

  return (
    <section className="card">
      <p className="eyebrow">Your own website or form</p>
      {!sources && <Spinner label="Loading…" />}
      {sources?.length === 0 && (
        <p className="small muted">
          Already taking registrations on your own website or a Google Form? Bring those people in too, so everyone is in one place.
        </p>
      )}
      {sources?.map((s) => {
        const read = reads[s.id];
        return (
          <div key={s.id} className="platform">
            <div className="between">
              <span className="row">
                <Icon name={s.kind === "page" ? "page" : "link"} size={14} />
                <span className="name">{s.name}</span>
              </span>
              <span className="small muted">{s.kind === "page" ? "Page" : "Form link"}</span>
            </div>
            <p className="guests-line">
              <Icon name="users" size={14} />
              <span>
                <b>{s.guests.attending}</b> {s.guests.attending === 1 ? "person" : "people"}
                {s.guests.readAt ? ` · last ${timeAgo(s.guests.readAt)}` : s.kind === "inbox" ? " · waiting for the first" : ""}
              </span>
            </p>
            {s.lastError && <Notice tone="warn">{s.lastError}</Notice>}
            {read?.status === "reading" && <Spinner label={`Reading ${s.name}…`} />}
            {read?.status === "done" && read.result && (
              <Notice tone="good" title={read.via === "auto" ? "Brought in when you opened the page" : "Brought in"}>
                <ul className="lines">
                  {summaryLines(read.result, s.name).map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {read?.status === "failed" && (
              <Notice tone="bad" title="Couldn't read the page">
                <p>{read.error}</p>
              </Notice>
            )}
            {s.kind === "page" ? (
              <div className="btn-row">
                {s.url && (
                  <a className="btn secondary" href={s.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" /> Open page
                  </a>
                )}
                <Button variant="primary" icon="refresh" busy={busy === `again:${s.id}` || read?.status === "reading"} disabled={!canList || (busy !== null && busy !== `again:${s.id}`)} onClick={() => again(s)}>
                  Bring in again
                </Button>
              </div>
            ) : (
              <p className="small muted">New registrations come in by themselves. Manage the link on the event in Iventis.</p>
            )}
          </div>
        );
      })}

      {error && <Notice tone="bad">{error}</Notice>}
      {asking ? (
        <div className="platform">
          <label className="small" htmlFor="own-address">
            Paste the address of the page where your registrations show (your website's list, or your Google Sheet).
          </label>
          <input
            id="own-address"
            className="input"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setError(null);
            }}
          />
          <div className="btn-row">
            <Button variant="primary" icon="external" busy={busy === "open"} disabled={!address.trim()} onClick={openAddress}>
              Open it
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="btn-row" style={{ marginTop: 8 }}>
          <Button icon="users" busy={busy === "pick"} disabled={!canList} onClick={readHere}>
            Read a list on a page
          </Button>
          <Button variant="ghost" icon="link" onClick={() => openApp(`/events/${event.id}#own-forms`)}>
            Form links
          </Button>
        </div>
      )}
    </section>
  );
}
