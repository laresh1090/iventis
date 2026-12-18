import type { Metadata, Viewport } from "next";
import { K2D, Roboto } from "next/font/google";
import "@/styles/fontawesome-pro/css/all.min.css";
import "./globals.css";

const k2d = K2D({
  variable: "--font-k2d",
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["latin"],
  display: "swap",
});

const roboto = Roboto({
  variable: "--font-roboto",
  weight: ["300", "400", "500", "700"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Iventis", template: "%s · Iventis" },
  description:
    "Iventis is the event operating system. Create your event once, list it on Eventbrite, Luma, Meetup and more, take registrations on your own page, automate follow-up emails and keep every guest for the next event.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${k2d.variable} ${roboto.variable}`}>
      <body className="font-sans text-ink-700">{children}</body>
    </html>
  );
}
