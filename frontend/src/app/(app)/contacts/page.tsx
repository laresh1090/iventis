import type { Metadata } from "next";
import { Suspense } from "react";
import { can as roleCan } from "@iventis/backend/auth/permissions";
import { contactsOverview, listContacts } from "@iventis/backend/services/contacts";
import { eventBoard } from "@iventis/backend/services/events";
import { ContactsBoard } from "@/components/app/contacts";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Contacts · Iventis" },
};

type Search = { searchParams: Promise<{ q?: string | string[] }> };

/** ?q= opens the list already searched (Ivy's Guest radar links to people this way). */
export default function ContactsPage({ searchParams }: Search) {
  return (
    <Suspense fallback={<Loading />}>
      <LiveContacts searchParams={searchParams} />
    </Suspense>
  );
}

/** Loads the numbers, the first page and the events for the filter (request time). */
async function LiveContacts({ searchParams }: Search) {
  const [ctx, params] = await Promise.all([requireWorkspace(), searchParams]);
  const q = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);
  const roles = ctx.workspace.roles;
  if (!roleCan(roles, { contact: ["read"] })) return <NoAccess />;
  const [overview, initial, board] = await Promise.all([
    contactsOverview(ctx),
    listContacts(ctx, { segment: "all", sort: "events", page: 1, limit: 25, ...(q ? { q } : {}) }),
    eventBoard(ctx),
  ]);
  return (
    <ContactsBoard
      overview={overview}
      initial={initial}
      initialQuery={q}
      events={board.events.filter((e) => e.phase !== "draft").map(({ id, title }) => ({ id, title }))}
      can={{ write: roleCan(roles, { contact: ["write"] }), export: roleCan(roles, { contact: ["export"] }) }}
    />
  );
}

function Loading() {
  return (
    <main className="px-4 pb-28 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <div className="mx-auto max-w-[1320px]" aria-hidden="true">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
          Contacts
        </h1>
        <p className="mt-1 text-ink-500">
          Every guest from every platform, in one list you own. Use it to fill your next event.
        </p>
        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className={`h-[132px] animate-pulse rounded-3xl ${i === 0 ? "col-span-2 bg-forest-900/80 lg:col-span-1" : "bg-white"}`} />
          ))}
        </div>
        <div className="mt-8 h-[560px] animate-pulse rounded-[28px] bg-white" />
      </div>
    </main>
  );
}

/** Door staff have no contacts permission: say so instead of showing an error. */
function NoAccess() {
  return (
    <main className="px-4 pb-28 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <div className="mx-auto max-w-[1320px]">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
          Contacts
        </h1>
        <div className="mt-8 rounded-[28px] bg-white p-10 text-center ring-1 ring-forest-900/10">
          <i className="fa-regular fa-lock text-3xl text-ink-300" />
          <p className="mt-3 font-display text-lg font-bold text-forest-900">
            Contacts are for organisers and editors
          </p>
          <p className="mt-1 text-ink-500">
            Your role in this workspace is door staff. Ask an organiser if you need access.
          </p>
        </div>
      </div>
    </main>
  );
}
