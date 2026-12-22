/**
 * The options page: the connection (and Disconnect), bringing guests in by
 * itself (two-way, D-72), the site recorder switch
 * (which asks Chrome for permission to read any site, only for people who map
 * platforms), developer details, and what the extension does with your data.
 */
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { APP_URL, VERSION } from "../config.ts";
import { send } from "../shared/messages.ts";
import { DEFAULT_SETTINGS, KEYS, type Connection, type Settings } from "../shared/state.ts";
import { Button, Notice, TopBar } from "../ui/components.tsx";
import { useAction, useStored } from "../ui/runtime.ts";

const ALL_SITES = ["https://*/*", "http://*/*"];

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

function Options() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const settings = useStored<Settings>("local", KEYS.settings, DEFAULT_SETTINGS);
  const { busy, error, run } = useAction();

  const save = (change: Partial<Settings>) => chrome.storage.local.set({ [KEYS.settings]: { ...settings, ...change } });

  const setRecorder = (on: boolean) =>
    run("recorder", async () => {
      if (on) {
        // Asked from this click: Chrome shows its own prompt.
        const granted = await chrome.permissions.request({ origins: ALL_SITES });
        if (!granted) throw new Error("The recorder can't work without permission to read the sites you record.");
      } else {
        await chrome.permissions.remove({ origins: ALL_SITES }).catch(() => {});
      }
      await save({ recorder: on });
    });

  return (
    <>
      <TopBar workspace={connection?.workspace.name} />
      <main className="page" style={{ maxWidth: 640, margin: "0 auto", paddingTop: 24 }}>
        <h1>Options</h1>
        {error && <Notice tone="bad">{error}</Notice>}

        <section className="card">
          <h2>Connection</h2>
          {connection ? (
            <>
              <p>
                Connected as <b>{connection.user.name}</b> ({connection.user.email}) in <b>{connection.workspace.name}</b>.
              </p>
              <div className="btn-row" style={{ maxWidth: 360 }}>
                <Button icon="external" onClick={() => send({ type: "app:open", path: "/settings#integrations" })}>
                  Connected browsers
                </Button>
                <Button variant="danger" icon="logout" busy={busy === "disconnect"} onClick={() => run("disconnect", () => send({ type: "disconnect" }))}>
                  Disconnect
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="muted">Not connected.</p>
              <div style={{ maxWidth: 200 }}>
                <Button variant="primary" block icon="link" onClick={() => send({ type: "app:open", path: "/extension/connect" })}>
                  Connect to Iventis
                </Button>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <div className="between">
            <div>
              <h2>Bring in guests by itself</h2>
              <p className="small muted">
                When you open the attendee list of an event you listed with Iventis, the extension reads it and adds new bookings and cancellations to your
                guest list. At most every 5 minutes per event.
              </p>
            </div>
            <Switch label="Bring in guests by itself" checked={settings.autoRead} onChange={(v) => save({ autoRead: v })} />
          </div>
        </section>

        <section className="card">
          <div className="between">
            <div>
              <h2>Site recorder</h2>
              <p className="small muted">For people adding new platforms to Iventis. Records a platform's create-event form so it can be mapped.</p>
            </div>
            <Switch label="Site recorder" checked={settings.recorder} onChange={setRecorder} />
          </div>
          {settings.recorder && <Notice tone="info">Chrome now lets Iventis read the sites you choose to record. Turn this off when you're done.</Notice>}
        </section>

        <section className="card">
          <div className="between">
            <div>
              <h2>Developer details</h2>
              <p className="small muted">Show pack versions and step fingerprints in the panel, for people maintaining platform maps.</p>
            </div>
            <Switch label="Developer details" checked={settings.developer} onChange={(v) => save({ developer: v })} />
          </div>
        </section>

        <section className="card">
          <h2>Your data</h2>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>The extension only works on a platform's site after you allow it, and only while you're listing an event there or reading its guests.</li>
            <li>It never sees or stores your platform passwords, and never presses Publish for you.</li>
            <li>It sends Iventis the listing's address and what it filled, so your event shows where it's listed.</li>
            <li>
              For events you listed with it, it reads the platform's attendee list (names, emails, phones, tickets, answers, payments and cancellations) into
              your own Iventis guest list and contacts. Nothing goes anywhere else.
            </li>
          </ul>
        </section>

        <p className="small muted">
          Iventis extension {VERSION} · {APP_URL}
        </p>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Options />);
