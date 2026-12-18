import { ChatWidget } from "@/components/site/ChatWidget";
import { RevealObserver } from "@/components/site/RevealObserver";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { BodyStyle } from "@/components/ui/BodyStyle";

/** Logged-out marketing pages: header, footer and the Ivy chat. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <BodyStyle tokens="clip-x" />
      <SiteHeader />
      {children}
      <SiteFooter />
      <ChatWidget />
      <RevealObserver />
    </>
  );
}
