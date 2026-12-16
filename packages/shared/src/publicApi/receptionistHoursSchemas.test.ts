import { describe, expect, it } from "vitest";

import { apiOperations, buildOpenApiDocument } from "./operations";
import { apiReceptionistHoursSchema, apiReceptionistHoursUpdateSchema, MAX_RECEPTIONIST_HOURS_WINDOWS } from "./receptionistHoursSchemas";
import { apiReceptionistProfileSchema } from "./receptionistSchemas";
import { parseApiInput } from "./schemas";

const SATURDAY = { day: "saturday", open: "10:00", close: "14:00" };

describe("a receptionist's own opening hours in the v1 API", () => {
  it("reads the week it answers by and whether it is its own, and shows each receptionist's own week or null", () => {
    expect(apiReceptionistHoursSchema.parse({ own: true, hours: [SATURDAY] })).toEqual({ own: true, hours: [SATURDAY] });
    expect(apiReceptionistHoursSchema.parse({ own: false, hours: [] })).toEqual({ own: false, hours: [] });
    expect(apiReceptionistProfileSchema.shape.hours.parse(null)).toBeNull();
    expect(apiReceptionistProfileSchema.shape.hours.parse([SATURDAY])).toEqual([SATURDAY]);
  });

  it("replaces a whole week of 1 to 28 windows in the business's format, and refuses an empty week, a day or a time it doesn't know", () => {
    expect(parseApiInput(apiReceptionistHoursUpdateSchema, { hours: [SATURDAY, { day: "sunday", open: "12:00", close: "24:00" }] })).toEqual({ ok: true, data: { hours: [SATURDAY, { day: "sunday", open: "12:00", close: "24:00" }] } });
    expect(MAX_RECEPTIONIST_HOURS_WINDOWS).toBe(28);
    // Four windows on each day of the week.
    const week = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].flatMap((day) => [1, 3, 5, 7].map((hour) => ({ day, open: `0${hour}:00`, close: `0${hour}:30` })));
    expect(apiReceptionistHoursUpdateSchema.safeParse({ hours: week }).success).toBe(true);
    for (const wrong of [{ hours: [] }, { hours: [...week, SATURDAY] }, { hours: [{ ...SATURDAY, day: "sat" }] }, { hours: [{ ...SATURDAY, open: "9:00" }] }, { hours: [SATURDAY], own: true }, {}]) {
      expect(apiReceptionistHoursUpdateSchema.safeParse(wrong).success).toBe(false);
    }
  });

  it("registers GET, PATCH and DELETE on the receptionist's hours, with the scopes of its receptionist", () => {
    expect(apiOperations.getReceptionistHours).toMatchObject({ method: "GET", path: "/receptionists/{receptionist_id}/hours", scope: "business:read", response: "ReceptionistHours", status: 200 });
    expect(apiOperations.replaceReceptionistHours).toMatchObject({ method: "PATCH", path: "/receptionists/{receptionist_id}/hours", scope: "business:write", request: "ReceptionistHoursUpdate", response: "ReceptionistHours", status: 200 });
    expect(apiOperations.deleteReceptionistHours).toMatchObject({ method: "DELETE", path: "/receptionists/{receptionist_id}/hours", scope: "business:write", response: "Deleted", status: 200 });
    const document = buildOpenApiDocument({ serverUrl: "https://app.example.com/api/v1" }) as { paths: Record<string, Record<string, unknown>>; components: { schemas: Record<string, { properties?: Record<string, unknown> }> } };
    expect(Object.keys(document.paths["/receptionists/{receptionist_id}/hours"]!).sort()).toEqual(["delete", "get", "patch"]);
    expect(Object.keys(document.components.schemas.ReceptionistHours!.properties!)).toEqual(["own", "hours"]);
    expect(document.components.schemas.ReceptionistProfile!.properties!.hours).toBeDefined();
  });
});
