/** POST /api/v1/inbox/{token}: a form tool sends a registration. The body is read here: it may be JSON or a form (Jotform sends multipart). */
import { endpoints, handle } from "@iventis/backend/api";
import { readDelivery, receiveInbox } from "@iventis/backend/services/own-sources";

export const POST = handle(endpoints.receiveInbox, async ({ params, request }) => receiveInbox(params.token, await readDelivery(request)));
