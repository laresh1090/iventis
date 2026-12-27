# Architecture

Status: **draft**. This describes the target design. Sections are marked "built" as they become real.

---

## 1. The big picture

```
 Organiser's browser                                 Other platforms
 ┌──────────────────────┐                            ┌──────────────────┐
 │ Iventis web app (UI) │                            │ Eventbrite, Luma,│
 │  pages + components  │                            │ Meetup ...       │
 └──────────┬───────────┘                            └───────▲──────────┘
            │ server render / fetch                          │ fills forms
            │                                    ┌───────────┴──────────┐
            │                                    │ Iventis extension    │
            │                                    │ (content scripts)    │
            │                                    └───────────┬──────────┘
            ▼                                                │ HTTPS + token
 ┌───────────────────────────────────────────────────────────▼──────────┐
 │ Next.js app (frontend/)                                               │
 │  ┌───────────────┐   ┌──────────────────┐   ┌──────────────────────┐ │
 │  │ Pages (RSC)   │   │ /api/v1/* routes │   │ Background jobs      │ │
 │  └──────┬────────┘   └────────┬─────────┘   └──────────┬───────────┘ │
 │         └─────────────┬───────┴────────────────────────┘             │
 │                ┌──────▼──────────────────────────────┐               │
 │                │ Service layer  backend/src/services │               │
 │                └──────┬──────────────────────────────┘               │
 └───────────────────────┼──────────────────────────────────────────────┘
                         ▼
   Postgres (Drizzle) · File storage (R2) · Email (Brevo)  · Payments
   (Paystack/Stripe) · AI model API ·     Platform APIs
```

**Key rule:** pages, API routes and jobs never talk to the database directly. They call a **service** function from the backend package (for example `events.create(ctx, input)`). The service checks permissions, validates input, and does the work. This keeps the logic in one place, so the web UI and the extension always behave the same.

Why the pages call services directly instead of calling our own API over HTTP: an HTTP call from the server to itself is slower and adds a failure point, and the result is the same.

## 2. Folder layout (backend parts)

The server logic lives in the `backend/` package (D-15). The Next.js app in `frontend/` only holds the HTTP layer.

```
backend/                       package "@iventis/backend"
  drizzle.config.ts            migration tool settings            [built]
  scripts/setup-db.ts          creates DB login + databases       [built]
  scripts/seed.ts              demo data (npm run db:seed)        [built]
  scripts/packs-sync.ts, packs-draft.ts  site packs: sync to the database, draft from a recording [built]
  site-packs/                  one JSON site pack per platform     [built: practice.json]
  tests/                       Vitest tests, run on iventis_test  [built]
  vitest.config.ts             test settings                      [built]
  src/
    env.ts                     typed, validated settings          [built]
    health.ts                  database health check              [built]
    db/
      client.ts                the one database connection        [built]
      schema/                  table definitions, one file per area [built: auth.ts (generated), email.ts, rate-limit.ts, events.ts (events, tickets, agenda, speakers), guests.ts, files.ts, pages.ts (page_settings, page_views), payments.ts (payment_accounts, orders), extension.ts (extension_tokens, site_packs, listings, listing_activity, extension_recordings)]
      migrations/              generated SQL migrations (committed) [built: 0000_auth_and_outbox, 0001_rate_limit, 0002_events, 0003_guests, 0004_checkin, 0005_files_speakers_workspace_defaults, 0006_event_pages, 0007_payments, 0008_extension_and_listings]
      seed.ts                  (moved: backend/scripts/seed.ts)
    services/                  business logic, one file per area  [built: me.ts, workspaces.ts, events.ts, guests.ts, contacts.ts, people.ts (shared by guests and contacts), checkin.ts, dashboard.ts, files.ts (uploads, avatar, logo), pages.ts (public pages, registering, page style, visits), payments.ts (Paystack account, orders, holds, completing and refunding payments, webhook), ticket-email.ts (the ticket email, free or paid), extension.ts (browsers, packs, events, listing source, listings, recordings), site-packs.ts (reading and syncing pack files)]
    schemas/                   Zod shapes shared by services, API docs, extension [built: me.ts, workspace.ts, event.ts, guest.ts, contact.ts, checkin.ts, dashboard.ts, file.ts, page.ts, payment.ts, extension.ts]
    shared/                    browser-safe rules used by server and builder [built: time.ts, event-readiness.ts, tickets.ts (sale state), paystack-fee.ts (Paystack fee and what the guest pays on top)]
    storage/                   where uploaded bytes live: FileStore, disk folder in dev [built: index.ts]
    lib/                       small helpers [built: id.ts (prefixed ids, secrets), csv.ts (CSV in and out), secrets.ts (AES-256-GCM encryption of organisers' payment keys with ENCRYPTION_KEY)]
    auth/                      Better Auth: config, permissions, client, session; extension-token.ts (browser extension tokens) [built]
    email/                     sendEmail() + outbox                [built]
    api/                       route wrapper and helpers          [built]
      handler.ts               handle(): login, rate limit, workspace, permission, validation, errors
      endpoint.ts              defineEndpoint(): the contract of one route
      endpoints/               every route's definition (system, me, workspaces, events, guests, contacts, checkin, dashboard, files, pages, payments, extension)
      context.ts               who is calling, which workspace; assertCan(); pageContext() for server pages
      errors.ts                AppError + errors.* shortcuts + error body schema
      pagination.ts            cursor pagination helpers
      rate-limit.ts            Postgres rate limiter (also used by Better Auth)
      openapi.ts               builds the OpenAPI 3.1 document
    jobs/                      background job definitions
    integrations/              outside services, one file each [built: paystack.ts (check key, initialize, verify, refund, webhook signature), brevo.ts (account, senders, send, events)]
    ai/                        Ivy: prompts, tools, schemas

frontend/src/app/
  api/v1/                      REST API (Route Handlers): thin, call backend services
    health/route.ts            GET /api/v1/health                 [built]
    auth/[...all]/route.ts     /api/v1/auth/* (Better Auth)       [built]
    me/route.ts                GET /api/v1/me                     [built]
    workspaces/route.ts        GET /api/v1/workspaces             [built]
    workspaces/current/route.ts GET, PATCH /api/v1/workspaces/current [built]
    openapi.json/route.ts      GET /api/v1/openapi.json (static)  [built]
  dev/outbox/page.tsx          development mailbox (localhost only) [built]
frontend/src/proxy.ts          login redirect for app pages       [built]
  (site) (app) (auth)          existing UI route groups
```

