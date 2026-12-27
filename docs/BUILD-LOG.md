# Build log

A dated diary of the build. Newest entries at the top. Each entry links to the guide that explains how to reproduce it.

---

## 2026-12-27: The whole project folder is on GitHub
- On the owner's request, `docs/`, the README files, the original HTML site (`*.html`, `assets/`) and `storage/` are now pushed. The `.gitignore` is pushed too and keeps out dependencies, build output, secrets, logs, `web/` (an unused starter app) and `docs.zip` (an old copy of the docs).
- Personal tool files (`AGENTS.md` and similar) moved to `.git/info/exclude`. Guide 01 and D-12 were updated.
- The docs still name Claude where Ivy uses it as one of its ten AI providers (the owner kept that provider).

## 2026-12-27: Sending email: Brevo, the job queue and unsubscribes (slice 21, committed 73e6668)
- Guide: [28 Sending email](build/28-email-sending.md). Decisions D-81 (Brevo for Iventis and each organiser; categories), D-82 (jobs in our own Postgres). The owner chose both, plus "build now, real send with a test key later".
- Tables (migration `0014_email_sending`): `email_outbox` became the delivery log (category, workspace, via, status life cycle, Brevo message id, attempts, sent/delivered/opened/clicked); new `email_accounts`, `email_cursors`, `email_events`, `email_suppressions`, `jobs`. Old outbox rows moved to status `outbox`.
- `jobs/queue.ts` (enqueue with dedupe key, SKIP LOCKED claim, retries 1/5/30/120/360 min, clean-up), `jobs/worker.ts` (handlers, timetable: email.events every 10 min, ivy.watch 01:00 UTC, jobs.cleanup), `npm run worker` (`-- --once` for one round; the root script needs the trailing `--`). The nightly task now runs one worker round instead of `ivy:watch`.
- `integrations/brevo.ts`; `email/kinds.ts` (account, transactional, reminder, marketing); `email/index.ts` (who sends, skip rules, record, deliver with fallback and retry); `email/events.ts` (pull reports, suppress bounces and complaints); `email/unsubscribe.ts` (signed links, RFC 8058 headers).
- Ticket and refund emails carry their workspace and event, so they come from the organiser's sender when linked, else "<Workspace> via Iventis".
- Endpoints: email settings (get, link, senders, change sender, unlink, test, log) and public unsubscribe (state, unsubscribe incl. one-click, undo). Settings › Email sending; `/u/<token>`; `/dev/outbox` shows From.
- Tests: `tests/fake-brevo.ts` and `tests/email.test.ts` (25).
- Checks: full backend suite 316/316, typecheck and lint clean, `next build` ok. In the browser: Settings › Email sending, *Send me a test* (shows as "Saved only"), an SMTP key shows the SMTP-key message, `/u/<token>` unsubscribes and subscribes again. Fixed during the check: the SMTP-key message lost to the general one (both zod checks ran); the form showed "Some fields are not valid." instead of the field's message; the fallback sender was cut off; the Workspace section's stale "Emails come from" field now links to Email sending.

## 2026-12-26: Eid holidays in the local notes (committed e982b45)
- Guide: [23 Ivy's insight engine](build/23-ivy-insight-engine.md), section B7 and "Updating the Eid table each year"
- `MOON_HOLIDAYS` in `backend/src/insights/calendar.ts`: Eid al-Fitr, Eid al-Adha (two days each) and Eid-el-Maulud, expected dates 2025–2030, all `confirmed: false`.
- Unconfirmed: "expected to be a public holiday" on the day(s), "may fall on this date" the day before and after, "expected" in long-weekend notes. Confirmed: "is a public holiday".
- `nigerianHolidays` now returns `{ name, expected? }` per date.
- New test in `tests/insights.test.ts` (Local notes: Eid). Decision D-80.

## 2026-12-24: Ivy watches and the 60-second debrief (slice 20, committed 49f5f15)

- Owner: slice 19 committed and pushed (646c832); AI keys still to come ("later").
- Guide: [27 Ivy watches and the 60-second debrief](build/27-ivy-watches-and-debrief.md). Decision D-79.
- **Ivy watches**: nine rules with thresholds in `insights/watch.ts` (refund by hand, draft starting soon, pace behind,
  tickets low or sold out early, plan-for gap in the last 3 days, page with many visits and few sign-ups, many "may not
  come", debrief ready, platform form changed). Words written by our code; one action each (a link, or tag a radar group on
  a confirm click). Stored in `ivy_nudges` by key (updated, resolved, dismissed until resolved), last look in `ivy_watch`.
  `GET /ivy/nudges` (looks again if over an hour old), `POST /ivy/nudges/{id}/dismiss`, `npm run ivy:watch` (daily, added to
  the nightly task after the form checks). Dashboard: "Ivy noticed …" under the numbers; event page: "Ivy noticed".
- **The debrief** (`insights/debrief.ts`, `services/ivy-debrief.ts`, `GET /events/{id}/debrief`): turnout against the
  forecast as it was at the start, arrivals per 15 minutes and the busiest 10 minutes, channels, the one before, money,
  tag who came / who didn't (`POST /ivy/act` groups `came`, `no_show`). "Three changes for next time" (task
  `debrief_changes`, `GET …/debrief/words`): number guard, not metered, kept in `ivy_debriefs`.
