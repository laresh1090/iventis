import type { NextConfig } from "next";

// Old .html URLs from the static build keep working.
const legacy: Record<string, string> = {
  index: "/",
  "create-event": "/events/new",
  event: "/events/lagos-product-summit-2026",
  checkin: "/checkin/lagos-product-summit-2026",
};
const pages = [
  "about", "analytics", "contact", "contacts", "dashboard", "emails", "events", "features", "forgot-password",
  "login", "onboarding", "pages", "pricing", "settings", "signup", "sync",
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async redirects() {
    return [
      ...Object.entries(legacy).map(([from, to]) => ({ source: `/${from}.html`, destination: to, permanent: true })),
      ...pages.map((p) => ({ source: `/${p}.html`, destination: `/${p}`, permanent: true })),
    ];
  },
};

export default nextConfig;
