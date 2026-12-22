/**
 * The popup (the toolbar button). Small on purpose: who you're connected as,
 * what's happening in this tab, and a button to open the side panel, where
 * the real work happens.
 */
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { send } from "../shared/messages.ts";
import { KEYS, type Connection, type Job } from "../shared/state.ts";
import { Button, Icon, Mark, TopBar } from "../ui/components.tsx";
import { useActiveTab, useStored } from "../ui/runtime.ts";

function Popup() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const jobs = useStored<Record<string, Job>>("session", KEYS.jobs, {});
  const tab = useActiveTab();
  const job = tab ? jobs[tab.id] : undefined;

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
