/**
 * The tab in front is a listing being filled. Shows:
 *   - the platform's steps (done, needs checking, current)
 *   - for the current step: what to check, and what was filled
 *   - Fill again / I've published it / Stop
 *   - once published: the listing's link
 * The same information is on the platform's page itself (the on-page panel);
 * this is the roomier view.
 */
import { useState } from "react";
import { CHECK_REASONS } from "@iventis/site-pack/reasons";
import { send } from "../../shared/messages.ts";
import type { Job } from "../../shared/state.ts";
import { Button, Icon, Notice } from "../../ui/components.tsx";
import { useAction } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function JobView({ job, developer }: { job: Job; developer: boolean }) {
  const { busy, error, run } = useAction();
  const [askUrl, setAskUrl] = useState(false);
  const [url, setUrl] = useState("");
  const current = job.currentPage ? job.pages[job.currentPage] : undefined;
  const stepName = job.steps.find((s) => s.id === job.currentPage)?.name;

  if (job.status === "published") {
    return (
      <>
        <Notice tone="good" title={`Listed on ${job.platformName}`}>
          <p>"{job.eventTitle}" is live there, and the link is saved to the event in Iventis.</p>
        </Notice>
        <div className="btn-row">
          {job.listingUrl && (
            <a className="btn primary" href={job.listingUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="external" /> Open the listing
            </a>
          )}
          <Button icon="external" onClick={() => openApp(`/events/${job.eventId}`)}>
            Event in Iventis
          </Button>
        </div>
        <Button variant="ghost" onClick={() => send({ type: "job:stop", tabId: job.tabId })}>
          Done
        </Button>
      </>
    );
  }

  return (
    <>
      <section className="card dark">
        <p className="eyebrow" style={{ color: "rgba(255,255,255,.6)" }}>
          Listing on {job.platformName}
        </p>
        <h1>{job.eventTitle}</h1>
        <div className="steps" aria-label="Steps">
          {job.steps.map((s) => {
            const r = job.pages[s.id];
            const state = !r ? "" : r.drift === "major" || r.check.length ? "warn" : "done";
            return (
              <span key={s.id} className={`step ${state} ${s.id === job.currentPage ? "current" : ""}`} aria-current={s.id === job.currentPage ? "step" : undefined}>
                {state === "done" && <Icon name="check" size={12} />}
                {s.name}
              </span>
            );
          })}
        </div>
      </section>

      {job.error && <Notice tone="bad" title="Couldn't reach Iventis">{job.error}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      {!job.currentPage && (
        <Notice tone="info" title={`Go through ${job.platformName}'s form`}>
          <p>Sign in if {job.platformName} asks you to. Iventis fills each step of the create-event form as it opens.</p>
        </Notice>
      )}

      {current?.drift === "major" && (
        <Notice tone="warn" title={`${job.platformName} changed "${current.pageName}"`}>
          <p>Iventis didn't fill this step, so nothing lands in the wrong box. Please fill it yourself; we've been told.</p>
          <p className="small">{current.driftSummary}</p>
        </Notice>
      )}

      {current && current.drift !== "major" && (
        <section className="card">
          <div className="between">
            <h2>{stepName ?? current.pageName}</h2>
            <span className="small muted">
              {current.filled.length} filled{current.check.length ? ` · ${current.check.length} to check` : ""}
            </span>
          </div>
          {current.check.length > 0 && (
            <div className="stack">
              <p className="eyebrow" style={{ color: "var(--gold-700)" }}>
                Check these
              </p>
              <ul className="list">
                {current.check.map((c) => (
                  <li key={c.field}>
                    <span className="k">{c.label}</span>
                    <span className="v">
                      {CHECK_REASONS[c.reason]}
                      {c.attempted && <span className="small muted"> (event says "{c.attempted}")</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {current.drift === "minor" && <p className="small" style={{ color: "var(--gold-700)" }}>{current.driftSummary}</p>}
          {current.filled.length > 0 && (
            <details>
              <summary className="small muted" style={{ cursor: "pointer" }}>
                What Iventis filled
              </summary>
              <ul className="list">
                {current.filled.map((f) => (
                  <li key={f.field}>
                    <span className="k">{f.label}</span>
                    <span className="v">{f.value}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <div className="btn-row">
        <Button icon="refresh" disabled={!job.currentPage} onClick={() => send({ type: "job:refill", tabId: job.tabId })}>
          Fill again
        </Button>
        <Button variant="primary" icon="check" onClick={() => setAskUrl(true)}>
          I've published it
        </Button>
      </div>

      {askUrl && (
        <section className="card">
          <label className="stack">
            <span className="small">Paste the listing's address on {job.platformName}</span>
            <input className="input" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <div className="btn-row">
            <Button variant="ghost" onClick={() => setAskUrl(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={busy === "published"}
              disabled={!/^https?:\/\/\S+$/.test(url)}
              onClick={() => run("published", () => send({ type: "job:published", tabId: job.tabId, url }))}
            >
              Save the link
            </Button>
          </div>
        </section>
      )}

      <p className="small muted">Check every step, then press {job.platformName}'s own Publish button. Iventis never publishes for you.</p>
      <Button variant="danger" onClick={() => run("stop", () => send({ type: "job:stop", tabId: job.tabId }))}>
        Stop listing
      </Button>

      {developer && <DeveloperDetails job={job} />}
    </>
  );
}

/** For people maintaining site packs: this step's live fingerprint, to paste into the pack's baseline. */
function DeveloperDetails({ job }: { job: Job }) {
  const [text, setText] = useState<string | null>(null);
  const read = async () => {
    const answer = await chrome.tabs.sendMessage(job.tabId, { type: "filler:fingerprint" }).catch(() => null);
    const json = JSON.stringify(answer, null, 2);
    setText(json);
    await navigator.clipboard.writeText(json).catch(() => {});
  };
  return (
    <section className="card">
      <p className="eyebrow">Developer</p>
      <p className="small muted">
        Pack {job.platform} {job.packVersion}
      </p>
      <Button size="sm" icon="copy" onClick={read}>
        Copy this step's fingerprint
      </Button>
      {text && <pre>{text}</pre>}
    </section>
  );
}
