# 21. Cover pictures on the platforms

**Goal:** when the extension lists an event, it also puts the event's **cover picture** into the platform's upload box. Until now the organiser uploaded it by hand on every platform, and the Sync page's field map showed "Cover picture: Not yet".

What the organiser sees: on the step with the image box, the picture appears in the box with a green outline like the other boxes, and the on-page panel counts it ("Details: 3 boxes filled"). Pressing **Fill again** never uploads it a second time. If the picture can't be had, the box is listed to check: "Iventis couldn't get the picture to upload. Add it yourself."

**How it works, in one picture:**

```
listing source: event.coverUrl  (an Iventis address: /api/v1/files/<id> or /covers/<name>)
      │
filler (on the platform's page) ── "filler:file" {url} ──▶ service worker
      │                                                    fetches it (only from the Iventis app, only images, ≤ 10 MB)
      │◀────────────────── { name, type, base64 } ─────────┘
      ▼
new File(...) → rule kind "file" → setFile(): input.files = DataTransfer.files, then input + change
                                       (or dragenter/dragover/drop on a drop zone without an input)
```

Why the service worker downloads it, not the page: the filler runs inside the platform's page (eventbrite.com). A fetch from there to Iventis is a cross-site request the browser blocks (CORS). The service worker has permission for the Iventis app.

Why `DataTransfer`: a page script can't type a file name into an `<input type=file>`. The only way is to build a `FileList` with `new DataTransfer()`, add the `File`, and assign `input.files`. Platforms then see exactly what they see when a person picks a file: a `change` event with `input.files[0]`.

**Time:** half a day, plus recording each platform's upload box.

**Before you start:** guides 15 to 20 are done.

**Decisions:** none new (D-63: what a platform takes is data in its pack).

---

## Part A: covers the extension can download

An event's `cover` column holds one of three things (see `frontend/src/lib/covers.ts`):

| Stored value | What it is | Address sent to the extension |
|---|---|---|
| `file:fil_<20 chars>` | a picture the organiser uploaded | `<APP_URL>/api/v1/files/fil_…` (public, guide 12) |
| `library:<name>` | a picture from Iventis's cover library | `<APP_URL>/covers/<name>` (new, A2) |
| `https://…` | an address given directly | itself |

Before this guide only the first and third were sent, so every event using a library picture (all the demo events) sent no cover.

### A1. `coverAddress` in `backend/src/services/extension.ts`

Add it above `textToHtml`, and use it in `listingSource` (replacing the old one-line `const cover = …`):

```ts
// backend/src/services/extension.ts (part)

/**
 * Where the extension can download an event's cover from, to put it on a
 * platform: an uploaded picture (/api/v1/files/<id>), a library picture
 * (/covers/<name>, which redirects to the built image), or the https address
 * it was given. Null when the event has none.
 */
export function coverAddress(cover: string | null): string | null {
  const uploaded = refToUrl(cover);
  if (uploaded) return appUrl(uploaded);
  const library = /^library:([a-z0-9-]{1,40})$/.exec(cover ?? "");
  if (library) return appUrl(`/covers/${library[1]}`);
  return cover?.startsWith("https://") ? cover : null;
}
```

```ts
  const cover = coverAddress(event.cover);
```

The library name is checked (`[a-z0-9-]{1,40}`), so a stored value like `library:../etc` sends nothing.

Add a test at the end of `backend/tests/extension.test.ts`:

```ts
// backend/tests/extension.test.ts (part)
describe("the cover sent to platforms", () => {
  it("is an address the extension can download: uploaded, from the library, or the https address given", () => {
    expect(ext.coverAddress("file:fil_abcdefghij0123456789")).toMatch(/\/api\/v1\/files\/fil_abcdefghij0123456789$/);
    expect(ext.coverAddress("library:meetup-audience")).toMatch(/\/covers\/meetup-audience$/);
    expect(ext.coverAddress("https://images.example.com/cover.jpg")).toBe("https://images.example.com/cover.jpg");
    expect(ext.coverAddress("http://insecure.example.com/x.jpg")).toBeNull();
    expect(ext.coverAddress("library:../etc")).toBeNull();
    expect(ext.coverAddress(null)).toBeNull();
  });
});
```

A file id must have exactly 20 characters after `fil_` (`FILE_REF_RE` in `schemas/file.ts`); a shorter one isn't a file reference.

