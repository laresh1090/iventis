# Iventis build plan

Status: **approved; Phase 1 in progress** (see sections 8 and 9).
Last updated: 2026-12-18

---

## 1. What we are building

Iventis is a back office for **event organisers**. An organiser creates an event once, and Iventis then:

- lists it on other platforms (Eventbrite, Luma, Meetup and more) using official APIs where possible and our browser extension where not;
- collects every registration from those platforms into one guest list;
- runs check-in at the door;
- sends follow-up emails automatically;
- keeps every guest as a contact for the next event;
- helps plan the event with **Ivy**, the AI assistant.

Attendees do not log in to Iventis. Organisers can publish an **event website** on Iventis where people register and buy tickets; the organiser promotes that page themselves. Iventis is **not** an event-listing marketplace (decision D-13).

## 2. What already exists

| Piece | State |
|-------|-------|
| Original static HTML design (20 pages) | Done; it is the visual reference |
| Next.js frontend (`web/`, being renamed to `frontend/`) | Done; all 20 pages match the HTML, using demo data only |
| Backend, database, API | Phase 0 in progress: workspace, `backend/` package, local PostgreSQL, `/api/v1/health`, login, workspaces and roles, API foundation, demo data, tests and CI done (Phase 0 complete). Phase 1: events tables, events API, builder save/publish, real events list and event page (guide 07); guests, CSV import/export (guide 08); contacts page (guide 09); check-in (guide 10); dashboard (guide 11); uploads, speakers, sale dates (guide 12); event pages and registration (guide 13); paid tickets with Paystack (guide 14) |
| Browser extension | Not started |
| Ivy (AI) | Only a scripted demo chat widget |

## 3. Target shape (summary; details in ARCHITECTURE.md)

- **One Next.js app** holds both the UI and the backend. The backend is a versioned REST API at `/api/v1/...`, implemented with Next.js Route Handlers.
- Business logic lives in a **service layer** in the `backend/` package. The API routes, the server-rendered pages and background jobs all call that same layer, so nothing is written twice.
- The **browser extension** is a separate project in the same repository. It talks only to `/api/v1`.
- Shared TypeScript types and validation schemas live in a **shared package**, used by both the app and the extension.

Repository layout (decisions D-12, D-14, D-15):

```
iventis/
  frontend/              Next.js app: UI + /api/v1 routes (the app we already built)
  backend/               @iventis/backend: database, services, integrations
  extension/             Browser extension (WXT, Manifest V3)
  packages/shared/       Zod schemas + TypeScript types used by both
  docs/                  this documentation
  (original HTML design files stay on the build machine only; not in Git)
  package.json           npm workspace root (one package-lock.json)
  .env.example           settings template (.env itself is never committed)
```

## 4. Phases

Each phase has a goal, a list of deliverables, and **exit criteria**: checks that must pass before the next phase starts. Phases are built in order. Rough sizes are for one developer and are estimates, not promises.

### Phase 0: Foundations (about 1–2 weeks)

Goal: a safe, repeatable base that every later feature plugs into.

1. Put the project under Git and push it to a private GitHub repository.
2. Convert the repository to an npm workspace (monorepo) with `frontend` and `backend`; `extension` and `packages/shared` join when they are built.
3. Set up three environments, `development`, `preview` and `production`, plus a documented `.env.example`.
4. Database: **local PostgreSQL** (decision D-11), the Drizzle schema for core tables (workspaces, users, memberships), migrations, and a seed script that loads the demo data shown in the UI.
5. Login: Better Auth with email + password, magic link and Google, connected to the existing login, signup, forgot-password and onboarding pages.
6. Workspaces and roles (Organiser, Editor, Door staff), and a permission check every API route uses.
7. API foundation: route conventions, request validation with Zod, a standard error format, pagination, rate limiting and generated OpenAPI docs.
8. Quality gates: type check, lint and tests run on every push (GitHub Actions); error tracking (Sentry).
9. First deploy of the app to a preview URL.

