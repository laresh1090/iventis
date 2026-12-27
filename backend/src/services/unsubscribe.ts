/**
 * The public unsubscribe page and one-click unsubscribe (email/unsubscribe.ts
 * does the work). An invalid or changed link answers 404.
 */
import { errors } from "../api/errors.ts";
import { setUnsubscribed, unsubscribeState, type UnsubscribeState } from "../email/unsubscribe.ts";

const gone = () => errors.notFound("unsubscribe_link_invalid", "This unsubscribe link doesn't work any more.");

async function orGone(p: Promise<UnsubscribeState | null>): Promise<UnsubscribeState> {
  const state = await p;
  if (!state) throw gone();
  return state;
}

/** GET /email/unsubscribe/{token} */
export const getUnsubscribe = (token: string) => orGone(unsubscribeState(token));
/** POST /email/unsubscribe/{token} (the page's button, and mail apps' one-click) */
export const unsubscribe = (token: string) => orGone(setUnsubscribed(token, true));
/** POST /email/unsubscribe/{token}/undo */
export const resubscribe = (token: string) => orGone(setUnsubscribed(token, false));