### A2. `/covers/<name>`: a fixed address for library pictures

Library pictures are imported images (`@/assets/images/…`). Next.js builds them to `/_next/static/media/<name>.<hash>.jpg`, and the hash changes when the file does, so the backend can't know the address. This route gives each a fixed address and redirects to the built file:

```ts
// frontend/src/app/covers/[name]/route.ts
/**
 * GET /covers/<name>: a picture from the cover library ("library:<name>" on an
 * event), at an address that never changes. The pictures themselves are
 * built by Next.js under /_next/static/media/<name>.<hash>.jpg, whose hash
 * changes when the file does, so this redirects there.
 *
 * Used when the extension puts an event's cover on another platform (the
 * listing source's coverUrl, services/extension.ts): the backend can't know
 * the built file's hashed name, but it knows this address.
 */
import { COVER_LIBRARY } from "@/lib/covers";

export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const image = Object.hasOwn(COVER_LIBRARY, name) ? COVER_LIBRARY[name] : undefined;
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(null, {
    status: 307,
    headers: { location: new URL(image.src, request.url).toString(), "cache-control": "public, max-age=3600" },
  });
}
```

- `Object.hasOwn` and not `name in COVER_LIBRARY`: so `/covers/constructor` is a 404, not a crash.
- No login needed. `frontend/src/proxy.ts` only protects the app's own pages (`APP_PATHS`), and the pictures are public anyway.

**Check:** open http://localhost:3000/covers/keynote-screen. The browser lands on `/_next/static/media/keynote-screen.<hash>.jpg` and shows the picture. `/covers/nope` is "Not found".

---

## Part B: the engine (`@iventis/site-pack` and the extension)

### B1. The kind and the reason

In `packages/site-pack/src/schema.ts`, add to `INPUT_KINDS` after `"tags"`:

```ts
  "file", // an upload box (a picture): the value is an address the extension downloads (event.coverUrl), then gives to the <input type=file> (or drops on the box). May be hidden, as upload inputs usually are
```

In `packages/site-pack/src/reasons.ts`, add to `CHECK_REASONS` before `"changed"`:

```ts
  "file-unavailable": "Iventis couldn't get the picture to upload. Add it yourself.",
```

In `packages/site-pack/src/recording.ts`, so the recorder's draft packs pick upload boxes up:
- in `FILLABLE`, add `file: "file"`;
- at the end of `GUESSES`, add `{ label: /image|photo|picture|cover|banner|flyer/i, source: "event.coverUrl" }`.

### B2. `setFile` in `extension/src/engine/set-value.ts`

Add it just above `setSelect`:

```ts
// extension/src/engine/set-value.ts (part)
/**
 * An upload box: gives it `file` as if the organiser had chosen it.
 *   - an <input type=file> (the box itself, or one inside it): its files are
 *     set through a DataTransfer (the only way a page script can), then
 *     input and change fire, which is what the platform listens to;
 *   - a drop zone without an input: dragenter, dragover and drop fire with
 *     the file in their dataTransfer.
 * The same file (name and size) is never given twice: uploading is not
 * idempotent on platforms (each change uploads again), so "Fill again" must
 * leave a box that already got it alone.
 */
export async function setFile(el: Element, file: File): Promise<SetResult> {
  const view = el.ownerDocument.defaultView!;
  if (typeof view.DataTransfer !== "function") return "error";
  const input = el instanceof view.HTMLInputElement && el.type === "file" ? el : el.querySelector<HTMLInputElement>("input[type=file]");
  const holder = (input ?? el) as HTMLElement;
  const mark = `${file.name}:${file.size}`;
  const current = input?.files?.[0];
  if (holder.dataset.iventisFile === mark || (current && current.name === file.name && current.size === file.size)) return "ok";
  const dt = new view.DataTransfer();
  dt.items.add(file);
  if (input) {
    if (input.disabled) return "not-visible";
    input.files = dt.files;
    fire(input, "input", "change");
  } else {
    for (const type of ["dragenter", "dragover", "drop"]) {
      const ev = new view.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: dt });
      el.dispatchEvent(ev);
    }
  }
  holder.dataset.iventisFile = mark;
  return "ok";
}
```

