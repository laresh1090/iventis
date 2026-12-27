# What we learn from Portify (AI waterfall, browser extension, Porter)

**Written:** 2026-12-22, before Phase 2 (extension) and Phase 4 (Ivy).
**Source:** the owner's own product Portify, at `C:\Users\Larry\Desktop\project_star\portify` (read only, never changed). Portify is a Laravel + Next.js platform for Canadian immigration consultants. Its extension fills government forms (Job Bank, LMIA Online, IRCC) from a case, the same job Iventis's extension does for event platforms.

This file says what Portify does, where to read it, and what Iventis should copy, change or avoid. Nothing here is built yet.

---

## 1. The AI waterfall (for Ivy)

### Where the code is

Portify moved its waterfall into a separate service (`ai-service`) in September–October 2026, and that service's code is not on this machine. The original version, which ran inside Portify, survives in Portify's git history:

| What | Command to read it |
|---|---|
| The loop | `git show "b279702b43^:backend/app/Services/AI/Execution/WaterfallExecutor.php"` |
| Order of keys, cooldown, task routing | `git show "26b288ebd4^:backend/app/Services/AI/Rotation/CredentialResolver.php"` (also `AiKeyCooldownRegistry.php`, `RateLimitClassifier.php`, `TaskRoutingMap.php`) |
| Benching a key after a 429 | `git show "26b288ebd4^:backend/app/Services/AI/Providers/CooldownAwareAdapter.php"` |
| One adapter per provider, schema repair | `git show "b279702b43^:backend/app/Services/AI/Providers/AbstractAIProviderAdapter.php"` (+ `GeminiAdapter.php`, `GroqAdapter.php`, `OpenAIAdapter.php`, `ClaudeAdapter.php`, `GrokAdapter.php`, `OpenAICompatibleAdapter.php`) |
| The design of the shared service | `docs/plans/ai-service-2026-09-19/` (S2 keys, S3 core, S4 bench, S5 usage ledger) |
| Prompts as files | `backend/resources/ai-tasks/README.md` and the folders beside it |

### How it works

1. **A list of keys, in order.** Each row: provider, model, label, tier (`free` or `paid`), order, encrypted API key, timeout, enabled, and the last test result. Keys are never returned by any endpoint, logged or put in an error message.
2. **Walk the list.** Try each key in order; the first answer wins. Every try is recorded (provider, model, success or failure, time taken, tokens in and out, the error). If every key fails, throw one error (`AllProvidersFailedException`) carrying each provider's reason.
3. **A time budget for the whole call.** The walk stops when the budget is spent. Time is held back for the paid "last resort" key at the end of the list, and each provider's timeout is cut so that one slow provider can't use up the budget.
4. **The bench (cooldown).** When a provider answers "rate limited" (HTTP 429, or words such as `quota`, `resource_exhausted`, `too many requests`), that key is benched. The bench length comes from what the provider said: `Retry-After`, Gemini's `RetryInfo`, or text like "Please retry in 3.88s". Only when the provider gives nothing does it fall back to 15 minutes. Benched keys move to the back of the list; they are never removed, so a stale bench can't leave the list empty. A successful answer clears the bench.
5. **Routing per task.** A task (for example `translate.message`) can name its preferred provider and model order. **Sensitive tasks** (client documents, identity data) only use `paid` keys whose provider doesn't train on inputs. Free providers never see them.
6. **JSON with one repair.** In JSON mode, a reply that doesn't match the expected shape gets one repair attempt on the same provider. A reply the caller rejects counts as a failed attempt, and the walk moves on.
7. **Every caller has a plain fallback.** All 17 callers catch "all providers failed" and do something that needs no AI (a template, a simpler answer, "Ivy can't help right now"). A kill switch makes every call behave that way at once.
8. **"Is AI set up?" is not "Is AI working?".** A single function answers whether AI is configured (show the button or not). Whether a provider is up right now is left to the call itself; otherwise a busy provider would hide features.
9. **Prompts are files, not code.** One Markdown file per task: front matter (`key`, `mode` text/json, `required_keys`, `sensitive`), then `## System`, `## Prompt` with `{{variables}}`, and optionally a `## Schema`. The code sends the task key and its variables. A missing variable is refused before anything is spent.
10. **Spend controls, three kinds:** a rate limit per minute (stops a runaway loop), a soft cap that only alerts, and a hard cap that refuses with `over_budget`. "Over budget" is never reported as "providers down", because the fixes are opposite.
11. **One house style, applied in one place**, and only to conversational tasks: never on data extraction, where it wastes tokens and fights the JSON.

