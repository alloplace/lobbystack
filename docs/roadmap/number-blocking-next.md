# Take number blocking further

Since fork PR #262 of 2026-11-30, on `develop/r3`, an owner or admin can block the number a phone call came from on the call's page, and **Contacts** lists the blocked numbers ([block a caller's number](../features/calls.md#block-a-callers-number)). The plan of the same day left these extras for later, each its own pull request. The efforts are the plan's estimates for one developer. Checked against `develop/r3` at `ad80484`.

- **Status:** ready when needed. Declining calls with no caller ID waits on the spam settings' decisions.
- **Effort:** a quarter of a day to a day each.

## Know what's left

| Feature | What it gives | Effort |
| --- | --- | --- |
| Block a number that hasn't called yet | **Block a number** on **Contacts** takes a typed number, normalizes it with `normalizePhoneNumber` (`apps/admin/src/lib/phone.ts`), then finds or creates its contact and blocks it, so a known spammer is declined from their first call | Half a day to a day |
| Block in all of an account's businesses | From the call's page or **All businesses**, the same number blocked in every business where the person is an owner or admin, such as each building of a strata company | 1 day |
| Decline calls with no caller ID | A switch for each business that declines calls from hidden numbers, which a per-number block can't reach since each such call gets a contact of its own. It needs a migration, the next number on `develop/r3`. The spam settings would hold it | 1 day |
| Keep a blocked number's texts from reopening archived conversations | A text from a blocked number is saved but no longer brings its archived conversation back to **Messages** (`receiveInboundSms` in `packages/domain/src/server/sms.ts`) | A quarter of a day |

## Know the smaller items

- **A reason for a block:** the first version asks none, since the call itself shows why. The audit row has room for one if the team wants it later.
- **Callers who change numbers:** a block per number stops only repeat callers. Limits on repeat callers and caller ID checks are the spam review's later steps.
