import { z } from "zod";
import { fileParamsSchema, fileSchema, uploadFileQuery } from "../../schemas/file.ts";
import { workspaceSchema } from "../../schemas/workspace.ts";
import { defineEndpoint } from "../endpoint.ts";
import { imageBody } from "../image-body.ts";

const tag = "Files";

export const uploadFile = defineEndpoint({
  id: "files.upload",
  method: "POST",
  path: "/files",
  summary: "Upload an event cover or speaker photo",
  description:
    "Send the picture's bytes as the body (Content-Type image/jpeg, image/png, image/webp or image/gif; up to 10 MB). " +
    "It is turned the right way up, resized and re-encoded as WebP, which also removes metadata such as GPS position. " +
    "Then save the returned `ref` on the event (`cover`, or a speaker's `photo`). " +
    "413 file_too_large, 415 unsupported_image, 422 image_too_small (covers at least 800 × 400 px, photos 160 × 160 px).",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  query: uploadFileQuery,
  consumes: "image",
  response: fileSchema,
  rateLimit: { max: 60, window: 60 },
});

export const getFile = defineEndpoint({
  id: "files.get",
  method: "GET",
  path: "/files/{id}",
  summary: "An uploaded picture",
  description:
    "Public: anyone with the link can see it (ids are random and can't be guessed), because event pages, " +
    "listings and emails show these pictures. Files never change, so they are cached for a year.",
  tag,
  access: "public",
  params: fileParamsSchema,
  produces: "image",
  response: imageBody,
  // Pictures on a page load many at once and are cached; ids can't be guessed.
  rateLimit: false,
});

const avatarSchema = z.object({ image: z.string().nullable().describe("The profile photo's address, or null.") });

export const setAvatar = defineEndpoint({
  id: "me.setAvatar",
  method: "PUT",
  path: "/me/avatar",
  summary: "Upload your profile photo",
  description: "Same body and errors as POST /files. The photo is cropped to a 512 px square. The old photo is deleted.",
  tag: "Me",
  access: "user",
  consumes: "image",
  response: avatarSchema,
  rateLimit: { max: 20, window: 60 },
});

export const removeAvatar = defineEndpoint({
  id: "me.removeAvatar",
  method: "DELETE",
  path: "/me/avatar",
  summary: "Remove your profile photo",
  tag: "Me",
  access: "user",
  response: avatarSchema,
  successStatus: 200,
});

export const setWorkspaceLogo = defineEndpoint({
  id: "workspaces.setLogo",
  method: "PUT",
  path: "/workspaces/current/logo",
  summary: "Upload the current workspace's logo",
  description: "Same body and errors as POST /files. The logo is cropped to a 512 px square. The old logo is deleted.",
  tag: "Workspaces",
  access: "workspace",
  permission: { organization: ["update"] },
  consumes: "image",
  response: workspaceSchema,
  rateLimit: { max: 20, window: 60 },
});

export const removeWorkspaceLogo = defineEndpoint({
  id: "workspaces.removeLogo",
  method: "DELETE",
  path: "/workspaces/current/logo",
  summary: "Remove the current workspace's logo",
  tag: "Workspaces",
  access: "workspace",
  permission: { organization: ["update"] },
  response: workspaceSchema,
  successStatus: 200,
});
