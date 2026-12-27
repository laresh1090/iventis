# Decision records

Each decision gets a short record: what we chose, why, and what we rejected. Do not edit an accepted record; if we change our minds, add a new record that replaces it.

Status values: **Proposed** (waiting for approval), **Accepted**, **Replaced by D-xx**.

---

## D-01 Next.js full-stack, with a versioned REST API
- **Status:** Accepted (owner's choice, 2026-12-18)
- **Choice:** one Next.js app serves the UI and the backend. The backend is exposed as REST at `/api/v1` using Route Handlers.
- **Why:** one codebase and one deploy; the extension and future mobile apps need a stable HTTP API.
- **Rejected:**
  - a separate Express or Nest server: more to run and deploy, with no benefit at this size;
  - Server Actions only: the extension cannot call them.

## D-02 Shared service layer under the API
- **Status:** Accepted, location updated by D-15
- **Choice:** business logic lives in the backend package (`backend/src/services`). Route Handlers, server pages and jobs all call it.
- **Why:** one source of truth for permissions and rules; no HTTP calls from the server to itself.

## D-03 Tailwind CSS 3.4 kept for the frontend
- **Status:** Accepted
- **Choice:** Tailwind 3.4.19, not v4.
- **Why:** the original design was built on Tailwind 3.4. Version 4 changes default styles and would shift the look.

## D-04 Postgres + Drizzle ORM
- **Status:** Accepted (installed: drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1)
- **Why:**
  - relational data (events → tickets → registrations → check-ins) fits SQL;
  - Drizzle is typed, light, and its migrations are plain SQL files we commit;
  - it works on serverless hosts.
- **Rejected:**
  - Prisma: heavier engine and slower cold starts;
  - MongoDB: weak fit for relational data.

## D-05 Better Auth for login
- **Status:** Accepted (installed: better-auth 1.7.31; guide 04)
- **Why:** open source and self-hosted (user data stays in our database); supports email/password, magic link, Google and organisations/roles.
- **Rejected:**
  - Clerk: paid per user, and user data lives outside our database;
  - Auth.js: thinner support for organisations and roles.

## D-06 Browser extension with WXT, Manifest V3
- **Status:** Proposed
- **Why:** MV3 is required by the Chrome Web Store; WXT gives hot reload, TypeScript and multi-browser builds.

## D-07 Platform field maps delivered as data
- **Status:** Proposed
- **Why:** platforms change their forms often. Serving selectors as JSON from our API fixes breakages without a store re-review, and stays within the Web Store rule against remote code.

## D-08 Human presses Publish on external platforms
- **Status:** Proposed
- **Why:** reduces terms-of-service risk and avoids publishing mistakes. The extension fills forms; it never submits the final step.

## D-09 pnpm workspace (monorepo)
- **Status:** Replaced by D-14
- **Why:** the app, the extension and the shared schemas live together, so a schema change updates both in one commit.

## D-10 Money stored as integer minor units
- **Status:** Proposed
- **Why:** no floating-point rounding errors. ₦15,000 is stored as `1500000` with `currency = "NGN"`.

## D-11 Local PostgreSQL for development
- **Status:** Accepted (owner's choice, 2026-12-18)
- **Choice:** development and tests use a PostgreSQL server on the developer's own computer instead of a hosted database (Neon was proposed and dropped). Production hosting is decided before Phase 6.
- **Why:** no external account or internet connection needed to build; full control; free.
- **Note:** the reference machine already runs PostgreSQL 17 as a Windows service on port 5432. Setup steps are in the database guide.

## D-12 Git hygiene: what is tracked, no tool files, no attribution
- **Status:** Accepted (owner's choice, 2026-12-18; widened 2026-12-27)
- **Choice:** the whole project folder is tracked, docs included, except dependencies, build output, secrets, logs, `web/` and `docs.zip`. Personal editor and assistant files go in `.git/info/exclude`, never in the repository, and commit messages carry no tool attribution.
- **History:** until 2026-12-27 only the code folders were tracked and `docs/`, every README and the `.gitignore` itself stayed local. The owner then asked for everything to be pushed.
- **Consequence:** a fresh clone has the `.gitignore`; each developer adds their own tool files to `.git/info/exclude` ([build/01-repository-and-git.md](build/01-repository-and-git.md)).

## D-13 Organiser event websites, not a listing marketplace
- **Status:** Accepted (owner's answer to PLAN Q1, 2026-12-18)
- **Choice:** each organiser can create an event website on Iventis, where people register and buy tickets. The organiser promotes that page themselves. Iventis is **not** an event-listing marketplace: there is no public browse, search or discovery of events. Our main value is the extension that lists the event on as many external platforms as possible from one source.
- **Consequences:** we build event website pages, registration and ticket checkout (payments go to the organiser), but no marketplace features. Attendees never log in.

## D-14 npm workspaces instead of pnpm
- **Status:** Accepted (2026-12-18)
- **Choice:** the repository is an npm workspace (root `package.json` with `"workspaces"`, one root `package-lock.json`).
- **Why:** the frontend was already on npm with a tested lockfile, and reusing it kept every version exactly the same. npm workspaces do everything we need, and there is one less tool to install.
- **Replaces:** D-09.

## D-15 Separate `backend/` package inside one Next.js app
- **Status:** Accepted (owner approved, 2026-12-18)
- **Choice:** database, services and integrations live in the `@iventis/backend` package (`backend/`). The Next.js app in `frontend/` imports it, and exposes it over HTTP at `/api/v1`. Next.js compiles the backend's TypeScript (`transpilePackages`), so there is still a single app and deploy.
- **Why:** a clear line between UI and server logic, and the same backend code can be reused by jobs, scripts and tests.
- **How:** [build/03-workspace-and-backend.md](build/03-workspace-and-backend.md).

## D-16 One shared `.env` in the project root
- **Status:** Accepted (2026-12-18)
- **Choice:** all settings live in `iventis/.env` (never committed). `.env.example` is the committed template. Next.js loads the root file from `next.config.ts`; backend scripts load it with `node --env-file-if-exists=../.env`; `drizzle.config.ts` loads it with `process.loadEnvFile`.
- **Why:** one place to change a setting; the app and scripts can never disagree.

## D-17 Emails go through an outbox table
- **Status:** Accepted (2026-12-19). The outbox stays; "Resend" was replaced by Brevo in D-81.
- **Choice:** every email is first saved to `email_outbox`. With `EMAIL_TRANSPORT=outbox` nothing is sent, and developers read emails at `/dev/outbox` (only on localhost). Real delivery (Resend) plugs in behind the same function in Phase 3.
- **Why:** login needs email (magic links, resets, invites) before we have an email provider; the table later doubles as the delivery log.

## D-18 Login lives under /api/v1/auth; Better Auth tables use its own ids
- **Status:** Accepted (2026-12-19)
- **Choice:** Better Auth serves its endpoints at `/api/v1/auth/*`. Its tables are generated by its CLI (`npm run auth:generate`) and never edited by hand; "organization" is renamed `workspace` and "member" `membership`.
- **Exception to CONVENTIONS:** these tables use Better Auth's random string ids, not our prefixed ids. Our own tables still use prefixed ids.

## D-19 Two layers of route protection
- **Status:** Accepted (2026-12-19)
- **Choice:** `frontend/src/proxy.ts` redirects app pages to `/login` when there is no session cookie (fast, no database). `<SessionGuard />` in the app shell then checks the real session: an invalid session goes to `/login`, a user without a workspace goes to `/onboarding`, and if no workspace is active the first one is activated. API routes always check the session and role on the server; the two layers above only shape navigation.

## D-20 Endpoint definitions are the single source for routes and API docs
- **Status:** Accepted (2026-12-19)
- **Choice:** each route is described once with `defineEndpoint` (method, path, access, permission, Zod schemas for params, query, body and response) in `backend/src/api/endpoints/`. The route wrapper `handle()` uses it to check login, workspace, permission and input; `buildOpenApiDocument()` uses it to generate `/api/v1/openapi.json` with Zod 4's built-in `z.toJSONSchema`.
- **Why:** docs written by hand drift from the code. Here they cannot, and outside production the wrapper also checks every response against its schema.
- **Rejected:** `zod-openapi` / `@asteasolutions/zod-to-openapi` (an extra library for what Zod 4 now does itself); tRPC (the extension and outside clients need plain REST).

## D-21 Rate limits stored in Postgres, shared with login
- **Status:** Accepted (2026-12-19)
- **Choice:** table `rate_limit` with one atomic `insert ... on conflict do update` per request (fixed window). Our API: 300 requests/minute per user per endpoint, 60 when logged out, endpoints can override. Better Auth uses the same table through `rateLimit.customStorage`, switched on in every environment.
- **Why:** in-memory counters reset on restart and are separate per server. Postgres is already there; Redis would be one more service to run. Revisit if the table becomes a hot spot.

## D-22 Shared schemas live in backend/src/schemas
- **Status:** Accepted (2026-12-19)
- **Choice:** Zod schemas for data going in and out of the API live in `backend/src/schemas/` (one file per area), exported as `@iventis/backend/schemas/*`. This replaces the earlier idea of a `packages/shared` package.
- **Why:** one package is simpler while the web app is the only client. The extension (Phase 2) imports the same files; if it needs them without the server code, we move `schemas/` into its own package then.
- **Also:** the backend sets `erasableSyntaxOnly`, so scripts can run with plain `node` (no enums, no constructor parameter properties).

## D-23 Tests run against a real Postgres test database
- **Status:** Accepted (2026-12-19)
- **Choice:** Vitest in `backend/tests/`, using `iventis_test` (locally) or a throwaway `postgres:17` container (CI). Migrations are applied before the run; each database test file empties every table first. Route handlers are tested by calling them with real `Request` objects and real Better Auth sessions; only `next/server`'s `connection()` is mocked.
- **Why:** the risky parts (permissions, rate limits, unique constraints, cursor queries) live in SQL and in the auth library. Mocking the database would test our mocks, not the app.
- **Rejected:** SQLite or an in-memory database (different SQL, different behaviour); mocking Drizzle.

## D-24 GitHub Actions CI on every push
- **Status:** Accepted (2026-12-19)
- **Choice:** one job: Postgres service → `npm ci` → typecheck → lint → test → build, on pushes to `main` and on pull requests. The CI settings are throwaway values written in the workflow; real secrets will go in GitHub Secrets.

## D-25 New sessions start in the first workspace
- **Status:** Accepted (2026-12-19)
- **Choice:** `databaseHooks.session.create.before` in `backend/src/auth/auth.ts` sets the session's current workspace to the user's oldest membership.
- **Why:** API clients (the extension) must work straight after login without an extra "choose workspace" call. `SessionGuard` in the web app stays as a fallback.

## D-26 Event times: UTC plus the event's time zone
- **Status:** Accepted (2026-12-19)
- **Choice:** `starts_at`/`ends_at` are `timestamptz` (UTC) and `timezone` holds an IANA name such as `Africa/Lagos`. The builder sends local wall time (`startsLocal: "2026-11-28T09:00"`); the service converts with `backend/src/shared/time.ts`. Pages always show times in the event's zone.
- **Why:** a moment in UTC sorts and compares correctly; the zone name keeps "9:00 AM in Lagos" exact for every viewer and across daylight saving. Changing only the zone keeps the wall time.

## D-27 Readiness rules shared by browser and server
- **Status:** Accepted (2026-12-19)
- **Choice:** `backend/src/shared/event-readiness.ts` decides which builder sections are complete and whether an event may be published. The builder uses it for "Listing x% ready"; the service uses it to refuse publishing (422 `event_not_ready` with the missing list) and to refuse edits that would make a published event incomplete.
- **Why:** one copy of the rule means the progress bar and the server can never disagree. Files in `shared/` may only use browser-safe code.

## D-28 Prefixed random ids for our own tables
- **Status:** Accepted (2026-12-19)
- **Choice:** `newId("evt")` in `backend/src/lib/id.ts`: prefix + `_` + 20 random characters `[0-9a-z]` (about 103 bits). Better Auth tables keep their own ids.
- **Why:** readable in logs and URLs (`evt_…` is an event), safe to show (not guessable or countable), and `/events/{id}` can tell an id from a slug by the prefix.

## D-29 The slug follows the title only while the event is a draft
- **Status:** Accepted (2026-12-19)
- **Choice:** renaming a draft updates its slug (made unique within the workspace with `-2`, `-3`, …); once published the slug is fixed.
- **Why:** before publishing nobody has the address, so it should match the title; after publishing the address is on posters and other platforms and must not break.

## D-30 One contact per email; imports never overwrite
- **Status:** Accepted (2026-12-20)
- **Choice:** `contacts` is unique on (workspace, lower-cased email). Adding or importing a known person fills in only their empty details (`coalesce(existing, new)`); the name is never changed.
- **Why:** organisers correct details by hand; a later Eventbrite export must not undo that. The unique index keeps one row per person even when two imports run at once.

## D-31 Ticket limits are enforced with row locks
- **Status:** Accepted (2026-12-20)
- **Choice:** adding or importing guests (and editing ticket types) first locks the event's `ticket_types` rows with `SELECT ... FOR UPDATE`, then re-counts after inserting and rolls back if any ticket is over its quantity.
- **Why:** a plain "count, then insert" lets two requests both take the last place. Locking one event's tickets serialises only that event's sign-ups, which is cheap. Tested with 8 simultaneous requests for 3 places.

## D-32 Import preview = the real import, rolled back
- **Status:** Accepted (2026-12-20)
- **Choice:** `dryRun: true` runs the whole import in a transaction and then throws to roll it back, returning the result.
- **Why:** a separate "what would happen" calculation would drift from the real code; this way the preview's numbers (and its sold-out refusal) are exactly what the import does.

## D-33 CSV files: forgiving in, safe out
- **Status:** Accepted (2026-12-20)
- **Choice:** our own parser (`backend/src/lib/csv.ts`) accepts `,` `;` or tab, quotes, line breaks in cells and a byte-order mark; columns are matched by header name. Exports start with a byte-order mark and prefix cells beginning with `= + - @` with an apostrophe.
- **Why:** real exports from Excel, Eventbrite and Luma differ; the byte-order mark makes Excel show accented names correctly; the apostrophe stops "CSV injection" (a guest name running as a spreadsheet formula). No package needed for ~80 lines.

## D-34 Demo guests only use .test emails
- **Status:** Accepted (2026-12-20)
- **Choice:** every seeded guest and user email ends in `.test` (e.g. `amara.okafor@guests.demo.iventis.test`), unlike the design's `amara@paystack.com`.
- **Why:** `.test` can never receive mail, so the email features of Phase 3 can't reach a real person from demo data.

## D-35 The contact list uses page numbers, not cursors
- **Status:** Accepted (2026-12-21)
- **Choice:** `GET /api/v1/contacts` takes `page` and `limit` and returns `{ data, total, page, pageCount }` (offset paging). Every sort ends with the contact id so ties keep their order.
- **Why:** the design shows numbered pages, organisers jump around a sorted address book ("Name A–Z", page 12), and the default sort (event count) changes as people register, which makes cursors fragile. A workspace has thousands of contacts, not millions, so the offset stays cheap. Guest lists keep cursors ("Show more", newest first), which suit a list that only grows at the top.

## D-36 Shared people code lives in one module; the backend checks unused code
- **Status:** Accepted (2026-12-21)
- **Choice:** contact upserts, CSV reading for people and the dry-run helper live in `backend/src/services/people.ts`, used by both the guest import and the contact import. `noUnusedLocals` is on in `backend/tsconfig.json`.
- **Why:** two imports that read the same files must behave the same; one copy means one place to fix. The backend has no ESLint, so the compiler is what catches imports left behind when code moves.

## D-37 Check-in: the first scan wins, by the phone's clock
- **Status:** Accepted (2026-12-21)
- **Choice:** a guest's `checked_in_at` is their earliest scan, using the time the phone recorded (never later than the moment the server receives it). One `UPDATE … WHERE checked_in_at IS NULL OR checked_in_at > :time` decides it.
- **Why:** offline phones send scans late. Ordering by arrival at the server would let a later online scan "win" over the real first one, and would show 10:00 arrivals for people who came at 9:40. A single conditional update also makes two simultaneous scans safe without locks.

## D-38 The door phone gets ticket fingerprints, never ticket codes; the QR holds the ticket's address
- **Status:** Accepted (2026-12-21)
- **Choice:** the roster carries SHA-256 (base64url) of each ticket code. The phone hashes what it scans and looks it up. The QR code holds `APP_URL/t/<code>`, the guest's public ticket page.
- **Why:** the roster is stored on phones that get lost; fingerprints let a phone check tickets offline without carrying usable tickets. An address in the QR means any phone camera opens the ticket, and our scanner just takes the code at the end.

## D-39 Every scan carries the phone's own key; resending is harmless
- **Status:** Accepted (2026-12-21)
- **Choice:** each scan has a client-made key (UUID), unique per workspace in `checkin_scans`. A known key is answered again from stored data and changes nothing. Scans in one request are saved one transaction each.
- **Why:** phones at a door lose the connection mid-request; the only safe retry is one the server can recognise. Separate transactions mean one bad scan in a long offline queue never throws away the rest.

## D-40 Turnout and No-shows count only "tracked" events
- **Status:** Accepted (2026-12-21)
- **Choice:** an event says something about attendance only if it is over and at least one guest was checked in. Avg. turnout, the No-shows segment ("didn't come to the last tracked event they registered for") and a contact's turnout all use the same SQL fragment.
- **Why:** many events are run without check-in; counting them would mark every guest as a no-show. "Last" event rather than "ever" keeps regulars who once missed an event out of the segment.

## D-41 QR packages without dependencies
- **Status:** Accepted (2026-12-21)
- **Choice:** `qrcode-generator` draws ticket QR codes (as our own SVG path) and `jsqr` reads them where the browser has no `BarcodeDetector`. Both have no dependencies.
- **Why:** the popular `qrcode` package brings about 25 command-line packages; installing it rearranged the root `node_modules` so that Vitest loaded twice and every test file failed. Smaller is also faster on a door phone.

## D-42 Live numbers by polling
- **Status:** Accepted (2026-12-21)
- **Choice:** the check-in page asks for stats every 5 seconds and roster changes every 30 seconds (`since` with a 5-second overlap), only while visible; the queue is sent every 10 seconds and when the browser comes back online.
- **Why:** it works through any proxy and on flaky connections, needs no extra server process, and 5 seconds is live enough at a door. WebSockets or server-sent events can replace it later without changing the API's data shapes.

## D-43 Dashboard days in the workspace's time zone
- **Status:** Accepted (2026-12-22); the "newest event" rule was replaced by a workspace setting in D-50
- **Choice:** the dashboard counts days, weeks (from Monday) and months in the time zone of the workspace's newest event, defaulting to Africa/Lagos. A workspace time zone setting can replace this later without changing the API (the answer already says which time zone it used).
- **Why:** counting in UTC would put a Lagos sign-up at 00:30 on the previous day, and "today" would start at 1 AM local time. Organisers think in their own days.

## D-44 Registrations count places still held
- **Status:** Accepted (2026-12-22)
- **Choice:** dashboard registration numbers count guests who signed up in the range and are still registered. Cancelled sign-ups are left out; restoring brings them back with their original date.
- **Why:** the dashboard must agree with the guest lists and ticket bars. Counting cancelled sign-ups too would make the two disagree, and "how many people are coming" is the question organisers ask.

## D-45 Dashboard panels that wait for later phases
- **Status:** Accepted (2026-12-22)
- **Choice:** panels whose data doesn't exist yet are replaced, in the same design, with real data that does: "Emails sent" → "Checked in", "Sync health" → the next event's tickets, "Open page" → "Check-in". The source tip is a fixed rule, labelled "Tip", not "Ivy".
- **Why:** showing sample numbers next to real ones would make all the numbers untrustworthy, and labelling a fixed rule as the AI assistant would promise something that isn't built. Each panel returns when its phase adds the data (email in Phase 3, listings in Phase 2, hosted pages later).

## D-46 Uploaded files behind a storage interface, on disk in development
- **Status:** Accepted (2026-12-22)
- **Choice:** uploads go through `FileStore` (`put`, `get`, `remove`) in `backend/src/storage`. Development and tests use a folder on disk (`FILE_STORAGE_DIR`, default `../storage`, git-ignored; tests use a temporary folder). Production will use S3-compatible storage, chosen with hosting in Phase 6. A `files` table records each file. Pictures are served by our API at `/api/v1/files/{id}`.
- **Why:** no cloud account is needed to build or test, and only one file changes when storage moves. Serving through our API keeps one address for pictures whatever the storage is; a CDN can sit in front later.

## D-47 Sale dates bind guests, not organisers
- **Status:** Accepted (2026-12-22)
- **Choice:** ticket sale dates are stored and shown (`saleState`), and will be enforced when guests register themselves on event pages. Organisers adding guests, importing them, moving them and registering walk-ins are not held to them.
- **Why:** organisers regularly add a late friend or a sponsor's guest after sales close, and the door must never be blocked by a date. Sales windows are a rule for the public, like capacity is a rule for everyone.

## D-48 Every upload is re-encoded
- **Status:** Accepted (2026-12-22)
- **Choice:** uploads must decode as JPEG, PNG, WebP or GIF (SVG refused), are size-checked per purpose, turned upright, resized (covers up to 2400 px; photos, logos and avatars a 512 px square cropped on the interesting part) and saved as WebP. The original bytes are never kept or served. Files are served with `nosniff` and a `sandbox` Content-Security-Policy.
- **Why:** re-encoding removes camera metadata (including GPS positions in phone photos) and anything hidden in a file, so a guest page can never leak where a speaker lives or serve a disguised script. It also keeps pages fast: a 6 MB phone photo becomes a few hundred KB.

## D-49 Uploaded pictures are public by unguessable link
- **Status:** Accepted (2026-12-22)
- **Choice:** `GET /api/v1/files/{id}` needs no login and has no rate limit; ids carry about 100 random bits; responses are cached for a year (`immutable`), because a file never changes (a new picture gets a new id). Events store a ref (`file:fil_…`) checked to belong to the workspace.
- **Why:** event pages, listings on other platforms and emails show these pictures to people who aren't logged in. The pictures are meant to be public; the unguessable id only stops anyone listing them. Replaced logos and profile photos are deleted at once; covers and speaker photos (which duplicated events share) wait for a cleanup job in Phase 3.

## D-50 Workspace time zone and currency
- **Status:** Accepted (2026-12-22)
- **Choice:** the workspace has `timezone` and `currency`, set in Settings › Workspace by organisers. New events start with them and the dashboard counts days in the workspace time zone. They are Better Auth additional fields with `input: false`, so only our validated API changes them. Existing workspaces took their newest event's time zone in the migration. Replaces the interim rule in D-43.
- **Why:** an organiser's "today" shouldn't change because they created one event for another city, and setting the time zone and currency once saves picking them on every event.

## D-51 Event page addresses
- **Status:** Accepted (2026-12-22)
- **Choice:** an event's public page is `/e/<workspace slug>/<event slug>`, and the organiser's page `/e/<workspace slug>`. Event slugs are only unique inside a workspace, so the workspace is part of the address. The event slug is fixed once published (guide 07). Subdomains and custom domains (the Pages screen's other two options) come in Phase 5.
- **Why:** one address that works today with no DNS setup, and stays the same when subdomains arrive (old links can redirect). Changing a workspace's slug would break its links, so redirects from old slugs are planned before slugs can be changed in Settings.

## D-52 Paid tickets wait for payments
- **Status:** Accepted (2026-12-22)
- **Choice:** event pages show every visible ticket with its price, but only free tickets can be taken there. A paid ticket says "Not sold online yet" and the API answers 422 `payment_not_available`. Organisers can still give paid tickets by hand, import or at the door.
- **Why:** taking a place for a paid ticket without taking the money would oversell and leave the organiser chasing payments. Payments need a provider choice (Paystack, Flutterwave or Stripe, by country), which is a separate slice.

## D-53 An existing guest's ticket goes by email only
- **Status:** Accepted (2026-12-22)
- **Choice:** registering with an email that is already on the guest list answers "already registered" without the ticket link and emails the ticket to that address again (at most 3 times per hour per address and event). The form never overwrites the contact's existing details.
- **Why:** otherwise anyone could type a guest's email and get their ticket (and walk in as them), or rename them. Saying "already registered" does reveal that the address is on the list; that's what common event platforms do, and the alternative (never showing the ticket on screen) would make every guest wait for an email.

## D-54 Page style for the whole workspace
- **Status:** Accepted (2026-12-22)
- **Choice:** one style per workspace (`page_settings`): theme (photo, night, clean), one of five button colours, and switches for countdown, how many are going and tickets left. "Tickets left" also needs the event's own switch. "Who's going" shows a number only, never names or photos. Per-event overrides, tracking pixels, page language and Ivy on the page are later.
- **Why:** most organisers want every page to look the same, and the design's editor is workspace-wide. Guest names on a public page would expose people who never agreed to it.

## D-55 Visits counted by the browser, pages drawn per request
- **Status:** Accepted (2026-12-22)
- **Choice:** a visit is counted when the page's script runs (once per tab session), into a per-day counter. Event pages are drawn on the server for every request, without a cache.
- **Why:** link previews, crawlers and reloads don't inflate the numbers, and nothing personal (no cookies, no IPs) is stored for a visit. Without a cache, tickets left, sale dates and edits show at once; a short cache with invalidation on change can come later if traffic needs it.

## D-56 Invite-only tickets
- **Status:** Accepted (2026-12-22)
- **Choice:** a ticket type can be `hidden`: it never leaves the server in the public page data and can't be taken on the page. The team gives it (add guest, import, walk-in).
- **Why:** speakers, sponsors' guests and press need a ticket without the public seeing or taking it, as the design's "Free, paid or invite-only" promises.

## D-57 Each organiser connects their own Paystack account
- **Status:** Accepted (2026-12-22)
- **Choice:** guests pay the organiser directly through the organiser's own Paystack account. The organiser pastes their secret key; Iventis checks it with Paystack, stores it encrypted with AES-256-GCM (`ENCRYPTION_KEY`, `lib/secrets.ts`) and only ever shows its last 4 characters. Each workspace has its own webhook address, checked with that workspace's key.
- **Why:** Iventis never holds or pays out other people's money, so it needs no money-transmission licence or payout process, and organisers see payments in their own Paystack dashboard. Paystack (rather than Flutterwave or Stripe) because the organisers are first in Nigeria; Stripe can follow for international cards. Paystack subaccounts (money through an Iventis account, split to organisers) can be looked at later if Iventis takes a commission.

## D-58 Places are held while the guest pays
- **Status:** Accepted (2026-12-22)
- **Choice:** starting a payment creates a `pending` order that holds one place for 30 minutes. Holds count as taken places everywhere (`assertCapacity`, the public page), so neither another guest nor the team can take a place someone is paying for. An expired hold simply stops counting.
- **Why:** without a hold, two guests could pay for the last place. 30 minutes is enough for bank transfers and OTPs; an abandoned checkout blocks a place for at most that long.

## D-59 Verify with Paystack, never trust the browser
- **Status:** Accepted (2026-12-22)
- **Choice:** an order becomes a guest only in `completeOrder`, which asks Paystack (`/transaction/verify`) and checks the amount and currency. The return page and the signed webhook both call it; the order row is locked, so the second call returns the same ticket and does nothing twice.
- **Why:** the return address and the webhook body can be forged or replayed; Paystack's own answer can't. Two ways in means a guest who closes the page after paying still gets their place.

## D-60 Refund automatically when a payment can't become a place
- **Status:** Accepted (2026-12-22)
- **Choice:** a successful payment that can't become a place (the event filled after the hold expired, the buyer is already on the list, the wrong amount was paid) is refunded through Paystack at once and the guest is emailed. A refund Paystack refuses becomes `refund_failed` and is shown in red on the organiser's event page. Someone already registered who starts again is never charged: the ticket is emailed instead.
- **Why:** no one should pay for nothing, and the organiser should never have to find such payments by hand.

## D-61 Paystack's fee can be passed on, for NGN only
- **Status:** Accepted (2026-12-22)
- **Choice:** when the event doesn't absorb fees and its currency is NGN, the guest pays the smallest extra amount that leaves the organiser the full ticket price after Paystack's local fee (1.5% + ₦100, ₦100 waived under ₦2,500, capped at ₦2,000). Other currencies add nothing. The guest sees ticket, fee and total before paying.
- **Why:** Paystack's NGN pricing is public and fixed; for other currencies and international cards it depends on the account, and guessing could short-change the organiser or overcharge the guest.

## D-62 Event platforms through the extension only, mapped by recording
- **Status:** Accepted (2026-12-22, owner)
- **Choice:** Iventis doesn't use platforms' APIs or OAuth (not even Eventbrite's). The extension fills each platform's own create-event form while the organiser is signed in, and the organiser presses Publish. Each platform is mapped by recording its create-event flow in a real account (the owner provides an Eventbrite account), never by guessing selectors.
- **Why:** organisers aren't technical; asking them for API keys or developer apps would stop most of them. Recording the real form, as Portify does for government sites, gives maps that match what the organiser sees.

## D-63 Plug-and-play platforms: site packs
- **Status:** Accepted (2026-12-22, owner: "a system that makes it easier to plug and play other sites")
- **Choice:** everything the extension knows about one platform is a **site pack**: hosts, how to recognise each step, the field rules, which named transforms to use, how to read the new listing's address, and the drift baseline. Packs are data served by the Iventis API and versioned; the extension holds only the engine and a fixed set of named transforms. Onboarding a platform = record it, turn the recording into a pack, test it, publish it.
- **Why:** a new platform, or a platform changing its form, is fixed without a Chrome Web Store review, and without touching other platforms.

## D-64 Ivy: the same ten providers as Portify, keys held by Iventis
- **Status:** Accepted (2026-12-22, owner)
- **Choice:** the AI waterfall has adapters for Claude, OpenAI, Gemini, Grok and Groq, and one OpenAI-compatible adapter for Mistral, Cerebras, OpenRouter, GitHub Models and SambaNova. Iventis holds the keys (encrypted, never shown again). Free-tier keys are tried first; paid keys are the last resort.
- **Why:** many free tiers means Ivy keeps answering when one provider is busy or out of quota; Portify's experience shows a narrow waterfall gets exhausted.

## D-65 Ivy: a free plan, then the paid plan
- **Status:** Accepted (2026-12-22, owner)
- **Choice:** every workspace gets a free Ivy allowance. When it is used up, Ivy asks the organiser to move to the paid plan; nothing is cut off silently. Details (allowance size, price, measured in requests or credits) are settled when Ivy is built.
- **Why:** organisers can try Ivy without paying, and the AI cost of heavy users is covered.

## D-66 Ivy must be something a general AI chat can't give
- **Status:** Accepted (2026-12-22, owner: "it would take a mountain to get it as easily from generative AI")
- **Choice:** every Ivy feature stands on at least one thing a general AI chat doesn't have: the organiser's own history, opt-in numbers across many events, the power to act (events, listings, invite lists, reminders), daily watching, and built-in local knowledge. Every number Ivy states is computed by our own code with its receipts shown; the AI model only writes the words. Signature features: True headcount, Pace check, Channel truth, Door plan, Guest radar, One brief everywhere, Ticket coach, the 60-second debrief, Ivy watches, Benchmarks. Full brief: [research/02-ivy-uniqueness.md](research/02-ivy-uniqueness.md).
- **Why:** copy-writing alone is free in any chat; forecasts from your own door scanner, and listings already filled in on five platforms, aren't. Computing the numbers ourselves means Ivy never invents one.
- **Consequence now:** Phase 2 gives every listing its own tracked link and records the source of visits and registrations, so "Channel truth" has history when Ivy arrives.

## D-67 The extension has its own token, and it only opens the extension's doors
- **Status:** Accepted (2026-12-22)
- **Choice:** the web app's `/extension/connect` page (logged in) makes a token `ivx_…` with `POST /extension/browsers` and hands it to the extension through its content script on the app's own origin (`window.postMessage`, origin and source checked both ways). Iventis stores only the token's SHA-256. The token is accepted **only** by endpoints marked `extension: true`; everywhere else it gets 401. It is pinned to its workspace (`x-workspace-id` is ignored), membership is checked on every request, and the person can disconnect each browser from Settings. Planned `externally_connectable` messaging was not used.
- **Why:** a token living in a browser is the most exposed secret we have; if it leaks it must not be able to change a password, invite people or connect Paystack. A content script on our own origin works the same in Chrome, Edge, Brave and Opera, without listing our domains in the manifest for every environment.
- **Consequence:** new endpoints are closed to the extension unless someone decides otherwise.

## D-68 The extension is built with esbuild, React and plain CSS, not WXT
- **Status:** Accepted (2026-12-22), replaces the WXT plan in ARCHITECTURE §7
- **Choice:** one build script (`extension/scripts/build.mjs`) bundles the service worker (ES module), three content scripts and three React pages with esbuild, writes `manifest.json` for the chosen app address and draws the icons. Styles are one plain CSS file with the web app's tokens; fonts are bundled.
- **Why:** the extension has a handful of entry points and a manifest that depends on the app address; a framework would add a layer to learn and debug for little gain. esbuild builds it in under a second. Content scripts import single zod-free files of `@iventis/site-pack`, so the filler is 30 KB.
- **Consequence:** Firefox support later needs its own manifest tweaks in the build script.

## D-69 When a platform changes its form, fill nothing on that step
- **Status:** Accepted (2026-12-22)
- **Choice:** each step's boxes (labels and kinds) are compared with the pack's baseline before filling. Minor drift (a box missing, the number of boxes moved) fills and warns; major drift (a label or kind changed, more than a third gone) fills **nothing** on that step and tells the organiser and us. Packs find boxes by visible label where possible, so a relabelled box goes missing instead of receiving the wrong value.
- **Why:** a wrong value in a public listing (a price in the capacity box) is worse than an empty box the organiser fills by hand.
- **Amended (2026-12-23):** on steps made of cards that open one at a time (Eventbrite), boxes are hidden when the step loads. The baseline marks them `later`, and each is checked just before it is filled: a changed label or kind stops the step there, so the boxes filled before it (each checked) stay right and nothing goes in a wrong box (guide 18, A4).

## D-70 The organiser always presses Publish
- **Status:** Accepted (2026-12-22)
- **Choice:** the extension fills, outlines and explains, but never presses a platform's Publish (or any final) button. It watches for the platform's "your event is live" page and reads the listing's address; if the platform's success page isn't recognised, "I've published it" lets the organiser paste the address.
- **Why:** the organiser stays responsible for what goes out under their name on someone else's platform, and platforms' terms are respected.

## D-71 A practice platform for building and testing
- **Status:** Accepted (2026-12-22)
- **Choice:** `npm run practice-site --workspace extension` serves a pretend platform on `127.0.0.1:4600` that behaves like real ones (single-page app, event-driven state, random ids, a custom dropdown, a `beforeinput` editor, a box that appears later). Its pack is `internal`: offered when `SITE_PACKS_INTERNAL` allows (default: everywhere except production). Development builds of the extension may use `127.0.0.1` without a prompt.
- **Why:** the engine can be built and tested end to end without accounts on real platforms, and without creating junk events on them. Real platforms are then recorded with the owner's accounts (guide 15, step 8).

## D-72 The extension reads guests back from the platforms (two-way listing)
- **Status:** Accepted (2026-12-22), owner's reminder: "the extension is not only listing the event, it is also reading data back, like the applicants' data"
- **Choice:**
  - **How it reads:** a site pack may describe the platform's attendee page (`attendees`: its address, how to recognise it, a CSV export and/or a table read page by page, status words). The extension reads it in the organiser's own signed-in tab, either when they press "Bring in guests" or when they open a live listing's attendee page themselves (at most every 5 minutes per listing; a switch in Options). It sends the people to `POST /extension/events/{id}/listings/{platform}/attendees`, up to 500 per request.
  - **What Iventis saves:** every person becomes a contact (by email). Attending people join the guest list with the platform as source (`registrations.source`), go through the same `register()` as every other way in, and are included in check-in. The platform's own record (ticket, answers, order date, amount paid, status) is kept in `platform_attendees`, one row per booking per listing.
  - **Changes on the platform:** a status *change* is followed. Cancelled or refunded takes the guest off the list, unless they were checked in, came another way, or hold another booking. Cancelled back to attending puts them back. Reads never undo what the organiser decided in Iventis between changes.
  - **What Iventis doesn't do:** it sends no ticket email to these guests, and enforces no capacity for them.
- **Why:** the organiser's single guest list and door scanner must include everyone, wherever they booked. Without platform APIs (D-63), the only way is to read what the organiser can already see. Following only changes keeps the organiser in control, and the exceptions make sure nobody who is really coming gets turned away. The platform has already ticketed and sold the place, so a second ticket or a capacity refusal would only confuse guests and falsify the list.
- **Consequences:**
  - Every platform that reads guests must be a guest source in `GUEST_SOURCES` (`packs:sync` refuses otherwise). That is the one small code change per new platform.
  - Records the API checks are capped (lengths, 40 answers) in `@iventis/site-pack`.
  - Platforms that only email their export, or show attendees only one by one, need a table rule or a later "detail page" rule.


## D-73 Registrations from the organiser's own website or form, without code
- **Status:** Accepted (2026-12-23), owner's request: "we also need a no code way for us to get applicant data from clients who already have their website where they take registration so everything data can have one central place"
- **Choice:** an event can have up to 10 **own sources** (`own_sources`), of two kinds:
  - **page**: a list on one of the organiser's pages (their website's admin list, any repeated blocks, an HTML table, or a Google Sheet a Google Form fills). The organiser opens the page and clicks the list once; the extension works out the rows and columns, guesses which is the email, name, phone, ticket, date, shows its guess with a preview, and the organiser confirms. What it learned (`OwnList`: a row selector and a cell per column, or a sheet's CSV address and headings) is saved and read again on "Bring in again" or when the organiser opens the page (at most every 5 minutes). A Google Sheet is read through its CSV export by the service worker with the organiser's Google sign-in.
  - **inbox** (form link): a private address `/api/v1/inbox/{secret}` the organiser pastes into their form tool's webhook setting (Jotform, Typeform, Tally, WPForms, Zapier, Make…). Each registration arrives by itself. Typeform, Tally and Jotform are recognised by their shape; anything else is read as labels and values. The secret is looked up by its SHA-256 hash and kept encrypted so the link can be copied again.
  - People from either go through the same steps as people read back from a platform (`applyBookings`, D-72): contact by email, guest with source `own_form`, nobody twice, answers kept in `platform_attendees` (with `own_source_id` instead of `listing_id`).
- **Why:** many organisers already take registrations on their own site or a Google Form and won't move. Reading what they can already see (like D-72) and accepting what their form tool can already send needs no code from them and no API keys. Reusing the platform read-back path keeps one set of rules for the guest list.
- **Consequences:**
  - Nothing is ever cancelled because someone is missing from an own page (pages can be filtered or paged); only a status column can cancel.
  - A list that loads its next page with a full page load can only be read one page at a time (the reader lives in the page).
  - A form link is a secret: anyone with it can add people. It can be removed (stops at once); per-link limit 60 deliveries a minute.

## D-74 Nightly checks of the platforms' forms, with the extension's own engine
- **Status:** Accepted (2026-12-23). PLAN.md Phase 2: "Nightly automated checks open each platform's form and warn us when it has changed."
- **Choice:** a script on a team machine (`npm run packs:check`) opens each step of each platform's form every night in Chrome (puppeteer-core, its own profile signed in with **test accounts only**), fills it from a sample event with the extension's real engine (`fillPage`), never saves, and sends the results to the API (`POST /pack-checks`, its own token in `X-Check-Token`). The API keeps them (`pack_checks`, not per workspace), shows the latest on the Sync page, and emails the team (TEAM_ALERT_EMAIL) only when a step's result is new or the step works again. Steps that only exist inside a saved event are checked through one unpublished draft per platform (`CHECKS_DRAFTS`), else reported "not-checked".
- **Why:** using the engine itself means the check and the extension can't disagree, and filling opens the folded-away sections a plain fingerprint can't see. Test accounts keep clients' accounts untouched. Emailing only what's new keeps the alert worth reading.
- **Consequences:**
  - Someone must sign the checker in again when a platform ends its session (the night's result says so: `signed-out`).
  - The checker types into real forms every night but never saves; a platform that auto-saved drafts would need its pack's checks reviewed.
  - A machine must be on at night (Task Scheduler / cron); there is no cloud runner yet.

## D-75 Ivy's insights: computed from the organiser's own history, free for everyone
- **Status:** Accepted (2026-12-23). Answers research/02 §6 question 1 as proposed there. The owner asked for Ivy before the email phase.
- **Choice:**
  - Six insights per event (True headcount, Pace check, Door plan, Guest radar, Ticket coach, local notes) and Channel truth per workspace are computed by plain TypeScript in `backend/src/insights/`, from the workspace's own events of the last two years, on each request. No AI model is involved and nothing is stored.
  - Every result carries its basis (the events and counts behind it). With too little history an insight answers `not_enough` with how many events it has and needs, never a default.
  - Minimum history: headcount 3 past events with a door record; pace 2 comparable events; door 2 events and 30 arrivals; radar 2 events; channels 30 guests.
  - The methods are in guide 23: four show-up groups with shrinkage of 20 toward the overall rate; a range from leave-one-out ratios (20th to 80th percentile), at least ±1.28 standard deviations; pace compared with the same series, then kind, then latest; the door's measured speed, else 4 a minute and said so; payday advice only when the organiser's own sales rise around the 25th.
  - Insights are free and unlimited for every workspace; the free Ivy allowance (D-65) only counts AI calls.
  - Guest radar needs `contact: read`; every other insight needs `event: read` and `guest: read`.
- **Why:** numbers an organiser can check are what make Ivy worth more than a general AI chat (D-66). A forecast built from too little data, stated as confidently as a good one, would destroy that trust. Free numbers let every organiser see what Ivy knows, and the paid plan sells the AI's explanations and actions on top.
- **Consequences:**
  - Insights get better as organisers use the door scanner. Events without scans don't count.
  - Local notes cover the fixed Nigerian holidays and Easter. Eid dates need a table of each year's declared dates.
  - When a workspace's history grows large, cache per event for a few minutes rather than storing numbers.


## D-76 Ivy's AI waterfall: order, bench, reserve, allowance and the number guard
- **Status:** Accepted (2026-12-23). Settles the details D-64 and D-65 left open. Built in slice 17, guide 24.
- **Choice:**
  - One entry point, `runTask(key, vars)` in `backend/src/ai/run.ts`. Callers handle only AppErrors: `ivy_unavailable` (503, with a reason), `ivy_allowance_used` (422), `rate_limited` (429).
  - Three adapters cover the ten providers: Claude through the official SDK (`@anthropic-ai/sdk`, `maxRetries: 0`, structured output, the server-side refusal fallback on the models that have it), Gemini's REST API, and one adapter for the eight providers with OpenAI's chat-completions shape. Model ids are typed by the team when adding a key, never listed in code.
  - Keys (`ai_credentials`, encrypted) are tried: free before paid; a benched key after all others but never dropped; within a group, the task's preferred providers, then position. A rate-limited key is benched for as long as the provider asked (Retry-After, Gemini RetryInfo, "try again in…"; 5 s to 24 h), else 15 minutes; a rejected key for 1 hour; an answer clears the bench.
  - Each task has a time budget; while an untried paid key remains, free keys may use only the budget minus min(the paid key's timeout, half the budget). A key isn't started with less than 1.5 s left.
  - JSON answers are checked (readable, required keys, types, enums, lengths, plus the caller's own check) and get one repair try on the same key.
  - Prompts are task files: markdown with front matter (`backend/src/ai/tasks/*.ts`, exported as strings so Next.js bundles them).
  - Every run is one `ai_calls` row with every attempt, tokens and cost (millionths of a dollar from the key's price per million tokens). Answers can be cached per task (`ai_cache`, keyed by the filled words).
  - Allowance: metered tasks (things an organiser asks for) count; free plan 30 a month, paid plan 1,000 (fair use), per calendar month UTC, only successful answers; a custom limit per workspace (`workspace_ai`). Ivy's own notes, such as Ivy's read, are not metered. Also at most 10 metered tasks per workspace per minute.
  - Daily cap on paid spend (UTC day) in `ai_controls`; when reached, paid keys are skipped and the reason is `over_budget`, never reported as providers down; one email to TEAM_ALERT_EMAIL at 80%. An off switch pauses all of Ivy's writing (key tests still work). Managed with `npm run ai:keys`, not a web page.
  - Sensitive tasks (with personal data) only use paid keys.
  - The number guard: an answer that writes numbers from the insight engine may contain only numbers that appear in the facts it was given (1,786 = 1786; 09:30, 86.4 and dates are one number each). Otherwise it is a bad answer: repair, then the next key.
- **Why:** many free tiers keep Ivy answering cheaply; the reserve and the paid key keep it reliable; the ledger and caps keep the cost visible and bounded. The guard makes D-66's promise checkable in code: the AI can't put a number in front of an organiser that Iventis didn't work out.
- **Consequences:**
  - The paid plan's price and billing are still to build; until then the team sets a workspace's plan by command.
  - Word numbers ("two people") pass the guard; prompts ask for digits.
  - Two requests at the same moment can go one over a monthly allowance (no lock); accepted.

## D-77 Ask Ivy: a short loop of our own tools, answers checked, actions only on a click
- **Status:** Accepted (2026-12-24). Built in slice 18, guide 25. Builds on D-66 (our maths, AI's words) and D-76 (the waterfall).
- **Choice:**
  - Ask Ivy is a chat panel in the app's top bar. Each question runs **up to 4 tool steps and one answer**, each step one `runTask("ask_step")` call through the waterfall. The model replies in one JSON shape: either "use this tool" or "here is the answer". It never sees the database; it can only name one of our tools.
  - Four read-only tools, run by our code with the organiser's own permissions: `events` (the board: live, drafts, past), `event_facts` (one event's numbers, including the insight engine's), `channels` (Channel truth) and `people` (a Guest radar group's **count**). No names, emails or phone numbers are ever sent to the AI, so `ask_step` is not a sensitive task and free keys may answer.
  - Every answer passes the number guard against everything the organiser and the tools said in this question (today's date, the page, the conversation, the question, the tool results). Tool steps are checked too: a known tool, an event where needed, no repeats, and an answer after the last step.
  - The answer may offer up to 3 **cards**. Our code checks every card (the event exists, the section exists, the role allows it) and drops the rest. `open` cards are links. A `tag_people` card is the only action: it tags everyone in a radar group in Contacts, and only when the organiser clicks it (`POST /ivy/act`, contact write permission). The AI never changes anything.
  - One question is one metered request, however many steps it takes (only the first step is metered).
  - The conversation is kept in the browser tab only (sessionStorage); the server keeps no transcript. The last 10 messages go with each question.
- **Why:** a general AI chat can't see the organiser's history and makes numbers up; this one answers from their own events with numbers Iventis worked out, shows what it looked at, and turns the answer into the next click. Read-only tools with counts only keep personal data away from AI providers.
- **Consequences:**
  - Answers are only as good as the tools: a question no tool covers (e.g. ticket revenue by day) gets "I can't see that yet". New tools are added in later slices.
  - More actions (draft an email, plan an event) come with slices 19–20, each as a confirm card.
  - No conversation history across devices; accepted for now.

## D-78 Plan with Ivy and Write with Ivy: a brief becomes a checked draft; history fills gaps, never guesses
- **Status:** Accepted (2026-12-24). Built in slice 19, guide 26. Builds on D-66, D-76 and D-77.
- **Choice:**
  - **Plan with Ivy** is a card at the top of a *new* event's builder. The organiser describes the event in their own words; `POST /ivy/plan` (task `event_plan`) returns a draft of the builder's own fields (title, summary, description, category, format, date and times, venue, tags, agenda, tickets) and up to 5 notes. **Nothing is saved** until "Use this draft", which saves through the ordinary `POST /events` / `PATCH /events/{id}` and reopens the builder.
  - Where things come from: the brief first; where it is silent, the workspace's last 8 past events (venue, times, ticket names, prices, places), said so in the notes; otherwise left empty with a note asking. The history sent is titles, dates, venues, ticket tiers and counts: no guest's name or email.
  - Checked in code before anyone sees it (`checkPlan`): every price and number of places is a number in the brief or the history; start and end times are times written in the brief or the history (6:30pm = 18:30, read by `timesIn`); the date is on or after today, matches the weekday and the month the brief names, and has a day written in the brief or a relative day ("next Friday"); agenda times are the only numbers Ivy may propose, and they sit in order inside the event's hours; the words pass the number guard; the result passes the event form's own schema. A failed check is the waterfall's one repair, then the next key.
  - **Write with Ivy** (task `write_copy`): the builder's buttons for the summary (≤140 characters) and the description send the form as it is now to `POST /ivy/write`; the text may only use numbers in those fields. Nothing is saved until the builder's normal autosave.
  - Both count once towards the monthly Ivy allowance (D-76).
  - Per-platform versions of the text are **not built yet**: Iventis's own limits (title 75, summary 140) are already the strictest of the site packs, so every platform's text fits today. They come when a pack with tighter limits arrives.
- **Why:** an empty form is the slowest part of creating an event; the organiser already knows the event in words. Drafting from their own history makes the draft theirs (their venue, their prices, their usual size) instead of a generic template, and the checks keep D-66's promise for prices, places, dates and times, which are exactly the things a wrong guess would cost money.
- **Consequences:**
  - Run of show, checklist and budget are not part of the draft yet (they need somewhere to live); the agenda is the run of the event for now.
  - A brief with a weekday but no date ("next Friday") lets the model work out the date; the weekday check catches wrong sums, not a wrong week.
  - Plan with Ivy is only on new events, so it can never replace tickets that already have sales.

## D-79 Ivy watches and the 60-second debrief: our code decides when to speak, one action each
- **Status:** Accepted (2026-12-24). Built in slice 20, guide 27. Builds on D-66, D-75, D-76 and D-77.
- **Choice:**
  - **Ivy watches** is a daily look at every upcoming event (published, within 60 days), plus drafts starting within 10 days, refunds that must be done by hand, platforms whose form changed, and events that ended in the last week. Nine rules in `backend/src/insights/watch.ts`, each with a named threshold (e.g. Pace check behind by 15% or more within 28 days; a ticket type 90% sold or sold out with 3+ days to go; in the last 3 days, "plan for" under 85% of those holding a place). Below the threshold, Ivy says nothing.
  - **The nudge's words are written by our code, not AI**: free, instant, and only numbers the insight engine worked out. AI is used once in this slice, for the debrief's three changes.
  - **One action each**: a link to the page that fixes it, or "tag these people" (Guest radar's regulars or "may not come"), which needs a confirm click and works the group out again at that moment (`POST /ivy/act`). People who may not tag contacts get a link to Guest radar instead.
  - Nudges are stored (`ivy_nudges`) by a key per thing, so a look updates instead of repeating; × hides a nudge until it **resolves**; if it comes back after resolving, it is new and shows again. Highest score first, at most 8.
  - When: `npm run ivy:watch` daily (locally in the nightly task after the form checks; a cron job in production), and `GET /ivy/nudges` looks again when the last look is more than an hour old, so a missed night only delays a nudge.
  - **The debrief** (past events): turnout against the forecast True headcount would have given one minute before the start (learning only from events ended by then), arrivals per 15 minutes and the busiest 10 minutes, channels, the previous event of the series, money taken on the page, and buttons to tag who came and who didn't. Numbers worked out on each request, never stored. Without a door record (nobody checked in) there are no "no-shows".
  - **Three changes for next time** (task `debrief_changes`): exactly three, number guard, not metered (like Ivy's read), written once and kept in `ivy_debriefs`; rewritten only when the facts changed and the kept words are over a day old; a failed rewrite keeps the old words. The daily job writes them for the week's ended events.
- **Why:** research/02 §3.8–3.9: a chat only answers when asked; watching is the part a general AI can't do. Thresholds keep Ivy quiet enough to be trusted, and code-written nudges keep D-66's promise at no cost per nudge. Comparing turnout with the forecast *as it was on the day* is the honest way to show whether the forecast works.
- **Consequences:**
  - No email of nudges until Phase 3 (each organiser's own Brevo); the dashboard is where Ivy speaks.
  - Money in the debrief is only what was paid on the event page; platform payments are in the attendee exports and not added up yet.
  - The tag buttons create segments ready for Phase 3's thank-you and "we missed you" emails.


## D-80 Eid holidays: expected dates in code, confirmed when declared
- **Status:** Accepted (2026-12-26). Closes the gap D-75 left in the local notes. Guide 23, B7.
- **Choice:**
  - Eid al-Fitr, Eid al-Adha (two-day holidays) and Eid-el-Maulud (one day) are listed in `MOON_HOLIDAYS` in `backend/src/insights/calendar.ts`, one row per holiday per year, with the expected date from the astronomical (Umm al-Qura) calendar and `confirmed: false`. 2025 to 2030 are filled in.
  - While a row is not confirmed, Ivy says "expected", and also warns about the day before and the day after ("may fall on this date"), because the moon is often sighted a day early or late.
  - When the Federal Government declares the date, the team corrects the row and sets `confirmed: true`; Ivy then states it plainly.
  - The table lives in code, not the database: it changes once or twice a year, is the same for every workspace, and gets reviewed like code.
- **Why:** many Nigerian organisers lose turnout to Eid; leaving it out made the local notes look complete when they weren't. Saying "expected" keeps the note a fact (D-75): Ivy never states a moon date as certain before it is declared.
- **Consequences:**
  - Someone must add each new year in January and confirm dates when declared (steps in guide 23, "Updating the Eid table each year"). If nobody does, events in uncovered years just get no Eid note.
  - No admin screen for it yet; build one if the yearly edit becomes a burden.


## D-81 Who sends email: Brevo for Iventis and for each organiser, by category
- **Status:** Accepted (2026-12-27, chosen by the owner). Built in slice 21, guide 28. Replaces D-17's "Resend".
- **Choice:**
  - **Iventis's own Brevo account** (`BREVO_API_KEY`, `EMAIL_FROM`) sends Iventis's own emails (login links, password resets, invitations, team alerts), and is the fallback for guests' tickets and refund notices.
  - **Each organiser links their own Brevo account** in Settings › Email sending: an API key (checked with Brevo, stored encrypted like a Paystack key) and one of their verified senders. Emails to their guests then come from their address, on their own Brevo plan.
  - Every email kind has a **category** (`email/kinds.ts`): `account` (Iventis's account, never skipped), `transactional` (tickets, refunds, the test email: the organiser's account, else Iventis's as "<Workspace> via Iventis"), `reminder` and `marketing` (the organiser's own account only; skipped without one).
  - **Never written to again:** an address that hard-bounced (from any account) and a person who complained (from that account). Unsubscribing (our link, mail apps' one-click, or Brevo's own link) sets `contacts.unsubscribed_at` for that workspace and stops reminder and marketing emails, never tickets.
  - Every email is recorded in `email_outbox` first (the delivery log); Brevo's delivery reports are **pulled** every 10 minutes (`/smtp/statistics/events`), not received by webhook.
  - An organiser key Brevo stops accepting marks the account `broken` (shown in Settings); their transactional emails fall back to Iventis's account meanwhile.
- **Why:** guests should hear from the organiser, not from a platform; each organiser's sending reputation and Brevo free plan are their own, so one organiser can't harm another's delivery, and Iventis pays nothing per email. Iventis's account covers what must never fail (logins) and what a guest must get even before the organiser sets anything up (their ticket). Pulling works without a public address and needs no setup in the organiser's Brevo; a missed run is caught up by the next.
- **Consequences:**
  - Reminders, thank-yous and one-off emails (slices 23–24) need the organiser to link Brevo first; Settings and the skipped emails say so.
  - Opens and clicks arrive up to 10 minutes late. Webhooks can be added later for speed.
  - Iventis's account must keep a verified sender and (for production) an authenticated domain.

## D-82 Background jobs live in our own Postgres
- **Status:** Accepted (2026-12-27, chosen by the owner). Answers PLAN Q6 (Inngest was proposed). Built in slice 21, guide 28.
- **Choice:** a `jobs` table and a worker process (`npm run worker`). Jobs are claimed with `FOR UPDATE SKIP LOCKED`, locked for 10 minutes, retried after 1, 5, 30, 120, then every 360 minutes up to `max_attempts`, then left `failed` with the error. A unique `dedupe_key` makes "once" easy: each schedule slot (`email.events` every 10 minutes, `ivy.watch` daily 01:00 UTC, `jobs.cleanup` daily) and each future reminder is enqueued once however many workers tick. `npm run worker -- --once` runs one round (the local nightly task does this).
- **Why:** nothing outside to sign up for, pay or keep running in development; jobs can be enqueued in the same transaction as the data they're about; one less service holding guests' data.
- **Consequences:**
  - Production runs one worker process next to the app (more are safe).
  - No hosted dashboard of jobs: `jobs` rows (status, attempts, last_error) are the record.
  - Very high volumes (tens of thousands of emails a minute) would need batching; far beyond what organisers' Brevo plans send.
