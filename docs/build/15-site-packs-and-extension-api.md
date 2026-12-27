# 15. Site packs and the extension API

**Goal:** the backend half of listing events on other platforms (Phase 2). After this guide:
- **Site packs** exist: one JSON file per event platform that says how to recognise each step of its create-event form, which box gets which piece of the event, and how to spot the "your event is live" page. They live in `backend/site-packs/`, are checked by a shared package (`@iventis/site-pack`) and copied into the database by `npm run packs:sync`.
- **The browser extension can connect** to a workspace with its own token (`ivx_…`), made on the web app's `/extension/connect` page. The token only works on endpoints marked for the extension.
- **Thirteen endpoints** give the extension what it needs (the events, the platforms, one event "in the shape packs read") and take back what happened (started, filled, blocked, published, stopped), so Iventis knows where each event is listed.
- **Every visit and registration remembers where it came from** (`?src=eventbrite` on the event page link): this is the raw material for Ivy's "Channel truth" (D-66).
- **A practice platform pack** (`practice.json`) maps the pretend platform used to test the extension (guide 16).

**Time:** about 5–6 hours.

**Before you start:** guide 14 is done, `npm test` passes (154 tests) and `npm run db:seed` works.

## What you will build

```
backend/site-packs/practice.json ──npm run packs:sync──▶ site_packs table (one row per platform)
         ▲                                                   │
         │ npm run packs:draft (from a recording)            │ GET /extension/sites, /extension/sites/{id}
         │                                                   ▼
extension_recordings ◀── POST /extension/recordings ──── Browser extension ── Authorization: Bearer ivx_…
                                                             │   ▲
           GET /extension/events, /listing-source ───────────┘   │ token made by POST /extension/browsers
           PUT /extension/events/{id}/listings/{platform}        │ (web app, logged in) and handed to the
                 │                                               │ extension by /extension/connect
                 ▼
             listings (one per event + platform) + listing_activity (what happened, newest first)

Event page link with ?src=practice ─▶ page_views.channel, registrations.channel, orders.channel
```

Words used in this guide:
- **Platform:** an event site like Eventbrite where the organiser also wants the event listed. Iventis never calls their APIs (D-62): the extension fills their forms in the organiser's own logged-in browser.
- **Site pack ("pack"):** the JSON description of one platform's form. Its **id** is the platform's id (`practice`, `eventbrite`), its **version** is `YYYY-MM-DD.N`.
- **Step / page:** one screen of the platform's create-event form (Basic info, Date and location...). A pack lists them in `pages`.
- **Field rule:** one entry in `fields`: which box (`find`), what kind of box (`kind`), which value (`source`, a dotted path into the listing source) and how to change it first (`transform`).
- **Listing source:** one Iventis event turned into the plain shape every pack reads (`event.title`, `event.startDate`, `tickets[0].price`...). Built by the backend, so the extension never needs to know Iventis's tables.
- **Fill report:** what the extension did on one step: filled, needs checking (with a reason) and skipped (with a reason).
- **Baseline / fingerprint / drift:** a **fingerprint** is the list of boxes a step had (their labels and kinds). The pack keeps one per step as its **baseline**. When a platform changes its form, today's fingerprint differs from the baseline: that is **drift**. Minor drift fills and warns; **major** drift fills nothing on that step, so nothing goes in the wrong box.
- **Recording:** what the extension's site recorder captured while someone created an event on a new platform. A developer turns it into a draft pack.
- **Channel:** where a visitor came from: the platform id from `?src=`, or empty for direct visits.

Decisions for this guide: D-62, D-63, D-66 (already recorded), and D-67 to D-71 in `DECISIONS.md`.

---

## Step 1: The shared package `@iventis/site-pack`

The pack format is used in three places: the backend (checking packs, building drafts), the extension (filling) and the tests. It lives in its own npm workspace so all three import the same code.

### 1a. Add `packages/` to the workspaces

In the root `package.json`, `workspaces` becomes:

```json
"workspaces": ["packages/*", "backend", "extension", "frontend"],
```

`packages/*` comes first so npm links it before the packages that depend on it. (The `extension` workspace is created in guide 16; listing it now is harmless.)

Add these root scripts next to the existing ones:

```json
"extension:build": "npm run build --workspace extension",
"extension:watch": "npm run watch --workspace extension",
"packs:sync": "npm run packs:sync --workspace backend",
"packs:draft": "npm run packs:draft --workspace backend",
```

### 1b. Package files

Create `packages/site-pack/package.json`:

```json
{
  "name": "@iventis/site-pack",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "What Iventis knows about one event platform (a site pack): the format, the value transforms, drift checks and turning a recording into a draft pack. Shared by the backend and the extension.",
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "typescript": "^5.9.3",
    "vitest": "^5.1.2"
  },
  "sideEffects": false
}
```

`exports` has two entries:
- `"."` is the whole package (with the zod schemas). The backend uses this.
- `"./*"` lets the extension import single files such as `@iventis/site-pack/hosts`. The files `hosts.ts`, `path.ts`, `reasons.ts`, `redact.ts`, `transforms.ts` and `drift.ts` don't import zod, so the extension's scripts stay small (the filler is 30 KB instead of 480 KB; see guide 16).

There is no build step: Node 24 runs `.ts` files directly (type stripping), Next.js compiles it (step 1d) and esbuild bundles it for the extension.

`packages/site-pack/tsconfig.json` (`lib` includes `DOM` because `URL` is used, and the same strict options as the backend):

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "strict": true,
    "noUnusedLocals": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "lib": ["ES2023", "DOM"],
    "types": []
  },
  "include": ["src", "tests"]
}
```

`packages/site-pack/vitest.config.ts`:

```ts
/** Tests for the site-pack package: pure functions, no database, no browser. */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
```

### 1c. The pack schema: `src/schema.ts`

This is the heart of the format. Read the comments: they are the documentation for whoever writes a pack.

```ts
/**
 * The site pack format: everything the extension knows about one event
 * platform (Eventbrite, Event.io, ...), written as data.
 *
 * A pack says:
 *   - which websites it is for (hosts) and where creating an event starts (startUrl)
 *   - how to recognise each step of the platform's create-event form (pages)
 *   - for each box on those steps: which Iventis value goes in, how to find the
 *     box, what kind of control it is, and how to turn the value into what the
 *     platform accepts (fields)
 *   - how to tell the event was published, and read its address back (success)
 *   - what the form looked like when it was recorded (baseline), so the
 *     extension can refuse to fill a form that has changed (drift)
 *
 * Packs are served by the Iventis API (GET /api/v1/extension/sites/{id}), so
 * fixing or adding a platform never needs a new extension release (D-63).
 * The extension only contains the engine that reads packs, and the fixed list
 * of transforms below. A pack can't run code: it can only name transforms.
 */
import { z } from "zod";
import { hostMatches } from "./hosts.ts";

/** Bumped only when the format changes in a way old extensions can't read. */
export const PACK_SCHEMA_VERSION = 1;

/** True when `source` compiles as a JavaScript regular expression. */
function isRegex(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

/** A regular expression written as a string, e.g. "^/organizations/events/\\d+". Checked when the pack is loaded. */
const regex = z.string().min(1).refine(isRegex, "Not a valid regular expression.");

// ---------------------------------------------------------------------------
// Transforms: a fixed list of named, safe conversions (no code in packs)
// ---------------------------------------------------------------------------

export const transformSchema = z.discriminatedUnion("name", [
  /** Text, optionally without HTML, on one line, or cut to a length (cut at a word, with "…"). */
  z.object({
    name: z.literal("text"),
    maxLength: z.int().positive().optional(),
    stripHtml: z.boolean().optional(),
    singleLine: z.boolean().optional(),
  }),
  /** A local date "2030-06-01" written the platform's way, e.g. "MM/DD/YYYY" or "ddd, D MMM YYYY". */
  z.object({ name: z.literal("date"), format: z.string().min(1) }),
  /** A local time "20:00" written the platform's way, e.g. "h:mm A" -> "8:00 PM". */
  z.object({ name: z.literal("time"), format: z.string().min(1) }),
  /** Money in the smallest unit (kobo, cents) as the main unit: 450000 -> "4500" or "4500.00" or "4,500". */
  z.object({
    name: z.literal("money"),
    decimals: z.union([z.literal(0), z.literal(2)]).optional(),
    thousands: z.boolean().optional(),
  }),
  /** Look the value up in a table: { "meetup": "Networking" }. `otherwise` when it isn't there (else: no value). */
  z.object({ name: z.literal("map"), table: z.record(z.string(), z.string()), otherwise: z.string().optional() }),
  /** A list joined into one text: ["ai", "fintech"] -> "ai, fintech". */
  z.object({ name: z.literal("join"), separator: z.string() }),
  /** Text built from several values: "{{event.venueName}}, {{event.address}}". Empty parts and their separators are dropped. */
  z.object({ name: z.literal("template"), template: z.string().min(1) }),
  /** true/false as the platform's words: { yes: "Yes", no: "No" }. */
  z.object({ name: z.literal("boolean"), yes: z.string(), no: z.string() }),
  /** Always this value, whatever the event says (e.g. a "Public" visibility option). */
  z.object({ name: z.literal("fixed"), value: z.string() }),
  /** The first item of a list. */
  z.object({ name: z.literal("first") }),
  /** Upper, lower or Title Case. */
  z.object({ name: z.literal("case"), to: z.enum(["upper", "lower", "title"]) }),
]);
export type Transform = z.infer<typeof transformSchema>;
export type TransformName = Transform["name"];

// ---------------------------------------------------------------------------
// Finding pages and controls
// ---------------------------------------------------------------------------

/**
 * How to recognise a page (a step of the form, or the "published" page).
 * Every part given must match. Give at least one.
 */
export const pageMatchSchema = z
  .object({
    /** Regex on the address path + query, e.g. "^/organizations/events/create". */
    url: regex.optional(),
    /** Regex on the main heading (the first visible h1, else h2), case ignored. */
    heading: regex.optional(),
    /** A CSS selector that must exist on the page. */
    selector: z.string().min(1).optional(),
    /** Regex on the page's visible text, case ignored. Slowest; use last. */
    text: regex.optional(),
  })
  .refine((m) => m.url || m.heading || m.selector || m.text, "Give at least one of url, heading, selector or text.");
export type PageMatch = z.infer<typeof pageMatchSchema>;

/**
 * How to find one control. Tried in this order, first hit wins:
 * selector, name, testId, label, placeholder.
 * Prefer what a platform keeps stable (labels people read, name attributes,
 * test ids) over generated class names, which change on every deploy.
 */
export const findSchema = z
  .object({
    selector: z.string().min(1).optional(),
    /** The control's name attribute. */
    name: z.string().min(1).optional(),
    /** data-testid, data-test, data-qa or data-automation (platforms use different ones). */
    testId: z.string().min(1).optional(),
    /** Regex on the control's label (its <label>, aria-label or aria-labelledby text), case ignored. */
    label: regex.optional(),
    /** Regex on the placeholder, case ignored. */
    placeholder: regex.optional(),
    /** When several controls match, which one (0 = first). */
    nth: z.int().min(0).optional(),
    /** Only look inside this element (a section of the page). */
    within: z.string().min(1).optional(),
  })
  .refine(
    (f) => f.selector || f.name || f.testId || f.label || f.placeholder,
    "Give at least one of selector, name, testId, label or placeholder.",
  );
export type Find = z.infer<typeof findSchema>;

export const INPUT_KINDS = [
  "text", // <input> of any text-like type, typed into
  "textarea",
  "select", // a real <select>
  "radio", // a group of radio buttons; the option is picked by value or label
  "checkbox", // ticked when the value is true / "yes" / non-empty, unticked when false
  "date", // <input type="date"> (value YYYY-MM-DD), or a text box with a date transform
  "time", // <input type="time"> (value HH:mm), or a text box with a time transform
  "richtext", // a contenteditable editor (ProseMirror, Draft.js, Quill...)
  "combobox", // a scripted dropdown: opened with the mouse, option clicked by its text
  "click", // not a box: a button or tab to press (e.g. "Add ticket"); the value only decides whether to press
] as const;
export const inputKindSchema = z.enum(INPUT_KINDS);
export type InputKind = z.infer<typeof inputKindSchema>;

/** Only fill this rule when a value in the listing source meets a condition. */
export const conditionSchema = z
  .object({
    source: z.string().min(1),
    equals: z.union([z.string(), z.number(), z.boolean()]).optional(),
    oneOf: z.array(z.string()).optional(),
    notEmpty: z.boolean().optional(),
  })
  .refine((c) => c.equals !== undefined || c.oneOf || c.notEmpty !== undefined, "Give equals, oneOf or notEmpty.");
export type Condition = z.infer<typeof conditionSchema>;

/** One box on the platform's form, and the Iventis value that goes in it. */
export const fieldRuleSchema = z.object({
  /** Unique key inside the pack, e.g. "title", "start-date". Used in reports and the drift baseline. */
  field: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "Use lower-case letters, digits and dashes."),
  /** What the organiser reads in the fill report: "Event title". */
  label: z.string().min(1),
  /** The page id (from `pages`) this box is on. */
  page: z.string().min(1),
  /** Dotted path into the listing source: "event.title", "tickets.0.price". Not needed for kind "click" or a "fixed" transform. */
  source: z.string().min(1).optional(),
  kind: inputKindSchema,
  find: findSchema,
  /** Applied in order to the source value. */
  transform: z.array(transformSchema).optional(),
  /** For select, radio and combobox: match the option by its value or by its visible text (default text). */
  optionMatch: z.enum(["value", "text"]).optional(),
  /** For select: when the list has only one real option, pick it whatever the value. */
  soleOption: z.boolean().optional(),
  /** Wait up to this long (ms) for the control to appear or become visible, e.g. after a previous answer reveals it. */
  waitMs: z.int().min(0).max(10_000).optional(),
  /** Only fill when this holds (e.g. venue boxes only when event.format is "in_person"). */
  when: conditionSchema.optional(),
  /** Missing on the page isn't a problem worth showing (e.g. a box the platform only sometimes shows). */
  optional: z.boolean().optional(),
  /** Leave this box out of drift checks (it comes and goes by design). */
  driftExempt: z.boolean().optional(),
});
export type FieldRule = z.infer<typeof fieldRuleSchema>;

export const pageSchema = z.object({
  /** Short id, e.g. "basics", "details", "tickets", "publish". */
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  /** What the organiser reads: "Basic info". */
  name: z.string().min(1),
  match: pageMatchSchema,
});
export type PackPage = z.infer<typeof pageSchema>;

// ---------------------------------------------------------------------------
// Reading the published listing back
// ---------------------------------------------------------------------------

export const successSchema = z.object({
  /** How to recognise the page the platform shows once the event is published. */
  match: pageMatchSchema,
  /** Regex on the full address with one capture group: the platform's id for the event. */
  idPattern: regex.optional(),
  /** Where the public listing lives, with {{id}} from idPattern: "https://www.eventbrite.com/e/{{id}}". */
  listingUrlTemplate: z.string().min(1).optional(),
  /** Or: a link on the success page that points at the public listing. */
  listingLink: z.string().min(1).optional(),
});
export type SuccessRule = z.infer<typeof successSchema>;

// ---------------------------------------------------------------------------
// Drift: what the form looked like when it was recorded
// ---------------------------------------------------------------------------

/** One mapped box as it was seen: there or not, its kind, its label. */
export const anchorSchema = z.object({
  field: z.string(),
  present: z.boolean(),
  kind: z.string().nullable(),
  label: z.string().nullable(),
});
export type Anchor = z.infer<typeof anchorSchema>;

/** A page's fingerprint: the mapped boxes plus how many controls the page has. */
export const fingerprintSchema = z.object({
  controlCount: z.int().min(0),
  anchors: z.array(anchorSchema),
});
export type Fingerprint = z.infer<typeof fingerprintSchema>;

export const driftThresholdsSchema = z.object({
  /** More than this share of the recorded boxes gone = major (default 0.34). */
  majorMissingRatio: z.number().min(0).max(1).default(0.34),
  /** The page's number of controls may differ by this much before it is mentioned (default 3). */
  controlTolerance: z.int().min(0).default(3),
});
export type DriftThresholds = z.infer<typeof driftThresholdsSchema>;

// ---------------------------------------------------------------------------
// The pack
// ---------------------------------------------------------------------------

/** "www.eventbrite.com" or "*.eventbrite.com" (any sub-domain, and the bare domain). */
const hostSchema = z
  .string()
  .regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, "A host name such as www.eventbrite.com or *.eventbrite.com.");

export const sitePackSchema = z
  .object({
    schema: z.literal(PACK_SCHEMA_VERSION),
    /** The platform's id, also the value of ?src= on tracked links: "eventbrite". */
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
    name: z.string().min(1),
    /** Changed whenever anything in the pack changes: "2026-12-22.1". Saved with each listing. */
    version: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/, "Use the date and a number: 2026-12-22.1"),
    /** draft: being made, never served; published: served to everyone; retired: no longer offered. */
    status: z.enum(["draft", "published", "retired"]),
    /** Only served outside production (the practice platform used in tests and demos). */
    internal: z.boolean().optional(),
    hosts: z.array(hostSchema).min(1),
    /** Where creating an event starts on the platform. */
    startUrl: z.url({ protocol: /^https?$/ }),
    /** A colour for the platform's chip in the panel. */
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    /** Notes for the organiser shown before filling ("Sign in to Eventbrite first."). */
    tips: z.array(z.string()).optional(),
    /** The platform's limits, for writing copy that fits (Ivy, Phase 4). */
    limits: z
      .object({ title: z.int().positive().optional(), summary: z.int().positive().optional(), description: z.int().positive().optional() })
      .optional(),
    pages: z.array(pageSchema).min(1),
    fields: z.array(fieldRuleSchema),
    success: successSchema,
    /** Fingerprint of each page when recorded, by page id. Missing = never checked (a warning, not a block). */
    baseline: z.record(z.string(), fingerprintSchema).default({}),
    drift: driftThresholdsSchema.optional(),
  })
  .superRefine((pack, ctx) => {
    const pageIds = new Set(pack.pages.map((p) => p.id));
    if (pageIds.size !== pack.pages.length) ctx.addIssue({ code: "custom", path: ["pages"], message: "Two pages have the same id." });
    const seen = new Set<string>();
    pack.fields.forEach((f, i) => {
      if (seen.has(f.field)) ctx.addIssue({ code: "custom", path: ["fields", i, "field"], message: `"${f.field}" is used twice.` });
      seen.add(f.field);
      if (!pageIds.has(f.page)) ctx.addIssue({ code: "custom", path: ["fields", i, "page"], message: `No page "${f.page}".` });
      const fixed = f.transform?.some((t) => t.name === "fixed" || t.name === "template");
      if (!f.source && f.kind !== "click" && !fixed) {
        ctx.addIssue({ code: "custom", path: ["fields", i, "source"], message: "Give a source (or a fixed/template transform)." });
      }
    });
    for (const id of Object.keys(pack.baseline)) {
      if (!pageIds.has(id)) ctx.addIssue({ code: "custom", path: ["baseline", id], message: `No page "${id}".` });
    }
    const startHost = (() => {
      try {
        return new URL(pack.startUrl).hostname;
      } catch {
        return null;
      }
    })();
    if (startHost && !pack.hosts.some((h) => hostMatches(h, startHost))) {
      ctx.addIssue({ code: "custom", path: ["startUrl"], message: "startUrl is not on one of the pack's hosts." });
    }
  });
