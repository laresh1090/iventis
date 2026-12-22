/**
 * The site recorder (Options › Site recorder must be on): how a new platform
 * is mapped (D-62, D-63).
 *
 *   1. open the platform's create-event page in this tab, press "Record this site"
 *   2. create a test event there as normal; each step is captured as it opens
 *      (and again as answers are typed)
 *   3. on the page shown after publishing, press "This is the published page"
 *   4. Finish, then upload to Iventis (or download the JSON)
 * A developer then runs `npm run packs:draft -- --id <id> --name <Name> rec_...`.
 */
import { useState } from "react";
import { send } from "../../shared/messages.ts";
import type { RecordingState } from "../../shared/state.ts";
import { Button, Icon, Notice } from "../../ui/components.tsx";
import { useAction, type ActiveTab } from "../../ui/runtime.ts";

export function RecorderView({ recording, tab, onClose }: { recording: RecordingState | null; tab: ActiveTab; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [notes, setNotes] = useState("");
  const rec = recording?.recording;

  const start = () =>
    run("start", async () => {
      if (!tab?.url) throw new Error("Open the platform's create-event page in this tab first.");
      const u = new URL(tab.url);
      const granted = await chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] });
      if (!granted) throw new Error("The recorder needs permission to read this site.");
      await send({ type: "recorder:start", tabId: tab.id, url: tab.url });
    });

  const download = () => {
    const blob = new Blob([JSON.stringify(rec, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `recording-${rec!.host}-${rec!.startedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div className="between">
        <h1>Record a platform</h1>
        {!recording && (
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}

      {!recording && (
        <section className="card">
          <p>Open the platform's create-event page in this tab, then start. Create a test event as you normally would and publish it; each step is captured as it opens.</p>
          <p className="small muted">Passwords, card numbers and codes are never recorded. Emails and phone numbers are replaced by [email] and [phone].</p>
          <Button variant="primary" icon="record" busy={busy === "start"} onClick={start}>
            Record this site
          </Button>
        </section>
      )}

      {rec && !rec.finishedAt && recording!.tabId !== tab?.id && (
        <Notice tone="info" title={`Recording ${rec.host} in another tab`}>
          <div style={{ marginTop: 8 }}>
            <Button size="sm" onClick={() => chrome.tabs.update(recording!.tabId, { active: true })}>
              Go to that tab
            </Button>
          </div>
        </Notice>
      )}

      {rec && (
        <section className="card">
          <div className="between">
            <h2>{rec.host}</h2>
            <span className={`pill ${rec.finishedAt ? "live" : "filling"}`}>{rec.finishedAt ? "Finished" : "Recording"}</span>
          </div>
          <ul className="list">
            {rec.pages.map((p, i) => (
              <li key={`${p.url}|${p.heading}`}>
                <span className="k">Step {i + 1}</span>
                <span className="v">
                  {p.heading ?? p.title} <span className="small muted">· {p.controls.length} boxes</span>
                </span>
              </li>
            ))}
            {rec.pages.length === 0 && <li className="muted">No steps captured yet.</li>}
            <li>
              <span className="k">Published page</span>
              <span className="v">{rec.success ? (rec.success.heading ?? rec.success.url) : <span className="muted">Not marked yet</span>}</span>
            </li>
          </ul>
          {!rec.finishedAt ? (
            <>
              <div className="btn-row">
                <Button icon="page" onClick={() => send({ type: "recorder:capture" })}>
                  Capture page
                </Button>
                <Button icon="flag" onClick={() => send({ type: "recorder:mark-success" })}>
                  Published page
                </Button>
              </div>
              <Button variant="primary" onClick={() => run("finish", () => send({ type: "recorder:finish" }))}>
                Finish recording
              </Button>
            </>
          ) : (
            <>
              {recording!.uploadedId ? (
                <Notice tone="good" title="Uploaded to Iventis">
                  <p>
                    Recording <code>{recording!.uploadedId}</code>. Make a draft pack with{" "}
                    <code>npm run packs:draft -- --id &lt;id&gt; --name &lt;Name&gt; {recording!.uploadedId}</code>
                  </p>
                </Notice>
              ) : (
                <label className="stack">
                  <span className="small">Notes for whoever builds the pack (optional)</span>
                  <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </label>
              )}
              <div className="btn-row">
                <Button icon="copy" onClick={download}>
                  Download JSON
                </Button>
                {!recording!.uploadedId && (
                  <Button variant="primary" icon="upload" busy={busy === "upload"} onClick={() => run("upload", () => send({ type: "recorder:upload", notes: notes || undefined }))}>
                    Upload
                  </Button>
                )}
              </div>
              <Button variant="danger" onClick={() => send({ type: "recorder:discard" })}>
                {recording!.uploadedId ? "Close" : "Discard"}
              </Button>
            </>
          )}
        </section>
      )}
    </>
  );
}
