/** Shown for an unknown organiser or event address, or an event that isn't published yet (covers /e/<workspace> and /e/<workspace>/<event>). */
import Link from "next/link";

export default function EventNotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4">
      <div className="max-w-md text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-white text-2xl text-brand-600 ring-1 ring-forest-900/10">
          <i className="fa-regular fa-calendar-circle-exclamation" />
        </span>
        <h1 className="mt-6 font-display text-3xl font-bold text-forest-900">We couldn&apos;t find this page</h1>
        <p className="mt-2 text-ink-500">
          The link may be mistyped, or the organiser hasn&apos;t published the page yet. Check the link you were sent.
        </p>
        <Link href="/" className="mt-6 inline-flex rounded-full bg-forest-900 px-5 py-3 text-sm font-semibold text-white hover:bg-forest-800">
          Go to Iventis
        </Link>
      </div>
    </main>
  );
}