Settings: one `iventis/.env` file shared by the app and the scripts (D-16).

## 3. API rules

- **Base path:** `/api/v1`. Breaking changes get a new version (`/api/v2`); the old one keeps working until all clients move.
- **Style:** REST with JSON. Resources are plural nouns (`/events`, `/events/{id}/guests`). Use `GET` to read, `POST` to create, `PATCH` to update part of a record, and `DELETE` to delete.
- **Authentication:**
  - web app: the session cookie from Better Auth;
  - extension and other clients: `Authorization: Bearer <token>`, a scoped token that can be revoked.
- **One wrapper:** every route is `handle(endpointDefinition, handler)` (D-20). The wrapper checks, in order: request id → session → rate limit → login required → workspace membership → permission → input → handler → output (outside production).
- **Validation:** every path param, query and body is checked with the endpoint's Zod schema (from `backend/src/schemas`). Invalid input → `400` with `details.issues: [{ path, message }]`. Unknown body fields are rejected, not ignored.
- **Errors:** always the same shape:
  ```json
  { "error": { "code": "event_not_found", "message": "Event not found.", "requestId": "req_...", "details": {} } }
  ```
  Status codes: `400` invalid input, `401` not logged in, `403` not allowed, `404` not found, `409` conflict, `422` business rule broken, `429` rate limited, `500` our bug.
  `requestId` matches the `X-Request-Id` response header and the server log line.
