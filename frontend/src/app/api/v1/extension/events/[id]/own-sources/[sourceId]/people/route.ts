import { endpoints, handle } from "@iventis/backend/api";
import { saveOwnPeople } from "@iventis/backend/services/own-sources";

export const POST = handle(endpoints.saveOwnPeople, ({ ctx, params, body }) => saveOwnPeople(ctx, params.id, params.sourceId, body));
