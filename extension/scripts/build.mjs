/**
 * Builds the extension into extension/dist, ready for "Load unpacked" in
 * chrome://extensions (or zipping for the Chrome Web Store).
 *
 *   npm run build --workspace extension                 one build (minified)
 *   npm run watch --workspace extension                 rebuild on every change (not minified)
 *   IVENTIS_APP_URL=https://app.iventis.com npm run build --workspace extension
 *
 * What it makes:
 *   background.js            the service worker (an ES module)
 *   connect.js, filler.js, reader.js, own.js, recorder.js   content scripts (each one self-contained file)
 *   sidepanel.*, popup.*, options.*      the three pages (html + js + css)
 *   assets/                  fonts used by the pages
 *   icons/icon-*.png         toolbar icons, drawn here from the Iventis mark
 *   manifest.json            written here, for the app address being built for
 */
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const watch = process.argv.includes("--watch");
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const appUrl = (process.env.IVENTIS_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const app = new URL(appUrl);

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, "icons"), { recursive: true });

const common = {
  bundle: true,
  target: "chrome116",
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  jsx: "automatic",
  define: {
    __APP_URL__: JSON.stringify(appUrl),
    __VERSION__: JSON.stringify(pkg.version),
    "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production"),
  },
  loader: { ".woff2": "file", ".woff": "file" },
  assetNames: "assets/[name]-[hash]",
  logLevel: "info",
  legalComments: "none",
};

const builds = [
  // The service worker is an ES module ("type": "module" in the manifest).
  { ...common, entryPoints: { background: "src/background/service-worker.ts" }, format: "esm", outdir: dist },
  // Content scripts and pages: one plain script each (content scripts can't be modules).
  {
    ...common,
    entryPoints: {
      connect: "src/content/connect.ts",
      filler: "src/content/filler.ts",
      recorder: "src/content/recorder.ts",
      reader: "src/content/reader.ts",
      own: "src/content/own.ts",
      sidepanel: "src/sidepanel/main.tsx",
      popup: "src/popup/main.tsx",
      options: "src/options/main.tsx",
    },
    format: "iife",
    outdir: dist,
  },
].map((b) => ({ ...b, absWorkingDir: root }));

// The pages' HTML files are copied as they are.
for (const page of ["sidepanel", "popup", "options"]) {
  await copyFile(join(root, "src", page, "index.html"), join(dist, `${page}.html`));
}

// Match patterns can't carry a port, so the app's host is matched on every port.
// The connect script and the service worker check the exact origin themselves.
const appPattern = `${app.protocol}//${app.hostname}/*`;
const manifest = {
  manifest_version: 3,
  name: "Iventis",
  short_name: "Iventis",
  version: pkg.version,
  description: "List your Iventis events on other event platforms in a few clicks. You check and publish every listing yourself.",
  minimum_chrome_version: "116",
  // downloads: to catch a platform's attendee export that the browser downloads (Eventbrite), read it and remove the copy.
  // activeTab: "Bring people from this page" in the toolbar popup reads the organiser's own page without asking for the site first.
  permissions: ["storage", "scripting", "sidePanel", "downloads", "activeTab"],
  // Development builds (app on localhost) may also use the practice platform on
  // 127.0.0.1 without asking, so it can be tested end to end.
  host_permissions: app.hostname === "localhost" ? [appPattern, "http://127.0.0.1/*"] : [appPattern],
  // Each platform's site is asked for when it's first used (chrome.permissions.request).
  optional_host_permissions: ["https://*/*", "http://*/*"],
  background: { service_worker: "background.js", type: "module" },
  action: { default_title: "Iventis", default_popup: "popup.html", default_icon: icons() },
  side_panel: { default_path: "sidepanel.html" },
  options_ui: { page: "options.html", open_in_tab: true },
  content_scripts: [{ matches: [appPattern], js: ["connect.js"], run_at: "document_idle" }],
  icons: icons(),
};
function icons() {
  return Object.fromEntries([16, 32, 48, 128].map((s) => [String(s), `icons/icon-${s}.png`]));
}
await writeFile(join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

// The toolbar icon: the Iventis mark (gold disc, dark ticket tilted -12°).
const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <circle cx="64" cy="64" r="62" fill="#E8B04B"/>
  <g transform="rotate(-12 64 64) translate(24 24) scale(3.33)">
    <path fill="#06201F" d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/>
  </g>
</svg>`;
const { default: sharp } = await import("sharp");
for (const size of [16, 32, 48, 128]) {
  await sharp(Buffer.from(markSvg)).resize(size, size).png().toFile(join(dist, "icons", `icon-${size}.png`));
}

if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
  console.log(`Watching. Built for ${appUrl}. Load ${dist} in chrome://extensions (Developer mode › Load unpacked).`);
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
  console.log(`\nBuilt Iventis extension ${pkg.version} for ${appUrl} in ${dist}`);
}