export type SitePack = z.infer<typeof sitePackSchema>;
/** A pack as written in a JSON file, before defaults are filled in. */
export type SitePackInput = z.input<typeof sitePackSchema>;

/** The short form listed to the extension and the web app (no rules). */
export type SitePackSummary = Pick<SitePack, "id" | "name" | "version" | "hosts" | "startUrl" | "color" | "tips"> & {
  internal: boolean;
};

export function summarizePack(pack: SitePack): SitePackSummary {
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    hosts: pack.hosts,
    startUrl: pack.startUrl,
    color: pack.color,
    tips: pack.tips,
    internal: pack.internal ?? false,
  };
}

export { hostMatches, hostPermissions, packForUrl } from "./hosts.ts";
```

Things to notice:
- `find` can locate a box six ways. **Prefer `label`** (a regular expression on the visible label): it survives a platform renaming its CSS classes, and if the label changes the box simply goes missing (minor drift) rather than being filled with the wrong value.
- `when` makes a rule conditional (the address only for in-person events).
- `optional: true` means "if the event has no value, skip quietly" (instead of asking the organiser to check it).
- `driftExempt: true` leaves a box out of the fingerprint (for boxes that come and go on their own).
- The final `superRefine` catches mistakes a schema can't express: two rules with the same `field`, a rule on a step that doesn't exist, a `startUrl` on a host the pack doesn't cover.

### 1d. Which pack is for which website: `src/hosts.ts`

```ts
/**
 * Which pack is for which website, and the Chrome permission patterns for a
 * pack. No zod here (the extension bundles this).
 */
import type { SitePack } from "./schema.ts";

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Does a pack host ("www.eventbrite.com" or "*.eventbrite.com") cover this host name? */
export function hostMatches(pattern: string, host: string): boolean {
  const h = host.toLowerCase();
  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return h === base || h.endsWith(`.${base}`);
  }
  return h === pattern;
}

/** The pack whose hosts cover this address, if any. */
export function packForUrl<P extends Pick<SitePack, "hosts">>(packs: P[], url: string): P | null {
  const host = safeHost(url);
  if (!host) return null;
  return packs.find((p) => p.hosts.some((pattern) => hostMatches(pattern, host))) ?? null;
}

/** Chrome match patterns for the pack's hosts, for asking the organiser's permission: "https://*.eventbrite.com/*". */
export function hostPermissions(pack: Pick<SitePack, "hosts" | "startUrl">): string[] {
  const scheme = new URL(pack.startUrl).protocol === "http:" ? "http" : "https";
  return pack.hosts.map((h) => `${scheme}://${h}/*`);
}
```

`hostPermissions()` turns `hosts` into Chrome match patterns (`https://*.eventbrite.com/*`). The extension asks the organiser for exactly these, and only for the platform they are about to use.

### 1e. Reading values: `src/path.ts`

```ts
/**
 * Reading values out of a listing source by dotted path. No zod here, so the
 * extension can use it without bundling the schemas.
 */
/**
 * Reads a dotted path: get(source, "tickets.0.name").
 * A missing step gives undefined, never an error.
 */
export function readPath(root: unknown, path: string): unknown {
  let cursor: unknown = root;
  for (const step of path.split(".")) {
    if (cursor === null || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[step];
  }
  return cursor;
}

/** null, undefined, "", "   " and [] count as empty. 0 and false do not. */
export function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}
```

### 1f. The listing source: `src/source.ts`

```ts
/**
 * The listing source: one Iventis event, in the shape site packs read.
 *
 * The server builds it (GET /api/v1/extension/events/{id}/listing-source) and
 * the extension fills forms from it. Field rules point into it with dotted
 * paths: "event.title", "event.startDate", "tickets.0.price".
 *
 * Dates and times are already worked out in the event's own time zone
 * ("2030-06-01", "20:00"), so the extension never does time-zone maths: a
 * platform always receives the local time the organiser typed.
 */
import { z } from "zod";

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const localTime = z.string().regex(/^\d{2}:\d{2}$/);

export const listingTicketSchema = z.object({
  name: z.string(),
  /** In the main unit, e.g. 4500 for ₦4,500. 0 when free. */
  price: z.number(),
  /** In the smallest unit (kobo, cents), for the "money" transform. */
  priceMinor: z.int(),
  free: z.boolean(),
  currency: z.string(),
  /** null = unlimited. */
  capacity: z.int().nullable(),
  salesStartDate: localDate.nullable(),
  salesStartTime: localTime.nullable(),
  salesEndDate: localDate.nullable(),
  salesEndTime: localTime.nullable(),
});
export type ListingTicket = z.infer<typeof listingTicketSchema>;

export const listingSourceSchema = z.object({
  /** The platform this source was made for: its pack id. */
  platform: z.string(),
  event: z.object({
    id: z.string(),
    title: z.string(),
    summary: z.string(),
    /** Plain text, paragraphs separated by a blank line. */
    description: z.string(),
    /** The same as simple HTML (<p>, <br>), for platforms whose editor keeps formatting. */
    descriptionHtml: z.string(),
    category: z.string().nullable(),
    /** in_person | online | hybrid */
    format: z.string(),
    tags: z.array(z.string()),
    timezone: z.string(),
    startDate: localDate.nullable(),
    startTime: localTime.nullable(),
    endDate: localDate.nullable(),
    endTime: localTime.nullable(),
    /** Exact moments (ISO 8601, UTC), for platforms that take them. */
    startsAt: z.string().nullable(),
    endsAt: z.string().nullable(),
    venueName: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    /** The event's online link is only for registered guests, so it is never sent to platforms. */
    online: z.boolean(),
    /** The cover picture, as an address the extension can download. */
    coverUrl: z.string().nullable(),
    /** The Iventis event page, tagged with ?src=<platform> so visits and sign-ups from this listing are counted. */
    pageUrl: z.string().nullable(),
    currency: z.string(),
    /** True when every ticket on sale is free. */
    isFree: z.boolean(),
    /** All on-sale tickets' capacities added up; null when any is unlimited. */
    capacity: z.int().nullable(),
  }),
  organiser: z.object({ name: z.string(), workspace: z.string() }),
  /** Tickets the public can buy (hidden, invite-only tickets are left out). */
  tickets: z.array(listingTicketSchema),
  agenda: z.array(z.object({ time: z.string().nullable(), title: z.string() })),
  speakers: z.array(z.object({ name: z.string(), role: z.string().nullable() })),
});
export type ListingSource = z.infer<typeof listingSourceSchema>;

export { isEmpty, readPath } from "./path.ts";
```

Dates and times are **local to the event** (`startDate: "2027-01-08"`, `startTime: "09:00"`), because that is what platforms' forms ask for. `pageUrl` already carries `?src=<platform>` so registrations coming back from that platform are counted (step 7).

### 1g. Transforms: `src/transforms.ts`

```ts
/**
 * The named transforms a site pack can use, implemented once here and used by
 * the extension (when filling) and the backend (pack previews and tests).
 *
 * Each transform takes the value so far and returns the next one. A transform
 * that can't make a value returns null, and the field is reported as
 * "no value the platform accepts" instead of putting something wrong in the box.
 */
import type { Transform } from "./schema.ts";
import { isEmpty, readPath } from "./path.ts";

export type FillValue = string | string[] | boolean | number | null;

/** Runs the transforms in order. `source` is the whole listing source (for templates). */
export function applyTransforms(value: unknown, transforms: readonly Transform[] | undefined, source: unknown): FillValue {
  let current: unknown = value;
  for (const t of transforms ?? []) {
    // These two don't use the value so far, so they also work when it's empty.
    if (t.name === "fixed") {
      current = t.value;
      continue;
    }
    if (t.name === "template") {
      current = renderTemplate(t.template, source);
      continue;
    }
    if (current === null || current === undefined) return null;
    current = applyOne(current, t);
  }
  return normalise(current);
}

function applyOne(value: unknown, t: Exclude<Transform, { name: "fixed" | "template" }>): unknown {
  switch (t.name) {
    case "text": {
      let text = Array.isArray(value) ? value.join(", ") : String(value);
      if (t.stripHtml) text = htmlToText(text);
      if (t.singleLine) text = text.replace(/\s+/g, " ").trim();
      if (t.maxLength) text = cut(text, t.maxLength);
      return text;
    }
    case "date":
      return typeof value === "string" ? formatDate(value, t.format) : null;
    case "time":
      return typeof value === "string" ? formatTime(value, t.format) : null;
    case "money": {
      const minor = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(minor)) return null;
      return formatMoney(minor, t.decimals ?? 0, t.thousands ?? false);
    }
    case "map": {
      const key = String(value);
      if (Object.hasOwn(t.table, key)) return t.table[key];
      return t.otherwise ?? null;
    }
    case "join":
      return Array.isArray(value) ? value.filter((v) => !isEmpty(v)).join(t.separator) : String(value);
    case "boolean":
      return truthy(value) ? t.yes : t.no;
    case "first":
      return Array.isArray(value) ? (value[0] ?? null) : value;
    case "case": {
      const text = String(value);
      if (t.to === "upper") return text.toUpperCase();
      if (t.to === "lower") return text.toLowerCase();
      return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
    }
  }
}

/** Empty strings and lists become null; everything else stays as it is. */
function normalise(value: unknown): FillValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim() === "" ? null : value;
  if (Array.isArray(value)) {
    const items = value.filter((v) => !isEmpty(v)).map(String);
    return items.length ? items : null;
  }
  if (typeof value === "boolean" || typeof value === "number") return value;
  return String(value);
}

export function truthy(value: unknown): boolean {
  if (typeof value === "string") return !["", "false", "no", "0", "off"].includes(value.trim().toLowerCase());
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value);
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** Simple HTML to plain text: paragraphs become blank lines, <br> a new line, tags removed. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Cuts at the last word that fits and adds "…", so the text stays within `max` characters. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  const room = text.slice(0, max - 1);
  const lastSpace = room.lastIndexOf(" ");
  return `${(lastSpace >= max * 0.5 ? room.slice(0, lastSpace) : room).trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// Dates and times (the source already holds local values: "2030-06-01", "20:00")
// ---------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * "2030-06-01" with "MM/DD/YYYY" -> "06/01/2030".
 * Tokens: YYYY YY MMMM MMM MM M DD D dddd ddd. Text in [brackets] is kept as it is.
 */
export function formatDate(isoDate: string, format: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const tokens: Record<string, string> = {
    YYYY: String(y),
    YY: String(y).slice(-2),
    MMMM: MONTHS[mo - 1]!,
    MMM: MONTHS[mo - 1]!.slice(0, 3),
    MM: pad(mo),
    M: String(mo),
    dddd: DAYS[weekday]!,
    ddd: DAYS[weekday]!.slice(0, 3),
    DD: pad(d),
    D: String(d),
  };
  return format.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|DD|D/g, (match, literal?: string) =>
    literal !== undefined ? literal : tokens[match]!,
  );
}

/**
 * "20:05" with "h:mm A" -> "8:05 PM".
 * Tokens: HH H hh h mm A a. Text in [brackets] is kept as it is.
 */
export function formatTime(time: string, format: string): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2])];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const tokens: Record<string, string> = {
    HH: pad(h),
    H: String(h),
    hh: pad(h12),
    h: String(h12),
    mm: pad(min),
    A: h < 12 ? "AM" : "PM",
    a: h < 12 ? "am" : "pm",
  };
  return format.replace(/\[([^\]]*)\]|HH|H|hh|h|mm|A|a/g, (match, literal?: string) =>
    literal !== undefined ? literal : tokens[match]!,
  );
}

