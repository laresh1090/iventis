/**
 * Where Paystack sends a guest after paying: /pay/<reference>.
 * It asks Paystack (through completeOrder) whether the payment went through and,
 * if so, opens the guest's ticket. Otherwise it says what happened and what to do.
 * Safe to reload: completeOrder registers the guest only once.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { completeOrder } from "@iventis/backend/services/payments";

export const metadata: Metadata = {
  title: { absolute: "Your payment · Iventis" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = { params: Promise<{ reference: string }> };

export default function PaymentReturn({ params }: Params) {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <Suspense fallback={<Checking />}>
        <Outcome params={params} />
      </Suspense>
    </main>
  );
}

function Checking() {
  return (
    <Card icon="fa-spinner-third fa-spin text-brand-600" title="Checking your payment…">
      This takes a few seconds.
    </Card>
  );
}

function Card({ icon, title, children, actions }: { icon: string; title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div role="status" className="w-full max-w-md rounded-[28px] bg-white p-8 text-center ring-1 ring-forest-900/10">
      <i className={`fa-regular ${icon} text-4xl`} />
      <h1 className="mt-4 font-display text-2xl font-bold text-forest-900">{title}</h1>
      <p className="mt-2 text-ink-500">{children}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

const button = "inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold";

async function Outcome({ params }: Params) {
  const { reference } = await params;
  if (!/^iv-[a-f0-9]{32}$/.test(reference)) notFound();
  const outcome = await completeOrder(reference);
  if (!outcome) notFound();
  if (outcome.status === "paid") redirect(outcome.ticketPath);

  const back = (
    <Link href={outcome.eventPath} className={`${button} bg-white text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30`}>
      Back to the event
    </Link>
  );
  if (outcome.status === "pending") {
    return (
      <Card
        icon="fa-hourglass-half text-gold-500"
        title="Your payment isn't finished"
        actions={
          <>
            {outcome.continueUrl && (
              <a href={outcome.continueUrl} className={`${button} bg-forest-900 text-white hover:bg-forest-800`}>
                Finish paying
              </a>
            )}
            {back}
          </>
        }
      >
        {outcome.continueUrl
          ? "You haven't been charged yet. Your place is still held: finish paying to get your ticket."
          : "You haven't been charged. The place we held for you has been released; you can start again from the event page."}
      </Card>
    );
  }
  return (
    <Card
      icon={outcome.status === "failed" ? "fa-circle-xmark text-[#B42318]" : "fa-rotate-left text-gold-500"}
      title={outcome.status === "failed" ? "The payment didn't go through" : "We couldn't give you a place"}
      actions={back}
    >
      {outcome.message}
    </Card>
  );
}