- Channel names moved to `services/channel-names.ts` (shared by Ask Ivy and the debrief). Migration `0013_ivy_watch.sql`.
- Found while checking: `bg-ink-50` isn't in the palette (Tailwind dropped it, the tiles had no background): `bg-paper`.
- Checked in the browser on the demo data: the dashboard nudge (Product Summit page 7.1% against 15.5%), the same on the
  event page, × (then undone in the database), the Lagos Tech Mixer debrief (204 of 300, forecast 196–218 inside, busiest
  18:10–18:20 with 41, Eventbrite 51.6% against the page's 79%), the tag confirm step (cancelled, nothing tagged).
- Tests: backend 290 (16 new); backend and frontend tsc, eslint, next build clean.

## 2026-12-24: Plan with Ivy and Write with Ivy (slice 19, committed 646c832)

- Owner: slice 18 committed and pushed (8b339ca).
- Guide: [26 Plan with Ivy and Write with Ivy](build/26-plan-and-write-with-ivy.md). Decision D-78.
- **Plan with Ivy** (task `event_plan`, `POST /ivy/plan`, `services/ivy-plan.ts`): a brief becomes a draft of the builder's
  fields, gaps filled from the workspace's last 8 past events (venue, times, ticket names, prices, places), never guessed.
  `checkPlan` holds prices and places to numbers in the brief or history, start/end times to times written there (`timesIn`:
  6:30pm = 18:30), the date to the brief's weekday and month and to today or later (`checkDate`), agenda times inside the
  event's hours and in order, the words to the number guard, and the whole draft to the event schema. A card on new events
  only (`components/app/ivy-plan.tsx`); "Use this draft" saves through the ordinary event endpoints and reloads the builder.
- **Write with Ivy** is real (task `write_copy`, `POST /ivy/write`): summary and description buttons in the builder send the
  form as it is, the text may only use its numbers, and it is typed in and autosaved.
- Not built (D-78): per-platform versions (our limits already equal the strictest pack's), run of show / checklist / budget.
- Found while checking: the card's own `<form>` inside the builder's form submitted the builder (now a plain button); typing
  the brief saved an "Untitled event" draft (the card now stops its input/change events); `router.push` after applying kept
  the old builder, whose next autosave would have put its default rows back (now a full page load).
- Checked in the browser with the local stand-in (then removed): brief → Fri 22 Jan 2027 18:30–21:00 at CcHub, free, 380
  places from past events → applied → only the plan's rows; both Write with Ivy buttons; the no-key message. Test drafts deleted.
- Tests: backend 274 (10 new); backend and frontend tsc, eslint, next build clean.

## 2026-12-24: Ask Ivy, the chat (slice 18, committed 8b339ca)

- Guide: [25 Ask Ivy](build/25-ask-ivy.md). Decision D-77.
- **The loop** (`services/ivy-ask.ts`, task `ask_step`): each question runs up to 4 tool steps and one answer through the
  waterfall. Tools run by our code with the organiser's own permissions: `events`, `event_facts` (including the insight
  engine's facts), `channels`, `people` (a Guest radar group's count, never names). Steps are checked (known tool, no repeats,
  answer on the last step) and answers pass the number guard against everything said in the question. One question = one
  metered request (`runTask(…, { metered })`).
- **Cards**: the AI suggests, our code checks. `open` cards become links (event sections and Ivy card anchors, Analytics,
  Contacts). `tag_people` tags a whole radar group in Contacts, only on the organiser's click (`POST /ivy/act`, contact write).
- Small changes: `guestRadar(…, limit)` and `radarGroupIds`; Contacts search `q` also matches a tag in full.
- **Frontend**: `components/app/ask-ivy.tsx`, the top bar's Ask Ivy button opens a panel (rendered into `<body>` with a portal:
  the top bar's backdrop blur would trap a fixed panel), suggestions per page, "Looked at" receipts, cards, the allowance line;
  conversation in sessionStorage only.
- Found while checking: Chrome's `scrollIntoView` now returns a promise, so an effect written as an arrow expression crashed
  the page ("h is not a function"); effects that call it need braces. The keys tool now leaves with `process.exitCode` (no
  more Windows exit crash after a failed key test). The root `packs:check` script passes flags on (`--`).
- Checked in the browser with the local stand-in (then removed): "Who should I invite to this one?" on Design Meetup #14 →
  58 regulars, the headcount line, a "Tag 58 people" card → tagged → Contacts showing 58; the test tag and ledger rows removed.
- Tests: backend 264 (9 new); backend and frontend tsc, eslint, next build clean.

## 2026-12-23: Ivy's AI waterfall and Ivy's read (slice 17, committed 95fe5a6)

- Guide: [24 Ivy's AI waterfall](build/24-ivy-ai-waterfall.md). Decision D-76.
- **Tables** (migration 0012): `ai_credentials` (encrypted keys, tier, position, timeout, price, bench), `ai_calls` (the
  ledger: every attempt, tokens, cost), `ai_cache`, `ai_controls` (off switch, daily paid cap), `workspace_ai` (plan, limit).
- **`backend/src/ai/`**: ten providers on three adapters (Claude via `@anthropic-ai/sdk` 1.25 with structured output, effort and
  the refusal fallback; Gemini REST; the OpenAI shape for OpenAI, Grok, Groq, Mistral, Cerebras, OpenRouter, GitHub Models,
  SambaNova); failure kinds and "retry after" read from header, Gemini RetryInfo or words; tasks as markdown (`ping`,
  `event_brief`); the waterfall (free → paid → benched, preferred providers, time budget with paid reserve, one repair try,
  cache, ledger); allowance (free 30 / paid 1,000 a month, 10 a minute), daily paid cap with an 80% email, off switch.
- **`npm run ai:keys`**: providers, list, add (key asked for, never on the command line; tested at once), test, move,
  enable/disable, unbench, remove, pause/resume, cap, plan, usage.
- **Ivy's read**: `services/ivy-words.ts` turns the insights into facts, asks `event_brief`, and the number guard rejects any
  answer with a number not in the facts. `GET /events/{id}/insights/brief`, `GET /ivy/allowance`. Event page: a gold card
  above the cards (headline, 2–3 sentences, "Open <card>"), streamed in with Suspense; nothing shown when AI isn't set up.
- Checked in the browser with a local stand-in provider (then removed): "Plan food and seats for 325, not 412 …".
- No real provider keys yet: everything is tested against a stand-in server (`tests/fake-ai.ts`, port 4610).
- Tests: backend 255 (30 new); backend and frontend tsc, eslint, next build clean.

## 2026-12-23: Ivy's insight engine (slice 16, committed 4de8d63)

- Owner: slices 11 to 15 committed and pushed (971083d); Ivy is built before the email phase.
- Guide: [23 Ivy's insight engine](build/23-ivy-insight-engine.md). Decision D-75.
- **Engine** `backend/src/insights/` (pure functions, history in, numbers + receipts out, `now` passed in): True headcount
  (four groups free/paid × early/late, shrinkage of 20, range from leave-one-out ratios and chance; needs 3 past events with a
  door record), Pace check (share of the final at the same days out; compared with the same series, else kind, else latest;
  `too_early`), Door plan (rush = shortest stretch with 70% of arrivals, the door's own best 10 minutes per person, else 4/min
  assumed), Guest radar (regulars, gone quiet, came to one like this, may not come), Ticket coach (sold out within 48 h,
  under a quarter sold, Paystack fee, payday lift measured from own sales), local notes (Nigerian holidays incl. Easter,
  long weekends, rainy season, payday, December, Friday traffic), Channel truth (page visits by ?src= count for that platform).
- **API** `GET /events/{id}/insights`, `GET /insights` (tag Ivy); radar only with contact:read. Loaded per request from the
  last 2 years (≤ 40 events), nothing stored.
- **UI** event page: "Ivy" tab and "Ivy's read on this event" (dark headcount card, pace, door with arrivals chart + table,
  radar, ticket coach, note pills, receipts under every number); Analytics "Ivy noticed" now real Channel truth; Contacts
  opens searched with `?q=`.
- **Seed**: 4 older past events (Design Meetup #12/#13, Supper Club: Harmattan Edition, Product Breakfast with an early bird
  sold out in 30 h); who came now depends on source, price and how early (Ivy finds the same order again: page 86%, Luma
  73%, Meetup 63%, Eventbrite 58%); arrivals cluster 15 minutes late.
- Fixed while looking at it in the browser: Pace compared Design Meetup #14 with a 300-guest mixer (now same series first);
  payday advice contradicted the organiser's own flat payday sales (now only advised with a lift or no data); "NGN 15,000"
  → "₦15,000"; "from Your page" → "from your page"; radar groups stretched.
- Tests: backend 225 (17 new); backend and frontend tsc, eslint, next build clean.

## 2026-12-23: Nightly checks of the platforms' forms (slice 15, committed 971083d)

- Guide: [22 Nightly checks of the platforms' forms](build/22-nightly-checks.md). Decision D-74.
- **Checker** `npm run packs:check` (extension/scripts/check-packs.ts, puppeteer-core 26.3.0 on the installed Chrome, its own
  profile signed in with test accounts): one tab per platform, steps in order; in each step the extension's own engine
  (src/checks, bundled by esbuild at run time) waits for the step, lets it settle, and fills it from a sample event (a London
  Afrobeats concert, GBP ticket, 45 days ahead) with no picture; never saves. Judged in @iventis/site-pack `checks.ts`: same,
  minor, major, not-recognised, signed-out, unreachable, not-checked. Screenshots of steps that changed; exit 0/1/2.
- Packs get `checks.pages` (addresses; `{{draft}}` for steps inside a saved event, filled from CHECKS_DRAFTS). Practice
  2026-12-23.2, Eventbrite 2026-12-23.4, synced.
- **API**: `GET /pack-checks/packs`, `POST /pack-checks` (token in `X-Check-Token`, PACK_CHECK_TOKEN; 404 when unset). Table
  `pack_checks` (migration 0011). Team email (`pack_check`, TEAM_ALERT_EMAIL) only when a step's result is new, or works again.
  Sync page: each platform card shows "form checked ... unchanged" or a gold "changed its form" notice.
- **Practice platform** keeps its draft in sessionStorage per tab (like real platforms), and `PRACTICE_CHANGE=label|heading`
  pretends its form changed.
- Problems met: a false "Address: not-visible" when each step had a fresh tab (fixed: one tab, steps in order); the API refuses
  Bearer tokens on non-extension endpoints (kept; own header instead); Node never exited because of esbuild's helper process
  (fixed: `esbuild.stop()` and `process.exit`).
- Tried live: practice same ×4 → `PRACTICE_CHANGE=label` → Tickets major, team emailed, screenshot → again, no email → normal →
  "works again" email; Sync card showed the notice, then unchanged. Eventbrite without signing in: Build step `signed-out` (real
  sign-in page, not blocked), Add tickets and Publish `not-checked` (no draft). Signing the checker in and keeping a draft wait
  for the owner.
- Tests: site-pack 42 (9 new), extension 38 (5 new), backend 208 (10 new); tsc, lint, next build clean.

## 2026-12-23: Cover pictures on the platforms (slice 14, committed 971083d)

- Guide: [21 Cover pictures on the platforms](build/21-cover-pictures.md). Owner parked Event.io and the third platform (PLAN.md).
- **Library covers were never sent**: `listingSource` only sent uploaded and https covers, so every event using a library picture
  (all demo events) had `coverUrl: null`. New `coverAddress()`; library pictures get a fixed public address `/covers/<name>`
  (route redirects to the hashed `/_next/static/media/...` file).
- **Engine**: new kind `file` (`setFile`: DataTransfer → `input.files` + input/change, or a drop on a box without an input; never
  the same file twice), reason `file-unavailable`, hidden upload inputs count as present (fill wait, drift fingerprint). The
  service worker downloads the cover (`filler:file`, Iventis origin only, images only, ≤ 10 MB) because the platform's page can't
  (CORS). The green outline goes on the visible box. Recorder drafts map `file` boxes and image-like labels to `event.coverUrl`.
- **Practice platform**: an Event image box on Details (hidden input in a drop zone); pack 2026-12-23.1 fills it; synced.
- Tried live: Lagos Product Summit 2026 (library cover keynote-screen) on the practice platform: picture in the box, outlined,
  "Details: 3 boxes filled"; published with the cover. The first try said "couldn't get the picture": the extension's worker was
  an old copy after reinstalling; reloading fixed it (troubleshooting table).
- **Eventbrite** (pack 2026-12-23.3, synced): image box `data-testid=UploadImageInput` on the Build page, `driftExempt` (Eventbrite
  removes the input once a picture is saved) and `optional`; tip for the "Focus Point" window (press Save). Live on laresh1090 with
  the probe: 13 boxes filled incl. the real cover, drift none; after Save, Fill again skipped the cover and didn't fetch it again.
  Left without saving: the account has no events.
- Tests: extension 33 (3 new), site-pack 33, backend 198; tsc, lint, next build clean.

## 2026-12-23: The Sync page made real (slice 13, committed 971083d)

- Guide: [20 The Sync page, made real](build/20-sync-page.md). No new decision (applies D-62, D-63, D-72, D-73).
- **Backend**: `GET /sync` (services/sync.ts `syncOverview`): platforms per published pack (listings by status, people read back,
  last read), the signed-in person's browsers and a team count, registration pages, own forms, issues (failed, unfinished > 1 day,
  boxes to check, not read 1 h after publishing, not read for 3 days, own-form errors), the latest 20 activity rows.
  The field map is worked out from each pack's rules (`fieldSupport`: sources, `when` sources, `{{paths}}` in templates).
  `GET /listings/activity` now takes `?before=<lac id>&kind=all|listing|guests|issues` (`listingActivityPage` replaces `recentActivity`).
  Corrected the `listing_activity.kind` comment (started | filled | blocked | published | stopped | guests).
- **Extension**: "Sync everything now" → `read-all` (connect.js) → `reads:all` (service worker, app origin only) → `startAllReads`
  (every live listing on every platform that reads guests, at most 5 tabs, platforms without permission named).
- **Web app**: the Sync page rebuilt on real data (mock switches, conflicts and Connect buttons removed); sidebar card asks the
  extension in this browser; fake "4" badge removed; "List on <platform>" buttons on the event page's listings table (platforms with a
  published pack, for people who can write listings); `lib/platforms.tsx` shared by both pages.
- Tested live: page with real numbers; "Sync everything now" opened the practice attendee page in a background tab. The read ended with
  "This isn't Practice platform's attendee list" because the practice server had been restarted and forgot event 100001 (correct
  message). "List on Eventbrite" shows on Design Meetup #14.
- Tests: backend 197 (7 new in sync.test.ts), extension 30; tsc, lint, next build clean.

## 2026-12-23: Eventbrite finished and published (slice 11, committed 971083d)

- Guide: [18 Eventbrite](build/18-eventbrite.md). Tested on the laresh1090 account only (separate window); one draft created
  (2007754130652, "Lagos Product Summit 2026") and deleted (API status "deleted"). Nothing published.
- **Online path**: "Online event" toggle (`role=radio`, `aria-checked`); Eventbrite shows no address box for online events. The whole
  Build page fills for "UX Workshop: Research Sprints" with nothing to check.
- **Drift baseline for accordion steps** (D-69 amended): anchors may be `later` (hidden at load, checked just before filling,
  `checkLaterBox` in drift.ts, new check reason `changed`, the step stops there). `fillPage(..., observed)`; the filler's "Copy this
  step's fingerprint" merges load-time and fill-time boxes. Baseline recorded for build (all later), tickets (all later), publish.
  Labels that change by themselves set to null (overview editor "Text editor: 1", ticket-type radio). Live: same page → "looks the same";
  a pretend relabel of Summary → stopped after the title.
- **Publish page changes found**: Organizer is now a `<select>` of organiser profiles (`#eventOrganizerId`, soleOption); Tags `#eventTags`
  is disabled until a category is picked, then replaced by a new box; Eventbrite adds ~5 tags of its own from the title (max 10).
  New kind `tags` (type + Enter, skips tags already shown, stops on refusal). Type/Category options arrive after the list: select rules
  with waitMs keep trying. Saving the first paid ticket asks for payout country & currency (tip added).
- Pack 2026-12-23.2, **published**, synced. The running app had to be rebuilt: the old build rejected the new pack and logged
  "site pack eventbrite is invalid and was skipped".
- Tests: site-pack 33, extension 30 (later boxes, late options, tags box, tag limit), backend 190; tsc, lint, next build clean.

## 2026-12-23: Registrations from the organiser's own website or form (slice 12, committed 971083d)

- Owner's request: a no-code way to bring in registrations clients already take on their own website, so everyone is in one place.
  Guide: [19 Registrations from your own website or form](build/19-own-websites-and-forms.md). Decision D-73.
- **Database** (migration 0010_own_sources): `own_sources` (kind page|inbox, reader jsonb, token hash + encrypted token,
  last_received_at, last_error); `platform_attendees.listing_id` nullable, `own_source_id` added, check: exactly one owner.
  Guest source `own_form` ("Your own form").
- **One set of rules**: guide 17's four steps moved out of `saveAttendees` into `applyBookings(tx, by, event, owner, people, now)`
  and `bookingTotals`; platforms and own sources both use them. Guide 17's tests passed unchanged.
- **Form links** (`POST /inbox/{token}`, public): JSON, urlencoded and multipart; Typeform, Tally and Jotform recognised by shape,
  anything else as labels and values (`lib/form-payload.ts`); 60 deliveries a minute per link; no email → 422 + last_error.
  Event page section "Your own website and forms" with Make a form link / Open the extension in one row, Copy link, remove, and
  step-by-step guides for Jotform, Typeform, Tally, WPForms, Google Forms and anything else.
- **A list on a page** (extension): own.js picker (gold outline, click caught in the capture phase), `learnList` finds tables or
  repeated cards (the candidate with most email rows), labels inside rows become headings, a shared first word ("Registered …")
  becomes a heading with a pattern; `guessColumns` (site-pack) guesses email/name/phone/ticket/date/status; white confirm card;
  saved as an `OwnList` (same shape as a pack's attendee table). Read again on "Bring in again" or when the page is opened
  (5 minutes). Google Sheets read as CSV by the service worker. Side panel card, popup "Bring people from this page" (`activeTab`).
- **Practice page**: `127.0.0.1:4600/my-website/registrations` ("Lagos Design Week · Site admin", six registrant cards).
- **Tried live**: a Typeform delivery with curl → 1 new guest, answers kept, again → 0; the practice page → 6 found, Email/Name/
  Phone/Registered guessed right, 6 new guests, "Bring in again" → no changes, tab closed by itself; teaching again replaced
  the source; Google's public sample sheet → 30 rows read, "no email column" shown correctly.
- Tests: site-pack 32, extension 27, backend 190 (17 files), tsc clean in all four, lint clean, `next build` ok.
- Limits: a list whose "Next" loads a whole new page is read one page at a time; Google Forms go through their responses Sheet.

## 2026-12-23: Eventbrite guests read back, publish recorded, "Open the extension", white on-page UI (slice 11, committed 971083d)

- **Accounts**: guests read on the KOJE ORIGINALS account (main Chrome profile, read only: event "The Creative Founder's Circle",
  1996086718107, 41 sold); publish round trip on the laresh1090 account (isolated window). Nothing published from KOJE.
- **Where Eventbrite keeps guests**: Reporting → Event Reports → Attendees, `/myevent/<id>/reports/attendees`. One row per attendee
  (Order ID, Order date "2026-07-30 23:23:41", attendee first/last name, email, phone, ticket type, currency, ticket price "0.00",
  barcode number = unique per attendee, buyer, seating, Guest, plus order-form questions). The page table and its JSON stop at 25 rows
  ("Export to view full report"); the legacy `/orders-csv/<id>/...` is one row per order. Only the export is complete.
  It lists attending people only (no status column).
- **The export is a button, not a link**: `[data-testid=export-button]` opens a drawer (radio `attendees-export-format` csv/xlsx,
  remembered per account; submit `button[data-heap-id=reports-attendees-export-drawer-submit]`), then Eventbrite makes the file
  (POST /creator/reporting/api/reporting/organizations/exports, polls .../downloadUrl → presigned S3 URL on
  `eb-reporting-export-report-data-prod.s3.amazonaws.com`) and the browser downloads it (~40 s for 42 rows). A page fetch of the
  S3 URL fails (CORS).
- **New: button exports** (`attendees.export.run`, `fileHosts`, `ignore`; `link` now optional, one of link/run required):
  the reader presses the buttons in order (engine/read.ts `pressInOrder`), the service worker (background/downloads.ts, new
  `downloads` permission) watches chrome.downloads.onCreated for a download from the platform or a fileHost, cancels the browser's
  copy and erases it (removeFile if finished), fetches the same URL itself (allowed: fileHosts are part of hostPermissions and the
  pack summary's `fileHosts`) and returns the text. Messages: reader:expect-download / take-download / cancel-download.
  Live test on KOJE: 42 rows caught, nothing left in Downloads.
- **New: `attendees.absentMeansCancelled`**: with a complete export (method export, ≥1 person) the extension sends `attendingRefs`
  (all attending refs) on the last part; the API (saveAttendees) treats any previously attending platform_attendee missing from it
  as cancelled, through the normal cancellation rules (kept when checked in / another source). `attendingRefs: []` is refused.
- **Eventbrite pack** (2026-12-23.1, still draft): attendees rule (columns ref=Barcode number, orderRef=Order ID, names, email, phone,
  ticket type, order date, ticket price, currency; answers = rest minus Eventbrite's own columns). On the real export: 41 people,
  1 skipped (no email). Success page recorded: publish → `/myevent/<id>/invite-and-promote/?isImmediatelyPostPublish=true`
  ("You published an event"); `idPattern /myevent/(\d+)/`; listing `https://www.eventbrite.com/e/{{id}}` (redirects to the slug page).
  Published 2007719509098 once, then deleted (API status "deleted"; the public page stays in Eventbrite's cache for a while).
- **"Open the extension"** on the event page (Where it's listed, next to Sync settings): the app posts `open-panel` with the event id,
  connect.ts passes it on inside the click, the service worker calls chrome.sidePanel.open before any await and stores
  `panelEvent` in session storage; the side panel opens that event. Without the extension: "Get the extension" → /extension/connect.
  Tested in Chrome: the click opened the panel on Design Meetup #14.
- **White on-page UI** (user: white backgrounds, never blue text): panel, guest card and recorder bar are now white cards with
  forest text; side panel/popup/options body white. No blue in the extension (links are forest/green). The green toast with the blue
  "View Exports" link is Eventbrite's own.
- Tests: site-pack 27, extension 23 (button export, missing button, conditions), backend 177 (complete export cancels), lint clean.
- Still to do: online-event path, tags, drift baseline, build guide 18, decide publishing the Eventbrite pack. (The no-code website import is slice 12 above.)

## 2026-12-22: Eventbrite pack, second session (slice 11, in progress, not committed)

- **Tickets page** (`tickets`, url `^/manage/events/\d+/tickets`): `open-ticket` clicks the empty-list card
  `button[data-heap-id=CTA_for_Free_Ticket_click]` (optional: the cards stay in the page behind the form, and are gone once a
  ticket exists, then the organiser opens the form); `ticket-type` is the radio group `name=ticketType` (values free/paid/donation,
  boolean transform free/paid); `#ticket-name` (max 50), `#ticket-quantity`, `#ticket-cost`. Sales start/end are left as Eventbrite
  fills them (now until the event starts). Saving is the organiser's click ("Save"), then the list shows "General admission 0/120 Free".
- **Price and currency**: Eventbrite reformats the price ("5,000.00"), so the money transform uses `thousands: true`. Its currency is set per
  event under Payments & tax → Payment options (only once a paid ticket exists) and it cannot convert; the box showed `$` on this account.
  So the price rule only fills when the ticket is paid **and** its currency is one Eventbrite takes. Tested: USD ticket → "2,500.00";
  NGN ticket → price left empty (never ₦5,000 as $5,000). A tip tells the organiser.
- **Schema change**: a rule's `when` may now be a list of conditions, all of which must hold (`packages/site-pack/src/schema.ts`,
  `extension/src/engine/condition.ts`), with a test in `extension/tests/engine.test.ts` ("conditions").
- **Publish page** (`publish`, url `^/manage/events/\d+/preview_publish` + `#eventSearchSettingsType`): `#eventOrganizerName` ←
  organiser.workspace (optional), `#eventSearchSettingsType` ← category mapped (meetup → "Meeting or Networking Event", conference →
  Conference, workshop → "Class, Training, or Workshop", concert → "Concert or Performance", party → "Party or Social Gathering",
  panel → "Seminar or Talk"), `#eventSearchSettingsCategory` only for concert/party (otherwise "check": the organiser picks). Public/Private
  and "Publish now" (`[data-testid=ActionBarSubmit]`) are left to the organiser. Tags (type + Enter) not mapped yet.
- **Attendee pages found**: Manage Attendees menu → Attendee List `/attendees-list?eid=<id>` (PDF only), Manage Orders
  `/reports?eid=<id>&rid=h&filterby=attending,all` (the full report, expected export), Add Attendees `/attendees-add?eid=<id>`.
  Recording the `attendees` rule needs an event with real registrations (the user will provide an account).
- Pack version 2026-12-22.2, still `draft`: 3 pages, 22 rules. Draft event 2007719509098 (Lagos Product Design Meetup) is on the
  user's account for the publish recording. Checks: site-pack 26/26, extension 21/21, both type-check, backend type-checks.
- Still to do: record the published page (success idPattern/listing URL), the attendee report + export, online path, tags, drift baseline,
  tests for the new engine kinds, build guide 18, then status published.

## 2026-12-22: Eventbrite pack, first session (slice 11, in progress, not committed)
- Recorded on the owner's own signed-in Eventbrite account (the owner signed in; no password shared). Eventbrite's editor is one page, `/manage/events/create`, made of cards ("Event Overview", "Date and location", "Overview"). Each card's boxes have `display:none` until the card is clicked.
- `backend/site-packs/eventbrite.json`: status `draft`, so it is never served. It has one page, `build`, with 14 rules:
  - "click" rules open each card;
  - title and summary;
  - start/end date (`calendar`) and start/end time (`combobox`, 30-minute steps, "h:mm A");
  - the Venue / Online event toggle;
  - location (`autocomplete`) and overview (`richtext`, a Lexical editor).
- Checked by running the real fill engine (bundled with esbuild) on the live form with a realistic event (Lagos Product Design Meetup, 14 March 2027, Eko Hotel and Suites):
  - all 12 boxes for an in-person event filled and kept their values after a redraw;
  - "Save and continue" saved the draft and moved to `/manage/events/<id>/tickets`;
  - the draft was then deleted from the account.
- Engine changes, needed for Eventbrite and useful for any platform:
  - new box kind `autocomplete`: types, waits for suggestions, never picks a "can't find it, add new" entry, and tries shorter searches (venue + city, then the venue) when the full address finds nothing;
  - new box kind `calendar`: a date box that only keeps a day clicked in its calendar. It opens the calendar, moves month by month and clicks `[data-date=YYYY-MM-DD]`. Typed dates showed on screen but vanished on the next redraw;
  - dropdowns: options found by `data-testid*=option`, and the button inside an option is clicked;
  - "click" leaves a toggle that is already on alone (pressing again would turn it off);
  - rich text: a cancelled `beforeinput` means the editor has the text, so no paste fallback; plus a short wait after moving the cursor. Before this the text went in two or three times.
- Still to record: the tickets step, publish and its success page, the attendee list/export (`attendees` rule), the online-event path, and the drift baseline. Then publish the pack and write guide 18.
- Lesson: test events on real platforms must be believable real-world events, never placeholder text.

## 2026-12-22: Reading guests back from the platforms (slice 10, two-way extension)
- Guide: [17 Reading guests back from the platforms](build/17-reading-guests-back.md). Decision D-72.
- `@iventis/site-pack`:
  - the pack's new optional `attendees` rule (attendee page address, recognising it, CSV export columns and/or a table read page by page, status words) and `readsGuests` in pack summaries;
  - pure reading helpers (CSV, money to kobo/cents, dates, statuses, `toAttendees`) and the API's record schema;
  - 11 new tests (26 in all).
- Migration `0009_attendees_read_back`: `platform_attendees` (one row per booking per listing: ticket, answers, paid, order date, status, linked contact and guest) and `listings.attendees_read_at`. Guest sources `eventio` and `practice` added.
- API:
  - `POST /extension/events/{id}/listings/{platform}/attendees` (contacts, guest list with the platform as source, cancellations and refunds followed with exceptions, no ticket email, no capacity check);
  - `GET /extension/listings?platform=`;
  - `GET /events/{id}/platform-attendees`;
  - listings now carry guest totals.
- Pack serving moved to `services/packs.ts`: `next build` failed when API routes imported `site-packs.ts`, which uses `import.meta.dirname`.
- A test caught a real bug: one person with two bookings broke the contacts upsert (Postgres 21000). Fixed by one entry per email.
- 8 new backend tests (176 in all).
- Practice platform:
  - an attendee list at `/manage/<id>/attendees` (drawn by script, 5 a page, Next);
  - a CSV export;
  - Add a booking, Cancel and Refund buttons.
  - The pack, version `.4`, reads both ways.
- Extension:
  - the reading engine (`engine/read.ts`: export first, table fallback, paging);
  - the `reader.js` content script and the card on the page (`onpage/toast.ts`);
  - `background/reads.ts`: "Bring in guests", automatic reads when the organiser opens an attendee page (at most every 5 minutes, switch in Options), parts of 500, a 5-minute cache;
  - in the side panel, each live listing shows its guest count, last read and the outcome.
  - 8 new tests (20 in all). `reader.js` is 19 KB.
- Web app event page: "Where it's listed" is now real (status, address, guests read from each platform, "read … ago · N cancelled", link), the "Listed on 4+ platforms" tick, and the new "Booked on other platforms" section with answers.
- Checked end to end without Chrome: the practice platform's real page in jsdom, the extension's real engine, and the running API with a real token gave 6 new guests, then 2 new and 2 taken off, then no change. Guests went from 96 to 102 and no emails were sent. The event page showed everything.
- **Not yet clicked through in Chrome**, because the browser automation connection was down. To do next session: the side panel button, the automatic read and the on-page card.
- The Sync page is still the static design; it becomes real in its own slice.

## 2026-12-22: Listing on other platforms: site packs and the browser extension (slice 9, Phase 2 foundation)
- Guides: [15 Site packs and the extension API](build/15-site-packs-and-extension-api.md), [16 The browser extension](build/16-browser-extension.md)
- Ivy design brief written first ([research/02-ivy-uniqueness.md](research/02-ivy-uniqueness.md), D-66). From it, Phase 2 now records where visitors come from: `?src=<platform>` on listing links is saved on page views, registrations and orders.
- New package `@iventis/site-pack` (`packages/site-pack`): the site pack format (steps, field rules, transforms, success page, drift baseline), the listing source, fill reports, drift rules, recordings, redaction and draft packs. 15 tests.
- Migration `0008_extension_and_listings`: `extension_tokens`, `site_packs`, `listings`, `listing_activity`, `extension_recordings`, and `channel` on `page_views` (now keyed by event, day and channel), `registrations` and `orders`. The generated SQL had to be reordered by hand (guide 15, step 2d).
- API: 13 endpoints under `/extension/...`, `/events/{id}/listings` and `/listings/activity`. Extension token (`ivx_…`, hash stored) accepted only on endpoints marked for it (D-67). Packs live in `backend/site-packs/*.json`, synced with `npm run packs:sync`; `npm run packs:draft` turns a recording into a draft pack. New setting `SITE_PACKS_INTERNAL`. 14 backend tests (168 in all).
- Extension (`extension/`): MV3, esbuild + React + plain CSS (D-68). Service worker, side panel (Connect, Events, Event, Job, Recorder views), popup, options, content scripts for connecting, filling and recording, on-page panel in a closed shadow root with green/amber field outlines. Never presses Publish (D-70); fills nothing on a step that changed (D-69). Practice platform for testing (D-71). 12 engine tests.
- Web app: `/extension/connect` page (finds the extension, connects the browser) and Settings › Browser extension (connected browsers, Disconnect).
- Checked in Chrome end to end: connect → events in the side panel → list Design Meetup #14 on the practice platform → 4 steps filled (address correctly flagged: the demo event has none) → Publish pressed by hand → listing saved live with its address and ID, activity trail written → event shows Live → disconnect in Settings → extension refused and back to Connect. Online event: venue boxes skipped, no false drift. Practice pack baseline filled from developer fingerprints; no drift on any step.
- Found while checking: the platform tab could finish loading before the job was saved, so nothing filled (the tab now opens blank first); the event view showed an old status after publishing (now reads the event again); `next start` hid the practice pack (new setting); the practice pack flagged City on online events (now optional); `filler.js` was 480 KB because of zod (single-file imports, now 30 KB).
- Commit `27f55d0`, CI passed (now also builds the extension). GitHub push protection first refused the push: a made-up `sk_live_…` string in a redaction test looked like a Stripe key. The test now uses a neutral token-like string; never put key-shaped strings in tests.
- Next: record Eventbrite with the owner's account (owner logs in themselves), then Event.io; pulling registrations back; the Sync page with real listings.
- Decisions D-67 to D-71.

## 2026-12-22: Paid tickets with Paystack (slice 8)
- Guide: [14 Paid tickets with Paystack](build/14-paystack-payments.md)
- Choices from the owner: Paystack for payments; Brevo per organiser for email (Phase 3); Eventbrite and Event.io first in Phase 2 and a waterfall AI for Ivy, both after the owner shares reference codebases.
- Migration `0007_payments`: `payment_accounts` (one per workspace, key encrypted) and `orders` (holds, status, reference). New setting `ENCRYPTION_KEY` (`.env`), `PAYSTACK_API_URL` (tests only).
- Organisers: Settings › Payments & tools connects Paystack (key checked with Paystack, stored with AES-256-GCM, last 4 shown, webhook URL to copy, disconnect; read-only for non-organisers). Stripe, Google Calendar and WhatsApp say "Coming later" instead of a fake "Connected". The event page shows what was paid online and warns about refunds to do by hand. The builder's fee switch is "Absorb payment fees".
- Guests: paid tickets on the event page with ticket / fee / total and "Pay ₦…"; the place is held 30 minutes; Paystack checkout; `/pay/<reference>` checks with Paystack and opens the ticket (or explains: not finished, declined, refunded). The ticket email says what was paid.
- API: `GET /workspaces/current/payments`, `PUT`/`DELETE /workspaces/current/payments/paystack`, `GET /events/{id}/payments`, public `POST /webhooks/paystack/{workspaceId}` (signature checked).
- Holds count in every capacity check, so the team can't give away a place someone is paying for. Payments that can't become a place are refunded automatically.
- 154 tests (17 new) against a stand-in Paystack server (`tests/fake-paystack.ts`). Checked in the browser with the stand-in: connect in Settings, Founders Supper Club at 390 px (₦45,000 + ₦786.81 fee), Pay → place held (6 → 5 left), "not finished" page, paid → ticket opened and emailed, event page "₦45,786.81 paid online · 1 order", declined card page, webhook 200 signed / 401 unsigned. Demo data reseeded afterwards (no Paystack connected in the demo).
- Found while checking: the "Coming later" cards were cramped three across (now stacked inside each card); the declined message repeated its heading (reworded).
- Not yet tried against the real Paystack (needs the owner's test key).
- Decisions D-57 to D-61.

## 2026-12-22: Event pages (slice 7)
- Guide: [13 Event pages](build/13-event-pages.md)
- Migration `0006_event_pages`: `page_settings` (one row per workspace: theme, button colour, countdown, who's going, tickets left), `page_views` (visits per event per day), `ticket_types.hidden` (invite only).
- Public, no login:
  - `/e/<workspace>/<event>`: the event's page in the workspace's style (photo / night / clean), with the registration form;
  - `/e/<workspace>`: the organiser's page with their published events;
  - API `GET /pages/{workspace}`, `GET /pages/{workspace}/{event}`, `POST …/registrations` (10 per IP per 10 min), `POST …/views`.
- Registering on the page enforces sale dates (D-47), quantity, invite-only tickets, closed events and the asked questions; paid tickets wait for payments (D-52). A new guest goes straight to their ticket and gets it by email (the join link too, for online and hybrid events). Someone already registered gets the ticket by email only (D-53). Honeypot against bots.
- Organisers: `GET /pages` (visits, page sign-ups), `GET`/`PATCH /workspaces/current/page-settings` (organisers only). The Registration pages screen is real: Iventis link in use (subdomain and own domain "Coming later"), style editor saved per change, live phone preview of the next event, every page with visits, signed up %, status, copy and open.
- Builder: "Invite only" per ticket. Event page: "Open page" and "Copy link" work (greyed out for drafts); Listings shows the real address. Dashboard: "Open page" on Next up before the event, "Check-in" once it starts.
- `register()` in the guest service takes "who is adding" (a team member or nobody), so the page uses the same quantity lock as the team.
- Seed: summit "Speakers & guests" is invite only; visits over 30 days give the design's 7.1% for the summit.
- 137 tests (16 new). Checked over HTTP and in the browser: the summit at 1366 px, a real registration on Design Meetup at 390 px (went to the ticket; repeat said "Check your email"; paid ticket refused), Pages screen at 1366 px and 390 px (no sideways scroll, no broken images, rows tidy), style change saved and undone, builder shows "Invite only", console clean.
- Found while checking: with no ticket that can be picked, the panel ended without explanation; it now says why (sold out / not on sale yet / not sold online).
- Decisions D-51 to D-56.

## 2026-12-22: Pictures, speakers, sale dates, workspace defaults (Phase 1, slice 6)
- Guide: [12 Pictures, speakers, sale dates and workspace defaults](build/12-uploads-speakers-sale-dates.md)
- File storage: `files` table plus `backend/src/storage` (a folder on disk, `FILE_STORAGE_DIR`, default `../storage`, never committed). Every upload is checked, turned upright, resized and re-encoded as WebP with sharp (metadata such as GPS removed).
- API: `POST /files?purpose=cover|speaker`, public `GET /files/{id}` (cached a year, nosniff, sandbox CSP), `PUT`/`DELETE /me/avatar`, `PUT`/`DELETE /workspaces/current/logo`. The route wrapper learned `consumes: "image"` and `produces: "image"`.
- Events: `speakers` (name, role, bio, photo) saved with the event and copied by Duplicate; ticket sale dates (`salesStartLocal`/`salesEndLocal`) and `saleState`; covers may be `file:` uploads; pictures must belong to the workspace. Agenda and speaker ids are only reused when they were the event's own.
- Workspace `timezone` and `currency` (migration 0005; existing workspaces took their newest event's time zone). New events start with them; the dashboard counts days in the workspace time zone (replaces D-43's rule).
- Builder: cover upload, real Speakers & hosts editor, sale dates per ticket, new events in the workspace's defaults; fixed the section menu's "Date &amp;amp; time" labels.
- Event page: "Opens …" / "Sold out" / "Sales ended" per ticket; the bios checklist item is real.
- Settings: "Your profile" (photo, name) and "Workspace" (logo, name, time zone, currency; read-only for non-organisers). Avatar and sidebar badge refresh at once.
- Seed: team profile photos, three summit speakers, summit sale dates; reseeding deletes its old files from storage.
- 121 tests (15 new). Checked in the browser at 1366 px and 390 px as Amara and Tunde.
- Decisions D-46 to D-50.

## 2026-12-22: Dashboard numbers and guest actions (Phase 1, slice 5)
- Guide: [11 Dashboard and guest actions](build/11-dashboard-and-guest-actions.md)
- `GET /api/v1/dashboard?range=7|14|30`:
  - registrations against the previous range, since Monday, per local day and per source;
  - upcoming events and the next one in full;
  - check-ins and turnout; contacts (null for door staff);
  - the next 4 events; the latest 6 activity items.
  - Days are counted in the workspace's time zone (its newest event's).
- Guests: `PATCH /events/{id}/guests/{guestId}` (move to another ticket, capacity checked) and `POST .../restore` (undo a cancel; refuses if the ticket filled up). Event summaries gain `checkedIn`.
- Dashboard page on real data:
  - the design's layout is kept;
  - "Emails sent" became "Checked in" (email is Phase 3);
  - "Sync health" became "Tickets" for the next event (listings are Phase 2);
  - "Open page" became "Check-in";
  - the Ivy line became a rule-based "Tip";
  - range tabs are links.
- Event page: status filter (Registered / Cancelled / Everyone), ⋮ per guest opens Manage guest (move, cancel with confirmation, restore). Past event cards show attended and turnout.
- Seed: sign-ups lean towards the event date; publish dates are the day before the first sign-up.
- 106 tests. Checked in the browser as Amara:
  - dashboard at 1366 px and 390 px (no sideways scroll; tabs and Sync all on one row), and 7d / 14d / 30d;
  - Lagos Product Summit: move to VIP (40 → 41, Early bird 100 → 99), cancel (Guests 412 → 411), restore (back to 412);
  - console clean.
- Fixed after the browser check:
  - the peak label floated at the top of the chart (now sits on its bar);
  - the axis top jumped to 100 for 54 (finer round steps);
  - an empty Tickets panel (added the totals row);
  - "Coming up" and "Activity" made the phone page 15 px too wide (`min-w-0` on grid children);
  - every event was "published 2 min ago" after a seed.
- One build printed "/_global-error took more than 60 seconds, retrying" while the computer was busy; the next build was clean.
- Decisions D-43 to D-45.

## 2026-12-21: Check-in (Phase 1, slice 4)
- Guide: [10 Check-in](build/10-checkin.md)
- Migration `0004_checkin`: `registrations.checked_in_at / checked_in_by / checkin_gate`, table `checkin_scans` (every scan, with the phone's key); id prefix `scn_`. New permission `checkin:walk_in` for every role.
- `/api/v1/events/{id}/checkin/`: `roster` (guests with SHA-256 ticket fingerprints, full or changes `since`), `scans` (one scan or an offline queue of up to 200; first scan wins; resent keys change nothing), `walk-in`, `undo`, `stats` (arrived, per ticket, 15-minute arrivals, latest arrivals, staff).
- Public ticket page `/t/<code>` with a QR code (`qrcode-generator`), not indexed.
- Check-in page on real data: camera scanning (BarcodeDetector or `jsqr`), gate picker, result card with Undo, find by name (offline), paste a ticket link, walk-ins, offline queue in IndexedDB with "N waiting to sync" and "Needs a look after syncing", Door mode, live ring, chart, Just arrived, By ticket, On the door. `/checkin` opens today's or the next event.
- Guest table shows check-in time and gate and links each ticket; guest export has a "Checked in" column. Contacts: real Avg. turnout, working No-shows segment, profile turnout and Attended / Didn't come.
- Seed: the two past events have arrivals (78% and 71%) scanned by Tunde and Chloe; 6xx checked in.
- 97 tests. Checked over HTTP and in the browser, as door staff and as organiser:
  - Check-in: `/checkin` opens the next event; scan by pasted ticket link; "Already in"; offline scan (DevTools Offline) queued, then synced within 10 s; walk-in and "Check them in instead"; Undo; find by name.
  - Other pages: a past event's chart and staff; the ticket page; Contacts turnout 76%, No-shows 152 and "Didn't come" in a profile; the guest table's check-in time.
  - Widths: phone (390 px) and desktop (1366 px).
  - Not tested: the camera itself, since there is no camera in this setup. The QR library round trip (generate, then decode) is tested in Node instead.
- Fixed after the browser check:
  - the phone header put Door mode on a second line (now icon-only on phones, one row);
  - long guest emails in search results widened the page (grid columns now `min-w-0`);
  - a single 15-minute bar filled the whole chart (bars capped);
  - the chart repeated the first time when it was also the busiest.
- Problem: installing `qrcode` made every test file fail ("Vitest failed to find the runner"). Proven by restoring the old lockfile (tests passed); replaced with dependency-free `qrcode-generator` (D-41).
- Decisions D-37 to D-42.

## 2026-12-21: Contacts (Phase 1, slice 3)
- Guide: [09 Contacts](build/09-contacts.md)
- `/api/v1/contacts`: overview (totals, came back, unsubscribed, five segments), list (search, source, event, segment, sort, numbered pages), profile with event history, create (409 with the existing id), update (tags, notes and details; email can't change), bulk tag, CSV import with preview and "tag everyone", CSV export of a selection or a filter.
- Guest and contact imports now share `services/people.ts` (upsert, CSV reading, dry run). Tags merge on import instead of being replaced. `noUnusedLocals` on for the backend.
- Contacts page on real data: numbers, segments (No-shows greyed until check-in; the design's dead "New segment" button removed), table with checkboxes and bulk bar, profile drawer (tags, notes that save as you type, event history), Add contact and Import drawers. Door staff get a "no access" panel.
- Seed: tags for the design's named people, `speaker` for Speakers & guests ticket holders, realistic "added" dates, ~1.2% unsubscribed.
- 82 tests. Browser-checked as Amara and as door staff: search, segment, profile, note autosave, tag add, duplicate add, import preview and import, bulk tag, export of a selection.
- Fixed while building: event counts were all 0 (a subquery's bare `"id"` meant the registration's id); bulk tag failed with "cannot cast type record to text[]" (JS arrays need `textArray()`).
- Fixed after review: the header buttons wrapped onto two lines at laptop widths. They now stay on one row everywhere (same fix for the Dashboard, Analytics and Check-in headers). Pages scrolled sideways because a table's hidden `sr-only` header label escaped its scroll box; `.iv-scroll` is now positioned. Stat percentages are rounded so they fit their cards.
- Decisions D-35, D-36. CI green (commit bb1f0da).

## 2026-12-20: Guests: contacts, registrations, CSV import and export (Phase 1, slice 2)
- Guide: [08 Guests](build/08-guests.md)
- Tables `contacts` and `registrations` (migration `0003_guests`); ids `con_`, `reg_`; ticket codes from `newSecret()` for the check-in QR codes.
- `/api/v1/events/{id}/guests`: list (search, source, status, ticket filters, total, newest first), add (409 if already registered), cancel; `/import` with dry-run preview; `/export` as CSV. Endpoints can now return `text/csv` (`produces`).
- Ticket limits hold under concurrency (row locks); ticket types with guests can't be removed or shrunk below what is sold.
- Event page: real guest table with search, source filter, Show more, Export, and an Add guests drawer (one person, or a file with a preview). Registered, revenue, tickets sold and sign-ups per listing are real. Door staff see the list without Add/Export.
- Seed: the design's guest numbers (1,388 guests, 866 contacts, 342 at more than one event), all with `.test` emails.
- 71 tests. Browser-checked: search, filter, paging, add, duplicate refusal, import preview with skipped rows (semicolon file, odd headers), import, export bytes (BOM), door staff view. Fixed while testing: "Your page" sign-ups showed the event total; the new button pushed Export onto a second line.
- One full test run hung for 18 minutes in a file's setup the first time the test database got the new migration; it did not happen again in four later runs. Watch for it.
- Decisions D-30 to D-34. CI green (commit 9c1884e).

## 2026-12-19: Events: tables, API, builder save and publish (Phase 1, slice 1)
- Guide: [07 Events](build/07-events.md)
- Tables `events`, `ticket_types`, `agenda_items` (migration `0002_events`); prefixed ids (`evt_`, `tkt_`, `agd_`).
- `/api/v1/events`: list (phase filter, search, cursor pages), create, get (by id or slug), update, publish, archive, duplicate, delete (drafts only). All in OpenAPI.
- Shared rules in `backend/src/shared/`: time-zone conversion and readiness. Publishing an incomplete event, or editing a live one into an incomplete state, returns 422 with the missing sections and changes nothing.
- Builder saves 800 ms after each change (first save creates the event and switches the address to `/events/{id}/edit`), Save draft, Publish with a clear message. Events page and event page read real data; pages call services directly through `pageContext`.
- Seed creates the design's 8 events (4 live, 2 drafts, 2 past), dated relative to today.
- 54 tests. Checked in a browser: autosave, reload keeps data, publish refused then accepted, event page, Duplicate. Fixed while testing: "days to go" counted hours, not calendar days; card covers downloaded 1920 px images (now sized to the card, first row loads eagerly).
- The machine's C: drive was full (10 MB free) during the build; ran `npm cache verify` (freed ~0.7 GB of stale npm downloads) and removed `frontend/.next/cache`.
- Decisions D-26 to D-29. CI green.

## 2026-12-19: Demo data, tests and CI (Phase 0 complete)
- Guide: [06 Demo data, tests and CI](build/06-seed-tests-ci.md)
- `npm run db:seed`: demo team Amara Okafor (organiser), Daniel Reyes (organiser), Chloe Martin (editor), Tunde Bakare (door staff) in "Lagos Founders Meetup"; password `iventis-demo-2026`; refuses outside localhost.
- New logins start in the user's first workspace (Better Auth session hook). Found while testing the seed: `/me` after a fresh API login had no workspace.
- Vitest 5.1.2 (`@types/node` raised to 24 for its peer range): 38 tests (permissions, pagination, rate limits incl. 20 simultaneous requests, API end to end, OpenAPI). Checked that breaking the permission check or the rate limiter makes tests fail.
- GitHub Actions CI (`.github/workflows/ci.yml`, `.github/` added to the local whitelist). First run failed at Typecheck (`next-env.d.ts` is generated, not committed); fixed with `next typegen && tsc --noEmit`. Second run green.
- Verified in the browser: login as Amara → dashboard showing "Lagos Founders Meetup".
- Decisions D-23 (real test database), D-24 (CI), D-25 (first workspace on login).

## 2026-12-19: API foundation
- Guide: [05 API foundation](build/05-api-foundation.md)
- `backend/src/api/`: `handle()` route wrapper, `defineEndpoint()`, request context with workspace membership and `assertCan()`, `AppError` + standard error JSON with `requestId`, cursor pagination, Postgres rate limiter, OpenAPI 3.1 generator.
- Migration `0001_rate_limit`. Better Auth now rate-limits login on every environment through the same table.
- First endpoints: `GET /me`, `GET /workspaces` (paginated), `GET` + `PATCH /workspaces/current` (organiser only), `GET /openapi.json`; `/health` moved onto the wrapper.
- Backend `tsconfig` gains `erasableSyntaxOnly`. Shared schemas in `backend/src/schemas/`.
- Verified with curl: 401 logged out, 400 validation (query, body, unknown fields, bad JSON, bad cursor), 403 for editors and non-members, 409 slug taken, pagination across 2 pages, 429 after 30 PATCHes with `Retry-After`, login blocked after 3 wrong passwords. Test data deleted afterwards.
- Decisions D-20 (endpoint definitions), D-21 (Postgres rate limits), D-22 (schemas location, erasable TypeScript).

## 2026-12-19: Login, workspaces and roles
- Guide: [04 Login, workspaces and roles](build/04-login-workspaces-roles.md)
- Better Auth 1.7.31 at `/api/v1/auth`: email + password, magic link (15 min), password reset (30 min), Google/LinkedIn (switched on when keys are added), 30-day sessions, telemetry off.
- Workspaces (Better Auth organizations, renamed `workspace`/`membership`) with `brand_color`; roles organiser / editor / door_staff in `permissions.ts`.
- First migration `0000_auth_and_outbox` (8 tables). Emails saved to `email_outbox`, readable at `/dev/outbox` (localhost only).
- Frontend wired without design changes: login (password + magic link), signup, social buttons, forgot password, new `/reset-password` page, onboarding creates the workspace and sends invites, app shell shows the real workspace and an account menu with Log out. `proxy.ts` + `SessionGuard` protect the app.
- Verified in a browser: sign-up → onboarding → dashboard, log out, magic link login, password reset (old password rejected, new accepted), duplicate sign-up and wrong-password messages. Test accounts deleted afterwards.
- History rewritten so no commit contains `docs/` or a README (force-pushed with lease).
- Decisions D-17 (email outbox), D-18 (auth path and generated tables), D-19 (two-layer route protection).

## 2026-12-18: Workspace, backend package, local database, health check
- Guides: [02 Local PostgreSQL](build/02-local-postgres.md), [03 Workspace and backend](build/03-workspace-and-backend.md)
- `docs/` and all `README.md` files are now local only. They were removed from Git tracking; earlier commits still contain them in history.
- Root npm workspace (`backend`, `frontend`); the frontend lockfile moved to the root, so every version stayed identical.
- PostgreSQL 17 (already installed, shared with another local project): created login `iventis`, databases `iventis_dev` and `iventis_test`.
- `@iventis/backend`: env validation (zod), Drizzle client (node-postgres pool), health check, drizzle-kit config, setup script.
- `GET /api/v1/health` returns `{status, database, latencyMs, checkedAt}`, 200 or 503. Verified live and with a wrong password.
- Decisions: D-13 (event websites, not a marketplace), D-14 (npm workspaces), D-15 (backend package), D-16 (shared .env).

## 2026-12-18: Repository created and pushed
- Guide: [build/01-repository-and-git.md](build/01-repository-and-git.md)
- `frontend/` created as a clean copy of the ported app (the old `web/` folder could not be renamed while VS Code held it open). Package renamed to `iventis-frontend`; README rewritten.
- Whitelist `.gitignore` created (local only). First commit pushed to `https://github.com/laresh1090/iventis.git`, branch `main`: 107 files, `docs/` and `frontend/` only.
- Decisions D-11 (local PostgreSQL) and D-12 (Git hygiene) recorded.

## 2026-12-18: Documentation and plan created
- Created the `docs/` folder: README, PLAN, ARCHITECTURE, DECISIONS, CONVENTIONS, and setup/01-prerequisites.
- Plan status: draft, waiting for answers to open questions Q1–Q6 in [PLAN.md](PLAN.md#7-open-questions-need-your-answer-before-phase-0-starts).
- No backend code written yet.

## Before 2026-12-18: Frontend port (not covered by these docs)
- The 20 static HTML pages were ported to Next.js 16.5.3, React 19.3.1, Tailwind CSS 3.4.19 and TypeScript 5, in the folder `web/` (to be renamed `frontend/`).
- All pages were verified against the HTML (same layout height, text, images, links, buttons and inputs on every page).
- Interactive parts use demo data. The backend phases replace that data with real API calls.