- **Pagination:** cursor based, using `?limit=50&cursor=...` (limit 1–100, default 50). The response is `{ "data": [...], "nextCursor": "..." | null }`. Lists are ordered by `(created_at, id)`.
- **Rate limits (D-21):** per endpoint, per user (or per IP when logged out): 300/min logged in, 60/min logged out, unless the endpoint sets its own. Responses carry `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; a `429` also has `Retry-After`. Login endpoints use Better Auth's limits on the same table.
- **Idempotency:** `POST` requests that create money or messages accept an `Idempotency-Key` header, so a retried request never charges or sends twice.
- **Workspace scope:** every request acts inside one workspace (`X-Workspace-Id` header, or the session's current workspace). Every database query filters by `workspace_id`.
- **Docs:** an OpenAPI 3.1 document is generated from the endpoint definitions and served at `/api/v1/openapi.json` [built].

## 4. Data model (first draft)

All tables have `id` (text, generated), `created_at` and `updated_at`. Every business table carries `workspace_id`.

| Table | Purpose | Key columns |
|-------|---------|-------------|
| user, session, account, verification | Login (generated by Better Auth) [built] | email, name, image; sessions; passwords and social accounts; one-time tokens |
| workspace | An organiser's account (brand) [built] | name, slug, brand_color, logo, metadata |
| membership | User ↔ workspace link with role [built] | user_id, organization_id, role (organiser / editor / door_staff) |
| invitation | Pending team invites [built] | email, role, status, expires_at, inviter_id |
| email_outbox | Every email sent [built] | kind, to, subject, text, html, action_url, status |
| rate_limit | Request counts per caller and endpoint [built] | key, count, window_start |
| events | An event [built] | title, slug (unique per workspace), category, format (in_person / online / hybrid), summary, description, tags, starts_at, ends_at (UTC), timezone, venue_name, address, city, online_url, currency, cover (`library:<key>` or https), registration_form, platforms, status (draft / published / archived), published_at |
| agenda_items | Event schedule [built] | event_id, time (HH:MM, optional), title, position |
| ticket_types | Ticket tiers [built] | event_id, name, price_minor, capacity (null = unlimited), sales_start, sales_end, hidden (invite only, never on the event page), position (currency is on the event) |
| contacts | One person across all events [built] | email (unique per workspace, lower-case), name, phone, company, job_title, city, notes, tags, first_source, unsubscribed_at |
| registrations | A contact's place at an event [built] | event_id, contact_id (unique together), ticket_type_id, source (page / eventbrite / luma / meetup / linkedin / manual / import / walk_in), status (registered / cancelled), ticket_code (for the QR, page /t/<code>), cancelled_at, added_by, checked_in_at (first scan, phone time), checked_in_by, checkin_gate |
| checkin_scans | Every door scan, good or bad [built] | event_id, scan_key (the phone's id, unique per workspace), registration_id, user_id, gate, method (qr / search / walk_in / undo), result (checked_in / already_in / not_found / other_event / cancelled / undone), scanned_at (phone time) |
| page_settings | How a workspace's event pages look [built] | workspace_id (primary key), theme (photo / dark / light), accent, show_countdown, show_going, show_tickets_left |
| page_views | Event page visits per day [built] | workspace_id, event_id + day (primary key), views |
| payment_accounts | The organiser's own Paystack account [built] | workspace_id (primary key), provider, secret_key (encrypted, `v1.…`), key_last4, mode (test / live), currencies, connected_by |
| orders | One attempt to buy one ticket on the event page [built] | event_id, ticket_type_id, email, name, phone, company, job_title, price_minor, fee_minor, amount_minor, currency, reference (unique, `iv-…`), authorization_url, status (pending / paid / failed / refunded / refund_failed), expires_at (the hold, 30 min), paid_at, provider_transaction_id, failure_reason, registration_id |
| platform_accounts | Connected external accounts | platform, external_account_id, encrypted tokens |
| listings | An event on one platform | event_id, platform, external_id, url, status, last_synced_at |
| publish_jobs | One "publish to X" attempt | listing_id, status, payload snapshot, error |
| sync_runs | Registration imports | listing_id, started_at, imported, skipped, errors |
| email_templates | Saved emails | name, subject, blocks (json) |
| automations | When to send what | event_id, trigger, offset, template_id, enabled |
| email_sends | Each email sent | automation_id, contact_id, provider_id, status, opened_at |
| orders, payments | Paid registrations (if Q1 = yes) | amount_minor, currency, provider, provider_ref, status |
| ivy_threads, ivy_messages | Ivy conversations | user_id, event_id, role, content, tokens, cost |
| api_tokens | Extension and API tokens | user_id, workspace_id, hashed_token, scopes, last_used_at, revoked_at |
| audit_log | Who did what | actor_id, action, target, metadata |

Money is always stored as an integer in the smallest unit (`price_minor`: kobo or cents) plus a `currency` code, so there are no rounding errors.

## 5. Login and permissions

- Better Auth handles accounts, sessions, magic links, Google sign-in and password reset.
- A new login starts in the user's first workspace (a Better Auth session hook sets `activeOrganizationId`). The user can switch; the session stores the current workspace. API clients can also pick one per request with `X-Workspace-Id`.
- Roles:
  - **Organiser:** everything, including billing.
  - **Editor:** events, emails and contacts.
  - **Door staff:** check-in only.
- Each endpoint definition names the permission it needs (`permission: { event: ["write"] }`); the route wrapper checks it before the service runs. Services call `assertCan(ctx, ...)` themselves only for finer checks inside one action. Permissions are defined once, in `backend/src/auth/permissions.ts`.

## 6. Background jobs

**Built** (guide 28, D-82). These run outside the user's request: email retries, scheduled reminders, Brevo's delivery reports and Ivy's daily look. They live in our own Postgres: a `jobs` table and a worker process (`npm run worker`, `backend/scripts/worker.ts`) that claims due jobs with `FOR UPDATE SKIP LOCKED`, retries failures (1, 5, 30, 120, then every 360 minutes) and runs a timetable (`backend/src/jobs/worker.ts`). Any number of workers can run; each job runs once. The nightly platform checks (guide 22) stay a separate script on a team machine.

Email (guide 28, D-81): every email is recorded in `email_outbox`, then sent through Brevo: Iventis's own account for Iventis's emails and as the fallback for tickets, each organiser's own linked account for everything to their guests.

## 7. The browser extension

**Built** (guides 15, 16 and 17). It works both ways: it lists events on platforms and reads the people who booked there back into Iventis (D-72). Manifest V3, built with esbuild, React and plain CSS (D-68), for Chrome, Edge, Brave and Opera.

```
extension/
  scripts/build.mjs            bundles everything into dist/, writes manifest.json, draws icons
  scripts/practice-site*       the pretend platform on 127.0.0.1:4600 (D-71)
  src/background/              service worker: the only part that talks to Iventis (Bearer ivx_…)
  src/content/                 connect.ts (web app bridge), filler.ts (fills a platform), reader.ts (reads an attendee list), recorder.ts
  src/engine/                  finding boxes, setting values, step detection, fingerprints, fill a step, read attendees (read.ts)
  src/onpage/                  the panel and the reading card on the platform's page (closed shadow roots) and field outlines
  src/recorder/                scanning a page for the site recorder
  src/sidepanel/ popup/ options/   React pages
  src/ui/                      theme.css, icons, components, hooks
  src/shared/                  storage keys and types, messages, API shapes
