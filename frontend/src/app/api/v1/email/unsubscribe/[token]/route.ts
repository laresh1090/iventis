/**
 * GET and POST /api/v1/email/unsubscribe/{token}
 * POST is also what mail apps call for one-click unsubscribe (RFC 8058); its
 * body ("List-Unsubscribe=One-Click") is not read.
 */
import { endpoints, handle } from "@iventis/backend/api";
import { getUnsubscribe, unsubscribe } from "@iventis/backend/services/unsubscribe";

export const GET = handle(endpoints.getUnsubscribe, ({ params }) => getUnsubscribe(params.token));

export const POST = handle(endpoints.unsubscribe, ({ params }) => unsubscribe(params.token));