### What Iventis should do

- **Build it inside Iventis first** (`backend/src/ai/`), with the same shape: credentials table, executor, adapters, bench, task files, usage table. Portify moved to a separate service because three products shared the same free keys; Iventis is one product. Keep the boundary clean (callers only use `runTask(key, vars)` and handle one "AI unavailable" error), so it can move to a service later.
- **Copy:** the ordered walk, the attempt trail, the budget with a paid reserve, the bench reading the provider's own retry time, benched-last-not-removed, the sensitive-task rule, prompts as Markdown task files, one repair try, a plain fallback for every caller, the kill switch, the usage table with soft and hard caps.
- **Keep the bench in Postgres**, not Redis (Iventis has no Redis; rate limits already live in Postgres). A `ai_key_bench (credential_id, until, source)` row does the job.
- **Change:** start with 2–3 providers (for example Gemini and Groq free tiers, then a paid last resort), not nine adapters. Write the tests with a stand-in server, as for Paystack.
- **Avoid:** Portify's size. Its AI assistant grew to hundreds of feature switches and a 1,357-line capabilities document. Ivy should start with the Phase 4 list in `PLAN.md` and grow from there.
- **To decide with the owner:** whose keys Ivy uses. Paystack and Brevo are the organiser's own accounts; for AI, Portify holds the keys centrally (the platform pays). The proposal is that Iventis holds the keys, with a spend cap per workspace.

## 2. The browser extension (for Phase 2)

### Where the code is

`portify/browser-extension/`: Chrome Manifest V3, TypeScript, Vite with `@crxjs/vite-plugin`, Vitest with jsdom. Start with `README.md`, `manifest.json` and `src/boards/board-module.ts`.

### How it works

1. **One "board" module per website** (`src/boards/<site>/`), registered in `src/boards/registry.ts` and chosen by matching the page's host. A board has:
   - `id`, `hostMatch` (a regular expression on the host), `mapVersion` (a date string, changed whenever the map changes);
   - `detectPage(doc)`: which step of the site's form this is, usually from the page heading ("Step 4: Job details" → `04-job-details`);
   - `fieldMap`: a **declarative list of rules**, one per field (see below);
   - `extractSuccess(doc)`: once the site shows "posting created", reads the new listing's address, date and status, which are sent back to Portify;
   - `driftBaseline`: a committed snapshot of what the form looked like when the map was made.
