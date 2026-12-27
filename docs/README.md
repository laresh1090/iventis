# Iventis build documentation

This folder explains how to build every part of Iventis **except the frontend UI**: the backend and API, the database, background jobs, the browser extension, Ivy (the AI assistant), integrations and deployment.

It is written for an early-career (junior) developer. If you follow these documents in order, you should be able to rebuild everything from an empty computer and end up with exactly the same result. If something here is wrong, unclear or out of date, that is a bug in the docs: fix it in the same change as the code.

> The frontend (the Next.js pages ported from the original HTML design) is not covered step by step. Treat it as existing code. These docs explain how the backend connects to it.

---

## How to read this folder

Read in this order:

| # | File | What it gives you |
|---|------|-------------------|
| 1 | [PLAN.md](PLAN.md) | The whole roadmap: phases, what each delivers, how we know it is done |
| 2 | [ARCHITECTURE.md](ARCHITECTURE.md) | How the pieces fit together: folders, request flow, data model, API rules, extension design |
| 3 | [DECISIONS.md](DECISIONS.md) | Why we chose each tool, and what we rejected |
| 4 | [setup/01-prerequisites.md](setup/01-prerequisites.md) | Everything to install and every account to create before writing code |
| 5 | [CONVENTIONS.md](CONVENTIONS.md) | Coding rules, naming, and the template every build guide follows |
| 6 | `build/`: [01 Repository and Git](build/01-repository-and-git.md), [02 Local PostgreSQL](build/02-local-postgres.md), [03 Workspace and backend](build/03-workspace-and-backend.md), [04 Login, workspaces and roles](build/04-login-workspaces-roles.md), [05 API foundation](build/05-api-foundation.md), [06 Demo data, tests and CI](build/06-seed-tests-ci.md), [07 Events](build/07-events.md), [08 Guests](build/08-guests.md), [09 Contacts](build/09-contacts.md), [10 Check-in](build/10-checkin.md), [11 Dashboard and guest actions](build/11-dashboard-and-guest-actions.md), [12 Pictures, speakers, sale dates and workspace defaults](build/12-uploads-speakers-sale-dates.md), [13 Event pages](build/13-event-pages.md), [14 Paid tickets with Paystack](build/14-paystack-payments.md), [15 Site packs and the extension API](build/15-site-packs-and-extension-api.md), [16 The browser extension](build/16-browser-extension.md), [17 Reading guests back from the platforms](build/17-reading-guests-back.md), [18 Eventbrite](build/18-eventbrite.md), [19 Registrations from your own website or form](build/19-own-websites-and-forms.md), [20 The Sync page, made real](build/20-sync-page.md), [21 Cover pictures on the platforms](build/21-cover-pictures.md), [22 Nightly checks of the platforms' forms](build/22-nightly-checks.md), [23 Ivy's insight engine](build/23-ivy-insight-engine.md), [24 Ivy's AI waterfall](build/24-ivy-ai-waterfall.md), [25 Ask Ivy](build/25-ask-ivy.md), [26 Plan with Ivy and Write with Ivy](build/26-plan-and-write-with-ivy.md), [27 Ivy watches and the 60-second debrief](build/27-ivy-watches-and-debrief.md), [28 Sending email: Brevo, the job queue and unsubscribes](build/28-email-sending.md) | Step-by-step build guides, one per piece of work, numbered in build order (added as we build) |
| 7 | `research/`: [01 What we learn from Portify](research/01-portify-lessons.md), [02 What makes Ivy hard to copy](research/02-ivy-uniqueness.md) | Notes from studying reference code before a phase starts (AI waterfall, browser extension, Porter), and design briefs (Ivy) |
| 8 | [BUILD-LOG.md](BUILD-LOG.md) | A dated diary of what was built, in what order, and which guide covers it |

## Folder layout

```
docs/
  README.md          you are here
  PLAN.md            roadmap and phases
  ARCHITECTURE.md    system design
  DECISIONS.md       decision records (why X, not Y)
  CONVENTIONS.md     code and documentation rules
  BUILD-LOG.md       running diary of the build
  setup/             one-time machine and account setup
  build/             step-by-step guides, e.g. build/01-monorepo.md
  reference/         look-up material: env vars, API endpoints, database tables, glossary
```

## Rules for keeping these docs correct

1. **Docs change in the same step as the code.** A feature is not finished until its guide is written.
2. **Write down real versions.** After installing anything, copy the exact version from `package.json` or the command output. Never write "latest".
3. **Every command is copy-pasteable** and says which folder to run it in.
4. **Every step ends with a check**: a command to run or a page to open, and what you should see.
5. **Explain why, not only what.** One or two sentences is enough.
6. **No secrets in docs.** Show the variable name and where to get its value, never the value itself.
