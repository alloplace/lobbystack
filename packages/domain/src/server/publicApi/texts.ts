import type { ApiText } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { notFound } from "./errors";
import { inBusiness, type ApiCaller } from "./operations";
import { loadTextResource } from "./textResources";

/** GET /texts/{text_id}: one text of the caller's business, either way. A 404 for an unknown id or a website chat's message. */
export async function getTextForApi(context: DomainContext, caller: ApiCaller, textId: string): Promise<ApiText> {
  return await inBusiness(context, caller, async (tx) => {
    const found = await loadTextResource(tx, caller.businessId, textId.toLowerCase());
    if (!found) throw notFound("Text");
    return found;
  });
}