Points to understand:
- **Never twice.** Typing the same text into a box twice changes nothing, but every `change` on an upload box uploads again. So `setFile` marks the box (`data-iventis-file="name:size"`) and returns "ok" without touching a box that already has it, or that already shows a file with the same name and size.
- **No DataTransfer → "error"**: every browser has it; only a test DOM (jsdom) doesn't (see D).
- **A disabled input** reports `not-visible` ("hidden until another answer is given"), like other boxes that aren't switched on yet.
- **The drop zone path** builds plain `Event`s and gives each a `dataTransfer` property. `DragEvent`'s constructor won't take a `DataTransfer` in every browser, and the platform's code only reads `event.dataTransfer.files`.

### B3. `extension/src/engine/fill.ts`

1. Import `setFile`, and add the loader type and a helper under the imports:

   ```ts
   /**
    * Gets a file to upload (the event's cover) from its address, or null when it
    * can't. The page can't fetch from Iventis itself, so the filler asks the
    * service worker (content/filler.ts); tests pass their own.
    */
   export type FileLoader = (url: string) => Promise<File | null>;

   /** Upload inputs are usually hidden (a styled box is shown instead): they count as there when present. */
   const usableBox = (rule: FieldRule, el: Element | null) => (el && (rule.kind === "file" || !isHidden(el)) ? el : null);
   ```

2. `fillOne(doc, rule, value, files?: FileLoader)`. Its first wait becomes `await waitFor(() => usableBox(rule, findControl(doc, rule.find)), rule.waitMs ?? 0)`. Add the case:

   ```ts
       case "file": {
         const file = files ? await files(text).catch(() => null) : null;
         return file ? setFile(el, file) : "file-unavailable";
       }
   ```

3. `fillPage(doc, pack, page, source, observed?, files?: FileLoader)`:
   - the wait in the `later` drift check uses `usableBox` too;
   - pass `files` to `fillOne`;
   - the filled entry's value for a file is `"Picture added"`, not the long address.

### B4. The drift fingerprint (`extension/src/engine/fingerprint.ts`)

A hidden box counts as missing in the fingerprint, which would report drift on every platform whose upload input is hidden. So for file rules:

```ts
      // Upload inputs are usually hidden behind a styled box: there counts as present.
      const present = !!el && (f.kind === "file" || !isHidden(el));
```

`controls()` already counts hidden file inputs in `controlCount`. Record baselines with the input on the page.

### B5. The download (`extension/src/shared/messages.ts`, `background/service-worker.ts`)

In `messages.ts`, add to `ToWorker` after `filler:stop`:

```ts
  /** A file to upload (the event's cover): the service worker downloads it from Iventis, as only it may. */
  | { type: "filler:file"; url: string }
```

and above `ToContent`:

```ts
/** A downloaded file, as it crosses from the service worker to a page (messages carry JSON only). */
export type FileData = { name: string; type: string; base64: string };
```

In `service-worker.ts`:
- import `FileData` with the other message types;
- add `case "filler:file": return downloadForUpload(message.url);` before `case "filler:report":`;
- add at the end of the file:

```ts
// extension/src/background/service-worker.ts (part)
/** Largest picture handed to a platform (platforms take up to about 10 MB; Iventis uploads are smaller). */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Downloads a file a filler wants to upload (the event's cover). Only from
 * the Iventis app itself (pictures are public there, GET /files/{id}), only
 * images, at most 10 MB. Returns null when it can't: the box is then left
 * for the organiser ("file-unavailable").
 */
async function downloadForUpload(url: string): Promise<FileData | null> {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return null;
  }
  if (address.origin !== appOrigin) return null;
  const res = await fetch(address, { credentials: "omit" }).catch(() => null);
  if (!res?.ok) return null;
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!type.startsWith("image/")) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_UPLOAD_BYTES) return null;
  // Base64 in chunks: one String.fromCharCode call can't take millions of arguments.
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const ext = type.split("/")[1]!.replace("jpeg", "jpg").replace(/\+.*$/, "");
  return { name: `event-cover.${ext}`, type, base64: btoa(binary) };
}
```

- **Only from the Iventis app** (`appOrigin`). A pack can name any address in `coverUrl`'s place, and the worker shouldn't fetch arbitrary sites for a page. An https cover from elsewhere is therefore "file-unavailable"; uploaded and library covers, the usual cases, are on the app. The fetch follows the `/covers/<name>` redirect; that stays on the same origin.
- **Base64 in chunks of 32 KB**: `String.fromCharCode(...bytes)` with a whole picture would pass hundreds of thousands of arguments and fail.
- The name is always `event-cover.<ext>`, so platforms show a sensible file name.

