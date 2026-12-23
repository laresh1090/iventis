/**
 * The popup (the toolbar button). Small on purpose: who you're connected as,
 * what's happening in this tab, and a button to open the side panel, where
 * the real work happens. On any other site: "Bring people from this page",
 * for registrations an organiser already takes on their own website or
 * Google Sheet (D-73). Opening the popup gives Iventis this tab for now
 * (activeTab), so the list picker can go in without asking for the site.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { send } from "../shared/messages.ts";
import { KEYS, type Connection, type Job } from "../shared/state.ts";
import { Button, Icon, Mark, TopBar } from "../ui/components.tsx";
import { APP_URL } from "../config.ts";
import { ownOrigins } from "../shared/own.ts";
import { useActiveTab, useStored } from "../ui/runtime.ts";

const appOrigin = new URL(APP_URL).origin;

function Popup() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const jobs = useStored<Record<string, Job>>("session", KEYS.jobs, {});
  const tab = useActiveTab();
  const job = tab ? jobs[tab.id] : undefined;

  // Someone's own page: not Iventis, not a tab Iventis is filling.
  const ownPage = !!tab?.url && /^https?:/.test(tab.url) && new URL(tab.url).origin !== appOrigin && !job;
  const [problem, setProblem] = useState<string | null>(null);

  const bringFromPage = async () => {
    if (!tab?.url) return;
    try {
      // The picker goes in first (this click gave Iventis the tab), then Chrome asks to keep the site,
      // so Iventis can read the page again later. The popup may close while Chrome asks.
      await send({ type: "own:pick", tabId: tab.id, eventId: null, eventTitle: null });
      await chrome.permissions.request({ origins: ownOrigins(tab.url) }).catch(() => false);
      window.close();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };

  const openPanel = async () => {
    if (tab) await chrome.sidePanel.open({ windowId: tab.windowId });
    window.close();
  };

  return (
    <div style={{ width: 320 }}>
      <TopBar
        workspace={connection?.workspace.name}
        right={
          <button type="button" className="icon-btn" aria-label="Options" title="Options" onClick={() => chrome.runtime.openOptionsPage()}>
            <Icon name="sliders" />
          </button>
        }
      />
      <main className="page">
        {!connection ? (
          <section className="card">
            <div className="empty" style={{ padding: "8px 4px" }}>
              <Mark size={40} />
              <h2>Connect to Iventis</h2>
              <p className="small muted">List your events on other platforms in a few clicks.</p>
            </div>
            <Button variant="primary" block icon="link" onClick={() => send({ type: "app:open", path: "/extension/connect" }).then(() => window.close())}>
              Connect
            </Button>
          </section>
        ) : (
          <>
            {job ? (
              <section className="card">
                <p className="eyebrow">This tab</p>
                <p>
                  {job.status === "published" ? "Listed" : "Listing"} <b>{job.eventTitle}</b> on {job.platformName}
                </p>
              </section>
            ) : (
              <p className="small muted">Signed in as {connection.user.name}.</p>
            )}
            {ownPage && (
              <section className="card">
                <p className="eyebrow">This page</p>
                <p className="small muted">Registrations on your own website or Google Sheet? Bring them into Iventis.</p>
                <Button block icon="users" onClick={bringFromPage}>
                  Bring people from this page
                </Button>
                {problem && <p className="small" style={{ color: "var(--bad-700, #A12A2A)" }}>{problem}</p>}
              </section>
            )}
            <Button variant="primary" block icon="panel" onClick={openPanel}>
              Open the Iventis panel
            </Button>
          </>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