/** 450000 (kobo) -> "4500", "4500.00" or "4,500". */
export function formatMoney(minor: number, decimals: 0 | 2, thousands: boolean): string {
  const major = minor / 100;
  const fixed = decimals === 2 ? major.toFixed(2) : String(Math.round(major));
  if (!thousands) return fixed;
  const [whole, frac] = fixed.split(".");
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${grouped}.${frac}` : grouped;
}

// ---------------------------------------------------------------------------
// Templates: "{{event.venueName}}, {{event.address}}"
// ---------------------------------------------------------------------------

/**
 * Fills {{paths}} from the source. An empty value is dropped together with
 * the separator before it (or after it, for the first one), so a missing
 * venue name gives "12 Admiralty Way", not ", 12 Admiralty Way".
 * Returns null when every value is empty.
 */
export function renderTemplate(template: string, source: unknown): string | null {
  const parts = template.split(/(\{\{\s*[\w.]+\s*\}\})/);
  // parts alternate: literal, placeholder, literal, placeholder, ..., literal
  const pieces: Array<{ literal: string; value: string | null }> = [];
  const lead = parts[0] ?? "";
  for (let i = 1; i < parts.length; i += 2) {
    const path = parts[i]!.replace(/[{}\s]/g, "");
    const raw = readPath(source, path);
    const value = isEmpty(raw) ? null : Array.isArray(raw) ? raw.join(", ") : String(raw);
    // The text between the previous placeholder and this one is this value's separator.
    pieces.push({ literal: i === 1 ? "" : parts[i - 1]!, value });
  }
  if (pieces.length === 0) return template;
  const tail = parts[parts.length - 1] ?? "";
  const kept = pieces.filter((p) => p.value !== null);
  if (kept.length === 0) return null;
  // The first kept value never takes a separator in front of it.
  const body = kept.map((p, i) => (i === 0 ? p.value : p.literal + p.value)).join("");
  return lead + body + tail;
}
```

Each transform takes the value so far and returns the next one. Example: a platform wants `31/12/2026` and the source has `2026-12-31`:

```json
{ "source": "event.startDate", "transform": [{ "type": "date", "format": "DD/MM/YYYY" }] }
```

### 1h. Drift: `src/drift.ts`

```ts
/**
 * Drift: has the platform changed its form since we recorded it?
 *
 * Before filling a page the extension takes its fingerprint (every mapped box:
 * found or not, its kind, its label; plus how many controls the page has) and
 * compares it with the pack's baseline for that page.
 *
 *   none   same as recorded: fill
 *   minor  a box or two missing, or a few controls more or fewer: fill, and tell the organiser
 *   major  a box changed its label or kind, or over a third of the boxes are gone:
 *          DON'T fill. Answers in the wrong boxes are worse than empty boxes.
 *
 * Ids and class names are deliberately not part of the fingerprint: platforms
 * regenerate them on every deploy, and comparing them would cry wolf daily.
 */
import type { Anchor, DriftThresholds, Fingerprint } from "./schema.ts";

export type DriftLevel = "none" | "minor" | "major";

export type DriftChange = {
  field: string;
  kind: "vanished" | "appeared" | "kind-changed" | "label-changed" | "control-count-changed";
  expected: string | null;
  actual: string | null;
};

export type DriftVerdict = {
  level: DriftLevel;
  /** One sentence for the organiser. */
  summary: string;
  changes: DriftChange[];
  /** True when there was no baseline to compare with (never recorded). */
  unchecked: boolean;
};

const DEFAULTS: DriftThresholds = { majorMissingRatio: 0.34, controlTolerance: 3 };

/** Labels compared the way a person reads them: case, spacing, "*" and "(required)" don't count. */
export function normaliseLabel(label: string | null): string | null {
  if (label === null) return null;
  const clean = label
    .replace(/\(required\)|\(optional\)|\*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return clean === "" ? null : clean;
}

export function compareFingerprints(
  baseline: Fingerprint | undefined | null,
  actual: Fingerprint,
  thresholds: Partial<DriftThresholds> = {},
): DriftVerdict {
  if (!baseline) {
    return {
      level: "none",
      summary: "This step was never recorded, so it can't be checked for changes. Look over the boxes before publishing.",
      changes: [],
      unchecked: true,
    };
  }
  const limits = { ...DEFAULTS, ...thresholds };
  const live = new Map<string, Anchor>(actual.anchors.map((a) => [a.field, a]));
  const changes: DriftChange[] = [];
  let vanished = 0;
  let structural = false;

  for (const before of baseline.anchors) {
    const after = live.get(before.field);
    if (!after) continue; // a box the pack no longer maps: nothing to compare
    if (before.present && !after.present) {
      vanished += 1;
      changes.push({ field: before.field, kind: "vanished", expected: before.label, actual: null });
      continue;
    }
    if (!before.present && after.present) {
      changes.push({ field: before.field, kind: "appeared", expected: null, actual: after.label });
      continue;
    }
    if (!before.present) continue;
    if (before.kind !== after.kind) {
      structural = true;
      changes.push({ field: before.field, kind: "kind-changed", expected: before.kind, actual: after.kind });
    }
    const was = normaliseLabel(before.label);
    if (was !== null && was !== normaliseLabel(after.label)) {
      structural = true;
      changes.push({ field: before.field, kind: "label-changed", expected: before.label, actual: after.label });
    }
  }

  const countDelta = Math.abs(actual.controlCount - baseline.controlCount);
  if (countDelta > limits.controlTolerance) {
    changes.push({
      field: "(page)",
      kind: "control-count-changed",
      expected: String(baseline.controlCount),
      actual: String(actual.controlCount),
    });
  }

  const recorded = baseline.anchors.filter((a) => a.present).length;
  const missingRatio = recorded === 0 ? 0 : vanished / recorded;

  if (structural || missingRatio > limits.majorMissingRatio) {
    return { level: "major", summary: summarise(changes, vanished), changes, unchecked: false };
  }
  if (vanished > 0 || countDelta > limits.controlTolerance) {
    return { level: "minor", summary: summarise(changes, vanished), changes, unchecked: false };
  }
  return { level: "none", summary: "This step looks the same as when it was recorded.", changes, unchecked: false };
}

function summarise(changes: DriftChange[], vanished: number): string {
  const label = changes.find((c) => c.kind === "label-changed");
  if (label) return `The box that was "${label.expected}" is now "${label.actual ?? "unlabelled"}".`;
  const kind = changes.find((c) => c.kind === "kind-changed");
  if (kind) return `The "${kind.field}" box changed from ${kind.expected} to ${kind.actual}.`;
  if (vanished > 0) return `${vanished} box${vanished === 1 ? " we fill is" : "es we fill are"} no longer on this step.`;
  const count = changes.find((c) => c.kind === "control-count-changed");
  if (count) return `This step now has ${count.actual} controls (it had ${count.expected} when recorded).`;
  return "Something on this step changed since it was recorded.";
}
```

The rules (D-69):
- **none:** every baseline box is there with the same label and kind.
- **minor:** a box is missing, or the number of boxes moved a lot. The step is filled; the organiser is told.
- **major:** a box's label or kind changed, or more than a third of the boxes are gone. **Nothing is filled on that step.** A changed label on a box found by label never reaches this point: it can't be found, so it is "missing" (minor) and nothing is typed into it.

### 1i. Reasons and reports: `src/reasons.ts`, `src/report.ts`

```ts
/** The reasons a fill report can give, with the words shown to organisers. No zod here. */
/** Why a box needs the organiser. Each reason sends them somewhere different, so they're never merged. */
export const CHECK_REASONS = {
  "not-found": "We couldn't find this box on the page.",
  "not-visible": "This box is hidden until another answer is given.",
  "no-value": "The event has no value for this.",
  "unmapped-value": "The platform has no option matching the event's value.",
  "option-not-found": "The platform's list has no matching option.",
  "menu-not-opened": "The dropdown didn't open.",
  "rejected": "The platform didn't accept the value.",
  error: "Something went wrong filling this box.",
} as const;
export type CheckReason = keyof typeof CHECK_REASONS;

/** Why a box was left alone on purpose (nothing for the organiser to do). */
export const SKIP_REASONS = {
  "condition": "Doesn't apply to this event.",
  "already-filled": "Another rule filled this box.",
  "optional-missing": "Not on this page this time.",
} as const;
export type SkipReason = keyof typeof SKIP_REASONS;
```

```ts
/**
 * The fill report: what the extension did on one page, shown to the organiser
 * in the panel and saved on the listing (PUT /extension/events/{id}/listings/{platform}).
 */
import { z } from "zod";

import { CHECK_REASONS, SKIP_REASONS, type CheckReason, type SkipReason } from "./reasons.ts";

export { CHECK_REASONS, SKIP_REASONS, type CheckReason, type SkipReason };

export const fillReportSchema = z.object({
  pageId: z.string(),
  pageName: z.string(),
  packVersion: z.string(),
  at: z.string(),
  /** none | minor | major (major = nothing was filled). */
  drift: z.enum(["none", "minor", "major"]),
  driftSummary: z.string(),
  filled: z.array(z.object({ field: z.string(), label: z.string(), value: z.string() })),
  check: z.array(
    z.object({
      field: z.string(),
      label: z.string(),
      reason: z.enum(Object.keys(CHECK_REASONS) as [CheckReason, ...CheckReason[]]),
      attempted: z.string().optional(),
    }),
  ),
  skipped: z.array(
    z.object({
      field: z.string(),
      label: z.string(),
      reason: z.enum(Object.keys(SKIP_REASONS) as [SkipReason, ...SkipReason[]]),
    }),
  ),
});
export type FillReport = z.infer<typeof fillReportSchema>;
```

The `CHECK_REASONS` words are what the organiser reads ("Iventis has no value for this"), so they are written for them, not for developers.

### 1j. Recordings: `src/redact.ts`, `src/recording.ts`

```ts
/**
 * Redaction: recordings must never carry secrets. No zod here (the extension
 * bundles this).
 */
// ---------------------------------------------------------------------------

const SECRET_WORDS = /pass(word)?|secret|token|api[-_ ]?key|card|cvv|cvc|otp|one[- ]time|pin\b|iban|account number|sort code|routing/i;

/**
 * The value a recording may keep for a control. Passwords, files, card-like
 * numbers and token-like strings never leave the browser; emails and phone
 * numbers are replaced by a marker that still says what kind of value it was.
 */
export function redactValue(
  control: { kind: string; type?: string | null; name?: string | null; label?: string | null },
  value: string | string[] | boolean | null,
): string | string[] | boolean | null {
  if (value === null || typeof value === "boolean") return value;
  if (control.type === "password" || control.type === "hidden" || control.kind === "file") return null;
  if (SECRET_WORDS.test(`${control.name ?? ""} ${control.label ?? ""}`)) return "[redacted]";
  const one = (v: string): string => {
    const t = v.trim();
    if (/^[\d\s-]{13,23}$/.test(t) && t.replace(/\D/g, "").length >= 13) return "[redacted]"; // card-like
    if (/^[A-Za-z0-9_\-.]{28,}$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) return "[redacted]"; // token-like
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return "[email]";
    if (/^\+?[\d\s()-]{7,}$/.test(t) && t.replace(/\D/g, "").length >= 7) return "[phone]";
    return v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
  };
  return Array.isArray(value) ? value.map(one) : one(value);
}
```

```ts
/**
 * Recordings: what the extension's recorder saves while someone walks through
 * a platform's create-event form once, and how a recording becomes a draft
 * site pack.
 *
 * Onboarding a platform (D-63):
 *   1. record: turn the recorder on, create a test event on the platform, publish it
 *   2. draft:  `npm run packs:draft -- <recording>` writes backend/site-packs/<id>.json
 *              with pages, guessed field rules and the drift baseline
 *   3. review: fix what the draft guessed (each guess is listed in its "review" notes)
 *   4. test:   fill a real event with the draft pack (status "draft" packs can be
 *              tried by the person who made them)
 *   5. publish: set status "published" and run `npm run packs:sync`
 *
 * Nothing in a draft is invented: pages, labels, selectors and options all
 * come from what the recorder saw.
 */
import { z } from "zod";
import type { Anchor, FieldRule, Fingerprint, InputKind, PackPage, SitePackInput, Transform } from "./schema.ts";

export const RECORDER_VERSION = "1.0.0";

/** What the recorder calls a control. Wider than the pack's input kinds: it also notes what can't be filled. */
export const RECORDED_KINDS = [
  "text", "textarea", "select", "radio", "checkbox", "date", "time", "datetime", "number",
  "email", "url", "tel", "richtext", "combobox", "file", "button", "unknown",
] as const;
export type RecordedKind = (typeof RECORDED_KINDS)[number];

export const recordedControlSchema = z.object({
  /** Stable key inside the page: name, id, test id or position. */
  key: z.string(),
  kind: z.enum(RECORDED_KINDS),
  /** A CSS selector that found the control when recorded (ids that look generated are avoided). */
  selector: z.string(),
  label: z.string().nullable(),
  name: z.string().nullable(),
  id: z.string().nullable(),
  placeholder: z.string().nullable(),
  testId: z.string().nullable(),
  required: z.boolean(),
  visible: z.boolean(),
  maxLength: z.int().nullable().optional(),
  /** For selects, radio groups and comboboxes seen open. */
  options: z.array(z.object({ value: z.string(), text: z.string() })).optional(),
  /** What was typed or chosen, after redaction (see redactValue). */
  value: z.union([z.string(), z.array(z.string()), z.boolean()]).nullable().optional(),
});
export type RecordedControl = z.infer<typeof recordedControlSchema>;

export const recordedPageSchema = z.object({
  url: z.string(),
  /** document.title */
  title: z.string(),
  /** The main heading (first visible h1, else h2). */
  heading: z.string().nullable(),
  capturedAt: z.string(),
  /** All fillable controls on the page, visible or not (the drift check compares this number). */
  controlCount: z.int().min(0),
  controls: z.array(recordedControlSchema).max(500),
});
export type RecordedPage = z.infer<typeof recordedPageSchema>;

export const recordingSchema = z.object({
  schema: z.literal(1),
  recorderVersion: z.string(),
  host: z.string(),
  /** The address where recording started (becomes the pack's startUrl). */
  startUrl: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  pages: z.array(recordedPageSchema).max(60),
  /** The page shown after publishing, marked by the person recording. */
  success: z
    .object({
      url: z.string(),
      heading: z.string().nullable(),
      links: z.array(z.object({ href: z.string(), text: z.string() })).max(200),
    })
    .nullable(),
  notes: z.string().max(4000).optional(),
});
export type Recording = z.infer<typeof recordingSchema>;

export { redactValue } from "./redact.ts";

// ---------------------------------------------------------------------------
// Draft pack from a recording
// ---------------------------------------------------------------------------

/** Label words -> the Iventis value that most likely belongs there. First match wins, so order matters. */
const GUESSES: Array<{ label: RegExp; source: string; transform?: Transform[] }> = [
  { label: /summary|short description|tagline|subtitle/i, source: "event.summary" },
  { label: /description|about (this|the|your) event|event details|tell (people|attendees)/i, source: "event.description" },
  { label: /event (title|name)|^title$|^name$|name of (your |the )?event/i, source: "event.title" },
  { label: /start(s|ing)? date|event date|^date$|starts? on/i, source: "event.startDate" },
  { label: /start(s|ing)? time|starts? at|^time$/i, source: "event.startTime" },
  { label: /end(s|ing)? date|ends? on/i, source: "event.endDate" },
  { label: /end(s|ing)? time|ends? at/i, source: "event.endTime" },
  { label: /venue|location name|place name/i, source: "event.venueName" },
  { label: /address|street|location/i, source: "event.address" },
  { label: /city|town/i, source: "event.city" },
  { label: /tags?|keywords/i, source: "event.tags", transform: [{ name: "join", separator: ", " }] },
  { label: /category|event type|type of event/i, source: "event.category" },
  { label: /ticket (name|type|title)|name of (the )?ticket/i, source: "tickets.0.name" },
  { label: /price|cost|amount|fee/i, source: "tickets.0.price" },
  { label: /quantity|capacity|available|how many|number of tickets/i, source: "tickets.0.capacity" },
  { label: /website|external link|event (url|link)|registration (url|link)/i, source: "event.pageUrl" },
  { label: /organi[sz]er( name)?|host(ed)? by/i, source: "organiser.name" },
];

const FILLABLE: Partial<Record<RecordedKind, InputKind>> = {
  text: "text", number: "text", email: "text", url: "text", tel: "text", textarea: "textarea", select: "select",
  radio: "radio", checkbox: "checkbox", date: "date", time: "time", richtext: "richtext", combobox: "combobox",
};

export type PackDraft = {
  pack: SitePackInput;
  /** What a person must look at before publishing, one line each. */
  review: string[];
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "page";

/** "/organizations/events/1234567/details?x=1" -> "^/organizations/events/\d+/details" */
export function pathPattern(url: string): string {
  const u = new URL(url);
  const path = u.pathname.split("/").map((part) => (/^\d+$/.test(part) ? "\\d+" : /^[0-9a-f-]{16,}$/i.test(part) ? "[^/]+" : escapeRegex(part)));
  return `^${path.join("/")}`;
}

/**
 * Turns a recording into a draft pack. Returns the pack (status "draft") and
 * the review list. Pages recorded twice (the person went back) are merged.
 */
export function draftFromRecording(recording: Recording, meta: { id: string; name: string; version: string }): PackDraft {
  const review: string[] = [];
  const pages: PackPage[] = [];
  const fields: FieldRule[] = [];
  const baseline: Record<string, Fingerprint> = {};
  const usedSources = new Set<string>();
  const seenPages = new Map<string, string>(); // heading/url key -> page id

  for (const page of recording.pages) {
    const key = page.heading ?? pathPattern(page.url);
    if (seenPages.has(key)) continue;
    let id = slug(page.heading ?? new URL(page.url).pathname.split("/").filter(Boolean).pop() ?? "page");
    while (pages.some((p) => p.id === id)) id = `${id}-${pages.length + 1}`;
    seenPages.set(key, id);
    pages.push({
      id,
      name: page.heading ?? page.title ?? id,
      match: page.heading ? { url: pathPattern(page.url), heading: `^${escapeRegex(page.heading)}$` } : { url: pathPattern(page.url) },
    });

    const anchors: Anchor[] = [];
    for (const control of page.controls) {
      const kind = FILLABLE[control.kind];
      if (!kind || !control.label) continue;
      const guess = GUESSES.find((g) => g.label.test(control.label!));
      if (!guess) {
        review.push(`Page "${id}": "${control.label}" (${control.kind}) has no guess; map it or leave it out.`);
        continue;
      }
      if (usedSources.has(guess.source)) {
        review.push(`Page "${id}": "${control.label}" looks like ${guess.source} again; left out.`);
        continue;
      }
      usedSources.add(guess.source);
      const field = slug(control.label);
      const transform: Transform[] = [...(guess.transform ?? [])];
      if (guess.source.endsWith("Date") && kind !== "date") {
        transform.push({ name: "date", format: "MM/DD/YYYY" });
        review.push(`"${field}": the date format is a guess (MM/DD/YYYY). Recorded value: ${JSON.stringify(control.value ?? null)}.`);
      }
      if (guess.source.endsWith("Time") && kind !== "time") {
        transform.push({ name: "time", format: "h:mm A" });
        review.push(`"${field}": the time format is a guess (h:mm A). Recorded value: ${JSON.stringify(control.value ?? null)}.`);
      }
      if (guess.source === "event.category") {
        transform.push({ name: "map", table: {} });
        review.push(`"${field}": fill the category table from the options: ${(control.options ?? []).map((o) => o.text).join(" | ")}.`);
      }
      if (control.maxLength && ["event.title", "event.summary"].includes(guess.source)) {
        transform.push({ name: "text", maxLength: control.maxLength });
      }
      fields.push({
        field: fields.some((f) => f.field === field) ? `${field}-${fields.length}` : field,
        label: control.label,
        page: id,
        source: guess.source,
        kind,
        find: findFor(control),
        ...(transform.length ? { transform } : {}),
        ...(control.visible ? {} : { waitMs: 1500 }),
      });
      // The kind as the page shows it ("number"), the same thing the live fingerprint reads.
      anchors.push({ field: fields[fields.length - 1]!.field, present: true, kind: control.kind, label: control.label });
      review.push(`"${field}" <- ${guess.source} (guessed from the label "${control.label}"). Check it.`);
    }
    baseline[id] = { controlCount: page.controlCount, anchors };
  }

  const success = recording.success;
  const idInUrl = success ? /\/(\d{6,})(?:[/?#]|$)/.exec(new URL(success.url).pathname + "/") : null;
  if (!success) review.push("No success page was marked: fill in success.match by hand.");
  else review.push("Check success.listingUrlTemplate: where does the public listing live?");

  const host = recording.host;
  const pack: SitePackInput = {
    schema: 1,
    id: meta.id,
    name: meta.name,
    version: meta.version,
    status: "draft",
    hosts: [host],
    startUrl: recording.startUrl,
    pages,
    fields,
    success: {
      match: success ? { url: pathPattern(success.url) } : { text: "REPLACE: words on the published page" },
      ...(idInUrl ? { idPattern: `/(\\d{6,})(?:[/?#]|$)` } : {}),
    },
    baseline,
  };
  return { pack, review };
}

/** The steadiest way to find a recorded control: its label, else its name, test id, then the recorded selector. */
function findFor(control: RecordedControl): FieldRule["find"] {
  if (control.label) return { label: `^${escapeRegex(control.label.replace(/\s*\*\s*$/, "").trim())}` };
  if (control.name) return { name: control.name };
  if (control.testId) return { testId: control.testId };
  return { selector: control.selector };
}
```

`draftFromRecording()` turns a recording into a draft pack: one step per recorded page, one rule per box, `source` guessed from words in the label (a box labelled "Event title" gets `event.title`), and review notes for everything it couldn't guess. **A draft is never published as it is:** a developer reads every rule (step 8).

### 1k. The index

```ts
/**
 * @iventis/site-pack: the site pack format and the pure functions around it.
 * Used by the backend (validating, serving and previewing packs, the listing
 * source) and by the extension (filling, drift checks, recording).
 * No DOM and no database here, so everything is easy to test.
 */
export * from "./schema.ts";
export * from "./source.ts";
export * from "./transforms.ts";
export * from "./drift.ts";
export * from "./report.ts";
export * from "./recording.ts";
export * from "./hosts.ts";
export * from "./path.ts";
export * from "./reasons.ts";
export * from "./redact.ts";
```

### 1l. Tests

```ts
/**
 * The site-pack package: transforms, pack validation, drift, redaction and
 * drafting a pack from a recording. Pure functions, so plain inputs and outputs.
 */
import { describe, expect, it } from "vitest";
import {
  applyTransforms,
  compareFingerprints,
  cut,
  draftFromRecording,
  formatDate,
  formatMoney,
  formatTime,
  hostMatches,
  hostPermissions,
  htmlToText,
  packForUrl,
  pathPattern,
  readPath,
  recordingSchema,
  redactValue,
  renderTemplate,
  sitePackSchema,
  type Fingerprint,
  type Recording,
  type SitePackInput,
} from "../src/index.ts";

const source = {
  event: { title: "Lagos Product Summit", venueName: null, address: "12 Admiralty Way", city: "Lagos", tags: ["ai", "", "fintech"], category: "meetup" },
  tickets: [{ name: "Early bird", priceMinor: 450000, price: 4500 }],
};

describe("transforms", () => {
  it("formats dates and times with tokens and [literal] text", () => {
    expect(formatDate("2030-06-01", "MM/DD/YYYY")).toBe("06/01/2030");
    expect(formatDate("2030-06-01", "ddd, D MMM YYYY")).toBe("Sat, 1 Jun 2030");
    expect(formatDate("2030-06-01", "dddd D MMMM [at noon]")).toBe("Saturday 1 June at noon");
    expect(formatDate("not a date", "YYYY")).toBeNull();
    expect(formatTime("20:05", "h:mm A")).toBe("8:05 PM");
    expect(formatTime("00:30", "hh:mm a")).toBe("12:30 am");
    expect(formatTime("12:00", "H[h]mm")).toBe("12h00");
  });

  it("formats money from the smallest unit", () => {
    expect(formatMoney(450000, 0, false)).toBe("4500");
    expect(formatMoney(450050, 2, true)).toBe("4,500.50");
    expect(formatMoney(123456789, 0, true)).toBe("1,234,568");
  });

  it("turns simple HTML into text and cuts at a word", () => {
    expect(htmlToText("<p>One &amp; two</p><p>Three<br>four</p>")).toBe("One & two\n\nThree\nfour");
    expect(cut("The quick brown fox jumps", 15)).toBe("The quick…");
    expect(cut("short", 15)).toBe("short");
  });

  it("drops empty template parts with their separator", () => {
    expect(renderTemplate("{{event.venueName}}, {{event.address}}, {{event.city}}", source)).toBe("12 Admiralty Way, Lagos");
    expect(renderTemplate("At {{event.venueName}}", source)).toBeNull();
    expect(renderTemplate("{{event.city}} ({{tickets.0.name}})", source)).toBe("Lagos (Early bird)");
  });

  it("chains transforms, and fixed/template ignore the value", () => {
    expect(applyTransforms(source.event.tags, [{ name: "join", separator: ", " }], source)).toBe("ai, fintech");
    expect(applyTransforms("meetup", [{ name: "map", table: { meetup: "Networking" } }], source)).toBe("Networking");
    expect(applyTransforms("party", [{ name: "map", table: { meetup: "Networking" } }], source)).toBeNull();
    expect(applyTransforms("party", [{ name: "map", table: {}, otherwise: "Other" }], source)).toBe("Other");
    expect(applyTransforms(null, [{ name: "fixed", value: "Public" }], source)).toBe("Public");
    expect(applyTransforms(450000, [{ name: "money", decimals: 2 }], source)).toBe("4500.00");
    expect(applyTransforms(true, [{ name: "boolean", yes: "Yes", no: "No" }], source)).toBe("Yes");
    expect(applyTransforms("lagos product", [{ name: "case", to: "title" }], source)).toBe("Lagos Product");
    expect(applyTransforms("   ", undefined, source)).toBeNull();
    expect(readPath(source, "tickets.0.name")).toBe("Early bird");
    expect(readPath(source, "tickets.5.name")).toBeUndefined();
  });
});

