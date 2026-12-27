# 01. Prerequisites: tools and accounts

**Goal:** your computer has every tool needed to build Iventis, and you have every account the build uses.
**Time:** about 1 hour.
**Before you start:** nothing.

The versions below are the ones on the reference build machine (Windows 10). Newer patch versions (the last number) are fine. If a major version differs (the first number), install the listed one.

---

## Step 1: Install Node.js
Why: Next.js, the API and the extension all run on Node.js.

1. Go to https://nodejs.org and download the installer for **Node.js 24** (LTS).
2. Run it, accepting the defaults. Keep "Add to PATH" ticked.
3. Close and reopen your terminal.

Check (any folder):
```
node -v
```
You should see `v24.12.0` or a later `v24.x`.

## Step 2: Check npm
Why: npm installs every package for the whole project. It comes with Node.js; we use npm workspaces (decision D-14), so no other package manager is needed.

Check (any folder):
```
npm -v
```
You should see `11.6.2` or a later `11.x`.

## Step 3: Install Git
Why: version control. Every change is saved and can be undone.

1. Download from https://git-scm.com and install with the default options. On Windows this also installs **Git Bash**, which we use for the shell commands in these guides.
2. Tell Git who you are (any folder):
   ```
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```
Check: `git --version` prints `git version 2.39` or later.

## Step 4: Install VS Code and extensions
Install VS Code from https://code.visualstudio.com, then these extensions (Extensions panel, search by name):
- **ESLint** (Microsoft): shows lint errors as you type
- **Tailwind CSS IntelliSense** (Tailwind Labs): class name autocomplete
- **Prettier** (Prettier): formatting
- **DotENV**: highlights `.env` files

## Step 5: Install Google Chrome
Why: we develop and test the extension in Chrome first. Install from https://www.google.com/chrome.

## Step 6: Create accounts
Create these accounts (all have free tiers). Use the team email, not a personal one. **Do not paste any keys into the docs.** Keys go into `.env.local` files, which Git ignores; guide 02 shows how.

| Service | Used for | Sign up at | Needed from phase |
|---------|----------|-----------|-------------------|
| PostgreSQL 17 | Local database (installed on your computer, see build guide 02) | postgresql.org/download | 0 |
| GitHub | Code hosting, CI | github.com | 0 |
| Vercel | Hosting the app | vercel.com (sign in with GitHub) | 0 |
| Google Cloud | "Sign in with Google" | console.cloud.google.com | 0 |
| Resend | Sending email | resend.com | 0 (magic links) |
| Sentry | Error tracking | sentry.io | 0 |
| Cloudflare | File storage (R2) | cloudflare.com | 1 |
| Inngest | Background jobs | inngest.com | 3 |
| AI model provider | Ivy (chosen in Phase 4) | provider console | 4 |
| Paystack / Stripe | Payments (if PLAN Q1 = yes) | paystack.com / stripe.com | 1 |
| Eventbrite developer | Eventbrite API | eventbrite.com/platform | 2 |
| Chrome Web Store developer | Publishing the extension (one-time US$5 fee) | chrome.google.com/webstore/devconsole | 6 |

## Verify this guide
- [ ] `node -v` shows v24.x
- [ ] `npm -v` shows 11.x
- [ ] `git --version` works
- [ ] VS Code has the four extensions
- [ ] Accounts exist for the services needed in Phase 0

## Versions used (reference machine)
- Node.js 24.12.0
- npm 11.6.2
- Git 2.39.1 (Windows)
