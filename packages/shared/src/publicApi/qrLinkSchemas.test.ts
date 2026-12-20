import { describe, expect, it } from "vitest";

import { ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH } from "../externalLinks";
import { buildOpenApiDocument } from "./operations";
import { apiQrLinkCreateSchema, apiQrLinkSchema, apiQrLinkUpdateSchema } from "./qrLinkSchemas";
import { parseApiInput } from "./schemas";

const RECEPTIONIST = "00000000-0000-4000-8000-0000000000a1";

describe("a new QR link in the v1 API", () => {
  it("opens a receptionist's page or, as an external link, a web address", () => {
    expect(parseApiInput(apiQrLinkCreateSchema, { receptionist_id: RECEPTIONIST, label: " Front   door " })).toEqual({ ok: true, data: { receptionist_id: RECEPTIONIST, label: "Front door" } });
    expect(parseApiInput(apiQrLinkCreateSchema, { external_url: "example.com/menu", label: "Menu" })).toEqual({ ok: true, data: { external_url: "example.com/menu", label: "Menu" } });
  });

  it("takes one of receptionist_id and external_url, never both or neither", () => {
    const one = [{ path: "receptionist_id", message: "Send receptionist_id or external_url, one of them." }];
    expect(parseApiInput(apiQrLinkCreateSchema, { receptionist_id: RECEPTIONIST, external_url: "https://example.com/" })).toEqual({ ok: false, details: one });
    expect(parseApiInput(apiQrLinkCreateSchema, { label: "Door" })).toEqual({ ok: false, details: one });
  });

  it("refuses an address past 2,000 characters before the domain reads it", () => {
    expect(parseApiInput(apiQrLinkCreateSchema, { external_url: `https://example.com/${"a".repeat(ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH)}` })).toMatchObject({ ok: false, details: [{ path: "external_url" }] });
  });
});

describe("a change to a QR link in the v1 API", () => {
  it("changes an external link's web address, or a link's receptionist, but not both at once", () => {
    expect(parseApiInput(apiQrLinkUpdateSchema, { external_url: "https://example.com/winter" })).toEqual({ ok: true, data: { external_url: "https://example.com/winter" } });
    expect(parseApiInput(apiQrLinkUpdateSchema, { receptionist_id: RECEPTIONIST, external_url: "https://example.com/" })).toEqual({ ok: false, details: [{ path: "external_url", message: "Send receptionist_id or external_url, not both." }] });
  });
});

describe("a QR link in the v1 API", () => {
  it("names its receptionist or its web address, the other null", () => {
    const link = { id: "00000000-0000-4000-8000-0000000000c1", code: "k7mq2x", url: "https://dashboard.example.com/q/k7mq2x", label: "Menu", status: "active", scans_last_30_days: 0, scans_kept: 0, last_scanned_on: null, created_at: "2026-12-19T06:00:00.000Z", updated_at: "2026-12-19T06:00:00.000Z" };
    expect(apiQrLinkSchema.safeParse({ ...link, receptionist_id: null, external_url: "https://example.com/menu", opens_receptionist_id: null }).success).toBe(true);
    expect(apiQrLinkSchema.safeParse({ ...link, receptionist_id: RECEPTIONIST, external_url: null, opens_receptionist_id: RECEPTIONIST }).success).toBe(true);
  });

  it("documents both ways to make one in the OpenAPI document, neither of them required", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://app.example.com/api/v1" }) as { components: { schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }> } };
    const { QrLinkCreate: create, QrLinkUpdate: update, QrLink: link } = document.components.schemas;
    expect(Object.keys(create!.properties!)).toEqual(["receptionist_id", "external_url", "label"]);
    expect(create!.required ?? []).toEqual([]);
    expect(Object.keys(update!.properties!)).toEqual(["receptionist_id", "external_url", "label", "status"]);
    expect(link!.properties!.external_url).toBeDefined();
  });
});
