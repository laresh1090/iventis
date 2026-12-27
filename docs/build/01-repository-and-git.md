# 01. Repository and Git setup

**Goal:** the project folder is a Git repository with the right folder layout and ignore rules, pushed to GitHub.
**Time:** about 20 minutes.
**Before you start:** [setup/01-prerequisites.md](../setup/01-prerequisites.md) is done (Node, Git, VS Code installed).

## What you will build

```
iventis/                  ← Git repository root
  .gitignore              ← what Git never tracks (see Step 3)
  frontend/               ← Next.js app (UI now, API from Phase 0)
  backend/                ← backend package (guide 03)
  extension/ packages/    ← added in later guides
  package.json, package-lock.json, .env.example   ← workspace root files (guide 03)
  docs/                   ← this documentation
  *.html, assets/         ← the original static site the app was rebuilt from
  storage/                ← uploaded files in development (demo covers)
```

Remote repository: `https://github.com/laresh1090/iventis.git` (branch `main`).

---

## Step 1: Check your Git identity

Why: every commit records an author. It must be the project owner's account.

Run (any folder):
```
git config --global user.name
git config --global user.email
```
Check: you see the GitHub username and email of the account that owns the repository (on the reference machine, `laresh1090`). If they are empty or wrong, set them:
```
git config --global user.name "your-github-username"
git config --global user.email "your-github-email"
```

## Step 2: Create the repository

Run (in the `iventis` folder):
```
git init -b main
```
Why `-b main`: the default branch is called `main`, matching GitHub.

Check: `git status` prints `On branch main`.

> If a folder inside (for example `frontend/`) already contains its own `.git` folder (create-next-app makes one), delete that inner `.git` folder first. Otherwise Git treats the folder as a separate repository and will not track its files.

## Step 3: Create the `.gitignore`

Why: it tells Git which files never to track. Our rules:
- **The whole project folder is tracked**: `frontend/`, `backend/`, `extension/`, `packages/`, `docs/`, the original HTML site and its `assets/`, and `storage/` (the demo uploads).
- **Never committed:** dependencies (`node_modules/`), build output, secrets (`.env`; only `.env.example` is shared), local database data and logs.
- **Not part of the project:** `web/` (an unused starter app with its own Git history) and `docs.zip` (an old copy of the docs).
- **Personal tool files stay local.** Files that editors or coding assistants create for themselves (for example `frontend/AGENTS.md`, which `next dev` and `next build` create automatically) are listed in `.git/info/exclude`, Git's private ignore list that is never pushed. Add any such files your own tools create there, not to `.gitignore`.

Create the file `iventis/.gitignore` with exactly this content:

```gitignore
# --- Not part of the project ---
/web/
/docs.zip

# dependencies
node_modules/
.pnp
.pnp.*
.yarn/

# build output
.next/
out/
build/
!/docs/build/
dist/
.output/
.wxt/
coverage/
*.tsbuildinfo
next-env.d.ts

# secrets and local settings
.env
.env.*
!.env.example
*.pem
.vercel/

# local database data
.pgdata/

# logs and OS files
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.pnpm-debug.log*
.DS_Store
Thumbs.db
.vscode/
.idea/
```

Then add `AGENTS.md`, and the files of any other tools you use, to `.git/info/exclude` (one name per line).

How the whitelist works: `/*` ignores every file and folder at the root, and each `!/name/` line un-ignores one folder. **When you add a new top-level folder that belongs in the repository, add a `!/folder-name/` line**, or Git will silently ignore it.

Check (in `iventis`):
```
git status --short
```
You should only see paths inside the whitelisted folders and root files. You must **not** see `.gitignore`, `docs/`, any `README.md`, `AGENTS.md`, `node_modules`, `.next`, `.env` files, or the `*.html` design files.

## Step 4: Name the frontend package

Why: create-next-app names the package after its folder. We use a clear name.

In `frontend/package.json`, line 2 must read:
```json
  "name": "iventis-frontend",
```
In `frontend/package-lock.json`, the first two `"name"` entries (near the top) must read `"iventis-frontend"` as well.

## Step 5: Check the app builds

Why: never commit a broken build.

Run (in `frontend/`):
```
npm ci
npx next build
```
`npm ci` installs the exact package versions from `package-lock.json`. It takes a few minutes the first time.

Check: the output ends with `✓ Generating static pages ... (24/24)` and a route table with no errors.

## Step 6: Review what will be committed

Run (in `iventis`):
```
git add -A
git status --short
```
Read the list. It must never contain an `.env` file, `node_modules`, `.next`, `web/` or a personal tool file such as `AGENTS.md`. Also search the staged changes for attribution lines that must not be published:
```
git diff --cached | grep -iE "co-authored|generated with"
```
Check: the second command prints nothing.

## Step 7: Commit

Run (in `iventis`):
```
git commit -m "Initial commit: Next.js frontend and build documentation"
```
Rule: commit messages describe the change only. No "generated by" lines and no co-author trailers.

Check: `git log --format="%an <%ae> | %s"` shows one commit, authored by the owner's account.

## Step 8: Connect GitHub and push

Run (in `iventis`):
```
git remote add origin https://github.com/laresh1090/iventis.git
git push -u origin main
```
The first push may open a browser window to sign in to GitHub. Sign in with the owner's account.

Check: the output ends with `* [new branch] main -> main`. Then confirm what is on GitHub:
```
git ls-tree -r --name-only origin/main | grep -iE "agents\.md|\.env$|node_modules|^web/"
```
This must print nothing.

## Verify the whole guide
- [ ] `git status` is clean after the push
- [ ] GitHub shows the project folders, `docs/` and the original HTML site
- [ ] No `AGENTS.md`, `.env`, `node_modules` or `web/` on GitHub
- [ ] `npx next build` passes in `frontend/`

## Troubleshooting
- **`warning: LF will be replaced by CRLF`:** harmless on Windows. Git stores files with LF line endings and shows them with CRLF locally.
- **A new folder doesn't show in `git status`:** add `!/folder-name/` to the whitelist at the top of `.gitignore`.
- **Renaming a folder fails with "Access denied" or "being used by another process":** VS Code or a running `next dev` is holding files open. Close them, or copy the folder without `node_modules` and `.next`, then run `npm ci` in the copy.
- **Push asks for a password and rejects it:** GitHub no longer accepts account passwords for Git. Use the browser sign-in window, or create a personal access token in GitHub Settings → Developer settings.

## Versions used
- Git 2.39.1 (Windows)
- Node.js 24.12.0, npm 11.6.2
- Next.js 16.5.3, React 19.3.1
