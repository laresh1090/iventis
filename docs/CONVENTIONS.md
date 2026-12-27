# Conventions

## Code

- **Language:** TypeScript everywhere, with `strict` on. No `any` without a comment explaining why.
- **File names:** `kebab-case.ts` for modules, `PascalCase.tsx` for React components.
- **Database:** tables and columns in `snake_case`; TypeScript in `camelCase` (Drizzle maps between them).
- **Ids:** text ids with a prefix per table (`evt_...`, `usr_...`), so a stray id in a log tells you what it is.
- **Validation:** Zod schemas live in `backend/src/schemas` (D-22). Never trust input that has not passed one.
- **API routes:** describe the route with `defineEndpoint` in `backend/src/api/endpoints/`, put the logic in a service in `backend/src/services/`, and keep the route file to a `handle(...)` call (D-20).
- **TypeScript in the backend:** only erasable syntax (`erasableSyntaxOnly`): no `enum`, no `namespace`, no `constructor(private x)` shortcuts.
- **Timestamps:** new tables use `timestamp({ withTimezone: true, precision: 3 })`; API responses send dates as ISO strings.
- **Errors:** throw an `AppError` from services, usually through the `errors` shortcuts (`errors.notFound(code, message)`). The API wrapper turns it into the standard error JSON. Never leak stack traces to clients.
- **Secrets:** only in environment variables. Read them through `src/env.ts`, which checks they exist at startup.
- **Tests:** in `backend/tests/*.test.ts`, run with `npm test` against `iventis_test` (D-23).
  - Vitest for services and schemas;
  - Playwright for end-to-end flows;
  - every bug fix gets a test that fails without the fix.
- **Commits:** short imperative subject (`Add event service`), one logical change per commit.

## Build guides (`docs/build/NN-name.md`)

Every guide uses this template so readers always know where to look:

```markdown
# NN. Title

**Goal:** one sentence on what exists after this guide.
**Time:** rough estimate.
**Before you start:** which earlier guides must be done.

## What you will build
Short explanation and a diagram if it helps.

## Steps
### Step 1: ...
Why: one or two sentences.
Run (in folder `frontend/`):
    npm install --workspace backend ...
Create file `frontend/src/...` with this content:
    (full file content: never "..." or "the rest stays the same")
Check: what to run or open, and exactly what you should see.

## Verify the whole guide
A short checklist that proves everything works.

## Troubleshooting
Errors people actually hit, and how to fix them.

## Versions used
Exact package versions installed in this guide.
```

Rules:
- Show **full file contents** the first time a file appears. Later changes show the full changed function with clear "find this / replace with" instructions.
- Every command names the folder it runs in.
- Windows first (our machines), with macOS/Linux differences noted where commands differ.

## Shared code and server pages (added with guide 07)
- `backend/src/shared/` is for rules the browser also runs. No database, no `node:` imports, no secrets: anything in it ends up in the browser bundle.
- Ids for our own tables come from `newId(prefix)` in `backend/src/lib/id.ts`; add a new prefix to its type when a new table needs one.
- A server page that needs the workspace calls `requireWorkspace()` (frontend/src/lib/workspace.ts) **inside a `<Suspense>`** and then calls service functions directly, never its own API over HTTP.
- Money is always minor units (`price_minor`), times are always UTC in the database and shown in the event's own time zone.

## Browser calls and lists (added with guide 08)
- Client components call the API with `api()` from `frontend/src/lib/api.ts`; it throws `ApiError` whose `message` can be shown as is and whose `fieldErrors` maps a 400's fields to messages.
- Server pages render the first page of a list; the client component takes over for search, filters and "Show more". After a change, call `router.refresh()` so server-rendered numbers update.
- Lists that need "Showing 6 of 412" return `total` next to `data` and `nextCursor`.
- Seed and test emails always end in `.test`.

## Queries, lists and layout (added with guide 09)
- In a subquery, refer to the outer table's column as `` sql`"contacts"."id"` `` (table and column quoted), never `${contacts.id}`: Drizzle prints the latter without the table name inside a select list.
- Never put a JS array straight into a `sql` template; it becomes a row. Use `textArray()` (or Drizzle's own `inArray()` for `in (...)`).
- Lists with numbered pages return `{ data, total, page, pageCount }`; every sort ends with the id so ties stay in order.
- Code used by two services goes into its own module (like `services/people.ts`), not into one of them.
- Header actions stay on one row: put them in a group with `shrink-0` and no wrapping, let the title wrap instead, and hide button labels on phones (`sr-only sm:not-sr-only`) if they don't fit.
- A horizontal scroll box must be positioned (`.iv-scroll` is), or absolutely positioned children such as `sr-only` labels make the whole page scroll sideways.

## Offline-capable writes and clocks (added with guide 10)
- A write a phone may have to repeat (scans, and later anything sent from a queue) carries a client-made key; the server stores it with a unique index and answers a known key from stored data without changing anything.
- When the order of events matters, use the time the device recorded, clamped to the server's "now", and let one conditional `UPDATE` decide ("first scan wins"), not "read, then write".
- "Changes since" endpoints return `asOf` (taken before the query) and re-send a few seconds of overlap; the client merges by id.
- Never call `Date.now()` while rendering a React component (lint rule `react-hooks/purity`); use a time the server sent (the check-in stats carry `now`) or set state from a timer.
- Secrets that a device must check offline are sent as fingerprints (SHA-256), never as the secret itself.
- Prefer packages with no dependencies for small jobs; after installing any package, run one test file before and after to catch a broken install early.