### B6. The filler (`extension/src/content/filler.ts`)

- Import `FileData` from `../shared/messages.ts`, and `isHidden` with `findControl`.
- Add the loader, and pass it as `fillPage`'s 6th argument: `fillPage(document, pack, page, source, observed, loadFile)`.

```ts
/** The event's cover, downloaded by the service worker (this page may not fetch from Iventis). */
async function loadFile(url: string): Promise<File | null> {
  const got = await send<FileData | null>({ type: "filler:file", url }).catch(() => null);
  if (!got) return null;
  const bytes = Uint8Array.from(atob(got.base64), (c) => c.charCodeAt(0));
  return new File([bytes], got.name, { type: got.type });
}
```

The green outline and "show me" must point at the box people see, not the hidden input. In `fieldElement`:

```ts
    const el = rule ? findControl(document, rule.find) : null;
    // A hidden upload input: outline (and scroll to) the box people see, its nearest shown parent.
    if (el && rule?.kind === "file" && isHidden(el)) {
      let up = el.parentElement;
      while (up && isHidden(up)) up = up.parentElement;
      return up;
    }
    return el;
```

---

## Part C: the practice platform and its pack

### C1. An image box on the practice platform's Details step

In `extension/scripts/practice-site/app.js`:
- the state gains `cover: null`;
- the Details step gets, after the website box:

  ```js
        <div class="field"><span class="label" id="img-label">Event image</span>
          <label class="dropzone" aria-labelledby="img-label">
            ${state.cover ? `<img src="${state.cover.url}" alt="" class="cover"><span>${esc(state.cover.name)} · Change</span>` : "<span>Drag an image here or click to upload (JPG or PNG, up to 10 MB)</span>"}
            <input type="file" accept="image/png,image/jpeg,image/webp" data-key="cover" hidden>
          </label></div>
  ```

- `onChange` starts with `if (el.type === "file") return takeCover(el.files?.[0]);`;
- `wire()` lets the box take a dropped file (`dragover` → `preventDefault`, `drop` → `takeCover(e.dataTransfer?.files?.[0])`);
- publishing sends `cover: { name, size }`.

```ts
// extension/scripts/practice-site/app.js (part)
  // The image box, like a real platform's: a chosen or dropped picture is read
  // and shown; anything that isn't an image is refused.
  function takeCover(file) {
    if (!file || !/^image\//.test(file.type)) return;
    state.cover = { name: file.name, size: file.size, url: URL.createObjectURL(file) };
    render();
  }
```

Styles in `practice-site/index.html` (before `</style>`):

```css
  .dropzone { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; padding: 18px; border: 2px dashed #c9bfae; border-radius: 10px; cursor: pointer; color: #555; font-size: 13px; }
  .dropzone img.cover { max-width: 240px; border-radius: 6px; }
```

In `practice-site.mjs`, the published page shows an object value as `name (size bytes)` instead of `[object Object]`.

### C2. The rule (`backend/site-packs/practice.json`, version 2026-12-23.1)

After the `website` rule:

```json
    {
      "field": "cover",
      "label": "Event image",
      "page": "details",
      "source": "event.coverUrl",
      "kind": "file",
      "find": { "selector": "input[type=file][data-key=cover]", "label": "^Event image" },
      "optional": true,
      "when": { "source": "event.coverUrl", "notEmpty": true }
    }
```

- **`when … notEmpty`**: an event without a cover skips the rule ("Doesn't apply to this event") instead of asking the organiser to check an empty box.
- **`optional`**: a platform that drops its image box (or moves it to another step) doesn't make a check item.

The `details` baseline becomes `controlCount: 3` with a new anchor `{ "field": "cover", "present": true, "kind": "file", "label": null }`. The label is `null` because the box's text changes once a picture is in it. With `null`, only the kind is compared.

Then `npm run packs:sync --workspace backend`, and rebuild the app: a running build has the old schema and skips packs with the new kind (guide 18, troubleshooting).

---

## Part D: tests

`extension/tests/engine.test.ts`:
- the `details` form in `render` gains the same hidden input inside a `label.dropzone`;
- the test page's `onChange` counts an upload only on `change` (one per change, like a platform).

jsdom has no `DataTransfer`, and its `input.files` only takes a real `FileList`, so the new `describe` brings small stand-ins and puts jsdom back afterwards:

