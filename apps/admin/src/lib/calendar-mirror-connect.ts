import { connectCalendar } from "@lobbystack/domain";
import { SecretBox } from "@lobbystack/providers";
import { assertCertificationRecipient } from "@lobbystack/shared";

import { createDomainContext } from "@/lib/domain-context";

/**
 * Stores a mirrored calendar's connection once its provider has signed the
 * owner in: Google Calendar or Outlook. The tokens are kept encrypted; the
 * worker refreshes the access token and reads busy times with them.
 */
export async function storeMirrorCalendarConnection(input: {
  provider: "google" | "microsoft";
  userId: string;
  businessId: string;
  tokens: { accessToken: string; refreshToken?: string; expiresIn: number };
  account: { id: string; email?: string };
}): Promise<void> {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey) throw new Error("Calendar token encryption is not configured.");
  assertCertificationRecipient("email", input.account.email ?? "");
  const box = new SecretBox(encryptionKey);
  await connectCalendar(createDomainContext(), {
    userId: input.userId,
    businessId: input.businessId,
    provider: input.provider,
    externalAccountId: input.account.id,
    encryptedAccessToken: box.encrypt(input.tokens.accessToken),
    ...(input.tokens.refreshToken ? { encryptedRefreshToken: box.encrypt(input.tokens.refreshToken) } : {}),
    tokenExpiresAt: new Date(Date.now() + input.tokens.expiresIn * 1000).toISOString(),
  });
}
