import { AppShell } from "@/components/app/AppShell";
import { BodyStyle } from "@/components/ui/BodyStyle";

/** Signed-in organiser app: sidebar + top bar around every page. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <BodyStyle tokens="paper" />
      <AppShell>{children}</AppShell>
    </>
  );
}
