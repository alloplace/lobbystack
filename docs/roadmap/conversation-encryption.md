# Encrypt conversations at rest

LobbyStack keeps every conversation in plain text: transcripts, chats, texts, summaries and contacts in ordinary PostgreSQL columns, and call recordings as unencrypted WAV files in the bucket. Row-level security keeps businesses apart inside the app, but anyone holding a database password, the Railway variables, the bucket keys or a backup can read every conversation. The research of 2026-12-08, on `develop/r3` at `d9402b7a`, recommends encrypting conversations in the application with AES-256-GCM, with the key kept out of the database, so that queries, dumps, new backups and the bucket show only ciphertext ([conversation privacy and encryption at rest](../../devops/conversation-encryption-at-rest.md)).

- **Status:** not started; waiting on 11 decisions.
- **Effort:** Phases 0 to 2 in about 19 to 28 developer-days, or about 10 to 17 hours of Claude build time. The optional Phase 3 adds 8 to 12 developer-days, or 4 to 6 hours.

## Build it in phases

| Phase | What it does | Developer-days | Claude build time |
| --- | --- | --- | --- |
| 0: settings and small fixes | Stops copying each inbound text into `provider_events` and scrubs the old copies, applies the recording and viewer decisions, and tightens Railway, Resend and PostHog settings. It encrypts nothing | About 1 to 2 | About 0.5 to 1.5 hours |
| 1: content columns | Encrypts transcripts, translations, messages, summaries, follow-ups, unanswered questions, AI traces, survey quotes, alerts, webhook history and API replay bodies in Node, with a key ring apart from `ENCRYPTION_KEY`, then the rows already saved | 14 to 19 | 7 to 11 hours, over 2 to 3 pull requests |
| 2: recordings | Encrypts each WAV in chunks before upload, and plays it through a signed-in route on the admin | 4 to 7 | 2.5 to 4.5 hours |
| 3, optional: a key service | Gives each business a random key wrapped by a master key in AWS KMS, in a separate account a second person holds, so deleting a business makes its content unreadable | 8 to 12 | 4 to 6 hours |

Summaries, translations, chat history, surveys, the call email, webhooks, the API and MCP keep working, since they read through Node. Searching calls and messages by their words stops, and survey results are counted in TypeScript instead of SQL ([effect on search and AI features](../../devops/conversation-encryption-at-rest.md#effect-on-search-ai-features-and-operations)). Encryption doesn't change what a signed-in member sees, or the copies that go to OpenAI, Twilio, mailboxes and webhook receivers.

Not recommended: transparent data encryption, which needs a custom PostgreSQL image and still shows plaintext to anyone running SQL; pgcrypto, which sends the key into the database; and encryption proxies or vaults, which add a vendor's cost or a dependence on its service.

## Decide these

Each has its options and the reason for the recommendation in [the research](../../devops/conversation-encryption-at-rest.md#decisions-for-the-maintainer).

1. Keep recording every call, add a switch for each business that is off by default, or stop recording? Recommended: the switch, which `SECURITY.md` already promises.
2. Apply for OpenAI's Zero Data Retention? Recommended: only if calls stop being recorded.
3. Encrypt transcripts and messages only, all conversation content, or contacts too? Recommended: all conversation content.
4. Search by names, numbers and outcomes only, by a scan in the app, or by a keyed word index? Recommended: names, numbers and outcomes first.
5. Keep the key in a sealed Railway variable, or in a KMS in a separate account? Recommended: the variable for Phase 1, the KMS in Phase 3.
6. One key, a key for each business wrapped by the master key, or a KMS key for each business? Recommended: one key now, in a format ready for a key for each business.
7. Keep or shorten the retention periods? Recommended: keep them, and end the copies kept forever.
8. Who may see transcripts and recordings? Recommended: schedulers and above, with summaries still shown to viewers.
9. Keep the call email's "Summary and the whole conversation" choice? Recommended: remove it.
10. Which branch? Recommended: `develop/r3`, with migrations numbered from 0172.
11. Encrypt the rows already saved, or let them expire? Recommended: encrypt them.
