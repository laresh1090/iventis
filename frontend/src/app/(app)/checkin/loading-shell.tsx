/** The check-in page's outline while its data loads. */
export function CheckinLoading() {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]" aria-hidden="true">
        <p className="h-5 w-40 rounded-full bg-forest-900/5" />
        <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">Check-in</h1>
        <div className="mt-8 grid gap-6 xl:grid-cols-[1fr_1.05fr]">
          <div className="h-[520px] animate-pulse rounded-[32px] bg-forest-950/80" />
          <div className="h-[520px] animate-pulse rounded-[28px] bg-white" />
        </div>
      </div>
    </main>
  );
}
