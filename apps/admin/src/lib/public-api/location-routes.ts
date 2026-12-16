import { deleteReceptionistLocationForApi, getReceptionistLocationForApi, updateReceptionistLocationForApi } from "@lobbystack/domain";
import { apiReceptionistLocationUpdateSchema } from "@lobbystack/shared";

import { data, handleApiRequest, readApiBody, uuidParam } from "./http";

// The v1 operations on a receptionist's location
// (docs/features/receptionists.md#give-each-receptionist-its-location), which
// routes.ts binds into `v1` with every other operation: read it under
// business:read, set or remove it under business:write, as the receptionist's
// other operations are.

type Params = { params: Promise<Record<"receptionist_id", string>> };

const receptionistOf = async (params: Params["params"]) => uuidParam((await params).receptionist_id, "receptionist_id");

export const locationRoutes = {
  getReceptionistLocation: (request: Request, { params }: Params) => handleApiRequest(request, "getReceptionistLocation", async ({ context, caller }) => ({
    body: data(await getReceptionistLocationForApi(context, caller, await receptionistOf(params))),
  })),
  updateReceptionistLocation: (request: Request, { params }: Params) => handleApiRequest(request, "updateReceptionistLocation", async ({ context, caller }) => {
    const receptionistId = await receptionistOf(params);
    return { body: data(await updateReceptionistLocationForApi(context, caller, receptionistId, await readApiBody(request, apiReceptionistLocationUpdateSchema))) };
  }),
  deleteReceptionistLocation: (request: Request, { params }: Params) => handleApiRequest(request, "deleteReceptionistLocation", async ({ context, caller }) => ({
    body: data(await deleteReceptionistLocationForApi(context, caller, await receptionistOf(params))),
  })),
};