2. **A field rule** says: which Portify value (`sourceField`, dotted paths allowed), on which page, found how (`selector` or `labelPattern`), what kind of control (`text`, `textarea`, `select`, `radio`, `checkbox`, `date`, `richtext`, `combobox`), and how to turn the value into what the site accepts (`transform`). Extras: pick a dropdown option by its value or its visible text; pick the only option when there is just one; wait for a field that appears after another answer; fill a fixed value when the case has none.
3. **Filling is stateless and repeatable.** On every page load the content script finds the page and fills it again from the map; filling twice changes nothing. One bad field never stops the others. The result is a **fill report**: filled (field, value), missing (field, reason, the value it tried), skipped. The panel shows it so the person knows what to check.
4. **Setting values the site notices:** after setting a value, fire `input` and `change` events. Sites built with React need the browser's own value setter (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set`), not `el.value = …`. Custom dropdowns are opened with real mouse events, then the extension waits for the menu and clicks the option. Rich-text editors need their own handling.
5. **Never submits.** The person reviews and presses the site's own Publish button. The extension never handles the platform's password.
6. **Drift detection.** Before filling, the extension takes a "fingerprint" of the form (each mapped field present or not, its kind, its label, and the number of controls) and compares it with the committed baseline. Ids and class names that change on every deploy are ignored. A small change is a warning; a **major** change (a label or kind changed, or more than a third of the fields gone) **blocks the fill**, because answers in the wrong boxes are worse than empty boxes.
7. **The recorder makes maps from reality.** A person walks through the site's form once with recording on; each page's controls (and the values typed, with passwords, files and secret-looking values removed) are saved in extension storage across page loads and exported as JSON. That capture is the source of the field map and the baseline: no selector is invented.
8. **Connecting the extension to the account:** the web app makes a random 64-character token and keeps only its SHA-256 hash (with a label, last used, revoked). The web page hands the token to the extension with `window.postMessage`; a content script that only runs on the app's own address checks the message's origin strictly and passes the token to the service worker. Every API call sends `Authorization: Bearer <token>`. Tokens are listed and revoked in the app.
9. **The API for the extension** lives under `/api/v1/extension/*`, behind the token check and a rate limit: a queue of what still needs posting, the data for one case, "record the posting" (the listing's address, date and status), and screenshots as evidence.
10. **UI:** a side panel (the main working view), a popup (connect, queue, progress) and an options page. Permissions are kept small; extra hosts are optional permissions the person grants.

### What Iventis should do

- **Same architecture, one board per event platform:** `eventbrite`, then `event.io`, then Luma, Meetup and others. The Iventis event (title, dates, venue, description, tickets) is the "case".
- **Map from real captures.** Build the recorder early, record the create-event flow of Eventbrite and Event.io in a real (test) organiser account, and write each field map and baseline from those captures.
- **Copy:** the board contract, declarative rules with transforms, stateless filling with a fill report, never submitting, drift detection that blocks a bad fill, the hashed and revocable token handed over by `postMessage`, the `/api/v1/extension/*` API, and writing the listing's address back (this feeds the Platform sync page and `listings`).
- **Change:** `PLAN.md` says field maps should come from the API as data, so a changed form can be fixed without a Chrome Web Store review. Portify ships its maps inside the extension, because its transforms are code. A middle way for Iventis: selectors, labels and option matches as JSON from the API, with a small fixed set of named transforms (`date`, `time`, `money`, `plain-text`, …) inside the extension.
- **Prefer an official API** where one exists. Eventbrite has a public API with OAuth (create events, ticket classes, read attendees); the extension is for platforms without one, or for the parts their API doesn't cover.

## 3. Porter, Portify's AI assistant

`portify/docs/porter/` (start with `README.md` and section 0 of `PORTER_CAPABILITIES.md`).

Worth copying for Ivy:
- **One chat loop that uses tools.** The model calls tools (search knowledge, read this page's records, run a data question, propose an action) instead of many hand-written routers. Portify measured it: 91 of 93 test questions right, against 77 for the old routers.
- **Who is asking comes from a signed, short-lived token**, never from what the model passes to a tool. Every tool checks permission again on each call, and answers are filtered by the asker's role.
- **The model never makes a change itself.** It proposes one on a confirmation card (before → after, a reason), and the person clicks to run it. That fits Ivy's "Apply to the builder".
- **Honest failure:** when AI can't be reached, the reply says so plainly. Never an error page, never an invented answer.
- **Measure it:** a fixed set of real questions per role (`ai:eval`), run before and after each change.
- **A living capabilities document** with a "Known gaps" list, updated in the same change as the feature.
- **Important figures in bold** in chat answers (counts, amounts, dates, names), but never in emails or JSON.

Avoid: the sheer number of switches (each feature behind its own on/off gate, ON in test and OFF in production) and Porter acting as an operations console. Iventis doesn't need either yet.

## 4. Questions for the owner before Phase 2 and Ivy

**Answered 2026-12-22** (see D-62 to D-65): no platform APIs, record each site in a real account (owner provides Eventbrite), plug-and-play site packs; Ivy uses Portify's ten providers with Iventis's keys, a free plan then the paid plan; build guides document everything, including the extension's UI. Still open: question 1 (Event.io's address and an account).

1. **Event.io:** which website is it exactly (address)? Is there a test organiser account we can record the create-event flow in?
2. **Eventbrite:** use its official API (OAuth, organiser connects their Eventbrite account) for creating events and pulling attendees, and the extension only for what the API can't do?
3. **Ivy's keys:** held by Iventis (platform pays, spend cap per workspace) or each organiser's own keys?
4. **Ivy's providers:** the same set as Portify's (Gemini, Groq, OpenAI, Claude, Grok…) or a smaller start?