const pack: SitePackInput = {
  schema: 1,
  id: "practice",
  name: "Practice platform",
  version: "2026-12-22.1",
  status: "published",
  hosts: ["127.0.0.1", "*.example.test"],
  startUrl: "http://127.0.0.1:4600/create",
  pages: [{ id: "basics", name: "Basic info", match: { heading: "^Basic info$" } }],
  fields: [{ field: "title", label: "Event title", page: "basics", source: "event.title", kind: "text", find: { label: "^Event title" } }],
  success: { match: { url: "^/events/\\d+$" }, idPattern: "/events/(\\d+)", listingUrlTemplate: "http://127.0.0.1:4600/events/{{id}}" },
};

describe("pack validation", () => {
  it("accepts a good pack and fills defaults", () => {
    const parsed = sitePackSchema.parse(pack);
    expect(parsed.baseline).toEqual({});
  });

  it("refuses broken packs with a clear path", () => {
    const bad = (change: Partial<SitePackInput>) => sitePackSchema.safeParse({ ...pack, ...change });
    expect(bad({ fields: [{ ...pack.fields[0]!, page: "nope" }] }).error?.issues[0]?.message).toBe('No page "nope".');
    expect(bad({ startUrl: "https://elsewhere.test/create" }).error?.issues[0]?.path).toEqual(["startUrl"]);
    expect(bad({ pages: [{ id: "basics", name: "x", match: { heading: "([" } }] }).success).toBe(false);
    expect(bad({ fields: [pack.fields[0]!, pack.fields[0]!] }).error?.issues[0]?.message).toBe('"title" is used twice.');
    expect(bad({ fields: [{ ...pack.fields[0]!, source: undefined }] }).success).toBe(false);
    expect(bad({ version: "1" }).success).toBe(false);
  });

  it("matches hosts and makes permission patterns", () => {
    expect(hostMatches("*.example.test", "www.example.test")).toBe(true);
    expect(hostMatches("*.example.test", "example.test")).toBe(true);
    expect(hostMatches("*.example.test", "badexample.test")).toBe(false);
    expect(packForUrl([sitePackSchema.parse(pack)], "http://127.0.0.1:4600/create")?.id).toBe("practice");
    expect(packForUrl([sitePackSchema.parse(pack)], "https://evil.test/")).toBeNull();
    expect(hostPermissions(pack)).toEqual(["http://127.0.0.1/*", "http://*.example.test/*"]);
  });
});

describe("drift", () => {
  const base: Fingerprint = {
    controlCount: 10,
    anchors: [
      { field: "title", present: true, kind: "text", label: "Event title *" },
      { field: "summary", present: true, kind: "textarea", label: "Summary" },
      { field: "date", present: true, kind: "date", label: "Start date" },
    ],
  };

  it("says unchecked when there is no baseline", () => {
    expect(compareFingerprints(undefined, base)).toMatchObject({ level: "none", unchecked: true });
  });

  it("ignores case, spacing and required markers in labels", () => {
    const live = { ...base, anchors: base.anchors.map((a) => ({ ...a, label: a.label!.replace(" *", "").toUpperCase() })) };
    expect(compareFingerprints(base, live).level).toBe("none");
  });

  it("is minor when one box is gone or the control count moves a lot", () => {
    const oneGone = { ...base, anchors: base.anchors.map((a, i) => (i === 2 ? { ...a, present: false } : a)) };
    expect(compareFingerprints(base, oneGone)).toMatchObject({ level: "minor", summary: "1 box we fill is no longer on this step." });
    expect(compareFingerprints(base, { ...base, controlCount: 20 }).level).toBe("minor");
  });

  it("is major when a label or kind changes, or too many boxes are gone", () => {
    const relabelled = { ...base, anchors: base.anchors.map((a, i) => (i === 0 ? { ...a, label: "Organiser name" } : a)) };
    expect(compareFingerprints(base, relabelled)).toMatchObject({ level: "major", summary: 'The box that was "Event title *" is now "Organiser name".' });
    const rekinded = { ...base, anchors: base.anchors.map((a, i) => (i === 1 ? { ...a, kind: "richtext" } : a)) };
    expect(compareFingerprints(base, rekinded).level).toBe("major");
    const twoGone = { ...base, anchors: base.anchors.map((a, i) => (i > 0 ? { ...a, present: false } : a)) };
    expect(compareFingerprints(base, twoGone).level).toBe("major");
  });
});

describe("recordings", () => {
  it("never keeps secrets", () => {
    expect(redactValue({ kind: "text", type: "password" }, "hunter2")).toBeNull();
    expect(redactValue({ kind: "file" }, "C:\\fakepath\\x.png")).toBeNull();
    expect(redactValue({ kind: "text", label: "Card number" }, "anything")).toBe("[redacted]");
    expect(redactValue({ kind: "text" }, "4084 0840 8408 4081")).toBe("[redacted]");
    expect(redactValue({ kind: "text" }, "tok_9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c")).toBe("[redacted]");
    expect(redactValue({ kind: "text" }, "amara@example.com")).toBe("[email]");
    expect(redactValue({ kind: "text" }, "+234 803 000 0000")).toBe("[phone]");
    expect(redactValue({ kind: "text" }, "Lagos Product Summit")).toBe("Lagos Product Summit");
    expect(redactValue({ kind: "select" }, ["a@b.co", "Music"])).toEqual(["[email]", "Music"]);
  });

  it("generalises ids in paths", () => {
    expect(pathPattern("https://x.test/organizations/events/1234567/details?y=1")).toBe("^/organizations/events/\\d+/details");
  });

  it("drafts a pack with guesses, review notes and a baseline", () => {
    const control = (over: Partial<Recording["pages"][number]["controls"][number]>) => ({
      key: "k", kind: "text" as const, selector: "#x", label: null, name: null, id: null, placeholder: null,
      testId: null, required: false, visible: true, ...over,
    });
    const recording: Recording = recordingSchema.parse({
      schema: 1,
      recorderVersion: "1.0.0",
      host: "www.example.test",
      startUrl: "https://www.example.test/create",
      startedAt: "2026-12-22T10:00:00Z",
      finishedAt: "2026-12-22T10:10:00Z",
      pages: [
        {
          url: "https://www.example.test/events/123456/basics",
          title: "Create",
          heading: "Basic info",
          capturedAt: "2026-12-22T10:01:00Z",
          controlCount: 6,
          controls: [
            control({ key: "title", label: "Event title *", name: "title", maxLength: 75 }),
            control({ key: "date", label: "Start date", value: "06/01/2030" }),
            control({ key: "cat", kind: "select", label: "Category", options: [{ value: "1", text: "Music" }] }),
            control({ key: "x", label: "Favourite colour" }),
            control({ key: "pw", kind: "file", label: "Upload" }),
          ],
        },
        // The person went back to the same step: merged, not a second page.
        { url: "https://www.example.test/events/123456/basics", title: "Create", heading: "Basic info", capturedAt: "x", controlCount: 6, controls: [] },
      ],
      success: { url: "https://www.example.test/events/123456/published", heading: "You're live", links: [] },
    });
    const { pack: draft, review } = draftFromRecording(recording, { id: "example", name: "Example", version: "2026-12-22.1" });
    const parsed = sitePackSchema.parse(draft);
    expect(parsed.status).toBe("draft");
    expect(parsed.pages).toEqual([{ id: "basic-info", name: "Basic info", match: { url: "^/events/\\d+/basics", heading: "^Basic info$" } }]);
    expect(parsed.fields.map((f) => [f.field, f.source])).toEqual([
      ["event-title", "event.title"],
      ["start-date", "event.startDate"],
      ["category", "event.category"],
    ]);
    expect(parsed.fields[0]!.find).toEqual({ label: "^Event title" });
    expect(parsed.fields[0]!.transform).toEqual([{ name: "text", maxLength: 75 }]);
    expect(parsed.baseline["basic-info"]!.anchors).toHaveLength(3);
    expect(parsed.success.idPattern).toBeDefined();
    expect(review.some((r) => r.includes('"Favourite colour"'))).toBe(true);
    expect(review.some((r) => r.includes("date format is a guess"))).toBe(true);
    expect(review.some((r) => r.includes("Music"))).toBe(true);
  });
});
```

Run them:

```
npm install
npm test --workspace packages/site-pack
```

Expected: `Tests  15 passed (15)`. Then `npx tsc --noEmit -p packages/site-pack` prints nothing.

---

## Step 2: Database tables

### 2a. New ID prefixes

In `backend/src/lib/id.ts`, add the four new prefixes to the `IdPrefix` type:

```ts
export type IdPrefix = "evt" | "tkt" | "agd" | "spk" | "con" | "reg" | "scn" | "fil" | "ord" | "ext" | "lst" | "lac" | "rec";
```

`ext` = extension token, `lst` = listing, `lac` = listing activity, `rec` = recording.

### 2b. `backend/src/db/schema/extension.ts`

```ts
/**
 * The browser extension and listings on other event platforms (Phase 2).
 *
 *   extension_tokens      one row per browser connected to Iventis. The extension
 *                         sends the token as "Authorization: Bearer <token>"; we
 *                         keep only its SHA-256 hash, so a database copy can't be
 *                         used to act as anyone. A token belongs to one user in
 *                         one workspace, and can be revoked ("Disconnect").
 *   site_packs            the published site pack of each platform (Eventbrite...),
 *                         loaded from backend/site-packs/*.json by `npm run packs:sync`
 *                         and served to the extension as data (D-63).
 *   listings              one event on one platform: its status, its address there,
 *                         and the last fill report.
 *   listing_activity      what happened to listings, newest first on the Sync page
 *                         ("Filled 9 boxes on Eventbrite", "Published", ...).
 *   extension_recordings  recordings of platforms' create-event forms, uploaded by
 *                         the recorder, used to make new site packs.
 *
 * Listing status:
 *   filling   the extension opened the platform's form and is filling it; the organiser hasn't published yet
 *   live      published on the platform; `url` is the public listing
 *   failed    the organiser stopped, or the form had changed too much to fill (drift)
 */
import type { FillReport, Recording, SitePack } from "@iventis/site-pack";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events } from "./events.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const extensionTokens = pgTable(
  "extension_tokens",
  {
    id: text().primaryKey(), // ext_...
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Which browser, as the organiser will recognise it: "Chrome on Windows"
    label: text().notNull(),
    tokenHash: text().notNull(), // sha256 of the token, hex
    lastUsedAt: timestamp({ withTimezone: true, precision: 3 }),
    revokedAt: timestamp({ withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [uniqueIndex("extension_tokens_hash_idx").on(t.tokenHash), index("extension_tokens_user_idx").on(t.userId, t.workspaceId)],
);

export const sitePacks = pgTable("site_packs", {
  id: text().primaryKey(), // the platform id: "eventbrite"
  name: text().notNull(),
  version: text().notNull(),
  status: text().notNull(), // published | retired (drafts are never stored here)
  internal: boolean().notNull().default(false), // served only outside production (the practice platform)
  pack: jsonb().$type<SitePack>().notNull(),
  ...timestamps,
});

export const listings = pgTable(
  "listings",
  {
    id: text().primaryKey(), // lst_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(), // a site pack id
    status: text().notNull(), // filling | live | failed
    url: text(), // the public listing on the platform
    externalId: text(), // the platform's own id for the event
    packVersion: text(),
    // The last page's fill report, so the Sync page can show what needed checking
    lastReport: jsonb().$type<FillReport>(),
    lastError: text(),
    publishedAt: timestamp({ withTimezone: true, precision: 3 }),
    updatedBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("listings_event_platform_idx").on(t.eventId, t.platform), index("listings_workspace_updated_idx").on(t.workspaceId, t.updatedAt)],
);

export const listingActivity = pgTable(
  "listing_activity",
  {
    id: text().primaryKey(), // lac_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    listingId: text()
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(),
    // started | filled | drift_blocked | published | failed
    kind: text().notNull(),
    // One line for people: "Filled 9 boxes on Basic info, 2 to check"
    message: text().notNull(),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("listing_activity_workspace_idx").on(t.workspaceId, t.createdAt), index("listing_activity_listing_idx").on(t.listingId, t.createdAt)],
);

export const extensionRecordings = pgTable(
  "extension_recordings",
  {
    id: text().primaryKey(), // rec_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    host: text().notNull(),
    pageCount: integer().notNull(),
    recording: jsonb().$type<Recording>().notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("extension_recordings_host_idx").on(t.host, t.createdAt)],
);
```

Five tables:
- `extension_tokens`: one per connected browser. Only the token's **SHA-256** is stored (`token_hash`), never the token. `revoked_at` set = disconnected.
- `site_packs`: the synced copy of `backend/site-packs/*.json`. The whole pack is in `pack` (jsonb); `internal` marks the practice platform.
- `listings`: one per event and platform (unique `event_id, platform`). Its `status` is `filling`, `needs_attention`, `live` or `stopped`; `last_report` keeps the last fill report.
- `listing_activity`: one line per thing that happened ("Filled 5 boxes on Basic info"), for the event page and the Sync screen.
- `extension_recordings`: uploaded recordings, for developers making packs.

Export it from `backend/src/db/schema/index.ts`:

```ts
export * from "./extension.ts";
```

### 2c. Channel columns

Add a `channel` column (nullable text, up to 40 characters) to:
- `page_views` in `schema/pages.ts`. Its primary key becomes **(event_id, day, channel)** so each channel gets its own daily count. Postgres doesn't allow NULL in a primary key, so this column is `notNull().default("")`: `""` means direct.
- `registrations` in `schema/guests.ts`: `channel: text("channel")`.
- `orders` in `schema/payments.ts`: `channel: text("channel")`.

The page_views part looks like this:

```ts
    channel: text("channel").notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.day, t.channel] })],
```

### 2d. Generate the migration, then fix its order

```
npm run db:generate -- --name extension_and_listings
```

**Open the generated SQL before applying it.** drizzle-kit writes the `DROP CONSTRAINT` / `ADD CONSTRAINT ... PRIMARY KEY` for `page_views` **before** the `ADD COLUMN "channel"`, so the new key would name a column that doesn't exist yet. Move the `ALTER TABLE "page_views" ADD COLUMN "channel"` line above the primary key lines. The file should end up like this:

```sql
CREATE TABLE "extension_recordings" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text,
	"host" text NOT NULL,
	"page_count" integer NOT NULL,
	"recording" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "extension_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"label" text NOT NULL,
	"token_hash" text NOT NULL,
	"last_used_at" timestamp (3) with time zone,
	"revoked_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listing_activity" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"event_id" text NOT NULL,
	"platform" text NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"actor_id" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"platform" text NOT NULL,
	"status" text NOT NULL,
	"url" text,
	"external_id" text,
	"pack_version" text,
	"last_report" jsonb,
	"last_error" text,
	"published_at" timestamp (3) with time zone,
	"updated_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_packs" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"status" text NOT NULL,
	"internal" boolean DEFAULT false NOT NULL,
	"pack" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_views" ADD COLUMN "channel" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "page_views" DROP CONSTRAINT "page_views_event_id_day_pk";--> statement-breakpoint
ALTER TABLE "page_views" ADD CONSTRAINT "page_views_event_id_day_channel_pk" PRIMARY KEY("event_id","day","channel");--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "extension_recordings" ADD CONSTRAINT "extension_recordings_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extension_recordings" ADD CONSTRAINT "extension_recordings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extension_tokens" ADD CONSTRAINT "extension_tokens_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extension_tokens" ADD CONSTRAINT "extension_tokens_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_activity" ADD CONSTRAINT "listing_activity_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_activity" ADD CONSTRAINT "listing_activity_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_activity" ADD CONSTRAINT "listing_activity_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_activity" ADD CONSTRAINT "listing_activity_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "extension_recordings_host_idx" ON "extension_recordings" USING btree ("host","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "extension_tokens_hash_idx" ON "extension_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "extension_tokens_user_idx" ON "extension_tokens" USING btree ("user_id","workspace_id");--> statement-breakpoint
CREATE INDEX "listing_activity_workspace_idx" ON "listing_activity" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "listing_activity_listing_idx" ON "listing_activity" USING btree ("listing_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "listings_event_platform_idx" ON "listings" USING btree ("event_id","platform");--> statement-breakpoint
CREATE INDEX "listings_workspace_updated_idx" ON "listings" USING btree ("workspace_id","updated_at");
```

Then apply it:

```
npm run db:migrate
```

Check: `\d listings` in psql shows the table; `\d page_views` shows `page_views_event_id_day_channel_pk`.

---

## Step 3: Extension tokens

### 3a. `backend/src/auth/extension-token.ts`

```ts
/**
 * Extension tokens: how the browser extension proves who it is.
 *
 * When the organiser connects a browser (the /extension/connect page), the
 * server makes a random token, hands it to the extension once, and keeps only
 * its SHA-256 hash. The extension then sends "Authorization: Bearer <token>".
 *
 *   - "ivx_" + 48 random bytes (base64url, 64 characters): unguessable, and the
 *     prefix lets secret scanners recognise a leaked token.
 *   - A token belongs to one user in one workspace. It only works on endpoints
 *     marked `extension: true`, never on the rest of the API.
 *   - It stops working when it is revoked ("Disconnect"), or when the user
 *     leaves the workspace (membership is checked on every request).
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "../db/client.ts";
import { extensionTokens, user } from "../db/schema/index.ts";

export const TOKEN_PREFIX = "ivx_";

export function newExtensionToken(): string {
  return TOKEN_PREFIX + randomBytes(48).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export type TokenOwner = {
  tokenId: string;
  workspaceId: string;
  user: { id: string; email: string; name: string; image: string | null };
};

/** The token's owner, or null when it is unknown or revoked. */
export async function findTokenOwner(token: string): Promise<TokenOwner | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const [row] = await db
    .select({
      tokenId: extensionTokens.id,
      workspaceId: extensionTokens.workspaceId,
      revokedAt: extensionTokens.revokedAt,
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
    })
    .from(extensionTokens)
    .innerJoin(user, eq(user.id, extensionTokens.userId))
    .where(eq(extensionTokens.tokenHash, hashToken(token)))
    .limit(1);
  if (!row || row.revokedAt) return null;

  // "Last used" for the list of connected browsers. Written at most every 5
  // minutes per token, so a busy extension doesn't write on every request.
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000);
  db.update(extensionTokens)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(extensionTokens.id, row.tokenId), or(isNull(extensionTokens.lastUsedAt), lt(extensionTokens.lastUsedAt, fiveMinutesAgo))))
    .catch((err) => console.error("[extension] could not save last used:", err));

  return {
    tokenId: row.tokenId,
    workspaceId: row.workspaceId,
    user: { id: row.id, email: row.email, name: row.name, image: row.image ?? null },
  };
}
```

- A token is `ivx_` + 48 random bytes in base64url (64 characters). The prefix makes a leaked token easy to recognise in logs and secret scanners.
- `findTokenOwner` looks the hash up, checks it isn't revoked and that the person is **still a member** of the workspace (someone removed from the team loses access at once), and updates `last_used_at` at most every 5 minutes (so busy filling doesn't write on every request).

### 3b. Mark endpoints that accept the token

In `backend/src/api/endpoint.ts`, add to `EndpointDef`:

```ts
  /** Also accepts the browser extension's token (Authorization: Bearer ivx_…). Off by default. */
  extension?: boolean;
