/**
 * Not connected yet. One button: it opens Iventis's connect page, where the
 * organiser (already signed in to Iventis in this browser) presses "Connect
 * this browser". No password is ever typed into the extension.
 */
import { Button, Mark } from "../../ui/components.tsx";
import { openApp } from "../App.tsx";

export function ConnectView() {
  return (
    <section className="card">
      <div className="empty">
        <Mark size={44} />
        <h1>Connect to Iventis</h1>
        <p className="muted">List your events on other platforms in a few clicks. Sign in to Iventis in this browser, then connect. You won't need another password.</p>
      </div>
      <Button variant="primary" block icon="link" onClick={() => openApp("/extension/connect")}>
        Connect to Iventis
      </Button>
      <p className="small muted" style={{ textAlign: "center" }}>
        New to Iventis?{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); openApp("/signup"); }}>
          Create an account
        </a>
      </p>
    </section>
  );
}