```ts
// extension/tests/engine.test.ts (part)
describe("uploading the event's cover", () => {
  // jsdom has no DataTransfer, and its <input type=file> only takes a real FileList: stand-ins, as small as they can be.
  class FakeDataTransfer {
    files: File[] = [];
    items = { add: (f: File) => void this.files.push(f) };
  }
  const filesProp = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "files")!;
  beforeAll(() => {
    Object.assign(window, { DataTransfer: FakeDataTransfer });
    Object.defineProperty(window.HTMLInputElement.prototype, "files", {
      configurable: true,
      get(this: { _files?: File[] }) {
        return this._files ?? [];
      },
      set(this: { _files?: File[] }, v: File[]) {
        this._files = v;
      },
    });
  });
  afterAll(() => {
    Object.defineProperty(window.HTMLInputElement.prototype, "files", filesProp);
    Reflect.deleteProperty(window, "DataTransfer");
  });

  const withCover = { ...source, event: { ...source.event, coverUrl: "http://localhost:3000/api/v1/files/fil_cover" } };
  const picture = () => new File([new Uint8Array(2048)], "event-cover.jpg", { type: "image/jpeg" });

  it("gives the picture to the hidden upload box, once: filling again doesn't upload again", async () => {
    render("details");
    const asked: string[] = [];
    const loader = async (url: string) => (asked.push(url), picture());
    const first = await fillPage(document, pack, page("details"), withCover, undefined, loader);
    expect(first.check).toEqual([]);
    expect(first.filled.find((f) => f.field === "cover")).toEqual({ field: "cover", label: "Event image", value: "Picture added" });
    expect(state).toMatchObject({ cover: "event-cover.jpg", uploads: 1 });
    expect(asked).toEqual(["http://localhost:3000/api/v1/files/fil_cover"]);

    await fillPage(document, pack, page("details"), withCover, undefined, loader);
    expect(state.uploads).toBe(1);
  });

  it("leaves the box to the organiser when the picture can't be had, and skips events without one", async () => {
    render("details");
    const none = await fillPage(document, pack, page("details"), withCover, undefined, async () => null);
    expect(none.check).toEqual([{ field: "cover", label: "Event image", reason: "file-unavailable", attempted: withCover.event.coverUrl }]);
    expect(state.cover).toBeUndefined();

    const noCover = await fillPage(document, pack, page("details"), source, undefined, async () => picture());
    expect(noCover.skipped).toContainEqual({ field: "cover", label: "Event image", reason: "condition" });
  });

  it("drops the picture on a box that has no file input", async () => {
    document.body.innerHTML = `<div class="drop" aria-label="Upload a cover">Drop it here</div>`;
    const dropped: string[] = [];
    document.querySelector(".drop")!.addEventListener("drop", (e) => {
      const dt = (e as Event & { dataTransfer: { files: File[] } }).dataTransfer;
      dropped.push(dt.files[0]!.name);
    });
    const dropPack: SitePack = {
      ...pack,
      pages: [{ id: "media", name: "Media", match: { url: "." } }],
      fields: [{ field: "cover", label: "Cover", page: "media", source: "event.coverUrl", kind: "file", find: { selector: ".drop" } }],
      baseline: {},
    };
    const report = await fillPage(document, dropPack, dropPack.pages[0]!, withCover, undefined, async () => picture());
    expect(report.filled.map((f) => f.field)).toEqual(["cover"]);
    expect(dropped).toEqual(["event-cover.jpg"]);
  });
});

```

**Check:** in `extension/`, `npx vitest run` shows **33** tests; in `packages/site-pack/`, 33; in `backend/`, **198** in 18 files.

---

## Part E: try it

1. `npm run packs:sync --workspace backend`. Then in `frontend/`: stop the app, `npx next build`, `npx next start -p 3000`. Start the practice platform. `npm run build --workspace extension`, then reload the extension.
2. Open the extension on **Lagos Product Summit 2026** (its cover is the library picture `keynote-screen`), and choose **List on Practice platform**.
3. Press **Save and continue** twice. On **Details** you should see:
   - the keynote picture in the Event image box, outlined in green;
   - the panel says "Details: 3 boxes filled", and nothing needs you.
4. Press **Fill again**: nothing changes, and the picture isn't uploaded again.
5. Publish. The practice platform's event page shows `cover: event-cover.jpg (… bytes)`.
6. The Sync page's field map now shows **Cover picture: ↑** for Practice platform.

