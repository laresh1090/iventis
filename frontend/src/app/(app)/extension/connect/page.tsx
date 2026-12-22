import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { pageContext } from "@iventis/backend/api";
import { getCurrent } from "@iventis/backend/services/workspaces";
import { ConnectExtension } from "@/components/app/extension";

export const metadata: Metadata = {
  title: { absolute: "Connect the extension · Iventis" },
};

/**
 * /extension/connect: the extension's "Connect" button opens this page.
 * Logged out, it sends you to log in and brings you back here.
 */
export default function ConnectExtensionPage() {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[860px]">
        <Suspense fallback={<div aria-hidden="true" className="h-[420px] animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10" />}>
          <Connect />
        </Suspense>
      </div>
    </main>
  );
}

async function Connect() {
  const result = await pageContext(await headers());
  if ("redirect" in result) redirect(result.redirect === "login" ? "/login?next=%2Fextension%2Fconnect" : "/onboarding");
  const workspace = await getCurrent(result.ctx);
  return <ConnectExtension workspace={workspace.name} user={result.ctx.user.name} />;
}