```

In `backend/src/api/handler.ts`, where the caller is resolved, pass the flag:

```ts
const caller = await resolveCaller(request.headers, requestId, endpoint.extension === true);
```

### 3c. `backend/src/api/context.ts`

The whole file after the change:

```ts
/**
 * Who is calling, and in which workspace.
 *
 * Every API route gets a context ("ctx") built from the request:
 *   - PublicContext     anyone; `user` may be null
 *   - UserContext       a logged-in user
 *   - WorkspaceContext  a logged-in user acting inside one workspace they belong to
 *
 * Services take a context as their first argument. Because the context is a
 * plain object, scripts (seed data) and tests can build one by hand without
 * any HTTP request.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership } from "../db/schema/index.ts";
import { getSession } from "../auth/session.ts";
import { findTokenOwner } from "../auth/extension-token.ts";
import { can, parseRoles, type Permission, type RoleName } from "../auth/permissions.ts";
import { AppError, errors } from "./errors.ts";

export type Access = "public" | "user" | "workspace";

export type ContextUser = { id: string; email: string; name: string; image: string | null };

export type PublicContext = {
  requestId: string;
  user: ContextUser | null;
  /** The login session's id, or "ext:<token id>" when the extension is calling. */
  sessionId: string | null;
  /** "extension" when the call came with an extension token (Bearer), else "session". */
  via: "session" | "extension";
  /** The workspace saved in the login session ("current workspace"), if any. */
  activeWorkspaceId: string | null;
};
export type UserContext = PublicContext & { user: ContextUser; sessionId: string };
export type WorkspaceContext = UserContext & { workspace: { id: string; roles: RoleName[] } };

export type ContextFor<A extends Access> = A extends "workspace"
  ? WorkspaceContext
  : A extends "user"
    ? UserContext
    : PublicContext;

/** Header a client can send to pick a workspace other than the current one. */
export const WORKSPACE_HEADER = "x-workspace-id";

/**
 * Who is calling: the login session (cookie), or, on endpoints that allow it
 * (`extension: true`), the extension's token (Authorization: Bearer).
 * A token sent to any other endpoint is refused rather than ignored, so a
 * misconfigured client finds out at once.
 */
export async function resolveCaller(headers: Headers, requestId: string, allowExtensionToken = false): Promise<PublicContext> {
  const authorization = headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    if (!allowExtensionToken) {
      throw errors.unauthorized("This endpoint needs the web app's login session, not a token.");
    }
    const owner = await findTokenOwner(authorization.slice(7).trim());
    if (!owner) {
      throw new AppError(401, "extension_token_invalid", "This browser was disconnected from Iventis. Connect it again.");
    }
    return {
      requestId,
      user: owner.user,
      sessionId: `ext:${owner.tokenId}`,
      via: "extension",
      activeWorkspaceId: owner.workspaceId,
    };
  }
  const result = await getSession(headers);
  if (!result) return { requestId, user: null, sessionId: null, via: "session", activeWorkspaceId: null };
  return {
    requestId,
    via: "session",
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      image: result.user.image ?? null,
    },
    sessionId: result.session.id,
    activeWorkspaceId: result.session.activeOrganizationId ?? null,
  };
}

/**
 * Picks the workspace for this request (header first, then the session's
 * current workspace) and checks the user is a member of it.
 */
export async function resolveWorkspace(ctx: UserContext, headers: Headers): Promise<WorkspaceContext> {
  // An extension token is made for one workspace and can't be pointed at another.
  const workspaceId = ctx.via === "extension" ? ctx.activeWorkspaceId : headers.get(WORKSPACE_HEADER)?.trim() || ctx.activeWorkspaceId;
  if (!workspaceId) {
    throw errors.invalidInput("Choose a workspace first.", { reason: "workspace_required" });
  }
  const [row] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.organizationId, workspaceId), eq(membership.userId, ctx.user.id)))
    .limit(1);
  const roleNames = parseRoles(row?.role);
  // Same answer whether the workspace does not exist or the user is not in it,
  // so nobody can probe for other people's workspace ids.
  if (roleNames.length === 0) throw errors.forbidden("You are not a member of this workspace.");
  return { ...ctx, workspace: { id: workspaceId, roles: roleNames } };
}

/** Stops the request with 403 unless the caller's role allows `permission`. */
export function assertCan(ctx: WorkspaceContext, permission: Permission): void {
  if (!can(ctx.workspace.roles, permission)) throw errors.forbidden();
}

/**
 * For server-rendered pages: the workspace context from the request headers,
 * or why there is none ("login" / "onboarding"), so the page can redirect.
 */
export async function pageContext(
  headers: Headers,
): Promise<{ ctx: WorkspaceContext } | { redirect: "login" | "onboarding" }> {
  const caller = await resolveCaller(headers, "page");
  if (!caller.user) return { redirect: "login" };
  try {
    return { ctx: await resolveWorkspace(caller as UserContext, headers) };
  } catch {
    return { redirect: "onboarding" };
  }
}
```

What changed:
- `RequestContext` gains `via: "session" | "extension"`.
- `resolveCaller()` looks for `Authorization: Bearer ivx_…` first.
  - On an endpoint **without** `extension: true`, a token is refused with 401 "This endpoint needs the web app's login session, not a token." (D-67): a stolen token can't change a password, invite people or connect Paystack.
  - An unknown or revoked token gets 401 with the code `extension_token_invalid`. The extension clears its connection when it sees that code.
- `resolveWorkspace()` **pins** a token caller to the token's workspace: the `x-workspace-id` header is ignored, so one token can never reach another workspace.

Every place that builds a context by hand (the seed script, tests) now needs `via: "session"`. In `backend/scripts/seed.ts`, add `via: "session"` to the context objects; TypeScript will point at each one.

---

## Step 4: Schemas, services and endpoints

### 4a. Request and response shapes: `backend/src/schemas/extension.ts`

```ts
/**
 * Request and response shapes for the browser extension and listings (Phase 2).
 * The site pack, listing source, fill report and recording formats themselves
 * live in the shared package @iventis/site-pack, so the extension uses the
 * exact same definitions.
 */
import { fillReportSchema, listingSourceSchema, recordingSchema } from "@iventis/site-pack";
import { z } from "zod";

const iso = z.string().describe("ISO 8601 date-time (UTC)");

// --- Connected browsers (extension tokens) ---------------------------------

export const connectBrowserSchema = z
  .object({
    label: z.string().trim().min(1).max(80).describe('Which browser, e.g. "Chrome on Windows"'),
  })
  .strict();
export type ConnectBrowserInput = z.infer<typeof connectBrowserSchema>;

export const browserSchema = z.object({
  id: z.string(),
  label: z.string(),
  connectedAt: iso,
  lastUsedAt: iso.nullable(),
});
export type BrowserDto = z.infer<typeof browserSchema>;

export const connectedBrowserSchema = browserSchema.extend({
  token: z.string().describe("Shown once. The extension keeps it; Iventis keeps only its hash."),
  workspace: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
});
export type ConnectedBrowserDto = z.infer<typeof connectedBrowserSchema>;

export const browserParamsSchema = z.object({ id: z.string().min(1).max(40) });

// --- What the extension asks first ------------------------------------------

export const extensionMeSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string(), image: z.string().nullable() }),
  workspace: z.object({ id: z.string(), name: z.string(), slug: z.string(), logo: z.string().nullable() }),
  /** Whether this person may create listings (door staff can't). */
  canList: z.boolean(),
  /** The web app's address, for "Open in Iventis" links. */
  appUrl: z.string(),
});
export type ExtensionMeDto = z.infer<typeof extensionMeSchema>;

// --- Site packs --------------------------------------------------------------

export const siteSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  hosts: z.array(z.string()),
  startUrl: z.string(),
  color: z.string().optional(),
  tips: z.array(z.string()).optional(),
  internal: z.boolean(),
});
export type SiteSummaryDto = z.infer<typeof siteSummarySchema>;

export const siteParamsSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/) });

/** The full pack. Checked against @iventis/site-pack's schema when it is loaded, so returned as-is here. */
export const sitePackResponseSchema = z.record(z.string(), z.unknown());

// --- Listings ----------------------------------------------------------------

export const LISTING_STATUSES = ["filling", "live", "failed"] as const;

export const listingSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  platform: z.string(),
  platformName: z.string(),
  status: z.enum(LISTING_STATUSES),
  url: z.string().nullable(),
  externalId: z.string().nullable(),
  packVersion: z.string().nullable(),
  /** Boxes the organiser should look at, from the last page filled. */
  toCheck: z.number(),
  lastReport: fillReportSchema.nullable(),
  lastError: z.string().nullable(),
  publishedAt: iso.nullable(),
  updatedAt: iso,
});
export type ListingDto = z.infer<typeof listingSchema>;

export const listingParamsSchema = z.object({
  id: z.string().min(1).max(200),
  platform: siteParamsSchema.shape.id,
});

/** What the extension reports about one listing. */
export const saveListingSchema = z
  .object({
    /**
     * started:   the platform's form was opened (status becomes "filling")
     * filled:    a page was filled; send its report
     * blocked:   a page had changed too much to fill (drift); send its report
     * published: the platform shows the event as published; send url and/or externalId
     * stopped:   the organiser stopped before publishing
     */
    event: z.enum(["started", "filled", "blocked", "published", "stopped"]),
    packVersion: z.string().max(40),
    report: fillReportSchema.optional(),
    url: z
      .string()
      .url()
      .max(2000)
      .refine((u) => /^https?:\/\//.test(u), "Use an http(s) address.")
      .optional(),
    externalId: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((b) => !["filled", "blocked"].includes(b.event) || b.report, { message: "Send the fill report.", path: ["report"] })
  .refine((b) => b.event !== "published" || b.url || b.externalId, { message: "Send the listing's url or id.", path: ["url"] });
export type SaveListingInput = z.infer<typeof saveListingSchema>;

export const extensionEventSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  phase: z.string(),
  startsAt: iso.nullable(),
  timezone: z.string(),
  venue: z.string().nullable(),
  /** Platforms the organiser ticked in the builder ("List on"). */
  platforms: z.array(z.string()),
  listings: z.array(listingSchema.pick({ platform: true, status: true, url: true, toCheck: true })),
  /** Why it can't be listed yet (drafts missing a date, ...), or null. */
  notReady: z.string().nullable(),
});
export type ExtensionEventDto = z.infer<typeof extensionEventSchema>;

export const listingSourceQuerySchema = z.object({ platform: siteParamsSchema.shape.id });

export const listingActivitySchema = z.object({
  id: z.string(),
  eventId: z.string(),
  eventTitle: z.string(),
  platform: z.string(),
  kind: z.string(),
  message: z.string(),
  actor: z.string().nullable(),
  at: iso,
});
export type ListingActivityDto = z.infer<typeof listingActivitySchema>;

// --- Recordings --------------------------------------------------------------

export const uploadRecordingResult = z.object({ id: z.string(), pages: z.number() });

export { listingSourceSchema, recordingSchema };
```

### 4b. The service: `backend/src/services/extension.ts`

```ts
/**
 * The browser extension's side of the API (Phase 2):
 *
 *   connected browsers   connect (make a token), list, disconnect
 *   who am I             the extension's first call after connecting
 *   site packs           the published platforms and their packs (D-63)
 *   events + listings    which events can be listed, the listing source for one
 *                        event and platform, and what happened on the platform
 *   recordings           uploads from the recorder, for making new packs
 *
 * Every function takes the workspace context, so a token for one workspace can
 * never read or change another's events (the context pins token callers to
 * their own workspace, see api/context.ts).
 */
import { sitePackSchema, summarizePack, type ListingSource, type Recording, type SitePack } from "@iventis/site-pack";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { UserContext, WorkspaceContext } from "../api/context.ts";
import { AppError, errors } from "../api/errors.ts";
import { can } from "../auth/permissions.ts";
import { hashToken, newExtensionToken } from "../auth/extension-token.ts";
import { db } from "../db/client.ts";
import {
  agendaItems,
  events,
  extensionRecordings,
  extensionTokens,
  listingActivity,
  listings,
  sitePacks,
  speakers,
  ticketTypes,
  user,
  workspace,
} from "../db/schema/index.ts";
import { env, showInternalPacks } from "../env.ts";
import { newId } from "../lib/id.ts";
import type {
  BrowserDto,
  ConnectBrowserInput,
  ConnectedBrowserDto,
  ExtensionEventDto,
  ExtensionMeDto,
  ListingActivityDto,
  ListingDto,
  SaveListingInput,
  SiteSummaryDto,
} from "../schemas/extension.ts";
import { refToUrl } from "../schemas/file.ts";
import { utcToLocal } from "../shared/time.ts";
import { findEventRow, phaseOf } from "./events.ts";
import { eventPagePath } from "./pages.ts";
import { appUrl } from "./ticket-email.ts";

type ListingRow = typeof listings.$inferSelect;
type TokenRow = typeof extensionTokens.$inferSelect;

/** A browser can't hold more than this many live connections per person per workspace. */
const MAX_BROWSERS = 10;

// ---------------------------------------------------------------------------
// Connected browsers
// ---------------------------------------------------------------------------

const browserDto = (t: TokenRow): BrowserDto => ({
  id: t.id,
  label: t.label,
  connectedAt: t.createdAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
});

/**
 * POST /extension/browsers: makes a token for this browser. Only from the web
 * app's own login (a token can't make more tokens: the endpoint doesn't accept one).
 */
export async function connectBrowser(ctx: WorkspaceContext, input: ConnectBrowserInput): Promise<ConnectedBrowserDto> {
  const live = await db
    .select({ id: extensionTokens.id })
    .from(extensionTokens)
    .where(and(eq(extensionTokens.userId, ctx.user.id), eq(extensionTokens.workspaceId, ctx.workspace.id), isNull(extensionTokens.revokedAt)));
  if (live.length >= MAX_BROWSERS) {
    throw errors.businessRule("too_many_browsers", `You have ${MAX_BROWSERS} browsers connected. Disconnect one in Settings first.`);
  }
  const token = newExtensionToken();
  const [row] = await db
    .insert(extensionTokens)
    .values({ id: newId("ext"), userId: ctx.user.id, workspaceId: ctx.workspace.id, label: input.label, tokenHash: hashToken(token) })
    .returning();
  const [ws] = await db.select({ id: workspace.id, name: workspace.name, slug: workspace.slug }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  return { ...browserDto(row!), token, workspace: ws! };
}

/** GET /extension/browsers: this person's connected browsers in this workspace. */
export async function listBrowsers(ctx: WorkspaceContext): Promise<BrowserDto[]> {
  const rows = await db
    .select()
    .from(extensionTokens)
    .where(and(eq(extensionTokens.userId, ctx.user.id), eq(extensionTokens.workspaceId, ctx.workspace.id), isNull(extensionTokens.revokedAt)))
    .orderBy(desc(extensionTokens.createdAt));
  return rows.map(browserDto);
}

/** DELETE /extension/browsers/{id}: disconnects one of your browsers. The token stops working at once. */
export async function disconnectBrowser(ctx: WorkspaceContext, id: string): Promise<void> {
  const done = await db
    .update(extensionTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(extensionTokens.id, id), eq(extensionTokens.userId, ctx.user.id), eq(extensionTokens.workspaceId, ctx.workspace.id), isNull(extensionTokens.revokedAt)))
    .returning({ id: extensionTokens.id });
  if (!done.length) throw errors.notFound("browser_not_found", "That browser isn't connected.");
}

/** DELETE /extension/session: the extension disconnects itself ("Disconnect" in its options). */
export async function disconnectSelf(ctx: UserContext): Promise<void> {
  if (ctx.via !== "extension") throw errors.invalidInput("Only the extension can disconnect itself. Use Settings to disconnect a browser.");
  await db.update(extensionTokens).set({ revokedAt: new Date() }).where(eq(extensionTokens.id, ctx.sessionId.slice(4)));
}

/** GET /extension/me */
export async function extensionMe(ctx: WorkspaceContext): Promise<ExtensionMeDto> {
  const [ws] = await db.select().from(workspace).where(eq(workspace.id, ctx.workspace.id));
  return {
    user: ctx.user,
    workspace: { id: ws!.id, name: ws!.name, slug: ws!.slug, logo: refToUrl(ws!.logo) ? appUrl(refToUrl(ws!.logo)!) : null },
    canList: can(ctx.workspace.roles, { listing: ["write"] }),
    appUrl: env.APP_URL.replace(/\/$/, ""),
  };
}

// ---------------------------------------------------------------------------
// Site packs
// ---------------------------------------------------------------------------

/** Published packs, plus internal ones (the practice platform) when SITE_PACKS_INTERNAL allows. */
async function loadPacks(): Promise<SitePack[]> {
  const rows = await db
    .select()
    .from(sitePacks)
    .where(and(eq(sitePacks.status, "published"), showInternalPacks ? undefined : eq(sitePacks.internal, false)))
    .orderBy(asc(sitePacks.name));
  // Stored packs were validated when synced; parse again so a hand-edited row can't reach the extension broken.
  return rows.flatMap((r) => {
    const parsed = sitePackSchema.safeParse(r.pack);
    if (!parsed.success) console.error(`[extension] site pack ${r.id} is invalid and was skipped`);
    return parsed.success ? [parsed.data] : [];
  });
}

async function findPack(id: string): Promise<SitePack> {
  const pack = (await loadPacks()).find((p) => p.id === id);
  if (!pack) throw errors.notFound("site_not_found", "Iventis can't list on that platform yet.");
  return pack;
}

/** GET /extension/sites */
export async function listSites(): Promise<SiteSummaryDto[]> {
  return (await loadPacks()).map(summarizePack);
}

/** GET /extension/sites/{id}: the whole pack, for the extension's engine. */
export async function getSite(id: string): Promise<SitePack> {
  return findPack(id);
}

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

function listingDto(row: ListingRow, platformName: string): ListingDto {
  return {
    id: row.id,
    eventId: row.eventId,
    platform: row.platform,
    platformName,
    status: row.status as ListingDto["status"],
    url: row.url,
    externalId: row.externalId,
    packVersion: row.packVersion,
    toCheck: row.lastReport?.check.length ?? 0,
    lastReport: row.lastReport ?? null,
    lastError: row.lastError,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function platformNames(): Promise<Map<string, string>> {
  const rows = await db.select({ id: sitePacks.id, name: sitePacks.name }).from(sitePacks);
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Why an event can't be listed yet, or null. */
function notReadyReason(row: typeof events.$inferSelect): string | null {
  if (row.status !== "published") return "Publish it in Iventis first, so the listing can link to its page.";
  if (!row.startsAt) return "Add a date first.";
  return null;
}

/** GET /extension/events: events that can be listed (published or draft, not ended, not archived), soonest first. */
export async function extensionEvents(ctx: WorkspaceContext, now = new Date()): Promise<ExtensionEventDto[]> {
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, ctx.workspace.id),
        ne(events.status, "archived"),
        or(isNull(events.endsAt), sql`${events.endsAt} > ${now}`),
      ),
    )
    .orderBy(sql`${events.startsAt} asc nulls last`, desc(events.updatedAt))
    .limit(50);
  const listed = rows.length
    ? await db.select().from(listings).where(inArray(listings.eventId, rows.map((r) => r.id)))
    : [];
  const [names, venues] = [await platformNames(), new Map(rows.map((r) => [r.id, r.venueName ?? r.city]))];
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    phase: phaseOf(r, now),
    startsAt: r.startsAt?.toISOString() ?? null,
    timezone: r.timezone,
    venue: r.format === "online" ? "Online" : (venues.get(r.id) ?? null),
    platforms: r.platforms,
    listings: listed
      .filter((l) => l.eventId === r.id)
      .map((l) => {
        const dto = listingDto(l, names.get(l.platform) ?? l.platform);
        return { platform: dto.platform, status: dto.status, url: dto.url, toCheck: dto.toCheck };
      }),
    notReady: notReadyReason(r),
  }));
}

