/** PUT and DELETE /api/v1/me/avatar */
import { endpoints, handle } from "@iventis/backend/api";
import { readUpload, removeAvatar, setAvatar } from "@iventis/backend/services/files";

export const PUT = handle(endpoints.setAvatar, async ({ ctx, request }) => setAvatar(ctx, await readUpload(request)));

export const DELETE = handle(endpoints.removeAvatar, ({ ctx }) => removeAvatar(ctx));
