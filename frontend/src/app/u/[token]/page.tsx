/**
 * The unsubscribe page: /u/<token>, opened from the link at the bottom of an
 * organiser's reminder or marketing email. Opening it changes nothing (mail
 * security scanners open every link); the person clicks the button. Mail
 * apps' own one-click unsubscribe POSTs to the API instead (RFC 8058).
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getUnsubscribe } from "@iventis/backend/services/unsubscribe";
import { UnsubscribeButtons } from "./buttons";

export const metadata: Metadata = {
  title: { absolute: "Email preferences · Iventis" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = { params: Promise<{ token: string }> };

export default function UnsubscribePage({ params }: Params) {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <Suspense fallback={<div aria-hidden="true" className="h-[300px] w-full max-w-md animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10" />}>
        <Preferences params={params} />
      </Suspense>
    </main>
  );
}

async function Preferences({ params }: Params) {
  const { token } = await params;
  const state = await getUnsubscribe(token).catch(() => null);
  if (!state) notFound();
  return <UnsubscribeButtons token={token} initial={state} />;
}
