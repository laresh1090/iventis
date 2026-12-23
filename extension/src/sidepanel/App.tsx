/**
 * The side panel: the extension's main working view. It shows, in order of
 * priority:
 *
 *   1. ConnectView   when the extension isn't connected to Iventis
 *   2. JobView       when the tab in front is a listing being filled
 *   3. RecorderView  when the tab in front is being recorded
 *   4. EventsView    otherwise: your events, then one event's platforms (EventView)
 *
 * Everything shown comes from chrome.storage (written by the service
 * worker), so the panel always matches what's happening in the tabs.
 */
import { useEffect, useState } from "react";
import { send } from "../shared/messages.ts";
import { DEFAULT_SETTINGS, KEYS, type Connection, type Job, type RecordingState, type Settings } from "../shared/state.ts";
import { Icon, TopBar } from "../ui/components.tsx";
import { useActiveTab, useStored } from "../ui/runtime.ts";
import { ConnectView } from "./views/ConnectView.tsx";
import { EventsView } from "./views/EventsView.tsx";
import { EventView } from "./views/EventView.tsx";
import { JobView } from "./views/JobView.tsx";
import { RecorderView } from "./views/RecorderView.tsx";
import type { ExtensionEvent } from "../shared/api-types.ts";

export function App() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const jobs = useStored<Record<string, Job>>("session", KEYS.jobs, {});
  const recording = useStored<RecordingState | null>("local", KEYS.recording, null);
  const settings = useStored<Settings>("local", KEYS.settings, DEFAULT_SETTINGS);
  const tab = useActiveTab();
  const [event, setEvent] = useState<ExtensionEvent | null>(null);
  const [showRecorder, setShowRecorder] = useState(false);
  // "Open the extension" on an event in the web app: show that event (once), then forget the request.
  const panelEvent = useStored<string | null>("session", KEYS.panelEvent, null);
  useEffect(() => {
    if (!panelEvent || !connection) return;
    void chrome.storage.session.remove(KEYS.panelEvent);
    setShowRecorder(false);
    send<ExtensionEvent[]>({ type: "events:list" })
      .then((events) => setEvent(events.find((e) => e.id === panelEvent) ?? null))
      .catch(() => {});
  }, [panelEvent, connection]);

  const job = tab ? jobs[tab.id] : undefined;
  // The recorder shows while this tab is being recorded, or a finished recording waits to be uploaded.
  const recorderBusy = !!recording && (recording.tabId === tab?.id || !!recording.recording.finishedAt);

  let view;
  if (!connection) view = <ConnectView />;
  else if (job) view = <JobView job={job} developer={settings.developer} />;
  else if (settings.recorder && (recorderBusy || showRecorder)) {
    view = <RecorderView recording={recording} tab={tab} onClose={() => setShowRecorder(false)} />;
  } else if (event) view = <EventView event={event} onBack={() => setEvent(null)} canList={connection.canList} />;
  else view = <EventsView onOpen={setEvent} recorder={settings.recorder} onRecord={() => setShowRecorder(true)} />;

  return (
    <>
      <TopBar
        workspace={connection?.workspace.name}
        right={
          <button type="button" className="icon-btn" aria-label="Options" title="Options" onClick={() => chrome.runtime.openOptionsPage()}>
            <Icon name="sliders" />
          </button>
        }
      />
      <main className="page">{view}</main>
    </>
  );
}

/** Opens a page of the Iventis web app in a new tab. */
export const openApp = (path: string) => send({ type: "app:open", path });