Exit criteria:
- A new person can follow the docs, clone the repo, run one command, and log in on `localhost` with a seeded account.
- Signing up creates a user and a workspace, and onboarding saves the workspace name, slug and brand colour.
- CI passes on GitHub; the preview deploy works.

### Phase 1: Core organiser app (MVP) (about 3–4 weeks)

Goal: an organiser can run one real event inside Iventis end to end.

1. Events: create, edit, save drafts, publish, archive. The existing event builder saves to the database (cover upload, tickets, agenda, tags).
2. Events list and event detail pages read real data.
3. Ticket types: price, capacity, sale window, early bird.
4. Guests: manual add, CSV import and export, search, filters.
5. Check-in: QR codes per guest, a scanner page that works on a phone, works offline and syncs later, and live counts.
6. Contacts: every guest becomes a contact, deduplicated by email; tags and history across events.
7. Dashboard shows real numbers.
8. File storage for covers and avatars.

Exit criteria: create an event → add or import 50 guests → check them in from a phone (including while offline) → see the numbers on the dashboard. Every step is covered by an automated test.

### Phase 2: Distribution and the extension (about 4–5 weeks)

> Decided 2026-12-22: map **Eventbrite and Event.io first**. Reference codebase studied: [research/01-portify-lessons.md](research/01-portify-lessons.md). **No platform APIs** (organisers aren't technical, so they can't be asked for API keys): every platform is done by the extension, mapped by recording its create-event flow in a real account (the owner provides an Eventbrite account). New platforms must be **plug and play** (D-62, D-63).

Goal: "create once, list everywhere" works for the first three platforms.

1. A **listing** record per event per platform, with status (draft, publishing, live, failed, out of sync) and a link.
2. ~~Official APIs first~~ (dropped 2026-12-22, D-62). Instead, a **site pack** per platform: page detection, field map, value transforms, success reader and drift baseline, as data served by the API, so adding a platform is recording it and publishing its pack, with no new extension release (D-63).
3. Browser extension v1 for Chrome, Edge and Brave:
   - logs in through the web app, with no separate password;
   - "Publish to X" in Iventis opens the platform's create-event form and fills it automatically;
   - the organiser reviews and presses Publish themselves (human in the loop);
   - the extension sends the new listing's URL and ID back to Iventis.
