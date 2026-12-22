/**
 * Talking to the Iventis API, from the service worker only.
 *
 * Every call sends "Authorization: Bearer <token>". The extension has host
 * permission for the app's address, so these requests aren't blocked by CORS
 * (content scripts would be, which is why they ask the service worker).
 *
 * When Iventis says the token is no longer valid (the browser was
 * disconnected in Settings), the saved connection is cleared, so the panel
 * shows "Connect to Iventis" again instead of failing on every click.
 */
import { API_URL } from "../config.ts";
import { KEYS, getConnection } from "../shared/state.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const token = init.token ?? (await getConnection())?.token;
  if (!token) throw new ApiError(401, "not_connected", "Connect the extension to Iventis first.");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "offline", "Can't reach Iventis. Check your internet connection.");
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!res.ok) {
    const code = body?.error?.code ?? "error";
    if (res.status === 401 && !init.token) await chrome.storage.local.remove(KEYS.connection);
    throw new ApiError(res.status, code, body?.error?.message ?? `Iventis answered ${res.status}.`);
  }
  return body as T;
}
