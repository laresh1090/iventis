/**
 * The nightly checks: has a platform changed its create-event form?
 *
 * Opens each step of each platform's form in a real Chrome (its own profile,
 * signed in to the platforms with a test account), fills it from a sample
 * event with the extension's own engine (src/checks), never saves or
 * publishes, judges what it saw (@iventis/site-pack checks.ts), and sends the
 * results to the API, which saves them, shows them on the Sync page and emails
 * the team when something is new.
 *
 *   npm run packs:check                          check every platform, send the results
 *   npm run packs:check -- --only=eventbrite     one platform
 *   npm run packs:check -- --show                watch it work (a visible window)
 *   npm run packs:check -- --dry                 print the results, don't send them
 *   npm run packs:check -- --local               packs from backend/site-packs (before packs:sync); implies --dry
 *   npm run packs:check -- --sign-in             open the checker's Chrome to sign in to the platforms (once, and when told to)
 *
 * Settings (the root .env, or the environment):
 *   CHECKS_APP_URL       the Iventis app to ask for packs and send results to (default APP_URL, else http://localhost:3000)
 *   PACK_CHECK_TOKEN     the same secret as the app's PACK_CHECK_TOKEN
 *   CHECKS_CHROME_PATH   Chrome's program (default: the usual place on Windows, macOS or Linux)
 *   CHECKS_PROFILE_DIR   the checker's own Chrome profile (default ~/.iventis-checks/chrome-profile)
 *   CHECKS_SCREENS_DIR   where a screenshot of each step that isn't "same" goes (default ~/.iventis-checks/screens)
 *   CHECKS_DRAFTS        draft events kept on the test accounts, for steps that only exist inside one: "eventbrite=1234567890"
 *
 * Exit code: 0 nothing changed, 1 something to look at, 2 the checker couldn't run.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkAddress,
  judgeFill,
  judgeVisit,
  sitePackSchema,
  type CheckOutcome,
  type PackCheckReport,
  type PageCheck,
  type SitePack,
} from "@iventis/site-pack";
import * as esbuild from "esbuild";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import type { PageCheckResult } from "../src/checks/page-check.ts";
import { sampleSource } from "../src/checks/sample.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const local = flag("local");
const dry = flag("dry") || local;
const signIn = flag("sign-in");
const only = option("only");
const appUrl = (process.env.CHECKS_APP_URL || process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const token = process.env.PACK_CHECK_TOKEN ?? "";
const profileDir = process.env.CHECKS_PROFILE_DIR || join(homedir(), ".iventis-checks", "chrome-profile");
const screensDir = process.env.CHECKS_SCREENS_DIR || join(homedir(), ".iventis-checks", "screens");
const drafts = new Map(
  (process.env.CHECKS_DRAFTS ?? "")
    .split(",")
    .map((pair) => pair.split("=").map((s) => s.trim()))
    .filter((pair): pair is [string, string] => pair.length === 2 && !!pair[0] && !!pair[1]),
);

const NAVIGATE_MS = 45_000;
const CHECK_MS = 120_000;

function fail(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(2);
}

function chromePath(): string {
  const candidates = [
    process.env.CHECKS_CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    join(homedir(), "AppData/Local/Google/Chrome/Application/chrome.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].filter((p): p is string => !!p);
  const found = candidates.find((p) => existsSync(p));
  if (!found) fail("Chrome wasn't found. Set CHECKS_CHROME_PATH to chrome.exe (or the Chrome program on macOS/Linux).");
  return found;
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  if (!token) fail("PACK_CHECK_TOKEN isn't set. Put the same value in the app's .env and here (see docs/build/22-nightly-checks.md).");
  try {
    return await fetch(`${appUrl}/api/v1${path}`, {
      ...init,
      headers: { "content-type": "application/json", "x-check-token": token, ...(init.headers ?? {}) },
    });
  } catch {
    fail(`The Iventis app at ${appUrl} didn't answer. Is it running? (CHECKS_APP_URL)`);
  }
}

/** The packs to check: what the extension is served, or (--local) the pack files themselves. */
async function loadPacks(): Promise<SitePack[]> {
  if (local) {
    const dir = join(root, "..", "backend", "site-packs");
    const packs: SitePack[] = [];
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json"))) {
      const parsed = sitePackSchema.safeParse(JSON.parse(await readFile(join(dir, file), "utf8")));
      if (!parsed.success) console.warn(`  ${file} isn't a valid pack: skipped`);
      else if (parsed.data.status === "published") packs.push(parsed.data);
    }
    return packs;
  }
  const res = await api("/pack-checks/packs");
  if (res.status === 404) fail(`${appUrl} has nightly checks switched off: set PACK_CHECK_TOKEN in the app's .env and restart it.`);
  if (res.status === 401) fail("The app refused the token: PACK_CHECK_TOKEN here must match the app's.");
  if (!res.ok) fail(`The app answered ${res.status} for the packs.`);
  const body = (await res.json()) as { packs: unknown[] };
  return body.packs.map((p) => sitePackSchema.parse(p));
}