packages/site-pack/            the pack format, shared by backend and extension
backend/site-packs/*.json      one pack per platform (npm run packs:sync)
```

**Flow:** connect once on `/extension/connect` (D-67) → side panel lists events (`GET /extension/events`) → "List on X" asks Chrome for X's site, the service worker loads X's pack and the event's listing source, opens X's create page and injects the filler after every load → the filler recognises each step, checks it against the baseline (D-69), fills it, outlines the boxes and reports (`PUT /extension/events/{id}/listings/{platform}`) → the organiser presses Publish (D-70) → the filler reads the success page and the listing goes live in Iventis with its address.

**Reading back:** "Bring in guests" (or the organiser opening a live listing's attendee page) → the service worker (`background/reads.ts`) puts `reader.js` into the platform tab → it reads the CSV export or the paged table with the organiser's own sign-in → `POST /extension/events/{id}/listings/{platform}/attendees` → contacts, the guest list (source = platform, in check-in, no ticket email), status changes followed, the platform's record kept in `platform_attendees`.

**Packs are data, not code:** a platform change is fixed by editing its JSON and running `npm run packs:sync`, with no new extension release and no store review. Chrome Web Store policy forbids remote code; packs contain none.

**State:** `chrome.storage.local` (connection, settings, recording) and `chrome.storage.session` (jobs, reads, a 5-minute cache of packs and live listings). Pages read storage and redraw; only the service worker writes.

**Safety:** platform sites only with the organiser's permission, asked per platform; the token never reaches a platform page; recordings never keep passwords, card numbers or codes; nothing is published by the extension.

## 8. Ivy (AI)

- Calls the AI model API (provider chosen in Phase 4) from the server only; the API key never reaches the browser.
- "Plan with Ivy" uses structured output: the reply must match the `EventDraft` Zod schema in `packages/shared`, so **Apply** can fill the builder safely.
- In-app Ivy uses tools that call our own service functions (always limited to the user's workspace and permissions).
- Every call is logged with its token count and cost. Plan limits are enforced before the call is made.

## 9. Environments

| Name | Where | Database | Used for |
|------|-------|----------|----------|
| development | your computer | local PostgreSQL 17 (`iventis_dev`) | building |
| test | your computer / CI | local PostgreSQL (`iventis_test`), reset per test run | automated tests |
| production | decided before Phase 6 | managed PostgreSQL | real users |

Every setting is an environment variable, listed with its purpose in `reference/env-vars.md` (written in Phase 0).
