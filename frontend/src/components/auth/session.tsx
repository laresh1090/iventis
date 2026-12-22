"use client";

/**
 * Logged-in pieces of the organiser app: the session guard, the active
 * workspace badge, the account menu and the user's first name.
 * They read the session from the auth API (/api/v1/auth/get-session).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@iventis/backend/auth/client";

const initials = (name: string, fallback = "?") =>
  (name.trim().match(/\b[a-z0-9]/gi) ?? [fallback]).slice(0, 2).join("").toUpperCase();

/**
 * Keeps the app consistent with the real session:
 *   - no valid session (e.g. it expired) → log in again
 *   - logged in but no workspace yet → finish onboarding
 *   - workspaces exist but none is active → activate the first one
 * The proxy already blocks visitors without a session cookie; this also
 * catches cookies that are present but no longer valid.
 */
export function SessionGuard() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const { data: workspaces, isPending: workspacesPending } = authClient.useListOrganizations();

  useEffect(() => {
    if (isPending) return;
    if (!session) {
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (workspacesPending || !workspaces) return;
    if (workspaces.length === 0) {
      router.replace("/onboarding");
      return;
    }
    if (!session.session.activeOrganizationId) {
      void authClient.organization.setActive({ organizationId: workspaces[0].id });
    }
  }, [isPending, session, workspacesPending, workspaces, router]);

  return null;
}

/** Sidebar workspace switcher content: initials tile, name and plan. */
export function WorkspaceBadge() {
  const { data: workspace } = authClient.useActiveOrganization();
  return (
    <>
      {workspace?.logo ? (
        // The uploaded logo (Settings > Workspace); external links are shown as they are.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={workspace.logo} alt="" className="h-10 w-10 shrink-0 rounded-xl bg-white object-cover" />
      ) : (
        <span
          className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 font-display text-sm font-bold"
          style={workspace?.brandColor ? { backgroundColor: workspace.brandColor } : undefined}
        >
          {workspace ? initials(workspace.name, "I") : ""}
        </span>
      )}
      <span className="min-w-0 flex-1">
        {workspace ? (
          <b className="block truncate text-sm">{workspace.name}</b>
        ) : (
          <b className="block h-4 w-28 animate-pulse rounded bg-white/10" aria-label="Loading workspace" />
        )}
        <span className="text-xs text-white/50">Organiser plan</span>
      </span>
    </>
  );
}

/** Top-bar avatar with a small menu: who is logged in, settings, log out. */
export function AccountMenu() {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const user = session?.user;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const logOut = async () => {
    await authClient.signOut();
    router.push("/login");
  };

  return (
    <div ref={ref} className="relative ml-1">
      <button
        type="button"
        aria-label="Account"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-forest-900 font-display text-sm font-bold text-gold-400 ring-2 ring-white"
      >
        {user?.image ? (
          // Uploaded photos (/api/v1/files/...) and external ones (e.g. Google) are shown as they are.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.image} alt="" className="h-10 w-10 object-cover" referrerPolicy="no-referrer" />
        ) : (
          user ? initials(user.name || user.email) : ""
        )}
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-12 z-50 w-64 overflow-hidden rounded-2xl bg-white p-2 shadow-lift ring-1 ring-forest-900/10">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-forest-900">{user?.name || "Your account"}</p>
            <p className="truncate text-xs text-ink-500">{user?.email}</p>
          </div>
          <div className="my-1 h-px bg-ink-100" />
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-forest-900 hover:bg-paper">
            <i className="fa-regular fa-gear w-4 text-ink-500" />
            Settings
          </Link>
          <button role="menuitem" type="button" onClick={logOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-forest-900 hover:bg-paper">
            <i className="fa-regular fa-arrow-right-from-bracket w-4 text-ink-500" />
            Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The logged-in user's first name (empty until the session loads). */
export function FirstName({ fallback = "" }: { fallback?: string }) {
  const { data: session } = authClient.useSession();
  const first = session?.user.name?.trim().split(/\s+/)[0];
  return <>{first || fallback}</>;
}