/** The page code (src/checks/entry.ts) as one script, made fresh from the source each run. */
async function pageScript(): Promise<string> {
  const out = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ["src/checks/entry.ts"],
    bundle: true,
    write: false,
    format: "iife",
    target: "chrome116",
    logLevel: "silent",
  });
  // esbuild keeps a helper process running for later builds; there are none, so stop it (else Node never exits).
  await esbuild.stop();
  return out.outputFiles[0]!.text;
}

function launch(visible: boolean): Promise<Browser> {
  return puppeteer.launch({
    executablePath: chromePath(),
    userDataDir: profileDir,
    headless: !visible,
    defaultViewport: visible ? null : { width: 1366, height: 900 },
    args: ["--no-first-run", "--no-default-browser-check", "--window-size=1366,900"],
  });
}

const within = <T>(ms: number, work: Promise<T>, message: string) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);

/**
 * One tab per platform, its steps opened in order, as an organiser goes
 * through them: a platform may show a box only after an answer on an earlier
 * step (the practice platform's address, for an event at a venue), and keeps
 * that answer in its draft. Nothing is ever saved on the platform: the
 * checker never presses its buttons, and leaves without saving.
 */
async function openTab(browser: Browser, script: string): Promise<Page> {
  const page = await browser.newPage();
  // "Leave site? Changes you made may not be saved": yes, leave (that's the point).
  // Any other dialog: dismissed.
  page.on("dialog", (d) => void (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}));
  // Added to every document the tab loads, so a redirect after loading doesn't lose it.
  await page.evaluateOnNewDocument(script);
  return page;
}

async function checkStep(page: Page, pack: SitePack, pageId: string): Promise<PageCheck> {
  const step = pack.pages.find((p) => p.id === pageId)!;
  const base = { site: pack.id, version: pack.version, page: step.id, pageName: step.name };
  const address = checkAddress(pack, step.id, drafts.get(pack.id));
  if (!address) {
    const needsDraft = pack.checks?.pages[step.id]?.includes("{{draft}}");
    return {
      ...base,
      outcome: "not-checked",
      summary: needsDraft
        ? `This step only exists inside a saved event: keep a draft on the test account and set CHECKS_DRAFTS=${pack.id}=<its id>.`
        : "The pack doesn't say where to open this step (checks.pages).",
      problems: [],
      url: null,
    };
  }

  try {
    try {
      const response = await page.goto(address, { waitUntil: "domcontentloaded", timeout: NAVIGATE_MS });
      if (response && response.status() >= 500) {
        return { ...base, outcome: "unreachable", summary: `${address} answered ${response.status()}.`, problems: [], url: page.url() };
      }
    } catch (err) {
      return { ...base, outcome: "unreachable", summary: `${address} didn't load: ${(err as Error).message.split("\n")[0]}`, problems: [], url: null };
    }

    const source = sampleSource(pack.id, appUrl);
    const run = () =>
      page.evaluate(
        (p, id, s) => (window as unknown as { __iventisCheckPage: (...a: unknown[]) => Promise<unknown> }).__iventisCheckPage(p, id, s),
        pack as never,
        step.id,
        source as never,
      ) as Promise<PageCheckResult>;
    let result: PageCheckResult;
    try {
      result = await within(CHECK_MS, run(), `The check didn't finish in ${CHECK_MS / 1000} seconds.`);
    } catch (err) {
      // The page navigated while being checked (a sign-in redirect, a client-side redirect): check once more where it landed.
      if (!/context was destroyed|detached|navigat/i.test((err as Error).message)) throw err;
      await page.waitForNetworkIdle({ idleTime: 1000, timeout: NAVIGATE_MS }).catch(() => {});
      result = await within(CHECK_MS, run(), `The check didn't finish in ${CHECK_MS / 1000} seconds.`);
    }

    const judged = judgeVisit(pack, step, result.visit) ?? judgeFill(result.report!);
    const check: PageCheck = { ...base, ...judged, url: result.visit.url };
    if (check.outcome !== "same") await screenshot(page, pack.id, step.id);
    return check;
  } catch (err) {
    await screenshot(page, pack.id, step.id);
    return { ...base, outcome: "unreachable", summary: (err as Error).message.split("\n")[0]!.slice(0, 400), problems: [], url: page.url() };
  }
}

