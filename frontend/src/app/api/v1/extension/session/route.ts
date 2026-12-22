/** DELETE /api/v1/extension/session (the extension disconnects itself) */
import { endpoints, handle } from "@iventis/backend/api";
import { disconnectSelf } from "@iventis/backend/services/extension";

export const DELETE = handle(endpoints.disconnectSelf, ({ ctx }) => disconnectSelf(ctx));
