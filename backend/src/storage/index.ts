/**
 * File storage: where the bytes of uploaded files live.
 *
 * The rest of the code only uses the FileStore interface below, so the place
 * can change without touching services:
 *   - development and tests: a folder on disk (FILE_STORAGE_DIR, default
 *     ../storage next to frontend/ and backend/, which git ignores);
 *   - production: cloud storage (S3-compatible), added with hosting in Phase 6.
 *
 * Keys look like "ab/fil_ab12cd....webp": the first two characters after the
 * prefix make a sub-folder, so no folder ever holds millions of files.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { env } from "../env.ts";

export interface FileStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or null if there is no such file. */
  get(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}

/** Keys we create are made only of these characters; anything else is refused. */
const SAFE_KEY = /^[a-z0-9]{2}\/[a-z0-9_]+\.[a-z0-9]+$/;

export function localDiskStore(root: string): FileStore {
  const pathOf = (key: string) => {
    if (!SAFE_KEY.test(key)) throw new Error(`Unsafe storage key: ${key}`);
    const full = resolve(root, key);
    // Belt and braces: never read or write outside the storage folder.
    if (!full.startsWith(resolve(root) + sep)) throw new Error(`Storage key escapes the folder: ${key}`);
    return full;
  };
  return {
    async put(key, bytes) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    async remove(key) {
      await rm(pathOf(key), { force: true });
    },
  };
}

/** The storage key for a new file id: "ab/fil_ab....webp". */
export const keyFor = (fileId: string, ext: string) => `${fileId.slice(4, 6)}/${fileId}.${ext}`;

// process.cwd() is frontend/ when the app runs and backend/ for scripts and
// tests, so "../storage" is the same folder in both cases.
export const storage: FileStore = localDiskStore(env.FILE_STORAGE_DIR ?? resolve(process.cwd(), "../storage"));