async function screenshot(page: Page, site: string, step: string) {
  try {
    await mkdir(screensDir, { recursive: true });
    const file = join(screensDir, `${new Date().toISOString().slice(0, 10)}-${site}-${step}.png`);
    await page.screenshot({ path: file as `${string}.png`, fullPage: true });
    console.log(`      screenshot: ${file}`);
  } catch {
    // A screenshot is a help, never a reason to fail the check.
  }
}

const MARK: Record<CheckOutcome, string> = {
  same: "✓",
  minor: "!",
  major: "✗",
  "not-recognised": "✗",
  "signed-out": "?",
  unreachable: "?",
  "not-checked": "–",
};

async function main() {
  const packs = (await loadPacks()).filter((p) => !only || p.id === only);
  if (packs.length === 0) fail(only ? `No published pack "${only}".` : "No packs to check.");

  if (signIn) {
    const browser = await launch(true);
    const [first] = await browser.pages();
    const outside = packs.filter((p) => !p.internal);
    for (const [i, pack] of outside.entries()) {
      const tab = i === 0 && first ? first : await browser.newPage();
      await tab.goto(pack.startUrl).catch(() => {});
    }
    console.log(`\nThe checker's Chrome is open (profile ${profileDir}).`);
    console.log(`Sign in to ${outside.map((p) => p.name).join(", ") || "the platforms"} with the TEST account, then close the window.\n`);
    await new Promise<void>((resolve) => browser.on("disconnected", () => resolve()));
    return;
  }

  const script = await pageScript();
  const browser = await launch(flag("show"));
  const browserVersion = await browser.version();
  const startedAt = new Date().toISOString();
  const results: PageCheck[] = [];
  try {
    for (const pack of packs) {
      console.log(`\n${pack.name} (${pack.version})`);
      const tab = await openTab(browser, script);
      for (const step of pack.pages) {
        const check = await checkStep(tab, pack, step.id);
        results.push(check);
        console.log(`  ${MARK[check.outcome]} ${check.pageName.padEnd(22)} ${check.outcome.padEnd(15)} ${check.summary}`);
        for (const p of check.problems) console.log(`      ${p.label}: ${p.reason}`);
      }
      // Closed without "Leave site?": nothing typed is ever saved.
      await tab.close({ runBeforeUnload: false }).catch(() => {});
    }
  } finally {
    await browser.close();
  }

  const report: PackCheckReport = { startedAt, finishedAt: new Date().toISOString(), browser: browserVersion, results };
  if (dry) {
    console.log("\n(--dry: not sent)");
  } else {
    const res = await api("/pack-checks", { method: "POST", body: JSON.stringify(report) });
    if (!res.ok) fail(`The app refused the results (${res.status}): ${await res.text()}`);
    const body = (await res.json()) as { saved: number; emailed: boolean; alerts: unknown[] };
    console.log(`\nSent ${body.saved} results. ${body.alerts.length ? `${body.alerts.length} new, ${body.emailed ? "the team was emailed" : "nobody emailed (TEAM_ALERT_EMAIL isn't set)"}.` : "Nothing new."}`);
  }
  process.exitCode = results.some((r) => r.outcome !== "same" && r.outcome !== "not-checked") ? 1 : 0;
}

// Exit as soon as the work is done: a scheduled run must never hang on a leftover connection.
main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => fail((err as Error).stack ?? String(err)));
