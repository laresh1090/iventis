/** POST /api/v1/email/unsubscribe/{token}/undo */
import { endpoints, handle } from "@iventis/backend/api";
import { resubscribe } from "@iventis/backend/services/unsubscribe";

export const POST = handle(endpoints.resubscribe, ({ params }) => resubscribe(params.token));