/** GET /events/{id}/listings: one event's listings, for the web app and the extension. */
export async function eventListings(ctx: WorkspaceContext, eventRef: string): Promise<ListingDto[]> {
  const event = await findEventRow(ctx, eventRef);
  const [rows, names] = await Promise.all([
    db.select().from(listings).where(eq(listings.eventId, event.id)).orderBy(asc(listings.createdAt)),
    platformNames(),
  ]);
  return rows.map((r) => listingDto(r, names.get(r.platform) ?? r.platform));
}

/** Plain text -> simple HTML: blank lines make paragraphs, single new lines <br>. Escaped. */
export function textToHtml(text: string): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return text
    .trim()
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escape(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * GET /extension/events/{id}/listing-source?platform=eventbrite: the event in
 * the shape site packs read (see @iventis/site-pack, source.ts). Local dates
 * and times are worked out here, in the event's own time zone.
 */
export async function listingSource(ctx: WorkspaceContext, eventRef: string, platform: string): Promise<ListingSource> {
  const pack = await findPack(platform);
  const event = await findEventRow(ctx, eventRef);
  const reason = notReadyReason(event);
  if (reason) throw errors.businessRule("event_not_ready", reason);

  const [[ws], tickets, agenda, people] = await Promise.all([
    db.select({ name: workspace.name, slug: workspace.slug }).from(workspace).where(eq(workspace.id, event.workspaceId)),
    db.select().from(ticketTypes).where(and(eq(ticketTypes.eventId, event.id), eq(ticketTypes.hidden, false))).orderBy(asc(ticketTypes.position)),
    db.select().from(agendaItems).where(eq(agendaItems.eventId, event.id)).orderBy(asc(agendaItems.position)),
    db.select().from(speakers).where(eq(speakers.eventId, event.id)).orderBy(asc(speakers.position)),
  ]);
  const split = (at: Date | null) => {
    if (!at) return { date: null, time: null };
    const local = utcToLocal(at, event.timezone); // "2030-06-01T20:00"
    return { date: local.slice(0, 10), time: local.slice(11, 16) };
  };
  const start = split(event.startsAt);
  const end = split(event.endsAt);
  const description = event.description ?? "";
  const cover = refToUrl(event.cover) ? appUrl(refToUrl(event.cover)!) : event.cover?.startsWith("https://") ? event.cover : null;
  const capacity = tickets.some((t) => t.capacity === null) ? null : tickets.reduce((n, t) => n + (t.capacity ?? 0), 0);

  return {
    platform: pack.id,
    event: {
      id: event.id,
      title: event.title,
      summary: event.summary ?? "",
      description,
      descriptionHtml: textToHtml(description),
      category: event.category,
      format: event.format,
      tags: event.tags,
      timezone: event.timezone,
      startDate: start.date,
      startTime: start.time,
      endDate: end.date,
      endTime: end.time,
      startsAt: event.startsAt?.toISOString() ?? null,
      endsAt: event.endsAt?.toISOString() ?? null,
      venueName: event.venueName,
      address: event.address,
      city: event.city,
      online: event.format !== "in_person",
      coverUrl: cover,
      // Tagged with the platform, so visits and sign-ups from this listing are counted (Channel truth, D-66).
      pageUrl: `${appUrl(eventPagePath(ws!.slug, event.slug))}?src=${pack.id}`,
      currency: event.currency,
      isFree: tickets.every((t) => t.priceMinor === 0),
      capacity,
    },
    organiser: { name: ctx.user.name, workspace: ws!.name },
    tickets: tickets.map((t) => {
      const from = split(t.salesStart);
      const to = split(t.salesEnd);
      return {
        name: t.name,
        price: t.priceMinor / 100,
        priceMinor: t.priceMinor,
        free: t.priceMinor === 0,
        currency: event.currency,
        capacity: t.capacity,
        salesStartDate: from.date,
        salesStartTime: from.time,
        salesEndDate: to.date,
        salesEndTime: to.time,
      };
    }),
    agenda: agenda.map((a) => ({ time: a.time, title: a.title })),
    speakers: people.map((s) => ({ name: s.name, role: s.role })),
  };
}

/** One line for the activity log. */
function activityMessage(input: SaveListingInput, platformName: string): string {
  const r = input.report;
  switch (input.event) {
    case "started":
      return `Opened ${platformName} to list the event`;
    case "filled": {
      const check = r!.check.length;
      return `Filled ${r!.filled.length} box${r!.filled.length === 1 ? "" : "es"} on ${r!.pageName}${check ? `, ${check} to check` : ""}`;
    }
    case "blocked":
      return `Didn't fill ${r!.pageName}: ${platformName} changed this step (${r!.driftSummary})`;
    case "published":
      return `Published on ${platformName}`;
    case "stopped":
      return `Stopped before publishing on ${platformName}`;
  }
}

/**
 * PUT /extension/events/{id}/listings/{platform}: what happened on the platform.
 * Creates the listing on "started". A live listing stays live when it is
 * opened and filled again (the organiser editing it on the platform).
 */
export async function saveListing(ctx: WorkspaceContext, eventRef: string, platform: string, input: SaveListingInput): Promise<ListingDto> {
  const pack = await findPack(platform);
  const event = await findEventRow(ctx, eventRef);
  if (input.event === "started") {
    const reason = notReadyReason(event);
    if (reason) throw errors.businessRule("event_not_ready", reason);
  }
  const now = new Date();

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(and(eq(listings.eventId, event.id), eq(listings.platform, pack.id)))
      .for("update");
    if (!current && input.event !== "started") {
      throw errors.businessRule("listing_not_started", `Start listing on ${pack.name} from the extension first.`);
    }
    const live = current?.status === "live";
    const changes: Partial<typeof listings.$inferInsert> = { packVersion: input.packVersion, updatedBy: ctx.user.id };
    if (input.event === "started") Object.assign(changes, { status: live ? "live" : "filling", lastError: null });
    if (input.event === "filled") Object.assign(changes, { lastReport: input.report, lastError: null });
    if (input.event === "blocked") Object.assign(changes, { lastReport: input.report, lastError: input.report!.driftSummary, status: live ? "live" : "failed" });
    if (input.event === "stopped" && !live) Object.assign(changes, { status: "failed", lastError: "Stopped before publishing." });
    if (input.event === "published") {
      Object.assign(changes, {
        status: "live",
        url: input.url ?? current!.url,
        externalId: input.externalId ?? current!.externalId,
        publishedAt: current?.publishedAt ?? now,
        lastError: null,
      });
    }

    let row: ListingRow;
    if (current) {
      [row] = (await tx.update(listings).set(changes).where(eq(listings.id, current.id)).returning()) as [ListingRow];
    } else {
      [row] = (await tx
        .insert(listings)
        .values({ id: newId("lst"), workspaceId: ctx.workspace.id, eventId: event.id, platform: pack.id, status: "filling", ...changes })
        .returning()) as [ListingRow];
    }
    await tx.insert(listingActivity).values({
      id: newId("lac"),
      workspaceId: ctx.workspace.id,
      listingId: row.id,
      eventId: event.id,
      platform: pack.id,
      kind: input.event,
      message: activityMessage(input, pack.name),
      actorId: ctx.user.id,
    });
    return listingDto(row, pack.name);
  });
}

/** GET /listings/activity: the latest things that happened to this workspace's listings (the Sync page). */
export async function recentActivity(ctx: WorkspaceContext, limit = 30): Promise<ListingActivityDto[]> {
  const rows = await db
    .select({
      id: listingActivity.id,
      eventId: listingActivity.eventId,
      eventTitle: events.title,
      platform: listingActivity.platform,
      kind: listingActivity.kind,
      message: listingActivity.message,
      actor: user.name,
      at: listingActivity.createdAt,
    })
    .from(listingActivity)
    .innerJoin(events, eq(events.id, listingActivity.eventId))
    .leftJoin(user, eq(user.id, listingActivity.actorId))
    .where(eq(listingActivity.workspaceId, ctx.workspace.id))
    .orderBy(desc(listingActivity.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

// ---------------------------------------------------------------------------
// Recordings
// ---------------------------------------------------------------------------

/** POST /extension/recordings: keeps a recording for making a site pack (npm run packs:draft -- rec_...). */
export async function uploadRecording(ctx: WorkspaceContext, recording: Recording): Promise<{ id: string; pages: number }> {
  const size = JSON.stringify(recording).length;
  if (size > 3_000_000) throw new AppError(413, "recording_too_large", "This recording is too large. Record fewer pages at a time.");
  const id = newId("rec");
  await db.insert(extensionRecordings).values({
    id,
    workspaceId: ctx.workspace.id,
    userId: ctx.user.id,
    host: recording.host,
    pageCount: recording.pages.length,
    recording,
  });
  return { id, pages: recording.pages.length };
}
```

Read it in this order:
1. **Browsers:** `connectBrowser` (at most 10 per person and workspace; returns the token once), `listBrowsers`, `disconnectBrowser` (404 when it isn't yours, so nobody learns other people's browser IDs), `disconnectSelf`, `extensionMe`.
2. **Packs:** `loadPacks` reads published packs from `site_packs` and **checks each one again** with `sitePackSchema` (a bad row is skipped and logged, never sent). Internal packs are included only when `showInternalPacks` is true (step 4c).
3. **Events:** `extensionEvents` lists events that aren't archived or over, with their listings and a `notReady` sentence for drafts ("Draft: publish it in Iventis to list it").
4. **Listing source:** `listingSource` builds the source for one event and platform: local dates in the event's time zone, the description both as HTML and as text (`textToHtml` for events written as plain text), only public tickets, and the page link with `?src=<platform>`.
5. **Reports:** `saveListing` takes one of five events in a transaction and writes a line of activity:
   - `started`: create the listing or reopen it (a listing that is already **live stays live**: listing again updates it, it doesn't hide it);
   - `filled`: keep the report; any "check" items → `needs_attention`;
   - `blocked`: major drift; keep the report and the reason;
   - `published`: `live`, with the URL and the platform's ID for the listing;
   - `stopped`: `stopped` unless already live.
6. **Recordings:** `uploadRecording` refuses anything over 3 MB (413) and checks it with `recordingSchema`.

### 4c. The internal-packs switch

In `backend/src/env.ts` add the setting (next to the others) and a helper after `export const env`:

```ts
  // Show internal site packs (the practice platform) to the extension.
  // Empty = on everywhere except production. Set "true" to see them on a
  // local production build (next start), "false" to hide them anywhere.
  SITE_PACKS_INTERNAL: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["true", "false"]).optional()),
```

```ts
/** Whether the extension is offered internal site packs (see SITE_PACKS_INTERNAL). */
export const showInternalPacks =
  env.SITE_PACKS_INTERNAL === undefined ? env.NODE_ENV !== "production" : env.SITE_PACKS_INTERNAL === "true";
```

And in `.env.example`:

```
# Offer the practice platform (internal site packs) to the browser extension.
# Empty = yes everywhere except production. "true" to see it on a local
# production build (next start); "false" to hide it.
SITE_PACKS_INTERNAL=
```

Why: `next start` runs with `NODE_ENV=production` even on your laptop. Without this switch the practice platform disappears exactly when you test a production build. Put `SITE_PACKS_INTERNAL=true` in your local `.env`.

### 4d. Endpoints: `backend/src/api/endpoints/extension.ts`

```ts
/**
 * The browser extension and listings (Phase 2).
 *
 * Endpoints marked `extension: true` accept the extension's token
 * (Authorization: Bearer ivx_...) as well as the web app's login. The others
 * (connecting and disconnecting browsers) only accept the web app's login, so
 * a stolen token can't make more tokens or hide itself.
 */
import { eventParamsSchema } from "../../schemas/event.ts";
import {
  browserParamsSchema,
  browserSchema,
  connectBrowserSchema,
  connectedBrowserSchema,
  extensionEventSchema,
  extensionMeSchema,
  listingActivitySchema,
  listingParamsSchema,
  listingSchema,
  listingSourceQuerySchema,
  listingSourceSchema,
  recordingSchema,
  saveListingSchema,
  sitePackResponseSchema,
  siteParamsSchema,
  siteSummarySchema,
  uploadRecordingResult,
} from "../../schemas/extension.ts";
import { z } from "zod";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Extension";

export const connectBrowser = defineEndpoint({
  id: "extension.connectBrowser",
  method: "POST",
  path: "/extension/browsers",
  summary: "Connect a browser (make an extension token)",
  description:
    "Called by the /extension/connect page, which hands the token to the extension. The token is returned once; Iventis keeps only its hash. " +
    "Web app login only: a token can't be used to make another.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  body: connectBrowserSchema,
  response: connectedBrowserSchema,
  rateLimit: { max: 10, window: 600 },
});

export const listBrowsers = defineEndpoint({
  id: "extension.listBrowsers",
  method: "GET",
  path: "/extension/browsers",
  summary: "Your connected browsers in this workspace",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  response: z.array(browserSchema),
});

export const disconnectBrowser = defineEndpoint({
  id: "extension.disconnectBrowser",
  method: "DELETE",
  path: "/extension/browsers/{id}",
  summary: "Disconnect one of your browsers",
  description: "Its token stops working at once.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  params: browserParamsSchema,
  response: null,
});

export const disconnectSelf = defineEndpoint({
  id: "extension.disconnectSelf",
  method: "DELETE",
  path: "/extension/session",
  summary: "The extension disconnects itself",
  tag,
  access: "user",
  extension: true,
  response: null,
});

export const extensionMe = defineEndpoint({
  id: "extension.me",
  method: "GET",
  path: "/extension/me",
  summary: "Who the extension is connected as",
  tag,
  access: "workspace",
  extension: true,
  response: extensionMeSchema,
});

export const listSites = defineEndpoint({
  id: "extension.listSites",
  method: "GET",
  path: "/extension/sites",
  summary: "Platforms Iventis can list on",
  description: "The published site packs, without their rules.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  response: z.array(siteSummarySchema),
});

export const getSite = defineEndpoint({
  id: "extension.getSite",
  method: "GET",
  path: "/extension/sites/{id}",
  summary: "One platform's site pack",
  description: "Everything the extension needs to fill this platform's create-event form (see @iventis/site-pack).",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  params: siteParamsSchema,
  response: sitePackResponseSchema,
});

export const extensionEvents = defineEndpoint({
  id: "extension.events",
  method: "GET",
  path: "/extension/events",
  summary: "Events that can be listed, with their listings",
  description: "Not archived and not ended, soonest first (at most 50). `notReady` says why one can't be listed yet.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  response: z.array(extensionEventSchema),
});

export const listingSource = defineEndpoint({
  id: "extension.listingSource",
  method: "GET",
  path: "/extension/events/{id}/listing-source",
  summary: "One event, in the shape site packs read",
  description: "Local dates and times in the event's time zone; pageUrl carries ?src=<platform>. 422 event_not_ready for drafts and events without a date.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  extension: true,
  params: eventParamsSchema,
  query: listingSourceQuerySchema,
  response: listingSourceSchema,
});

export const saveListing = defineEndpoint({
  id: "extension.saveListing",
  method: "PUT",
  path: "/extension/events/{id}/listings/{platform}",
  summary: "Report what happened on a platform",
  description: "started, filled (with the fill report), blocked (form changed), published (with url or id), stopped. Each is also written to the activity log.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  extension: true,
  params: listingParamsSchema,
  body: saveListingSchema,
  response: listingSchema,
});

export const eventListings = defineEndpoint({
  id: "listings.forEvent",
  method: "GET",
  path: "/events/{id}/listings",
  summary: "One event's listings on other platforms",
  tag: "Listings",
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  params: eventParamsSchema,
  response: z.array(listingSchema),
});

export const listingActivity = defineEndpoint({
  id: "listings.activity",
  method: "GET",
  path: "/listings/activity",
  summary: "Latest listing activity in this workspace",
  tag: "Listings",
  access: "workspace",
  permission: { listing: ["read"] },
  response: z.array(listingActivitySchema),
});

export const uploadRecording = defineEndpoint({
  id: "extension.uploadRecording",
  method: "POST",
  path: "/extension/recordings",
  summary: "Upload a recording of a platform's form",
  description: "From the extension's recorder, for making a new site pack (npm run packs:draft -- rec_...). Values are already redacted by the recorder.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  extension: true,
  body: recordingSchema,
  response: uploadRecordingResult,
  rateLimit: { max: 20, window: 3600 },
});
```

| Method | Path | Who | Token? |
|---|---|---|---|
| POST | `/extension/browsers` | organiser, editor | no: only the logged-in web app can make a token |
| GET | `/extension/browsers` | anyone in the workspace | no |
| DELETE | `/extension/browsers/{id}` | the browser's owner | no |
| DELETE | `/extension/session` | the extension itself | yes |
| GET | `/extension/me` | | yes |
| GET | `/extension/sites`, `/extension/sites/{id}` | `listing: read` | yes |
| GET | `/extension/events` | `listing: read` | yes |
| GET | `/extension/events/{id}/listing-source?platform=` | `listing: write` | yes |
| PUT | `/extension/events/{id}/listings/{platform}` | `listing: write` | yes |
| GET | `/events/{id}/listings` | `listing: read` | yes |
| GET | `/listings/activity` | `listing: read` | no |
| POST | `/extension/recordings` | `listing: write` | yes |

Register them in `backend/src/api/endpoints/index.ts` like the others:

```ts
import * as extension from "./extension.ts";
// ...
  ...extension,
```

(Follow the exact pattern already in that file.)

### 4e. Routes in the frontend

Each endpoint needs a route file that hands the request to `handle()`, exactly like the earlier guides. Create:

| File | Exports |
|---|---|
| `frontend/src/app/api/v1/extension/browsers/route.ts` | `GET` → `listBrowsers`, `POST` → `connectBrowser` |
| `frontend/src/app/api/v1/extension/browsers/[id]/route.ts` | `DELETE` → `disconnectBrowser` |
| `frontend/src/app/api/v1/extension/session/route.ts` | `DELETE` → `disconnectSelf` |
| `frontend/src/app/api/v1/extension/me/route.ts` | `GET` |
| `frontend/src/app/api/v1/extension/sites/route.ts` | `GET` |
| `frontend/src/app/api/v1/extension/sites/[id]/route.ts` | `GET` |
| `frontend/src/app/api/v1/extension/events/route.ts` | `GET` |
| `frontend/src/app/api/v1/extension/events/[id]/listing-source/route.ts` | `GET` |
| `frontend/src/app/api/v1/extension/events/[id]/listings/[platform]/route.ts` | `PUT` |
| `frontend/src/app/api/v1/extension/recordings/route.ts` | `POST` |
| `frontend/src/app/api/v1/events/[id]/listings/route.ts` | `GET` |
| `frontend/src/app/api/v1/listings/activity/route.ts` | `GET` |

Two of them, as examples to copy:

```ts
/** GET and POST /api/v1/extension/browsers */
import { endpoints, handle } from "@iventis/backend/api";
import { connectBrowser, listBrowsers } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.listBrowsers, ({ ctx }) => listBrowsers(ctx));