## Recording a platform's upload box

1. On the platform's step with the image box, find the `<input type="file">`: in DevTools, `document.querySelectorAll('input[type=file]')`. It's usually hidden inside the styled box.
   - If there is none, the box takes only dropped files. Point `find` at the box itself; `setFile` then drops the picture on it.
2. Add a `file` rule with `source: "event.coverUrl"`, the `when … notEmpty` condition, and `optional: true`. Use a selector that doesn't depend on generated ids: `input[type=file][accept*=image]` inside a stable container, or a `testId`.
3. Many platforms open a **crop or "Apply" window** after a picture is chosen. Iventis never presses a platform's buttons (D-70), so add a tip telling the organiser to check the crop and press the platform's button.
4. Record the baseline with the input there (it counts in `controlCount`). Set the anchor's `label` to `null` if the box's text changes once a picture is in.

## Eventbrite's image box (pack 2026-12-23.3)

Recorded on the laresh1090 test account, on a create page that was never saved:

- The box is in **Add images and video**, on the first page (Build event page). Its input is there as soon as the page loads, hidden inside a label: `<input type="file" id="uploadImage" data-testid="UploadImageInput" accept="image/png, image/jpeg">`. Next to it is a video input (`#native_video`); the rule must not pick that one, hence the test id.
- After a picture is given, Eventbrite opens a **Focus Point** window (choose the centre of the picture, then Cancel or Save). Iventis never presses Save (D-70): a tip tells the organiser.
- After Save, Eventbrite uploads the picture to its image server, shows it in the section, and **removes the input**. So "Fill again" finds no box: the rule is `optional`, which makes it "Not on this page this time", and no second upload happens.
- Because the box disappears, the rule is **`driftExempt`**: it is left out of the step's fingerprint, so a page without it isn't drift.

The rule, placed before `open-overview-text`:

```json
    {
      "field": "cover",
      "label": "Event image",
      "page": "build",
      "source": "event.coverUrl",
      "kind": "file",
      "find": { "testId": "UploadImageInput" },
      "when": { "source": "event.coverUrl", "notEmpty": true },
      "optional": true,
      "driftExempt": true
    }
```

The second tip in the pack:

```
After Iventis adds the event's picture, Eventbrite opens “Focus Point”: drag the circle onto what matters in the picture and press Save. Eventbrite then shows the picture on the page.
```

The baseline's `controlCount` for `build` was recorded with this input on the page (15), so it doesn't change.

**Check (live, with the probe from guide 18, Part H):** the probe bundles the real engine, the real pack, the event's real listing source, and a loader that returns the event's real cover. On Eventbrite's create page:
- the first fill reports 13 boxes filled, `cover` among them, drift none, nothing to check; Focus Point shows the keynote picture;
- after Save, a second fill reports `cover: optional-missing`, and the loader is not called;
- leave without "Save and continue": the account's event list stays empty.

The Sync page's field map now shows **Cover picture: ↑** for Eventbrite too; `tests/sync.test.ts` expects `cover: "filled"`.

## Troubleshooting

| You see | Why | Fix |
|---|---|---|
| "Iventis couldn't get the picture to upload" for every event | the extension's service worker is an old copy (installed over a running one) | reload the extension at chrome://extensions |
| the same, for one event | its cover is an https address not on Iventis, or bigger than 10 MB, or not an image | upload the picture in the event builder instead |
| "This box is hidden until another answer is given" on an upload box | the input is `disabled` until something else is chosen | add a `waitMs`, or a click rule that opens the image section first |
| the picture is chosen but the platform shows nothing | the platform listens on the box (drop), not on the input | point `find` at the box instead of the input |
| drift on the image step after adding the rule | the baseline was recorded without the file input, or with its changing text as the label | record again; label `null` |

## Checklist

- [ ] library covers are sent (`/covers/<name>`), and `coverAddress` has its test
- [ ] kind `file`, reason `file-unavailable`, `setFile`, `usableBox`, the fingerprint change
- [ ] the worker's `filler:file` download and the filler's `loadFile`; the outline goes on the visible box
- [ ] the practice platform has an image box, and its pack (2026-12-23.1) fills it; synced
- [ ] tests: extension 33, site-pack 33, backend 198
- [ ] Eventbrite's image box in its pack (2026-12-23.3), with the Focus Point tip; synced
