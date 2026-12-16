import { deleteReceptionistHoursForApi, getReceptionistHoursForApi, replaceReceptionistHoursForApi } from "@lobbystack/domain";
import { apiReceptionistHoursUpdateSchema } from "@lobbystack/shared";

import { data, handleApiRequest, readApiBody, uuidParam } from "./http";

// The v1 operations on a receptionist's own opening hours
// (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours),
// which routes.ts binds into `v1` with every other operation: read them under
// business:read, replace or remove them under business:write, as the
// receptionist's other operations are.

type Params = { params: Promise<Record<"receptionist_id", string>> };

const receptionistOf = async (params: Params["params"]) => uuidParam((await params).receptionist_id, "receptionist_id");

export const receptionistHoursRoutes = {
  getReceptionistHours: (request: Request, { params }: Params) => handleApiRequest(request, "getReceptionistHours", async ({ context, caller }) => ({
    body: data(await getReceptionistHoursForApi(context, caller, await receptionistOf(params))),
  })),
  replaceReceptionistHours: (request: Request, { params }: Params) => handleApiRequest(request, "replaceReceptionistHours", async ({ context, caller }) => {
    const receptionistId = await receptionistOf(params);
    return { body: data(await replaceReceptionistHoursForApi(context, caller, receptionistId, await readApiBody(request, apiReceptionistHoursUpdateSchema))) };
  }),
  deleteReceptionistHours: (request: Request, { params }: Params) => handleApiRequest(request, "deleteReceptionistHours", async ({ context, caller }) => ({
    body: data(await deleteReceptionistHoursForApi(context, caller, await receptionistOf(params))),
  })),
};
