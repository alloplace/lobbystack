import { createHmac, timingSafeEqual } from "node:crypto";

import { derivePepper } from "../publicApi/apiKeys";

// The keyed hashes and links of package emails
// (docs/features/info-packages.md#links-and-unsubscribing). Every key comes from
// ENCRYPTION_KEY through derivePepper, each under its own label, so changing
// ENCRYPTION_KEY retires every link and makes the suppression lists match no
// address: rotate it only with that in mind.
//
// A link carries its own proof: the business, the delivery, the link's
// version and an HMAC of them, so the database keeps no token, a retried send
// builds the same link, and raising the delivery's link_version retires every
// link made before. An unsubscribe link carries the business and the address's
// hash in the same way, and never expires.

type Environment = Readonly<Record<string, string | undefined>>;

const ADDRESS_LABEL = "lobbystack:info-package-address:v1";
const LINK_LABEL = "lobbystack:info-package-link:v1";
const UNSUBSCRIBE_LABEL = "lobbystack:info-package-unsubscribe:v1";
const LINK_KIND = 1;
const UNSUBSCRIBE_KIND = 2;
const MAC_BYTES = 16;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;

export type InfoPackageLinkToken = { businessId: string; deliveryId: string; linkVersion: number };
export type InfoPackageUnsubscribeToken = { businessId: string; addressHash: string };

function key(label: string, environment: Environment): Buffer {
  return derivePepper(label, `development-only-${label}`, environment);
}

function uuidBytes(value: string): Buffer {
  if (!UUID.test(value)) throw new Error("Expected a UUID.");
  return Buffer.from(value.replaceAll("-", ""), "hex");
}

function bytesUuid(bytes: Buffer): string {
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function mac(label: string, body: Buffer, environment: Environment): Buffer {
  return createHmac("sha256", key(label, environment)).update(body).digest().subarray(0, MAC_BYTES);
}

/** The body of a token whose kind, length and MAC are right, else null. */
function verified(token: string, kind: number, length: number, label: string, environment: Environment): Buffer | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length !== length + MAC_BYTES || bytes[0] !== kind) return null;
  const body = bytes.subarray(0, length);
  const expected = mac(label, body, environment);
  return timingSafeEqual(expected, bytes.subarray(length)) ? body : null;
}

/** An address as every list compares it: trimmed and lower-cased. */
export function normalizeInfoPackageAddress(address: string): string {
  return address.trim().toLowerCase();
}

/** The keyed hash of an address that the limits count and the suppression lists keep in its place. */
export function infoPackageAddressHash(address: string, environment: Environment = process.env): string {
  return createHmac("sha256", key(ADDRESS_LABEL, environment)).update(normalizeInfoPackageAddress(address)).digest("hex");
}

/** The token of a delivery's download page, /d/<token>. */
export function createInfoPackageLinkToken(input: InfoPackageLinkToken, environment: Environment = process.env): string {
  if (!Number.isInteger(input.linkVersion) || input.linkVersion < 1 || input.linkVersion > 0xffff_ffff) throw new Error("Expected a link version.");
  const version = Buffer.alloc(4);
  version.writeUInt32BE(input.linkVersion);
  const body = Buffer.concat([Buffer.from([LINK_KIND]), uuidBytes(input.businessId), uuidBytes(input.deliveryId), version]);
  return Buffer.concat([body, mac(LINK_LABEL, body, environment)]).toString("base64url");
}

/** What a download page's token names, or null for one this deployment didn't make. */
export function readInfoPackageLinkToken(token: string, environment: Environment = process.env): InfoPackageLinkToken | null {
  const body = verified(token, LINK_KIND, 37, LINK_LABEL, environment);
  if (!body) return null;
  return { businessId: bytesUuid(body.subarray(1, 17)), deliveryId: bytesUuid(body.subarray(17, 33)), linkVersion: body.readUInt32BE(33) };
}

/** The token of an address's unsubscribe page for one business, /u/<token>. */
export function createInfoPackageUnsubscribeToken(input: InfoPackageUnsubscribeToken, environment: Environment = process.env): string {
  if (!HASH.test(input.addressHash)) throw new Error("Expected an address hash.");
  const body = Buffer.concat([Buffer.from([UNSUBSCRIBE_KIND]), uuidBytes(input.businessId), Buffer.from(input.addressHash, "hex")]);
  return Buffer.concat([body, mac(UNSUBSCRIBE_LABEL, body, environment)]).toString("base64url");
}

/** What an unsubscribe token names, or null for one this deployment didn't make. */
export function readInfoPackageUnsubscribeToken(token: string, environment: Environment = process.env): InfoPackageUnsubscribeToken | null {
  const body = verified(token, UNSUBSCRIBE_KIND, 49, UNSUBSCRIBE_LABEL, environment);
  if (!body) return null;
  return { businessId: bytesUuid(body.subarray(1, 17)), addressHash: body.subarray(17, 49).toString("hex") };
}