export const POST = handle(endpoints.connectBrowser, ({ ctx, body }) => connectBrowser(ctx, body));
```

```ts
/** PUT /api/v1/extension/events/{id}/listings/{platform} */
import { endpoints, handle } from "@iventis/backend/api";
import { saveListing } from "@iventis/backend/services/extension";

export const PUT = handle(endpoints.saveListing, ({ ctx, params, body }) => saveListing(ctx, params.id, params.platform, body));
```

Also add `"@iventis/site-pack"` to `transpilePackages` in `frontend/next.config.ts`, because Next.js must compile the package's TypeScript:

```ts
transpilePackages: ["@iventis/backend", "@iventis/site-pack"],
```

And add the dependency to `backend/package.json`: `"@iventis/site-pack": "0.1.0"` under `dependencies`, then `npm install`.

---

## Step 5: Pack files on disk and the two scripts

### 5a. `backend/src/services/site-packs.ts`

```ts
/**
 * Loading site packs from their JSON files into the database.
 *
 * Packs are written and reviewed as files (backend/site-packs/<id>.json, in
 * git, so every change is reviewed and can be undone), and served from the
 * site_packs table. `npm run packs:sync` copies the files into the table;
 * the seed does the same for a fresh database.
 *
 *   status "draft"      never copied (still being made)
 *   status "published"  copied and served
 *   status "retired"    copied, but no longer offered to organisers
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { sitePackSchema, type SitePack } from "@iventis/site-pack";
import { z } from "zod";
import { db } from "../db/client.ts";
import { sitePacks } from "../db/schema/index.ts";

/** backend/site-packs */
export const PACKS_DIR = resolve(import.meta.dirname, "../../site-packs");

export type PackFileResult =
  | { file: string; id: string; outcome: "synced" | "skipped-draft"; version: string }
  | { file: string; outcome: "invalid"; problems: string[] };

/** Reads and checks every pack file. Invalid files are reported, never loaded. */
export async function readPackFiles(dir = PACKS_DIR): Promise<Array<{ file: string; pack?: SitePack; problems?: string[] }>> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => {
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(join(dir, file), "utf8"));
      } catch (err) {
        return { file, problems: [`Not valid JSON: ${(err as Error).message}`] };
      }
      const parsed = sitePackSchema.safeParse(raw);
      if (!parsed.success) {
        return { file, problems: parsed.error.issues.map((i) => `${i.path.join(".") || "(pack)"}: ${i.message}`) };
      }
      if (`${parsed.data.id}.json` !== file) {
        return { file, problems: [`The file must be named after the pack's id: ${parsed.data.id}.json`] };
      }
      return { file, pack: parsed.data };
    }),
  );
}

/** Copies published and retired packs into the database. */
export async function syncPacks(dir = PACKS_DIR): Promise<PackFileResult[]> {
  const results: PackFileResult[] = [];
  for (const { file, pack, problems } of await readPackFiles(dir)) {
    if (!pack) {
      results.push({ file, outcome: "invalid", problems: problems! });
      continue;
    }
    if (pack.status === "draft") {
      results.push({ file, id: pack.id, outcome: "skipped-draft", version: pack.version });
      continue;
    }
    const row = { name: pack.name, version: pack.version, status: pack.status, internal: pack.internal ?? false, pack };
    await db.insert(sitePacks).values({ id: pack.id, ...row }).onConflictDoUpdate({ target: sitePacks.id, set: row });
    results.push({ file, id: pack.id, outcome: "synced", version: pack.version });
  }
  return results;
}

/** For tests: put one pack straight into the table. */
export async function savePack(pack: z.input<typeof sitePackSchema>): Promise<SitePack> {
  const parsed = sitePackSchema.parse(pack);
  const row = { name: parsed.name, version: parsed.version, status: parsed.status, internal: parsed.internal ?? false, pack: parsed };
  await db.insert(sitePacks).values({ id: parsed.id, ...row }).onConflictDoUpdate({ target: sitePacks.id, set: row });
  return parsed;
}
```

- `readPackFiles()` reads every `*.json` in `backend/site-packs/`, checks it with the schema and insists the file name equals the pack id (`practice.json` must contain `"id": "practice"`). A broken file stops the sync with the file name and the exact path of the problem.
- `syncPacks()` upserts each **non-draft** pack into `site_packs`. Drafts stay on disk until someone publishes them.

### 5b. `backend/scripts/packs-sync.ts` and `backend/scripts/packs-draft.ts`

```ts
/**
 * npm run packs:sync
 *
 * Checks every site pack in backend/site-packs/ and copies the published and
 * retired ones into the database (table site_packs), where the API serves
 * them to the extension. Drafts are skipped. Any invalid pack is listed with
 * its problems and the command fails, so a broken pack never goes live.
 */
import { syncPacks } from "../src/services/site-packs.ts";
import { pool } from "../src/db/client.ts";

const results = await syncPacks();
let failed = false;
for (const r of results) {
  if (r.outcome === "invalid") {
    failed = true;
    console.error(`✗ ${r.file}\n${r.problems.map((p) => `    ${p}`).join("\n")}`);
  } else {
    console.log(`${r.outcome === "synced" ? "✓" : "–"} ${r.file}  ${r.id} ${r.version}${r.outcome === "skipped-draft" ? "  (draft, not served)" : ""}`);
  }
}
await pool.end();
process.exit(failed ? 1 : 0);
```

```ts
/**
 * npm run packs:draft -- --id eventbrite --name Eventbrite <recording>
 *
 * Turns a recording of a platform's create-event form into a draft site pack:
 * backend/site-packs/<id>.json with status "draft", plus a list of everything
 * a person must check before publishing it (printed, and saved next to the
 * pack as <id>.review.txt).
 *
 * <recording> is either a file exported from the extension's recorder
 * (recording.json), or the id of a recording uploaded to Iventis (rec_...).
 *
 * Refuses to overwrite an existing pack unless --force is given.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { draftFromRecording, recordingSchema } from "@iventis/site-pack";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.ts";
import { extensionRecordings } from "../src/db/schema/index.ts";
import { PACKS_DIR } from "../src/services/site-packs.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { id: { type: "string" }, name: { type: "string" }, force: { type: "boolean", default: false } },
});
const source = positionals[0];
if (!values.id || !values.name || !source || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(values.id)) {
  console.error("Usage: npm run packs:draft -- --id <platform-id> --name <Platform name> <recording.json | rec_...> [--force]");
  process.exit(1);
}

let raw: unknown;
if (source.startsWith("rec_")) {
  const [row] = await db.select().from(extensionRecordings).where(eq(extensionRecordings.id, source));
  if (!row) throw new Error(`No recording ${source} in the database.`);
  raw = row.recording;
} else {
  raw = JSON.parse(await readFile(source, "utf8"));
}
const recording = recordingSchema.parse(raw);

const today = new Date().toISOString().slice(0, 10);
const { pack, review } = draftFromRecording(recording, { id: values.id, name: values.name, version: `${today}.1` });

const target = join(PACKS_DIR, `${values.id}.json`);
if (existsSync(target) && !values.force) {
  console.error(`${target} already exists. Add --force to replace it.`);
  process.exit(1);
}
await writeFile(target, `${JSON.stringify(pack, null, 2)}\n`);
await writeFile(join(PACKS_DIR, `${values.id}.review.txt`), `${review.join("\n")}\n`);
console.log(`Draft written: ${target}`);
console.log(`${pack.pages.length} pages, ${pack.fields.length} field rules guessed.\n\nCheck before publishing:`);
for (const line of review) console.log(`  - ${line}`);
await pool.end();
```

In `backend/package.json` scripts:

```json
"packs:sync": "node --env-file-if-exists=../.env scripts/packs-sync.ts",
"packs:draft": "node --env-file-if-exists=../.env scripts/packs-draft.ts",
```

The seed script calls `syncPacks()` too, so a fresh `npm run db:seed` always has the packs.

### 5c. The practice platform's pack: `backend/site-packs/practice.json`

```json
{
  "schema": 1,
  "id": "practice",
  "name": "Practice platform",
  "version": "2026-12-22.3",
  "status": "published",
  "internal": true,
  "hosts": [
    "127.0.0.1"
  ],
  "startUrl": "http://127.0.0.1:4600/create/basics",
  "color": "#3B1F8E",
  "tips": [
    "Start the practice platform first: npm run practice-site --workspace extension"
  ],
  "limits": {
    "title": 75,
    "summary": 140
  },
  "pages": [
    {
      "id": "basics",
      "name": "Basic info",
      "match": {
        "url": "^/create/basics",
        "heading": "^Basic info$"
      }
    },
    {
      "id": "when",
      "name": "Date and location",
      "match": {
        "url": "^/create/when",
        "heading": "^Date and location$"
      }
    },
    {
      "id": "details",
      "name": "Details",
      "match": {
        "url": "^/create/details",
        "heading": "^Details$"
      }
    },
    {
      "id": "tickets",
      "name": "Tickets",
      "match": {
        "url": "^/create/tickets",
        "heading": "^Tickets$"
      }
    }
  ],
  "fields": [
    {
      "field": "title",
      "label": "Event title",
      "page": "basics",
      "source": "event.title",
      "kind": "text",
      "find": {
        "label": "^Event title"
      },
      "transform": [
        {
          "name": "text",
          "maxLength": 75
        }
      ]
    },
    {
      "field": "summary",
      "label": "Summary",
      "page": "basics",
      "source": "event.summary",
      "kind": "textarea",
      "find": {
        "label": "^Summary"
      },
      "transform": [
        {
          "name": "text",
          "maxLength": 140,
          "singleLine": true
        }
      ]
    },
    {
      "field": "category",
      "label": "Category",
      "page": "basics",
      "source": "event.category",
      "kind": "select",
      "find": {
        "label": "^Category"
      },
      "transform": [
        {
          "name": "map",
          "table": {
            "conference": "Business",
            "meetup": "Community",
            "workshop": "Technology",
            "concert": "Music",
            "party": "Music",
            "panel": "Business"
          },
          "otherwise": "Other"
        }
      ]
    },
    {
      "field": "tags",
      "label": "Tags",
      "page": "basics",
      "source": "event.tags",
      "kind": "text",
      "find": {
        "label": "^Tags$"
      },
      "transform": [
        {
          "name": "join",
          "separator": ", "
        }
      ]
    },
    {
      "field": "format",
      "label": "Where will it happen?",
      "page": "basics",
      "source": "event.format",
      "kind": "radio",
      "find": {
        "name": "format"
      },
      "transform": [
        {
          "name": "map",
          "table": {
            "in_person": "At a venue",
            "hybrid": "At a venue",
            "online": "Online"
          }
        }
      ]
    },
    {
      "field": "start-date",
      "label": "Start date",
      "page": "when",
      "source": "event.startDate",
      "kind": "text",
      "find": {
        "label": "^Start date"
      },
      "transform": [
        {
          "name": "date",
          "format": "MM/DD/YYYY"
        }
      ]
    },
    {
      "field": "start-time",
      "label": "Start time",
      "page": "when",
      "source": "event.startTime",
      "kind": "combobox",
      "find": {
        "label": "^Start time"
      },
      "transform": [
        {
          "name": "time",
          "format": "h:mm A"
        }
      ]
    },
    {
      "field": "end-date",
      "label": "End date",
      "page": "when",
      "source": "event.endDate",
      "kind": "text",
      "find": {
        "label": "^End date"
      },
      "transform": [
        {
          "name": "date",
          "format": "MM/DD/YYYY"
        }
      ]
    },
    {
      "field": "end-time",
      "label": "End time",
      "page": "when",
      "source": "event.endTime",
      "kind": "select",
      "find": {
        "label": "^End time"
      },
      "transform": [
        {
          "name": "time",
          "format": "h:mm A"
        }
      ]
    },
    {
      "field": "venue",
      "label": "Venue name",
      "page": "when",
      "source": "event.venueName",
      "kind": "text",
      "find": {
        "label": "^Venue name"
      },
      "when": {
        "source": "event.format",
        "oneOf": [
          "in_person",
          "hybrid"
        ]
      }
    },
    {
      "field": "address",
      "label": "Address",
      "page": "when",
      "source": "event.address",
      "kind": "text",
      "find": {
        "label": "^Address"
      },
      "waitMs": 1500,
      "when": {
        "source": "event.format",
        "oneOf": [
          "in_person",
          "hybrid"
        ]
      }
    },
    {
      "field": "city",
      "label": "City",
      "page": "when",
      "source": "event.city",
      "kind": "text",
      "find": {
        "label": "^City"
      },
      "optional": true
    },
    {
      "field": "description",
      "label": "Description",
      "page": "details",
      "source": "event.description",
      "kind": "richtext",
      "find": {
        "label": "^Description"
      }
    },
    {
      "field": "website",
      "label": "Website or registration link",
      "page": "details",
      "source": "event.pageUrl",
      "kind": "text",
      "find": {
        "label": "^Website"
      }
    },
    {
      "field": "ticket-name",
      "label": "Ticket name",
      "page": "tickets",
      "source": "tickets.0.name",
      "kind": "text",
      "find": {
        "label": "^Ticket name"
      }
    },
    {
      "field": "price",
      "label": "Price",
      "page": "tickets",
      "source": "tickets.0.priceMinor",
      "kind": "text",
      "find": {
        "label": "^Price"
      },
      "transform": [
        {
          "name": "money",
          "decimals": 0
        }
      ]
    },
    {
      "field": "quantity",
      "label": "Quantity",
      "page": "tickets",
      "source": "tickets.0.capacity",
      "kind": "text",
      "find": {
        "label": "^Quantity"
      }
    },
    {
      "field": "free",
      "label": "Free ticket",
      "page": "tickets",
      "source": "tickets.0.free",
      "kind": "checkbox",
      "find": {
        "label": "^Free ticket"
      }
    }
  ],
  "success": {
    "match": {
      "url": "^/events/\\d+$",
      "heading": "^Your event is live"
    },
    "idPattern": "/events/(\\d+)",
    "listingUrlTemplate": "http://127.0.0.1:4600/e/{{id}}"
  },
  "baseline": {
    "basics": {
      "controlCount": 6,
      "anchors": [
        {
          "field": "title",
          "present": true,
          "kind": "text",
          "label": "Event title *"
        },
        {
          "field": "summary",
          "present": true,
          "kind": "textarea",
          "label": "Summary"
        },
        {
          "field": "category",
          "present": true,
          "kind": "select",
          "label": "Category"
        },
        {
          "field": "tags",
          "present": true,
          "kind": "text",
          "label": "Tags"
        },
        {
          "field": "format",
          "present": true,
          "kind": "radio",
          "label": "Where will it happen?"
        }
      ]
    },
    "when": {
      "controlCount": 7,
      "anchors": [
        {
          "field": "start-date",
          "present": true,
          "kind": "text",
          "label": "Start date"
        },
        {
          "field": "start-time",
          "present": true,
          "kind": "combobox",
          "label": "Start time"
        },
        {
          "field": "end-date",
          "present": true,
          "kind": "text",
          "label": "End date"
        },
        {
          "field": "end-time",
          "present": true,
          "kind": "select",
          "label": "End time"
        },
        {
          "field": "venue",
          "present": true,
          "kind": "text",
          "label": "Venue name"
        },
        {
          "field": "address",
          "present": true,
          "kind": "text",
          "label": "Address"
        },
        {
          "field": "city",
          "present": true,
          "kind": "text",
          "label": "City"
        }
      ]
    },
    "details": {
      "controlCount": 2,
      "anchors": [
        {
          "field": "description",
          "present": true,
          "kind": "richtext",
          "label": "Description"
        },
        {
          "field": "website",
          "present": true,
          "kind": "text",
          "label": "Website or registration link"
        }
      ]
    },
    "tickets": {
      "controlCount": 4,
      "anchors": [
        {
          "field": "ticket-name",
          "present": true,
          "kind": "text",
          "label": "Ticket name"
        },
        {
          "field": "price",
          "present": true,
          "kind": "number",
          "label": "Price (₦)"
        },
        {
          "field": "quantity",
          "present": true,
          "kind": "number",
          "label": "Quantity"
        },
        {
          "field": "free",
          "present": true,
          "kind": "checkbox",
          "label": "Free ticket"
        }
      ]
    }
  }
}
```

It maps the pretend platform from guide 16 (`http://127.0.0.1:4600`). It uses every kind of box: plain text, textarea, a native select, a custom dropdown (`combobox`), radios, a rich-text editor, a checkbox, a box that only appears for in-person events (`when` + `waitMs`) and an optional one (`city`).

The `baseline` was not typed by hand: it was copied from the extension's **developer fingerprint** of each step (guide 16, step 9). **Every time you change a pack, change `version`** (same date, next number) so listings record which version filled them.

Sync it:

```
npm run packs:sync
```

Expected: `✓ practice.json  practice 2026-12-22.3`.

---

## Step 6: Tests

`backend/tests/extension.test.ts`:

```ts
/**
 * The browser extension's API: connecting browsers (tokens), what a token may
 * and may not do, site packs, the listing source, reporting listings, the
 * activity log, recordings, and the ?src= channel on event pages.
 */
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { extensionTokens, membership, pageViews, registrations } from "../src/db/schema/index.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import * as pages from "../src/services/pages.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  listEvents: handle(endpoints.listEvents, ({ ctx, query }) => events.listEvents(ctx, query)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  browsers: handle(endpoints.listBrowsers, ({ ctx }) => ext.listBrowsers(ctx)),
  disconnect: handle(endpoints.disconnectBrowser, ({ ctx, params }) => ext.disconnectBrowser(ctx, params.id)),
  disconnectSelf: handle(endpoints.disconnectSelf, ({ ctx }) => ext.disconnectSelf(ctx)),
  me: handle(endpoints.extensionMe, ({ ctx }) => ext.extensionMe(ctx)),
  sites: handle(endpoints.listSites, () => ext.listSites()),
  site: handle(endpoints.getSite, ({ params }) => ext.getSite(params.id)),
  events: handle(endpoints.extensionEvents, ({ ctx }) => ext.extensionEvents(ctx)),
  source: handle(endpoints.listingSource, ({ ctx, params, query }) => ext.listingSource(ctx, params.id, query.platform)),
  save: handle(endpoints.saveListing, ({ ctx, params, body }) => ext.saveListing(ctx, params.id, params.platform, body)),
  eventListings: handle(endpoints.eventListings, ({ ctx, params }) => ext.eventListings(ctx, params.id)),
  activity: handle(endpoints.listingActivity, ({ ctx }) => ext.recentActivity(ctx)),
  recording: handle(endpoints.uploadRecording, ({ ctx, body }) => ext.uploadRecording(ctx, body)),
  view: handle(endpoints.recordPageView, ({ params, query }) => pages.recordView(params.workspace, params.event, query.src)),
  register: handle(endpoints.registerOnPage, ({ params, body }) => pages.registerOnPage(params.workspace, params.event, body)),
};

