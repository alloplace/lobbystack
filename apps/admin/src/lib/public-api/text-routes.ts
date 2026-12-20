import { getTextForApi } from "@lobbystack/domain";

import { data, handleApiRequest, uuidParam } from "./http";

// The v1 texts (docs/features/api-cli-integrations.md#read-texts), which
// routes.ts binds into `v1` with every other operation: one text between a
// customer and the business, either way, under texts:read, as the
// text.received and text.sent webhook events carry it. Texts exist on every
// deployment, so these work whether or not the receptionist answers them.

type Params<T extends string> = { params: Promise<Record<T, string>> };

export const textRoutes = {
  getText: (request: Request, { params }: Params<"text_id">) => handleApiRequest(request, "getText", async ({ context, caller }) => {
    return { body: data(await getTextForApi(context, caller, uuidParam((await params).text_id, "text_id"))) };
  }),
};
