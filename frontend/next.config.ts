import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Settings live in one .env file in the project root, shared with the backend
// scripts. Values already set by the host (e.g. in production) are not overridden.
const rootEnv = resolve(process.cwd(), "../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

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
  // The backend package ships TypeScript source; Next compiles it with the app.
  transpilePackages: ["@iventis/backend", "@iventis/site-pack"],
  // node-postgres is a server-only Node library; load it at runtime, never bundle it.
  serverExternalPackages: ["pg"],
  images: {
    formats: ["image/avif", "image/webp"],
    // Only our own pictures may be resized: bundled images and uploads (/api/v1/files/fil_...).
    // `search: ""` refuses query strings, so nobody can make the server resize arbitrary URLs.
    localPatterns: [
      { pathname: "/_next/static/media/**", search: "" },
      { pathname: "/api/v1/files/**", search: "" },
    ],
  },
  async redirects() {
    return [
      ...Object.entries(legacy).map(([from, to]) => ({ source: `/${from}.html`, destination: to, permanent: true })),
      ...pages.map((p) => ({ source: `/${p}.html`, destination: `/${p}`, permanent: true })),
    ];
  },
};

export default nextConfig;
