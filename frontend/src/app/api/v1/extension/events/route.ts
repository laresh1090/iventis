/** GET /api/v1/extension/events */
import { endpoints, handle } from "@iventis/backend/api";
import { extensionEvents } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.extensionEvents, ({ ctx }) => extensionEvents(ctx));