type Init = Parameters<typeof request>[1] & { token?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request("/x", { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

let organiser: string;
let organiserId: string;
let doorStaff: string;
let other: string;
let workspaceId: string;
let otherWorkspaceId: string;
let token: string;
let eventId: string;
let draftId: string;

const report = (over: object = {}) => ({
  pageId: "basics",
  pageName: "Basic info",
  packVersion: "2026-12-22.1",
  at: new Date().toISOString(),
  drift: "none",
  driftSummary: "This step looks the same as when it was recorded.",
  filled: [{ field: "title", label: "Event title", value: "Listing Night" }],
  check: [{ field: "tags", label: "Tags", reason: "not-found" }],
  skipped: [],
  ...over,
});

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  organiser = o.cookie;
  organiserId = o.id;
  workspaceId = await createWorkspace(organiser, "List House", "list-house");
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const x = await signUp("Xena Other", "xena@example.test");
  other = x.cookie;
  otherWorkspaceId = await createWorkspace(other, "Other House", "other-house");

  // The practice platform's pack, exactly as shipped.
  const practice = (await readPackFiles()).find((f) => f.file === "practice.json")!.pack!;
  await savePack(practice);

  const base = {
    category: "meetup",
    format: "in_person",
    summary: "Build in public.",
    description: "First paragraph.\nSame paragraph.\n\nSecond <b>paragraph</b>.",
    timezone: "Africa/Lagos",
    venueName: "The Hall",
    address: "12 Admiralty Way",
    city: "Lagos",
    currency: "NGN",
    registrationForm: { phone: false, company: false },
  };
  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        ...base,
        title: "Listing Night",
        startsLocal: "2030-06-01T20:00",
        endsLocal: "2030-06-01T23:30",
        tags: ["ai", "fintech"],
        tickets: [
          { name: "Early bird", priceMinor: 450_000, capacity: 50 },
          { name: "Team", priceMinor: 0, capacity: 5, hidden: true },
        ],
      },
    }),
  );
  eventId = created.body.id;
  expect((await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
  const draft = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: { ...base, title: "Still a draft", startsLocal: "2030-07-01T10:00", tickets: [{ name: "Free", priceMinor: 0, capacity: null }] },
    }),
  );
  if (!draft.body.id) throw new Error(JSON.stringify(draft.body));
  draftId = draft.body.id;
});

describe("connecting a browser", () => {
  it("makes a token once and keeps only its hash", async () => {
    const res = await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome on Windows" } }));
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^ivx_[\w-]{64}$/);
    expect(res.body.workspace).toEqual({ id: workspaceId, name: "List House", slug: "list-house" });
    token = res.body.token;
    const [row] = await db.select().from(extensionTokens).where(eq(extensionTokens.id, res.body.id));
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);

    const list = await json(await call(routes.browsers, {}, { cookie: organiser }));
    expect(list.body).toEqual([expect.objectContaining({ id: res.body.id, label: "Chrome on Windows", lastUsedAt: null })]);
  });

  it("doesn't let door staff connect, or a token make another token", async () => {
    expect((await call(routes.connect, {}, { method: "POST", cookie: doorStaff, body: { label: "Phone" } })).status).toBe(403);
    const res = await json(await call(routes.connect, {}, { method: "POST", token, body: { label: "Sneaky" } }));
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("This endpoint needs the web app's login session, not a token.");
  });
});

describe("what a token can do", () => {
  it("works on extension endpoints and is pinned to its workspace", async () => {
    const me = await json(await call(routes.me, {}, { token, headers: { "x-workspace-id": otherWorkspaceId } }));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      user: { id: organiserId, name: "Ola Organiser" },
      workspace: { id: workspaceId, slug: "list-house" },
      canList: true,
      appUrl: "http://localhost:3000",
    });
  });

  it("is refused everywhere else", async () => {
    const res = await json(await call(routes.listEvents, {}, { token }));
    expect(res.status).toBe(401);
  });

  it("stops working when the person leaves the workspace", async () => {
    const x = await signUp("Temp Editor", "temp@example.test");
    await addMember(workspaceId, x.id, "editor");
    const cookie = await signIn("temp@example.test");
    const t = (await json(await call(routes.connect, {}, { method: "POST", cookie, body: { label: "Edge" } }))).body.token;
    expect((await call(routes.me, {}, { token: t })).status).toBe(200);
    await db.delete(membership).where(and(eq(membership.userId, x.id), eq(membership.organizationId, workspaceId)));
    expect((await call(routes.me, {}, { token: t })).status).toBe(403);
  });

  it("stops working when disconnected, from Settings or from the extension", async () => {
    const a = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Brave" } }))).body;
    expect((await call(routes.disconnect, { id: a.id }, { method: "DELETE", cookie: other })).status).toBe(404); // not theirs: nothing to see
    expect((await call(routes.disconnect, { id: a.id }, { method: "DELETE", cookie: organiser })).status).toBe(204);
    const gone = await json(await call(routes.me, {}, { token: a.token }));
    expect(gone).toMatchObject({ status: 401, body: { error: { code: "extension_token_invalid" } } });
    expect((await call(routes.disconnect, { id: a.id }, { method: "DELETE", cookie: organiser })).status).toBe(404);

    const b = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Edge" } }))).body;
    expect((await call(routes.disconnectSelf, {}, { method: "DELETE", token: b.token })).status).toBe(204);
    expect((await call(routes.me, {}, { token: b.token })).status).toBe(401);
    expect((await call(routes.disconnectSelf, {}, { method: "DELETE", cookie: organiser })).status).toBe(400);
  });
});

describe("site packs", () => {
  it("lists the platforms and serves a whole pack", async () => {
    const sites = await json(await call(routes.sites, {}, { token }));
    expect(sites.body).toEqual([expect.objectContaining({ id: "practice", name: "Practice platform", internal: true })]);
    const pack = await json(await call(routes.site, { id: "practice" }, { token }));
    expect(pack.body.fields.length).toBeGreaterThan(10);
    expect((await json(await call(routes.site, { id: "nowhere" }, { token }))).body.error.code).toBe("site_not_found");
  });
});

describe("events and the listing source", () => {
  it("lists events with why drafts can't be listed", async () => {
    const res = await json(await call(routes.events, {}, { token }));
    expect(res.body.map((e: { title: string; notReady: string | null }) => [e.title, e.notReady])).toEqual([
      ["Listing Night", null],
      ["Still a draft", "Publish it in Iventis first, so the listing can link to its page."],
    ]);
  });

  it("gives local dates, a tracked page link, public tickets and HTML", async () => {
    const res = await json(await call(routes.source, { id: eventId }, { token }));
    expect(res.status).toBe(400); // platform is required
    const ok = await json(
      await routes.source(new Request(`http://localhost:3000/api/v1/x?platform=practice`, { headers: { authorization: `Bearer ${token}` } }), {
        params: Promise.resolve({ id: eventId }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.body.event).toMatchObject({
      title: "Listing Night",
      startDate: "2030-06-01",
      startTime: "20:00",
      endDate: "2030-06-01",
      endTime: "23:30",
      startsAt: "2030-06-01T19:00:00.000Z",
      pageUrl: "http://localhost:3000/e/list-house/listing-night?src=practice",
      descriptionHtml: "<p>First paragraph.<br>Same paragraph.</p><p>Second &lt;b&gt;paragraph&lt;/b&gt;.</p>",
      isFree: false,
      capacity: 50,
      online: false,
    });
    expect(ok.body.tickets).toEqual([expect.objectContaining({ name: "Early bird", price: 4500, priceMinor: 450_000, free: false })]);
    expect(ok.body.organiser).toEqual({ name: "Ola Organiser", workspace: "List House" });

    const draft = await json(
      await routes.source(new Request(`http://localhost:3000/api/v1/x?platform=practice`, { headers: { authorization: `Bearer ${token}` } }), {
        params: Promise.resolve({ id: draftId }),
      }),
    );
    expect(draft.body.error.code).toBe("event_not_ready");
  });
});

describe("reporting a listing", () => {
  const save = (body: object, auth: Init = { token }) =>
    call(routes.save, { id: eventId, platform: "practice" }, { method: "PUT", body, ...auth }).then(json);

  it("must start before anything else", async () => {
    expect((await save({ event: "filled", packVersion: "2026-12-22.1", report: report() })).body.error.code).toBe("listing_not_started");
    expect((await save({ event: "filled", packVersion: "x" })).status).toBe(400); // no report
    expect((await save({ event: "published", packVersion: "x" })).status).toBe(400); // no url or id
  });

  it("goes filling -> live, keeps the report and logs each step", async () => {
    expect((await save({ event: "started", packVersion: "2026-12-22.1" })).body).toMatchObject({ status: "filling", platformName: "Practice platform" });
    const filled = await save({ event: "filled", packVersion: "2026-12-22.1", report: report() });
    expect(filled.body).toMatchObject({ status: "filling", toCheck: 1 });
    const live = await save({ event: "published", packVersion: "2026-12-22.1", url: "http://127.0.0.1:4600/e/100001", externalId: "100001" });
    expect(live.body).toMatchObject({ status: "live", url: "http://127.0.0.1:4600/e/100001", externalId: "100001" });
    expect(live.body.publishedAt).not.toBeNull();

    // Opening a live listing again (to edit it) keeps it live, even if a step has changed.
    expect((await save({ event: "started", packVersion: "2026-12-22.1" })).body.status).toBe("live");
    const blocked = await save({ event: "blocked", packVersion: "2026-12-22.1", report: report({ drift: "major", driftSummary: 'The box that was "Event title" is now "Name".', filled: [] }) });
    expect(blocked.body).toMatchObject({ status: "live", lastError: 'The box that was "Event title" is now "Name".' });

    const listed = await json(await call(routes.eventListings, { id: eventId }, { cookie: organiser }));
    expect(listed.body).toEqual([expect.objectContaining({ platform: "practice", status: "live" })]);
    const activity = await json(await call(routes.activity, {}, { cookie: organiser }));
    expect(activity.body.map((a: { message: string }) => a.message)).toEqual([
      `Didn't fill Basic info: Practice platform changed this step (The box that was "Event title" is now "Name".)`,
      "Opened Practice platform to list the event",
      "Published on Practice platform",
      "Filled 1 box on Basic info, 1 to check",
      "Opened Practice platform to list the event",
    ]);
    expect(activity.body[0]).toMatchObject({ eventTitle: "Listing Night", actor: "Ola Organiser" });
  });

  it("can't start a draft, and door staff can't report", async () => {
    const res = await call(routes.save, { id: draftId, platform: "practice" }, { method: "PUT", token, body: { event: "started", packVersion: "x" } }).then(json);
    expect(res.body.error.code).toBe("event_not_ready");
    expect((await save({ event: "started", packVersion: "x" }, { cookie: doorStaff })).status).toBe(403);
  });
});

describe("recordings", () => {
  it("keeps a valid recording and refuses junk", async () => {
    const recording = {
      schema: 1,
      recorderVersion: "1.0.0",
      host: "www.example.test",
      startUrl: "https://www.example.test/create",
      startedAt: "2026-12-22T10:00:00Z",
      finishedAt: null,
      pages: [{ url: "https://www.example.test/create", title: "Create", heading: "Basic info", capturedAt: "2026-12-22T10:00:01Z", controlCount: 0, controls: [] }],
      success: null,
    };
    const res = await json(await call(routes.recording, {}, { method: "POST", token, body: recording }));
    expect(res).toMatchObject({ status: 201, body: { id: expect.stringMatching(/^rec_/), pages: 1 } });
    expect((await call(routes.recording, {}, { method: "POST", token, body: { schema: 1 } })).status).toBe(400);
  });
});

describe("channels (?src=) on event pages", () => {
  it("counts visits per channel and remembers where a guest came from", async () => {
    const where = { workspace: "list-house", event: "listing-night" };
    const view = (q: string) =>
      routes.view(new Request(`http://localhost:3000/api/v1/x${q}`, { method: "POST" }), { params: Promise.resolve(where) });
    expect((await view("?src=practice")).status).toBe(204);
    await view("?src=practice");
    await view("");
    await view("?src=<script>"); // nonsense counts as a direct visit, never an error
    const rows = await db.select().from(pageViews).where(eq(pageViews.eventId, eventId));
    expect(Object.fromEntries(rows.map((r) => [r.channel, r.views]))).toEqual({ practice: 2, "": 2 });

    // Registering: a free event (paid tickets need Paystack, covered in payments.test.ts).
    const free = await json(
      await call(routes.createEvent, {}, {
        method: "POST",
        cookie: organiser,
        body: { title: "Free Night", category: "meetup", format: "online", summary: "s", description: "d", startsLocal: "2030-08-01T18:00", timezone: "Africa/Lagos", currency: "NGN", registrationForm: { phone: false, company: false }, tickets: [{ name: "Free", priceMinor: 0, capacity: null }] },
      }),
    );
    await call(routes.publish, { id: free.body.id }, { method: "POST", cookie: organiser });
    const reg = (email: string, src?: string) =>
      call(routes.register, { workspace: "list-house", event: "free-night" }, {
        method: "POST",
        headers: { "x-real-ip": `10.9.0.${email.length}` },
        body: { ticketTypeId: free.body.tickets[0].id, name: "Guest", email, ...(src === undefined ? {} : { src }) },
      }).then(json);
    expect((await reg("a@example.test", "practice")).body.status).toBe("registered");
    expect((await reg("bb@example.test", "NOT a channel!")).body.status).toBe("registered");
    expect((await reg("ccc@example.test")).body.status).toBe("registered");
    const regs = await db.select({ channel: registrations.channel }).from(registrations).where(eq(registrations.eventId, free.body.id));
    expect(regs.map((r) => r.channel ?? "direct").sort()).toEqual(["direct", "direct", "practice"]);
  });
});
```

They cover: connecting (and the 10-browser limit), the token working on extension endpoints and **refused everywhere else**, the workspace pin, disconnecting (by the owner only; 404 for others), packs (internal ones, a broken row skipped), the events list, the listing source (local times, public tickets only, `?src=`), every report event and its status, a live listing staying live, and recordings (size limit, redaction already done by the extension).

```
npm test --workspace backend
```

Expected: `Test Files  15 passed (15)`, `Tests  168 passed (168)` (this includes the OpenAPI test, which now lists the new endpoints).

---

## Step 7: Where visitors came from (channels)

### 7a. Schemas

In `backend/src/schemas/page.ts`:

```ts
/**
 * Where a visitor came from: the ?src= of the link they followed ("eventbrite"
 * on the Eventbrite listing's link). Anything that isn't a plain platform id
 * becomes null: a mangled link must never stop someone registering.
 */
export const channelSchema = z
  .unknown()
  .optional()
  .transform((v) => (typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : null));

export const viewQuerySchema = z.object({ src: channelSchema });
```

and add `src: channelSchema.optional()` to `registerOnPageSchema`.

The `transform` (instead of a regex that fails) matters: a link someone typed wrong (`?src=<script>`) must still open the page and count the visit, just without a channel.

### 7b. Saving it

- `recordPageView` (endpoint `POST /pages/{ws}/{event}/views`) gets `query: viewQuerySchema`; `recordView(ws, ev, channel)` upserts on `(event_id, day, channel)` with `channel ?? ""`.
- `registerOnPage` sets `registrations.channel` from `input.src`.
- `createOrder` saves `orders.channel`; `completeOrder` copies it onto the registration when the payment goes through.
- The view route passes the parsed query on:

```ts
/** POST /api/v1/pages/{workspace}/{event}/views */
import { endpoints, handle } from "@iventis/backend/api";
import { recordView } from "@iventis/backend/services/pages";

export const POST = handle(endpoints.recordPageView, ({ params, query }) =>
  recordView(params.workspace, params.event, query.src),
);
```

### 7c. The event page

In `frontend/src/components/page/event-page.tsx`, `channelOf()` reads `?src=` once and remembers it for the tab in `sessionStorage` (`iv:src:<path>`), so a guest who arrives from Eventbrite, browses and registers ten minutes later still counts as Eventbrite. The view beacon adds `?src=`, and the registration body sends `src`.

Check: open `http://localhost:3000/e/<workspace>/<event>?src=practice`, register, and look at the newest row of `registrations`: `channel` is `practice`.

---

## Step 8: Adding a real platform (Eventbrite, Event.io...)

This is the routine once the extension (guide 16) is built.

1. **Record.** In the extension's Options, turn on **Site recorder**. Open the platform's create-event page, open the Iventis side panel and press **Record this site**. Create a realistic test event, step by step. Use your own details; the recorder never keeps passwords, card numbers or codes, and replaces emails and phone numbers with `[email]` and `[phone]`. On the page shown after publishing, press **Published page**. Press **Finish recording**, then **Upload** (add notes for whoever builds the pack). The panel shows the recording's id (`rec_…`).
2. **Draft.**
   ```
   npm run packs:draft -- --id eventbrite --name Eventbrite rec_xxxxxxxxxxxxxxxxxxxx
   ```
   This writes `backend/site-packs/eventbrite.json` with `"status": "draft"` and prints the review notes.
3. **Review every rule.** For each field:
   - is `source` right? Fix the guesses;
   - is `find` stable? Prefer `label`; avoid selectors with generated class names;
   - does the value need a `transform` (date and time formats, money, a `map` for categories)?
   - should it be `optional` or have a `when`?
   - Set `success.match`, `idPattern` and `listingUrlTemplate` from the recorded published page.
4. **Try it.** Set `"status": "published"` and `"internal": true` (only you see it), run `npm run packs:sync`, and list a test event with the extension. Fix rules until every step fills with nothing to check except what the event really lacks.
5. **Baseline.** With **Developer details** on (Options), press **Copy this step's fingerprint** in the side panel on each step and paste them into `baseline` under each step's id.
6. **Publish.** Remove `"internal": true`, bump `version`, run `npm run packs:sync`, commit the JSON file.

When a platform changes its form, organisers see "Practice platform changed this step" and nothing is filled on it. Repeat steps 3–6 for the changed step only.

---

## Check everything

```
npm run typecheck
npm test
npm run lint
```

Expected: no type errors, 15 + 168 + 12 tests passing (site-pack, backend, extension), no lint errors.

## What can go wrong

| You see | Why | Fix |
|---|---|---|
| `column "channel" does not exist` while migrating | the primary key lines run before `ADD COLUMN` | reorder the migration (step 2d) |
| `practice.json: id must match the file name` | file and id differ | rename one of them |
| The extension says "No platforms are available yet" | packs not synced, or the practice pack is hidden in production mode | `npm run packs:sync`; `SITE_PACKS_INTERNAL=true` in `.env`, rebuild, restart |
| 401 "This endpoint needs the web app's login session" | an extension call to an endpoint without `extension: true` | add the flag if the extension really needs it |
| 401 `extension_token_invalid` | the browser was disconnected in Settings, or the person left the workspace | connect again from `/extension/connect` |
| Type error "Property 'via' is missing" | a hand-made context | add `via: "session"` |

---

> **Changed later (guide 17):** `loadPacks()` and `findPack()` moved from `services/extension.ts` to `backend/src/services/packs.ts`. Do not put them in `site-packs.ts`: that file works out its folder with `import.meta.dirname`, which is undefined inside the Next.js bundle. Packs may now also have an `attendees` section, and pack summaries have `readsGuests`.
