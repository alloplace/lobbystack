import { describe, expect, it } from "vitest";

import { createInfoPackageLinkToken, createInfoPackageUnsubscribeToken, infoPackageAddressHash, readInfoPackageLinkToken, readInfoPackageUnsubscribeToken } from "./tokens";

const env = { ENCRYPTION_KEY: "a".repeat(64) };
const other = { ENCRYPTION_KEY: "b".repeat(64) };
const businessId = "7d0f6a52-6c3e-4c1a-9b8e-2f4f0b6a9d11";
const deliveryId = "0c9a1e5b-3d2f-4b8a-8e7c-6a5b4c3d2e1f";

describe("info package links", () => {
  it("reads back the business, the delivery and the version a link was made with, and nothing a link of another key or a changed byte names", () => {
    const token = createInfoPackageLinkToken({ businessId, deliveryId, linkVersion: 3 }, env);
    expect(token).toMatch(/^[A-Za-z0-9_-]{60,80}$/);
    expect(readInfoPackageLinkToken(token, env)).toEqual({ businessId, deliveryId, linkVersion: 3 });
    expect(createInfoPackageLinkToken({ businessId, deliveryId, linkVersion: 3 }, env)).toBe(token);
    expect(readInfoPackageLinkToken(token, other)).toBeNull();
    const bytes = Buffer.from(token, "base64url");
    bytes[20] = (bytes[20] ?? 0) ^ 1;
    expect(readInfoPackageLinkToken(bytes.toString("base64url"), env)).toBeNull();
    expect(readInfoPackageLinkToken("not-a-token", env)).toBeNull();
  });

  it("never takes an unsubscribe token for a link, nor the other way round", () => {
    const addressHash = infoPackageAddressHash("Jane@Example.com", env);
    const unsubscribe = createInfoPackageUnsubscribeToken({ businessId, addressHash }, env);
    expect(readInfoPackageUnsubscribeToken(unsubscribe, env)).toEqual({ businessId, addressHash });
    expect(readInfoPackageLinkToken(unsubscribe, env)).toBeNull();
    expect(readInfoPackageUnsubscribeToken(createInfoPackageLinkToken({ businessId, deliveryId, linkVersion: 1 }, env), env)).toBeNull();
  });

  it("hashes an address the same whatever its capitals and spaces, and differently under another key", () => {
    expect(infoPackageAddressHash(" Jane@Example.COM ", env)).toBe(infoPackageAddressHash("jane@example.com", env));
    expect(infoPackageAddressHash("jane@example.com", env)).toMatch(/^[0-9a-f]{64}$/);
    expect(infoPackageAddressHash("jane@example.com", other)).not.toBe(infoPackageAddressHash("jane@example.com", env));
  });
});
