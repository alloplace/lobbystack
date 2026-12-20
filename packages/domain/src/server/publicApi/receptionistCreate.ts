import { receptionistLocationFromApi, type ApiReceptionistCreate, type ApiReceptionistProfile } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import type { ReceptionistCreateInput } from "../receptionistInput";
import { createReceptionistInTransaction } from "../receptionists";
import { apiErrorOf, audit, callerAudit, inBusiness, loadReceptionistProfile, type ApiCaller } from "./operations";
import { locationApiError } from "./receptionistLocations";

// POST /receptionists in the v1 API, with the receptionist's own location in
// the same change (docs/features/receptionists.md#give-each-receptionist-its-location),
// as Add a receptionist saves the dialog's Location section with it.

/**
 * Adds a receptionist within the plan's limit, as AI agents in the dashboard
 * does, with its own location when the body sends one. A location that can't
 * be saved is a 400 naming its field as location.<field>, and adds nothing.
 * Where receptionists are listings (`listings`, the brand's by default), a
 * body without an address, or with a country alone, is that 400 too, coded
 * listing_address.
 */
export async function createReceptionistForApi(context: DomainContext, caller: ApiCaller, input: ApiReceptionistCreate, options: { listings?: boolean } = {}): Promise<ApiReceptionistProfile> {
  return await inBusiness(context, caller, async (tx) => {
    const receptionist: ReceptionistCreateInput = {
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.handle ? { handle: input.handle } : {}),
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
      ...(input.knowledge_scope ? { knowledgeScope: input.knowledge_scope } : {}),
      ...(input.listed !== undefined ? { listed: input.listed } : {}),
      ...(input.copy_from_id ? { copyFromId: input.copy_from_id.toLowerCase() } : {}),
      ...(input.location ? { location: receptionistLocationFromApi(input.location) } : {}),
    };
    let created: { id: string };
    try {
      created = await createReceptionistInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionist, ...options });
    } catch (error) {
      throw locationApiError(error, "location.") ?? apiErrorOf(error);
    }
    await audit(tx, caller, { eventType: "api.receptionist_profile.created", entityType: "receptionist_profile", entityId: created.id });
    return await loadReceptionistProfile(tx, caller.businessId, created.id);
  });
}