4. Platform field maps are delivered from the API as data, so a broken form mapping can be fixed without a Chrome Web Store re-review.
5. **Reading applicants back (two-way, owner reminder 2026-12-22):** the extension is not only for listing. While the organiser is signed in to a platform, it reads that event's applicants/registrants (name, email, phone, ticket type, answers to the platform's questions, order date, paid amount, status such as cancelled or refunded) from the platform's attendee page or its CSV export, and sends them to Iventis. Iventis adds them to the event's guest list (source = the platform, so the door scanner and check-in include them, without emailing a second ticket) and to Contacts, deduplicated by email. Each site pack therefore describes the platform's attendee pages as well as its create-event form, and every recording covers both.
6. The Sync page shows real listings, conflicts and the activity log.
   - Every listing gets its own tracked link (`?src=<platform>`), and page visits and registrations record their source (for Ivy's Channel truth, D-66).
7. Nightly automated checks open each platform's form and warn us when it has changed.

Exit criteria: one event is published to Eventbrite, Luma and Meetup from Iventis, each listing link shows on the Sync page, and registrations from at least one platform appear in the guest list.

### Phase 3: Engagement (about 3 weeks)

1. Email templates and the editor (already designed) save for real.
2. Automations: confirmation, reminders (7 days, 1 day, 2 hours), thank-you, "we missed you", next-event invite.
3. Sending through **Brevo**: each organiser links their own Brevo account (their own free tier and sender), with bounce and unsubscribe handling. Decided 2026-12-22.
4. Background jobs run the schedules and retry failures.
5. Analytics: registrations over time, source per platform, check-in rate, email performance.

Exit criteria: reminders send at the right times for a test event, unsubscribes are respected, and analytics numbers match the database.

### Phase 4: Ivy, the AI planner (about 2–3 weeks)

> Decided 2026-12-22: Ivy uses a **waterfall AI system** with the **same 10 providers as Portify**: Claude, OpenAI, Gemini, Grok, Groq, plus Mistral, Cerebras, OpenRouter, GitHub Models and SambaNova through one OpenAI-compatible adapter. Iventis holds the keys. Each workspace gets a **free Ivy plan**; the **paid plan** applies once the free allowance is used up (D-64, D-65). Reference: [research/01-portify-lessons.md](research/01-portify-lessons.md).

> Decided 2026-12-22 (D-66): Ivy must give what a general AI chat can't: forecasts and checks from the organiser's own history (True headcount, Pace check, Channel truth, Door plan, Guest radar, Ticket coach, the 60-second debrief), actions (One brief everywhere), daily watching, opt-in benchmarks. Our code computes every number; the AI writes the words. Brief: [research/02-ivy-uniqueness.md](research/02-ivy-uniqueness.md).

1. "Plan with Ivy": the organiser describes the event in plain words; Ivy returns a structured draft (title, description, agenda, ticket tiers, run of show, checklist, rough budget, email sequence).
2. **Apply** writes the draft into the real event builder fields. The organiser edits from there. Nothing publishes without the organiser.
3. Ivy in the app: answers questions about the organiser's own events using tools such as "count registrations" or "list no-shows".
4. Ivy writes and rewrites email copy and event descriptions.
5. Cost controls: a free allowance per workspace, then the paid plan; a hard spend cap; every call logged (provider, model, tokens, time, cost); keys benched on rate limits.

Exit criteria: from a one-paragraph prompt, Ivy produces a draft that passes our validation schema every time in automated tests, and Apply fills the builder correctly.

### Phase 5: Growth features (about 3 weeks)

1. Team invites and role management (onboarding step 4 becomes real).
2. Billing plans and limits, matching the pricing page.
3. Custom domains and branded pages (the Pages screen); see Q1.
4. Settings: profile, workspace, notifications, API keys.

### Phase 6: Launch hardening (about 2 weeks)

1. Security review: auth, permissions on every route, rate limits, secrets, dependency audit.
2. Load test the check-in and import paths.
3. Backups and a tested restore.
4. Monitoring and alerts; status page.
5. Privacy: data export and delete (NDPR and GDPR).
6. Review each platform's terms of service against the extension's behaviour.
7. Submit the extension to the Chrome Web Store and Edge Add-ons.
8. Production deploy and launch checklist.

## 5. Good-to-have features (after launch, in suggested order)

1. WhatsApp confirmations and reminders
2. Calendar invites (.ics) and Apple/Google Wallet passes
3. Waitlists, promo codes, group tickets
4. Source and referral tracking per link and platform
5. Post-event surveys and NPS
6. Recurring events and series
7. Speaker and sponsor portals
8. Badge printing; multiple gates and devices at check-in
9. Webhooks, Zapier and a public API with API keys
10. Audit log for workspace activity
11. Multi-currency and multiple languages

## 6. Main risks and how we handle them

| Risk | Plan |
|------|------|
| Platforms change their create-event forms and break autofill | Field maps delivered as data from our API; nightly checks; a fallback "copy each field" panel in the extension |
| Platform terms of service restrict automation | The human always presses Publish; official APIs preferred; terms reviewed before launch |
| AI cost grows with usage | Plan limits, caching, smaller models for simple tasks, logging of each call's cost |
| Email deliverability | Organiser's own verified domain; bounce and complaint handling; warm-up guidance |
| Data loss | Managed Postgres with point-in-time recovery; restore tested in Phase 6 |
| Scope creep | Each phase has exit criteria; new ideas go to section 5 first |

## 7. Questions and answers

| # | Question | Answer |
|---|----------|--------|
| Q1 | Do we host registration pages and payments? | **Yes, as organiser event websites** where people register and buy tickets; organisers promote them. Not a listing marketplace. (D-13) |
| Q2 | Repository layout? | **Answered:** `frontend/`, `backend/`, `extension/`, `packages/`; docs, README files and the original HTML are pushed too since 2026-12-27. (D-12, D-15) |
| Q3 | Hosting? | **Development:** local PostgreSQL (D-11). **Production:** still open, decided before Phase 6. |
| Q4 | Platforms in extension v1? | **Eventbrite and Event.io first**, by recording each site (no platform APIs); others added as site packs (D-62, D-63) |
| Q5 | Package manager? | **npm workspaces** (D-14) |
| Q6 | Background jobs? | **Our own Postgres**: a `jobs` table and a worker process (D-82, owner 2026-12-27) |

## 8. Phase 0 progress

- [x] Git repository and push (guide 01)
- [x] Local PostgreSQL: `iventis` login, `iventis_dev`, `iventis_test` (guide 02)
- [x] npm workspace, `backend/` package, settings validation, database client, `GET /api/v1/health` (guide 03)
- [x] Login: Better Auth tables and migrations; signup, login, magic link, Google/LinkedIn (keys pending), forgot/reset password, log out (guide 04)
- [x] Workspaces and roles (organiser, editor, door_staff); onboarding saves name, address and brand colour, and sends invites (guide 04)
- [ ] Accept-invitation page (`/accept-invite/[id]`): invites are created and emailed, but there is no page to accept them yet (moved to Phase 5, team management)
- [ ] Email verification on sign-up (decide with real email in Phase 3)
- [x] API foundation: route wrapper, error format, validation, cursor pagination, Postgres rate limits (API and login), OpenAPI at `/api/v1/openapi.json`; first endpoints `/me`, `/workspaces`, `/workspaces/current` (guide 05)
- [ ] API tokens for the extension (`Authorization: Bearer`): moved to Phase 2, with the extension
- [x] Seed script: demo team (Amara, Daniel, Chloe, Tunde) in "Lagos Founders Meetup"; event and guest demo data join it as those tables arrive (guide 06)
- [x] Tests (Vitest 5, 38 tests on `iventis_test`) and GitHub Actions CI: typecheck, lint, test, build on every push (guide 06)
- [x] A new login starts in the user's first workspace (guide 06)

**Phase 0 is complete** apart from the items moved to later phases above. Next: Phase 1 (events).

## 9. Phase 1 progress

- [x] Slice 1: events, ticket types and agenda in the database; `/api/v1/events` (list, create, get, update, publish, archive, duplicate, delete); builder autosave, Save draft, Publish; events list and event page read real data; 8 demo events in the seed (guide 07)
- [x] Slice 6: pictures: file storage, cover upload, speaker photos, profile photos, workspace logo (guide 12)
- [x] Speakers section saved, with photos; copied by Duplicate (guide 12)
- [x] Ticket sale windows in the builder; sale state on the event page (guide 12). Enforced for guests on event pages (guide 13, D-47)
- [ ] Clean up uploads nothing points at any more (replaced covers and speaker photos), with background jobs in Phase 3
- [ ] Cloud file storage (S3-compatible) for production, with hosting in Phase 6 (D-46)
- [x] Slice 2: guests: contacts and registrations, add, cancel (API), CSV import with preview, CSV export, search, source filter; tickets can't be oversold; seed guest numbers (guide 08)
- [x] Cancel, restore and move guests from the event page; status filter (guide 11)
- [x] Slice 4: check-in: ticket page with QR, phone scanner (camera or name), walk-ins, undo, offline roster and queue with sync, live numbers, Door mode; turnout and No-shows on Contacts (guide 10)
- [ ] Check-in on a real phone over https (camera and Web Crypto need a secure page; development uses localhost)
- [ ] Opening the check-in page while already offline (needs a service worker; today the page must be opened once online)
- [x] Slice 3: contacts: one person across events, deduplicated by email; segments, search, filters, numbered pages, profile with event history, tags, notes, bulk tag, import with preview, export (guide 09)
- [ ] Email opens on Contacts (Phase 3); No-shows and turnout are done (guide 10)
- [ ] Custom segments ("New segment")
- [x] Slice 5: dashboard shows real numbers (7/14/30 days, per day, per source, next event, tickets, check-ins, contacts, coming up, activity); past event cards show attendance (guide 11)
- [ ] Dashboard panels waiting for later phases: emails sent (Phase 3), sync health (Phase 2); "Open page" is back (guide 13)
- [x] Slice 7: event pages: public page per event and per organiser, registration on the page (sale dates, quantity, invite-only tickets, asked questions), ticket by email, page style, visits and sign-up rate, Registration pages screen; Open page / Copy link (guide 13)
- [x] Paid tickets on event pages with the organiser's own Paystack account: holds, verify, webhook, automatic refunds, NGN fee pass-on (guide 14, D-57 to D-61)
- [ ] Try a real Paystack test checkout with the organiser's test key (needs a key; the stand-in server covers it in tests)
- [ ] Release a hold early when the guest comes back from Paystack without paying (today it simply expires after 30 minutes)
- [ ] Partial and organiser-started refunds, and cancelling a paid guest (today a cancelled paid guest is not refunded automatically)
- [ ] Stripe for international cards (shown as "Coming later")
- [ ] Redirect old workspace addresses before workspace slugs can be changed in Settings (D-51)
- [ ] Per-event page style overrides, tracking pixel, page language (D-54)
- [ ] Custom questions on the registration form (the builder's "What do you hope to get out of…" row)
- [ ] Organisers previewing a draft's page before publishing
- [x] A workspace time zone and currency setting; new events and the dashboard use them (guide 12, D-50)

## 10. Phase 2 progress

- [x] Slice 9: foundation. Site pack format and package; listings and activity; extension token and 13 endpoints; tracked links (`?src=`) on visits, registrations and orders; the extension (side panel, popup, options, filler, on-page panel, recorder); practice platform; connect page and Settings card (guides 15 and 16, D-67 to D-71)
- [x] Record and publish the **Eventbrite** pack with the owner's account, covering the create form **and** the attendee list / export (slice 11 below)
- [ ] Event.io: **parked by the owner (2026-12-23)**; when picked up, the owner confirms the address, provides an account and shares a codebase to learn from
- [ ] Pick the third platform (Luma or Meetup) for the exit criteria: **parked by the owner (2026-12-23)**, needs a test account per platform
- [x] Slice 14 (committed 971083d): cover pictures. The engine puts the event's cover (uploaded or from the library) into a platform's upload box; on the practice platform and Eventbrite (guide 21)
- [x] Slice 10: reading guests back (two-way). Pack `attendees` rule (CSV export and/or paged table); "Bring in guests" per live listing plus automatic reads when the organiser opens an attendee page; `POST /extension/events/{id}/listings/{platform}/attendees` into contacts and the guest list with the platform as source, cancellations and refunds followed, no second ticket; the event page shows guests per platform and every booking with its answers (guide 17, D-72). Still to do: a click-through in Chrome (the automation browser was down), and the Sync page counts (in the Sync page item below). A "detail page" rule for platforms that only show attendees one by one is left for when a platform needs it.
- [x] Slice 11 (committed 971083d): Eventbrite pack, published: build page (in person and online), tickets, publish (organiser profile, type, category, tags), the published page, guests read from Eventbrite's export (the download caught and removed), drift baseline with checks for accordion steps; "Open the extension" button; white on-page UI (guide 18).
- [x] Slice 12 (committed 971083d): registrations from the organiser's own website or form without code. A list on a page (the extension learns it from one click, reads it again on "Bring in again" or when the page is opened; Google Sheets through their CSV) and private form links for Jotform, Typeform, Tally, WPForms, Zapier (guide 19, D-73).
- [x] Slice 13 (committed 971083d): the Sync page, the sidebar's extension card and "List on…" buttons on the event page, on real data; "Sync everything now" brings in guests from every live listing through the extension (guide 20)
- [x] Nightly checks that open each platform's form and warn about drift (slice 15, committed 971083d; guide 22). Practice platform checked live; Eventbrite waits for the checker to be signed in with the test account and a kept draft
- [ ] Chrome Web Store listing (needs the production address, privacy policy and screenshots)

## 11. Phase 4 progress (Ivy)

> Decided 2026-12-23 (owner): Ivy is built **before** Phase 3 (emails). Phase 3 follows Ivy.

- [x] Slice 16 (committed 4de8d63): the insight engine, our maths with receipts, no AI: True headcount, Pace check, Door plan, Guest radar, Ticket coach, local notes on the date (event page, "Ivy's read on this event"), Channel truth (Analytics, "Ivy noticed"); `GET /events/{id}/insights`, `GET /insights`; demo data with a real history (guide 23, D-75). Free for every workspace.
- [x] Slice 17 (committed 95fe5a6): the AI waterfall (`backend/src/ai/`, guide 24, D-76): ten providers on three adapters, encrypted keys in order (free → paid → benched), time budget with paid reserve, bench from the provider's own "retry after", task files, one repair try, cache, ledger with cost, allowance (free 30 / paid 1,000 a month), daily paid cap with email, off switch, `npm run ai:keys`; first use: Ivy's read on the event page with the number guard. Real provider keys still to add (owner)
- [x] Slice 18 (committed 8b339ca): "Ask Ivy" (the header button, guide 25, D-77): a chat that answers from the organiser's own data through four read-only tools (events, event facts with the insights, Channel truth, radar counts), a checked tool loop with the number guard, "Looked at" receipts, checked cards (links, and "tag this radar group" on a click), one metered request per question, conversation kept in the tab only
- [x] Slice 19 (committed 646c832): "Plan with Ivy" and "Write with Ivy" (guide 26, D-78): a plain-words brief becomes a checked draft of the builder (title, summary, description, date and times, venue, tags, agenda, tickets, notes), gaps filled from the organiser's own past events, prices/places/times/dates checked in code; "Use this draft" fills the builder; "Write with Ivy" writes the summary and description. Deferred: per-platform versions (our limits already equal the strictest pack's; build when a tighter pack arrives), run of show / checklist / budget (need storage), emails (Phase 3)
- [x] Slice 20 (committed 49f5f15): Ivy watches and the 60-second debrief (guide 27, D-79): a daily look (`npm run ivy:watch`, and on opening the dashboard when the last look is over an hour old) with nine rules above thresholds, words by our code, one action each (link or confirmed tag), dismiss until resolved; the debrief of a past event (turnout against the forecast at the start, arrivals, channels, the one before, money, tag who came / didn't) and AI-written three changes for next time, kept. Deferred: a daily email of nudges and email numbers in the debrief (Phase 3), platform payments in the debrief
- [ ] Benchmarks across workspaces (totals over at least 10 workspaces): postponed by the owner until after launch; sharing off until an organiser turns it on
- [x] Eid holidays in the local notes (committed e982b45, D-80): expected dates 2025–2030 in `MOON_HOLIDAYS`, "expected" until the team confirms the declared date; add each new year in January

## 12. Phase 3 progress (emails)

> Decided 2026-12-27 (owner): background jobs in our own database (D-82); Iventis's own Brevo account sends Iventis's emails and is the fallback for tickets; each organiser links their own Brevo for everything else (D-81); build now, real send when the owner provides a Brevo test key.

- [x] Slice 21 (committed 73e6668): sending foundation (guide 28, D-81, D-82): the `jobs` queue and `npm run worker` (retries, schedules, nightly round); Brevo client; `sendEmail`/`queueEmail` with categories, the organiser's Brevo or Iventis's, skipped for bounced/complained/unsubscribed; Settings › Email sending (link Brevo, sender, test email, latest emails); delivery reports pulled every 10 minutes (delivered, opened, clicked, bounces, complaints); unsubscribe links with one-click (RFC 8058) and `/u/<token>`. Real send: waiting for a Brevo test key (owner)
- [ ] Slice 22: designed templates (Bold, Minimal, Ticket) and the email editor saving for real, merge tags, Send test, "Rewrite with Ivy"
- [ ] Slice 23: sequences: confirmation, reminders (7 days, 1 day, 2 hours), thank-you, "we missed you", next-event invite, on schedule
- [ ] Slice 24: one-off emails to segments; email numbers in Analytics, Contacts, the debrief and the dashboard; Ivy's daily nudge email
- [ ] Email verification on sign-up (PLAN §8): decide now that real email exists
