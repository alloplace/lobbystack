import type { ApiReceptionistLocation } from "@lobbystack/shared";

import type { ReceptionistLocation } from "../receptionistLocations";

// How the v1 API shows a receptionist's location, on GET /receptionists and
// GET /receptionists/{receptionist_id}/location alike. A module of its own so
// operations.ts, which serializes receptionists, needn't import the location
// operations, which import it.

export function serializeReceptionistLocation(location: ReceptionistLocation): ApiReceptionistLocation {
  return {
    unit_number: location.unitNumber,
    street_number: location.streetNumber,
    street_name: location.streetName,
    city: location.city,
    state_or_province: location.stateOrProvince,
    postal_code: location.postalCode,
    country_code: location.countryCode,
    summary: location.summary,
    updated_at: location.updatedAt.toISOString(),
  };
}
