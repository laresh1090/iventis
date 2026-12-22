/**
 * Small building blocks shared by the side panel, popup and options page.
 * Styles live in theme.css; these components only pick the right classes.
 */
import type { ReactNode } from "react";
import { iconPaths, type IconName } from "./icons.ts";

export function Icon({ name, size = 16, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      // Our own fixed icon markup (ui/icons.ts), never text from a page or the API.
      dangerouslySetInnerHTML={{ __html: iconPaths(name) }}
    />
  );
}

/** The Iventis mark: a tilted ticket on a gold disc, as in the web app's header. */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <span className="mark" style={{ width: size, height: size }}>
      <Icon name="ticket" size={Math.round(size * 0.55)} />
    </span>
  );
}

export function TopBar({ workspace, right }: { workspace?: string | null; right?: ReactNode }) {
  return (
    <header className="topbar">
      <Mark />
      <span className="wordmark">iventis</span>
      {workspace ? (
        <span className="workspace">
          Workspace
          <b>{workspace}</b>
        </span>
      ) : (
        <span style={{ marginLeft: "auto" }} />
      )}
      {right}
    </header>
  );
}

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm";
  block?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  type?: "button" | "submit";
  title?: string;
};

export function Button({ children, onClick, variant = "secondary", size, block, busy, disabled, icon, type = "button", title }: ButtonProps) {
  return (
    <button
      type={type}
      className={["btn", variant, size, block && "block"].filter(Boolean).join(" ")}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      title={title}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : icon ? <Icon name={icon} size={size === "sm" ? 14 : 16} /> : null}
      {children}
    </button>
  );
}

export function Notice({ tone, icon, title, children }: { tone: "info" | "warn" | "good" | "bad"; icon?: IconName; title?: string; children?: ReactNode }) {
  const name = icon ?? (tone === "good" ? "check" : tone === "info" ? "info" : "alert");
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon name={name} />
      <div>
        {title && <b>{title}</b>}
        {children}
      </div>
    </div>
  );
}

const STATUS = {
  none: "Not listed",
  filling: "In progress",
  live: "Live",
  failed: "Not finished",
} as const;

export function StatusPill({ status, toCheck = 0 }: { status: keyof typeof STATUS; toCheck?: number }) {
  return (
    <span className={`pill ${status}`}>
      {status === "live" && <Icon name="check" size={12} />}
      {STATUS[status]}
      {status === "filling" && toCheck > 0 ? ` · ${toCheck} to check` : ""}
    </span>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="row muted" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}
