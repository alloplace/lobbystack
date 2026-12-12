# LobbyStack conversation privacy: security today and encryption at rest

On 2026-12-08 the maintainer asked how LobbyStack protects the conversations it handles, what it stores and for how long, and how to encrypt transcripts and call recordings at rest with the fewest code changes, so that nobody querying the database can read them. This research read the code on `develop/r3` at `d9402b7a` and public pages as published that day, contacted no production system, and changed no code. It keeps its findings as of that date; [encrypt conversations at rest](../docs/roadmap/conversation-encryption.md) tracks the plan and the decisions it waits on.

## Summary

LobbyStack guards conversations with sign-in, membership checks and forced row-level security, but stores them in plain text. Transcripts, chats, texts, summaries and contacts sit in ordinary PostgreSQL columns, and call recordings are unencrypted WAV files in the bucket.

Row-level security stops an application bug from crossing businesses, but not a person holding a database password. The app role can claim the `system` actor and read any business (verified). Backups, bucket keys and Railway project members reach the same plaintext, and OpenAI keeps every call recording for 30 days (verified).

Encryption inside the application gives callers the most privacy for the least code. With AES-256-GCM in Node and the key kept outside the database, queries, dumps and new backups show only ciphertext. Disk encryption and TDE protect only stored media such as disks and raw backups, and pgcrypto sends the key into the database.

The recommended path is Phase 0 settings and small fixes, Phase 1 encrypted content columns and Phase 2 encrypted recordings. It totals about 19 to 28 developer-days, or about 10 to 17 hours of Claude build time. Optional Phase 3 adds a separate key service and per-business keys for 8 to 12 more developer-days, or 4 to 6 hours.

Eleven decisions wait for the maintainer, starting with whether to keep recording every call.

## Security features today

LobbyStack protects credentials well and keeps signed-in users inside their own business, but no control encrypts what callers say.

**Tenancy** rests on forced row-level security keyed to three session settings: `app.user_id`, `app.business_id` and `app.actor_type` (`packages/db/migrations/0002_rls.sql:79-159`). A row shows only when its business matches the session and a service actor or a member is asking (`0002_rls.sql:149-153`). `db verify-rls` checks the setup on every migrate deploy and in CI (`devops/bootstrap.mjs:303`).

**The real limit** is verified against the code: the policies trust whatever the client sets, and `lobbystack_app` may claim the `system` actor (`0002_rls.sql:25-39`). A session holding the app role's password can therefore set any business id and read that business. The worker role does the same by design, `postgres` skips row-level security as superuser, and `verify-rls` never tests the `system` claim (`packages/db/src/cli.ts:704-717`).

**Database roles** separate the services: migration 0000 creates six roles as NOLOGIN, with NOBYPASSRLS on the app, worker, dispatcher and readonly roles (`packages/db/migrations/0000_roles.sql:4-32`). A role signs in only once `db bootstrap` sets its password; Railway's bootstrap sets none for `lobbystack_readonly`, so it stays NOLOGIN there (verified). A start-up check refuses a production service connected as a superuser or a role that bypasses row-level security (`packages/db/src/client.ts:190-204`).

The passwords still concentrate: the admin service holds four of them, and migrations run as `postgres` (`docs/deployment/bootstrap-variables.md:316-317`). Docker installs fall back to short passwords such as `app` and `worker` when the variables are unset (`docker/postgres/init/roles.sh:42-47`).

**Sign-in** uses Better Auth 1.7.7 with email and password, scrypt hashes, email verification and 5 tries a minute per IP (`apps/admin/src/lib/auth.ts:393-415`). Sessions last 30 days. There is no two-factor sign-in, no passkey and no account lockout beyond that rate limit.

**The access gate** (`PROTECTION_TOKEN`) hides a test deployment behind a secret link; it is not sign-in, and bootstrap refuses it in production (`apps/admin/src/lib/access-gate.ts:6-30`). **Widget protection** uses Turnstile, signed one-hour sessions, allowed origins, rate limits and a daily chat cap against abuse (`docs/features/website-widget.md:146-152`). Neither protects stored conversations.

**Webhook checks** verify the signature of every inbound webhook from Twilio, OpenAI, Polar, Resend and Stripe (`packages/providers/src/twilio/webhookSecurity.ts:3-20`). Signatures prove who sent a payload, but the payload is still stored as received.

**The encryption that exists today** covers Google Calendar tokens and webhook signing secrets, plus Railway's disk encryption ([Railway docs: Security](https://docs.railway.com/enterprise/security)). The app's SecretBox module uses AES-256-GCM keyed by a hash of `ENCRYPTION_KEY`, with no key id or associated data (`packages/providers/src/crypto/secretBox.ts:1-27`). That variable also peppers API-key and OAuth-token hashes, so rotating it breaks keys, calendars and webhooks (`docs/deployment/guide/part-7-operations.md:991-1001`).

**The control panel** reads the database as `lobbystack_control`, whose grants leave out transcripts, message bodies, summaries, AI traces, callers' numbers and recordings (`packages/db/migrations/0153_control_panel_role.sql:16-19`). It sits behind Cloudflare Tunnel, Cloudflare Access and its own token check, but shows every account's email and phone number (`docs/features/control-panel.md:69-73`).

| Control | What it protects | Limit |
| --- | --- | --- |
| Forced row-level security per business | A query or signed-in user reaching another business | Trusts session settings: the app role can claim `system`, the worker reads any business, `postgres` bypasses it |
| Separate roles and start-up role check | A service running as a privileged role by mistake | Admin holds four role passwords; migrations run as `postgres`; the check runs in production only |
| `db verify-rls` on every deploy and in CI | Tables without forced policies; grant drift | Never tests the app role claiming `system` |
| Sign-in: scrypt, rate limits, email verification, Turnstile | Password theft from a dump; bots; guessing | No two-factor or passkeys; 30-day sessions |
| Membership ranks | Non-members; viewers changing data | Every rank, viewers included, reads all transcripts, recordings and messages; reads are not logged |
| Access gate | Strangers reaching a test deployment | Not sign-in; no effect on the database |
| Widget protections | Scripts spending a business's chats and calls | Abuse control only |
| Webhook signatures and private-address guard | Forged events and deliveries | Payloads stored in plain JSON, inbound texts twice |
| Hashes for passwords, API keys, OAuth tokens, codes and PINs | Use of secrets copied from a dump | Pepper tied to `ENCRYPTION_KEY`; session tokens stored as issued |
| SecretBox encryption | Calendar tokens and webhook secrets in a dump | One static key; no conversation content |
| Control panel role behind Cloudflare Access | Panel users reading content | Shows every account's email and phone |
| Retention sweep | Content kept forever | Readable until expiry; SMS copies in `provider_events` never swept |

## What is stored and for how long

LobbyStack stores every conversation as plain text or JSON, and retention deletes most of it within 30 to 365 days. Contacts, call records, thread rows and inbound SMS copies never expire.

The default periods below are verified against `contentRetentionDaysByPlan` in `packages/shared/src/billing.ts:754-765`. Paid means Starter, Pro, Enterprise and Prepaid, and self-hosted instances use the same numbers.

| Plan | Messages | Transcripts | Recordings | Follow-ups | AI traces |
| --- | --- | --- | --- | --- | --- |
| Free cloud | 30 days | 30 days | 30 days | 30 days | 30 days |
| Paid and self-hosted | 365 days | 90 days | 90 days | 365 days | 30 days |

Retention is on by default through `CONTENT_RETENTION_ENABLED`, and an hourly sweep applies it per business (`packages/domain/src/server/privacy.ts:11-115`). `CONTENT_RETENTION_POLICY_JSON` can change only the paid periods, since Free stays capped at 30 days. Rows saved while retention was off never expire until a backfill script runs (`docs/deployment/guide/part-7-operations.md:441-443`).

| Data | Where it lives | Plaintext | Default retention (Free / Paid) | How it is deleted or archived |
| --- | --- | --- | --- | --- |
| Call record: time, outcome, contact, web page and browser | `calls` | Yes | Kept forever | Archive hides; Delete call removes; business deletion |
| Transcript turns and translations | `transcripts` | Yes | 30 / 90 days | Hourly sweep deletes; Delete call removes |
| Call summary and outcome | `conversations.summary`, `conversation_sessions.summary` | Yes | Cleared with the transcript: 30 / 90 days | Sweep clears; Delete call removes |
| Call recording, stereo WAV | Bucket key `<businessId>/recording/<callId>/<objectId>.wav`, tracked in `storage_objects` | Yes; only Railway's disk encryption | 30 / 90 days | Sweep queues deletion; Delete call; business deletion |
| Website chat, SMS and team reply text | `messages.body`, `translation`, `media` | Yes | 30 / 365 days | Sweep overwrites with "\[content expired\]" and keeps the row; archive hides |
| Chat and SMS threads | `conversations` | Yes, no text | Kept forever | Business deletion only |
| Inbound SMS copy: From, To, Body | `provider_events.payload` | Yes | Forever (verified) | Business deletion only |
| Follow-ups (messages taken) | `inbox_items` | Yes | 30 / 365 days | Sweep scrubs the text and keeps the row |
| Unanswered questions | `unanswered_questions` | Yes | 30 / 365 days after last asked | Sweep deletes |
| AI traces, off by default | `ai_traces`, `ai_trace_contexts` | Yes | 30 / 30 days | Sweep deletes |
| Survey answers and quotes | `survey_answers` | Yes | 13 months on every plan | Sweep deletes |
| Contacts: name, phone, email | `contacts` | Yes | Kept forever | Only a contact with no history can be deleted |
| Appointments, website visitors, SMS consent events, change verifications | `appointments`, `widget_visitors`, `sms_consent_events`, `appointment_change_verifications` | Yes; appointments hold no free text | Kept forever | Business deletion only; appointments can be cancelled |
| Alert and call-email log | `operator_notification_deliveries` | Yes; chat alerts quote up to 240 characters | 30 days on every plan | Sweep scrubs and keeps the row |
| Webhook history and API replay bodies | `webhook_events.payload`, `idempotency_keys.response` | Yes | 30 days; 24 hours | Hourly jobs delete |
| Audit log | `audit_logs` | IDs and field names only | Forever, outliving the business | Only by hand in SQL |

Sources for the table: `packages/db/src/schema/index.ts`, `packages/domain/src/server/privacy.ts:11-115`, `packages/domain/src/server/storage.ts:305-332` and `docs/deployment/guide/part-7-operations.md:436-437`.

Archiving a call or a thread only hides it. Delete call, for owners and admins, removes the call, transcript, traces, follow-ups and summary, and queues the recording's deletion (`packages/domain/src/server/callDeletion.ts:38-94`). Billing rows, audit rows, survey responses and copies already sent stay (`docs/features/calls.md:84-91`).

A contact with any history cannot be deleted, and erasing a person fully takes manual SQL (`packages/domain/src/server/contacts.ts:161-190`). Business deletion removes everything but the audit log, and cancelling an account deletes nothing (`docs/features/account-cancellation.md:36-37`).

**Copies outside the database** escape the retention sweep, as does the SMS copy in `provider_events`. Encryption at rest covers only the database and its new backups, so each other copy needs its own decision.

| Copy | What it holds | How long it stays |
| --- | --- | --- |
| OpenAI stored session | Stereo WAV of every call, as `store: true` is set (verified, `packages/agent-core/src/live/session.ts:56`, `:72`) | 30 days, with no deletion endpoint (`docs/voice/runtime.md:269-282`); when the 30 days start is unverified |
| OpenAI abuse-monitoring logs | Inputs and outputs of live sessions and text calls | Up to 30 days unless Zero Data Retention applies ([OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)) |
| Email after each call | Summary and a link, or the whole conversation if the business picks it | Mailboxes indefinitely; Resend 30 days ([Resend pricing](https://resend.com/pricing)) |
| Chat alert emails or texts | First 240 characters of a visitor's message | Mailboxes and phones indefinitely |
| Webhook receivers such as Zapier, Make and n8n | Summary, caller name and number, taken messages, survey quotes | Each receiver's own rules |
| Railway logs | No content by rule, but lines are not redacted (`packages/telemetry/src/node.ts:419-456`) | 7 days on Hobby, 30 on Pro ([Railway docs: Logging](https://docs.railway.com/reference/logging)); 90 days on all plans per staff (unverified) |
| PostHog | Product events and masked session replay, no content by design | Events 1 year on Free, 2 years on new paid plans ([PostHog events retention](https://posthog.com/docs/data/events-retention)) |
| Database backups | The whole database, in plaintext | Up to 89 days on Railway ([Railway docs: Backups](https://docs.railway.com/reference/backups)); 30 days in the R2 copy (`docs/deployment/guide/part-5-production.md:160-172`) |
| Weekly recording sync | Every recording ever saved, deleted ones included | Forever: the guide says never to add `--delete` (`docs/deployment/guide/part-7-operations.md:329-345`) |
| `provider_events` in the database | Each inbound text's From, To and Body (verified, `packages/domain/src/server/sms.ts:138-144`) | Forever; the sweep never touches it |
| Twilio | Call logs and SMS bodies | SMS bodies until deleted (unverified, [search excerpt](https://support.twilio.com/hc/en-us/articles/223181008-Twilio-SMS-message-and-traffic-storage)); call logs past 13 months kept, per a 2021 notice ([Twilio changelog](https://www.twilio.com/en-us/changelog/changes-call-and-conference-log-availability)) |

## Who can read a conversation today

Anyone holding a database password, the Railway variables, the bucket keys or a backup can read every conversation in plain text. Row-level security stops application bugs from showing one business's data to another. It does not stop a person who holds a database password.

**Where a phone call's words and audio end up today.** Phases 1 and 2 lock the stores LobbyStack holds; the other copies need decisions.

```mermaid
flowchart LR
  caller["Caller<br/>dials the business's number"] --> twilio["Twilio SIP trunk<br/>encrypted in transit,<br/>records nothing"]
  twilio --> openai["OpenAI GPT-Live<br/>keeps each WAV<br/>for 30 days<br/>(decisions 1 and 2)"]
  openai --> worker["LobbyStack worker<br/>saves the transcript,<br/>copies the WAV"]
  worker -- after each call --> db["PostgreSQL database<br/>transcripts, summaries,<br/>chats and texts,<br/>all in plain text<br/>(Phase 1 encrypts them)"]
  worker -- after each call --> bucket["Recording bucket<br/>one stereo WAV per call,<br/>readable with<br/>the bucket keys<br/>(Phase 2 encrypts them)"]
  worker -- after each call --> sent["Copies sent out<br/>emails, webhooks, API,<br/>plain text by design<br/>(decision 9 trims the email)"]
```

A phone call passes Twilio, then OpenAI, which keeps the audio for 30 days. The worker then writes the transcript to PostgreSQL and the WAV to the bucket, both readable today. Backups copy both stores, so they hold ciphertext only once backups made before Phases 1 and 2 expire.

| Who | How they get in | What they can read |
| --- | --- | --- |
| Anyone with the `postgres` password | The migrate service's `DATABASE_URL` (`docs/deployment/bootstrap-variables.md:317`) | Everything, since superusers bypass row-level security ([PostgreSQL docs: Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)) |
| Anyone with the `lobbystack_app` or `lobbystack_worker` password | Admin and worker variables | Any business: the app role by claiming `system` (verified), the worker by design (`packages/db/src/cli.ts:712-717`) |
| `lobbystack_readonly` | NOLOGIN unless its password is set (verified) | Every tenant table, given a member's user id |
| Control, finance-export and auth roles | Their own passwords | No conversation text; account emails and phones, call metadata, password hashes |
| Railway workspace Admins and Members | Variables and logs; "Everyone in the Railway project can read the variable" (`docs/features/access-gate.md:105`) | Every password and key above, so everything |
| Railway staff | Support access, unless an Enterprise BAA is signed ([Railway docs: Compliance](https://docs.railway.com/enterprise/compliance)) | Running workloads; their actions appear in the audit log |
| Holder of the bucket keys | `S3_*` variables; buckets are reached over the public internet ([Railway docs: Storage Buckets](https://docs.railway.com/storage-buckets)) | Every recording |
| Holder of a backup | Railway backups, the R2 copy, the weekly recording sync | Everything as of that date, with no key needed |
| Code running inside the admin | Any remote code execution | Four role passwords and `ENCRYPTION_KEY` |
| Business members, viewers included | Dashboard sign-in (`packages/domain/src/server/voice.ts:543-548`) | Every transcript, recording and message of their business; reads are not logged |
| API keys and MCP grants | The `calls:read` scope, granted by owners and admins | Full transcripts and AI traces |
| Outside providers | OpenAI, Twilio, Resend, webhook receivers, PostHog | Their own copies, listed above |

Encryption at rest helps against the first eight rows, fully or in part. It does nothing for the last four, which see plaintext by design.

## Options to encrypt at rest

Only encryption done in the application, with keys kept away from the database, hides conversations from someone who queries it. Disk encryption and TDE protect stored media, while pgcrypto, proxies and vaults move the key toward the database or a vendor.

**Railway disk encryption** is already on: volumes, backups, buckets and variables use AES-256 under keys Railway manages ([Railway docs: Security](https://docs.railway.com/enterprise/security)). Customer-managed keys are not offered ([Railway Station: Privacy confirmations](https://station.railway.com/questions/privacy-confirmations-1f90c706)). It defeats stolen drives, not anyone reading through Railway's stack, and its coverage of older volumes is unverified.

**Transparent data encryption (TDE)** is not built into PostgreSQL 18 or 19 ([PostgreSQL 19 release notes](https://www.postgresql.org/docs/19/release-19.html)). Percona's pg\_tde needs Percona's patched server, and pg\_vault\_tde is young and leaves statistics in plaintext ([GitHub: percona/pg\_tde](https://github.com/percona/pg_tde), [GitHub: pg\_vault\_tde](https://github.com/labmiriade/pg_vault_tde)). On Railway either means a custom image without one-click HA, and anyone who runs SQL still sees plaintext ([Railway docs: PostgreSQL HA](https://docs.railway.com/databases/postgresql-ha)).

**pgcrypto** is installed but unused (`packages/db/migrations/0000_roles.sql:1`), and its key would travel to the database with every query. PostgreSQL's own docs tell anyone who cannot trust the database administrator to "do crypto inside client application" ([pgcrypto docs](https://www.postgresql.org/docs/18/pgcrypto.html)). A superuser can capture the key through statement logs, and a 2026 flaw requires PostgreSQL 18.6 or later ([PostgreSQL 18 logging docs](https://www.postgresql.org/docs/18/runtime-config-logging.html), [CVE-2026-14663](https://www.postgresql.org/support/security/CVE-2026-14663/)).

**Application-level envelope encryption** encrypts each value in Node with AES-256-GCM and a random 96-bit IV before it reaches the database ([NIST SP 800-38D](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf)). Each value carries a key id and is bound to its business, table and column ([AWS KMS: Encryption context](https://docs.aws.amazon.com/kms/latest/developerguide/encrypt_context.html)). Envelope means each business can get its own data key, stored only after a master key wraps it ([Google Cloud KMS: Envelope encryption](https://docs.cloud.google.com/kms/docs/envelope-encryption)).

The master key can live in a sealed Railway variable or in a KMS. OWASP gives keys kept beside the data "limited value", so custody decides the protection ([OWASP Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)). The code already has the parts: SecretBox, and a provider-keys design with its own key ring and row-bound values (`docs/roadmap/business-provider-keys.md:19`, `:46`).

**Encryption proxies and vaults** start with CipherStash, a TypeScript SDK with Drizzle support and searchable encryption in SQL ([CipherStash: Searchable encryption](https://cipherstash.com/docs/stack/cipherstash/encryption/searchable-encryption)). Every decryption depends on its hosted key service, and about 100,000 transcript lines a month would cost about $245 on Pro ([CipherStash pricing](https://cipherstash.com/pricing)). Acra's free edition has not shipped since September 2024, and Evervault starts at $995 a month ([Acra releases](https://www.github.com/cossacklabs/acra/releases), [Evervault pricing](https://evervault.com/pricing)).

**Twilio features** barely apply, because LobbyStack records nothing at Twilio: trunks default to Do Not Record ([Twilio Elastic SIP Trunking docs](https://www.twilio.com/docs/sip-trunking)). Its Voice Recording Encryption needs Enterprise or Security Edition, but its key-per-recording design is the pattern for Phase 2 ([Twilio Voice Recording Encryption](https://www.twilio.com/docs/voice/tutorials/voice-recording-encryption)). Message Redaction keeps SMS bodies out of Twilio's tools, but only for approved Twilio Editions customers ([Twilio Message Redaction](https://www.twilio.com/docs/messaging/guides/privacy-message-redaction)).

**OpenAI features** start with the `store` setting, which is off by default and which LobbyStack turns on (verified). When on, OpenAI keeps a stereo WAV of each GPT-Live session for 30 days ([OpenAI: Managing GPT-Live sessions](https://developers.openai.com/api/docs/guides/live-conversations)). Zero Data Retention, approved through OpenAI sales, removes the 30-day abuse logs and forces `store` off ([OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)).

Enterprise Key Management wraps stored data with your own KMS key but excludes beta features ([OpenAI Help: EKM](https://help.openai.com/en/articles/20000943)). OpenAI offers Canada storage-only residency, and live voice is processed only in the US or the EU ([OpenAI data residency guide](https://developers.openai.com/api/docs/guides/data-residency)). LobbyStack's text models already run with `store: false` (`packages/agent-core/src/model.ts:191-205`).

**Recording file encryption** is easy at write time, since the worker holds each WAV in memory before upload (`packages/domain/src/server/storage.ts:305-331`). Railway Buckets accept no server-side encryption headers, so only encrypting before upload keeps the key ours ([Railway docs: Storage Buckets](https://docs.railway.com/storage-buckets)). R2 and S3 customer keys either travel with every request or stay with the provider ([Cloudflare R2: SSE-C](https://developers.cloudflare.com/r2/examples/ssec/), [AWS S3 server-side encryption](https://docs.aws.amazon.com/AmazonS3/latest/userguide/serv-side-encryption.html)).

**Threats versus options:** "Yes" means conversations stay unreadable to that person. "Partial" usually depends on whether the person can also run code in a deployment, which holds the key at runtime.

| Threat | Railway disk encryption (on today) | TDE such as pg\_tde | pgcrypto | App-level, key in a sealed Railway variable (Phase 1) | App-level, master key in a separate KMS (Phase 3) | Proxy or SDK such as CipherStash |
| --- | --- | --- | --- | --- | --- | --- |
| Stolen disk at the provider | Yes | Yes | Yes | Yes | Yes | Yes |
| Leaked raw backup or snapshot | Raw media only | Yes | Yes | Yes | Yes | Yes |
| Leaked `pg_dump` or export | No | No | Yes | Yes | Yes | Yes |
| Leaked app or worker database password | No | No | Partial | Yes | Yes | Yes |
| Database superuser (`postgres`) | No | No | No | Yes | Yes | Yes |
| Railway workspace Admin or Member | No | No | No | Partial | Partial, and each use is logged | Partial |
| Railway staff with live access | No | No | No | Partial | Partial | Partial |
| SQL injection through the app | No | No | Partial | Partial | Partial | No |
| Compromised admin or worker | No | No | No | No | No, until access is revoked | No |
| Signed-in business member | No | No | No | No | No | No |

**KMS options from Railway** are all outside services, because Railway offers no key service. Each needs a stored credential in a sealed variable, since Railway issues no workload identity tokens ([Railway Station: OIDC tokens](https://station.railway.com/questions/does-railway-provide-workload-oidc-token-67d87e3d)). Railway has no Canadian region ([Railway docs: Deployment regions](https://docs.railway.com/reference/deployment-regions)), so each uncached unwrap from a Canadian KMS adds about 15 to 20 ms (unverified).

| Key service | Canadian region | One shared key, about 100,000 calls a month | A key per business, 100 or 1,000 businesses | Notes |
| --- | --- | --- | --- | --- |
| AWS KMS | ca-central-1 | About $1.24 | About $100 or $1,000 | $1 per key a month; 20,000 free calls; first two rotations add $1 each |
| Google Cloud KMS, software key | Montréal and Toronto | About $0.36 | About $6 or $60 | New organizations block service-account keys by default |
| Azure Key Vault Standard | Canada Central | About $0.30 | About $0.30, plus $1 per key per automated rotation | Software keys are RSA; AES needs Premium HSM |
| Self-hosted OpenBao or Vault on Railway | None | About $5 to $10 (estimate) | Same | We run unsealing, backups and upgrades, inside the app's trust domain |
| HCP Vault Dedicated | Not listed | About $450 to $1,150 or more (older prices) | Same | Too costly at this size |
| Infisical Cloud | None; US and EU only | $0 to $23 per identity (KMS on Free unverified) | Same | No envelope endpoint documented |
| CipherStash ZeroKMS | Not listed | $0 to $20, then per encryption | Built in | Every decryption depends on the vendor |

With data keys cached in memory, 1,000 businesses on four processes need at most about 120,000 KMS calls a month. A Canadian KMS keeps only the key in Canada, since the app and database run in Railway's US, EU or Singapore regions. Prices and regions come from [AWS KMS](https://aws.amazon.com/kms/pricing/), [Cloud KMS](https://cloud.google.com/kms/pricing), [Cloud KMS locations](https://docs.cloud.google.com/kms/docs/locations), [Azure Key Vault](https://azure.microsoft.com/en-us/pricing/details/key-vault/), [HCP Vault](https://developer.hashicorp.com/hcp/docs/vault/tiers-and-features), [Infisical](https://infisical.com/pricing) and [CipherStash](https://cipherstash.com/pricing).

## Effect on search, AI features and operations

Everything that shows or forwards a conversation runs in Node, so it keeps working once each read site decrypts. Nine uses inside SQL break or change, and only the searches and survey results are visible to users.

| Use inside SQL | What happens | Replacement |
| --- | --- | --- |
| Calls search (`packages/domain/src/server/voice.ts:470-476`) | Stops matching the summary and last transcript line | Search names, numbers and outcomes, or scan recent calls in the app |
| Messages search (`packages/domain/src/server/conversations.ts:591-606`) | Stops matching the latest message body | The same choices |
| Contacts search and 16 phone or email lookups | Break only if contacts are encrypted | Keyed hash columns and indexes, plus a deployment-wide key for migration 0078's cross-business lookup |
| Unanswered-question grouping | The unique index stops matching repeats | A keyed hash of the normalized question |
| Follow-up de-duplication (`voice.ts:718-724`) | SQL compares title and body | Plaintext ids in metadata; compare text in the app |
| Retention summary clearing (`packages/domain/src/server/privacy.ts:47-50`) | An equality check fails | Compare in the app; keep "\[content expired\]" plaintext |
| Survey results (`packages/domain/src/server/surveys/surveyResults.ts:257-305`) | SQL counts answers by value | Encrypt quotes and free text only, or count in TypeScript |
| AI trace context de-duplication | Keeps working, since the app makes the hash | Switch SHA-256 to a keyed hash |
| Analytics, dashboard counts, control panel, knowledge search | Unaffected | None |

**Search** loses less than it seems, because today's call search matches only each call's newest transcript line (`packages/domain/src/server/voice.ts:470`). Scanning in the app costs about 1 to 2.5 seconds of CPU for 300,000 transcript lines, fine for small businesses only. A keyed word index or CipherStash keeps word search but reveals which words repeat ([CipherSweet: Security](https://ciphersweet.paragonie.com/security)).

**AI features keep working** because summaries, translations, chat history and voice surveys all read through the domain layer in Node. So do the call email, webhooks, the v1 API, MCP, the CLI and outgoing texts. About 44 read sites in about 20 files must decrypt; the v1 serializers cover the API, MCP, CLI and webhooks in one place (`packages/domain/src/server/publicApi/resources.ts:231-298`).

Realtime events carry only ids and the live call never reads stored transcripts, so neither changes.

**Emails, the API and webhooks** still send plaintext out on purpose, as do calls to OpenAI and texts through Twilio. Only product choices, such as summary-only emails, shrink those copies.

**Backups** made after the backfill hold ciphertext, as long as the key never enters the database. Older backups keep plaintext until they age out: up to 89 days on Railway and 30 days in R2. The guide already warns that a backup is useless without the secrets in use when it was made (`docs/deployment/guide/part-1-prepare.md:70`).

**Key rotation** needs a key ring of its own, because `ENCRYPTION_KEY` cannot rotate without breaking API keys, calendars and webhooks. With a key id in every value, a new key takes new writes while a background job re-encrypts old rows. NIST suggests encrypting new data with a key for at most two years, then keeping it only for reading ([NIST SP 800-57 Part 1](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-57pt1r5.pdf)).

**Crypto-shredding** means destroying a key so its data can never be read again. With per-business keys wrapped by one master key, deleting a business's key row shreds its live data at once. Backups still hold the wrapped key, so shredding finishes only when the last backup expires, up to 89 days later.

A KMS key per business closes that gap. Once the KMS destroys it, after a 7 to 30 day wait, every backup copy is useless ([AWS key deletion](https://docs.aws.amazon.com/kms/latest/developerguide/deleting-keys.html), [Google key destruction](https://docs.cloud.google.com/kms/docs/destroy-restore)). Keys derived from the master key by formula can always be derived again, so they cannot be shredded.

**Performance** barely changes: AES-256-GCM in Node took 3 to 12 µs per short field on the research machine. A 50-row page adds about 1 to 1.5 ms, and a 10 MB recording encrypts in about 10 ms. Each value grows by 29 bytes, a third more if stored as base64 text, and encrypted transcripts stop compressing inside PostgreSQL.

**Engineering limits** come first: `voice.ts` (789 of 800 lines), `publicApi/resources.ts` (797) and the worker's `handlers.ts` (1,399 of 1,400) sit at their size ceilings (`scripts/module-size.ts:7-27`). Twenty-two test files also read content straight from tables.

## Recommendation

Build application-level envelope encryption in phases, starting with changes that need no keys. Phases 0 to 2 hide every conversation from anyone who has only database access, a dump, a new backup or the bucket. Phase 3 adds a key held outside Railway and deletion that reaches backups.

**Three phases close the gaps; a fourth moves the key off Railway.** The recommended order, with the decisions each phase needs first.

```mermaid
flowchart LR
  p0["Phase 0: no keys<br/>settings and small fixes<br/>that end the forever copies<br/>(decisions 1, 2, 7, 8 and 9)"] --> p1["Phase 1: content<br/>encrypts transcripts,<br/>chats and summaries<br/>(decisions 3, 4, 5,<br/>10 and 11)"]
  p1 --> p2["Phase 2: recordings<br/>encrypts each WAV<br/>before upload<br/>(decision 1 first)"]
  p2 -. optional .-> p3["Phase 3: KMS<br/>keys held outside Railway<br/>(decisions 5 and 6)"]
```

Phases 0 to 2 are the recommendation. Phase 3 follows once a second person can hold a separate KMS account.

**Phase 0, settings and tiny code changes with no new keys,** removes copies that encryption would otherwise have to chase.

1. Stop copying each inbound text's From, To and Body into `provider_events.payload`, and scrub old rows; nothing reads them.
2. Apply decision 1 on recording, and make `SECURITY.md` match the code.
3. Apply decision 8 on who may see transcripts and recordings.
4. On Railway, require two-factor sign-in, seal secret variables and keep Admin and Member seats few ([Railway docs: Security](https://docs.railway.com/enterprise/security)).
5. On Resend, turn on Enforced TLS for the sending domain ([Resend docs: TLS](https://resend.com/docs/dashboard/domains/tls)).
6. On PostHog, turn on "Discard client IP data", and check that summaries, survey quotes and questions carry the `ph-mask` class.
7. Prune deleted recordings from the weekly recording sync.
8. Correct `docs/features/multitenancy.md:7-10`, which says verify-rls checks "that a role can't pretend to be another".

Phase 0 removes copies that outlive their purpose and narrows who can reach Railway's variables. It encrypts nothing, so anyone with a database password still reads every conversation.

**Phase 1 encrypts content columns in the application.** A new cipher module encrypts each value with AES-256-GCM in Node, using a key ring in a new sealed variable apart from `ENCRYPTION_KEY`. Each value carries a key id and is bound to its business, table and column, in a format ready for per-business keys.

It covers transcripts, translations, message bodies, summaries, follow-ups, unanswered questions, AI traces, survey quotes, alert bodies, webhook history and API replay bodies. Values without the new prefix pass through, so old rows and the "\[content expired\]" marker keep working during the backfill. Decryption must insist on 16-byte authentication tags by passing `authTagLength: 16` ([Node.js DEP0182](https://nodejs.org/api/deprecations.html#DEP0182)).

1. Split `voice.ts` and `publicApi/resources.ts`, which sit at their size ceilings.
2. Ship readers that accept both plaintext and ciphertext, with a start-up check that the key is present and matches.
3. Set the key ring, which this research calls `CONTENT_ENCRYPTION_KEYS`, on the admin and worker of every deployment. Then turn on encrypted writes.
4. Run the per-business backfill as a dry run, then for real.
5. Test calls, chats, texts, the call email, webhooks, the API and search, then confirm ciphertext in psql.

Phase 1 protects against anyone who queries the database, whatever role or password they hold, and against dumps and new backups. It does not protect against people who can deploy code or read the key in Railway, a compromised app, signed-in members or outside copies. Metadata such as who called when stays readable, as do contacts if left plaintext, and older backups keep plaintext until they expire.

**Phase 2 encrypts recordings**: the worker encrypts each WAV with its own data key, in 64 KiB chunks that can stream and seek. A signed-in route on the admin decrypts and streams it, replacing the presigned bucket link. Old recordings are re-encrypted or left to expire within 30 to 90 days.

Phase 2 protects recordings from leaked bucket keys, storage-level access and the weekly sync copy. It does not touch OpenAI's 30-day copy, which only decisions 1 and 2 can remove, and it moves playback bandwidth onto the admin.

**Phase 3 adds a key service and per-business keys.** Each business gets a random data key, wrapped by a master key in AWS KMS in ca-central-1. That key sits in a separate AWS account that a second person controls, and costs about $1 to $1.24 a month ([AWS KMS pricing](https://aws.amazon.com/kms/pricing/)).

The app's credential may only wrap and unwrap, and each unwrap can name the business in the KMS audit log ([AWS KMS: Encryption context](https://docs.aws.amazon.com/kms/latest/developerguide/encrypt_context.html)). Unwrapped keys are cached per process, so the KMS is never called per row. Deleting a business destroys its data key, so its content is unreadable at once and in backups within 89 days.

Phase 3 adds an audit trail and an off switch outside Railway. It still cannot stop a compromised app, and a KMS outage would block keys not yet cached, so an outage drill matters.

**Not recommended:** TDE needs a custom image and still shows plaintext to anyone running SQL, and pgcrypto puts the key where the threat sits. Proxies and vaults add vendor cost or dependence, unless word search inside encrypted text becomes a must.

**Why it is worth doing:** Canadian law asks for safeguards that match the data's sensitivity, naming encryption as one ([OPC safeguards principle](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_safeguards/), [BC PIPA](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03063_01)). The regulator's breach test asks whether leaked data was "adequately encrypted", so ciphertext with safe keys lowers the harm ([OPC: Breaches of security safeguards](https://www.priv.gc.ca/en/privacy-topics/business-privacy/breaches-and-safeguards/privacy-breaches-at-your-business/gd_pb_201810/)). Encryption does not replace [recording notice](https://www.priv.gc.ca/en/privacy-topics/surveillance/02_05_d_14/), Quebec's assessment before data leaves the province, or PCI's ban on storing card security codes ([PCI FAQ 1210](https://www.pcisecuritystandards.org/faqs/1210/)).

## Effort

The recommended Phases 0 to 2 take about 19 to 28 developer-days, or about 10 to 17 hours of Claude build time. Developer-days are working days for one experienced TypeScript developer who already knows this code base. Claude build time is wall-clock hours for an AI coding agent working in this repository, not counting the maintainer's review and real-call checks.

For calibration, translated transcripts were estimated at 7 developer-days and took Claude about 2.5 hours to a merged pull request. Security work touches many files and tests, so this research allows about 0.45 to 0.6 Claude hours per developer-day. Each CI run takes about 8.5 minutes on develop/r3 (about 21 on develop/r2), and every pull request also updates `docs/`, which the estimates include.

| Phase or option | What it includes | Developer-days | Claude build time (wall-clock hours) | What the maintainer does |
| --- | --- | --- | --- | --- |
| Phase 0: settings and tiny code changes | Stop and scrub SMS copies in `provider_events`; recording switch; viewer rule; doc fixes | About 1 to 2 (rough) | About 0.5 to 1.5 | Railway two-factor, sealed variables and seats; Resend Enforced TLS; PostHog IP setting; OpenAI request if chosen; prune the recording sync; send a test text |
| Phase 1: content columns (option A) | Cipher module, about 14 writers and 44 read sites, SQL replacements, alert and webhook copies, backfill job, 22 test files, docs | 14 to 19 | 7 to 11, over 2 to 3 pull requests | Create the key and two offline copies; set it on every deployment; staged deploy; backfill; real call, chat, text, email, webhook, API and search checks; psql check |
| Phase 2: recordings (option D) | Chunked encryption before upload, streaming read, decrypting playback route, re-encryption job, tests | 4 to 7 | 2.5 to 4.5 | Play recordings in Chrome, Safari and on a phone; watch admin memory and bandwidth |
| Phase 3: KMS and per-business keys (options B and C) | Business key table, cached key service, shredding on business deletion, KMS adapter, outage handling, tests | 8 to 12 | 4 to 6 | Open a separate cloud account held by a second person; create the key and a use-only credential; set it on admin and worker; outage drill; real-KMS checks |
| Recommended total, Phases 0 to 2 | Phases 0, 1 and 2 | About 19 to 28 | About 10 to 17 | As above |
| With Phase 3 | Phases 0 to 3 | About 27 to 40 | About 14 to 23 | As above |
| Option E: keyed search indexes and encrypted contacts | Phone and email keyed hashes, contact encryption, word tokens | 10 to 15 more (6 to 9 for contacts alone) | 5 to 8 more (about 3 to 5 for contacts alone) | Accept whole-word search and word-frequency leakage |
| Option F: pgcrypto | The same sites as Phase 1, in SQL | 14 to 20 | 7 to 11 | As Phase 1; not recommended |
| TDE on Railway (pg\_tde) | Own PostgreSQL image and key server | Not sized | Not sized | Run the database ourselves; not recommended |

The research did not size Phase 0's code items, so its figure is rough, and Phase 1 already counts the SMS fix. Where the research gave days only, Claude hours use the ratio above.

Phase 3 needs the maintainer for real KMS checks, since Claude cannot reach a real KMS from its cloud container. Backfill run time is not included, because production row counts are unknown.

## Decisions for the maintainer

Eleven decisions wait for the maintainer, each with options, a recommendation and the reason.

1. **Recording: (a) keep recording every call, (b) add a per-business switch that is off by default, or (c) stop recording with `store: false`?** Recommended: (b), which `SECURITY.md` already promises; the research did not size it. Callers of businesses that never play recordings would then leave no audio anywhere, not even in OpenAI's 30-day copy.
2. **OpenAI: keep the standard 30-day retention, or apply for Zero Data Retention?** Zero Data Retention removes OpenAI's 30-day abuse logs, but forces `store` off, so no recording can exist. Recommended: apply only if you pick (c) in decision 1; otherwise name OpenAI's 30-day copies in the privacy policy.
3. **Phase 1 scope: (a) transcripts and messages only, (b) all content columns, or (c) all content plus contacts?** Recommended: (b), since (a) leaves readable copies in at least six other tables. Option (c) adds about 6 to 9 developer-days, or 3 to 5 Claude hours, for keyed phone and email lookups.
4. **Search: (a) names, numbers and outcomes only, (b) an in-app scan of the newest 1,000 calls or threads, or (c) a keyed word index?** Recommended: (a) first, then (b) if owners miss content search, since today's search reads only each call's last transcript line. Option (c) costs 4 to 6 more developer-days, about 2 to 4 Claude hours, and reveals which words repeat.
5. **Key custody: (a) a sealed Railway variable, or (b) a KMS in a separate cloud account that a second person controls?** Recommended: (a) for Phase 1 to close the database gap fast, then (b) in Phase 3. A key inside the Railway project is exposed to anyone who can deploy there; a separate KMS logs and can block each use.
6. **Per-business keys: (a) one key, (b) a random key per business wrapped by the master key, or (c) a KMS key per business?** Option (b) makes a deleted business unreadable at once and in backups within 89 days; (c) cuts that to 7 to 30 days. Recommended: (a) now in a format ready for (b), (b) in Phase 3, and (c) only if a contract demands it.
7. **Retention: keep today's plan periods, or shorten them?** Recommended: keep them, and end the forever copies instead: SMS bodies in `provider_events` and deleted recordings in the weekly sync. If you shorten paid periods through `CONTENT_RETENTION_POLICY_JSON`, keep them at 30 days or more, so Free never outlasts paid plans.
8. **Who may see transcripts and recordings: (a) every member, as today, (b) schedulers and above, or (c) admins and owners only?** Recommended: (b), with summaries still visible to viewers; the research did not size this small rule. Encryption does not change what a signed-in member sees, and nothing records who read or played what.
9. **Email after each call: keep the "Summary and the whole conversation" choice, or remove it?** Recommended: remove it, keep "Summary and a link", and turn on Resend's Enforced TLS. Mailbox copies outlive every deletion and every key, and Resend keeps each email for 30 days ([Resend pricing](https://resend.com/pricing)).
10. **Branch and migrations: `develop/r2`, the default for new work, or `develop/r3`, which takes only the work the maintainer names?** Recommended: `develop/r3`, with migrations numbered from 0172, because `develop/autoresponder` already uses 0167 to 0171. The research mapped `develop/r3`, which holds the translations, call deletion and surveys this work touches; `develop/r2` sits at migration 0155.
11. **Existing rows: (a) backfill them right after the readers ship, or (b) encrypt new writes only and let old plaintext expire?** Recommended: (a), with the resumable per-business job, because paid messages live 365 days and rows written with retention off never expire. Either way, backups made before the backfill keep plaintext for up to 89 days.

## What was checked

This report rests on a read-only study of the repository and of public web pages on 2026-12-08. No production system was contacted: no database, Railway project, bucket, Twilio account or OpenAI account.

The code is this repository's `develop/r3` at `d9402b7a`, the merge of fork PR #294. `releases/r3` (`3355095e`) had the same files that day. Every file path and line number above refers to that commit.

The `system` claim was verified by reading the policy code, not by running it. Railway's at-rest encryption, the pgcrypto flaw fixed in 18.6 and OpenAI's live-session retention were re-read on their source pages before publishing. Timings came from the research container (Node 22.23.5), not Railway hardware, and LobbyStack itself runs Node 26. Effort figures are estimates from code evidence and two calibration points, not a test build.

Left unverified: Railway's encryption of older volumes and its 90-day log storage, and when OpenAI's 30 days start or what its live-session logs hold. Also unverified: Twilio's SMS storage period and trunk recording encryption, whether a Railway Deployer sees variables, real KMS latency and production row counts. Replay masking was not checked on every screen.

**Sources**

- Railway docs (decisions 5, 6, 7 and 11): [Security](https://docs.railway.com/enterprise/security), [Compliance](https://docs.railway.com/enterprise/compliance), [Workspaces](https://docs.railway.com/projects/workspaces), [Variables](https://docs.railway.com/guides/variables), [Backups](https://docs.railway.com/reference/backups), [Storage Buckets](https://docs.railway.com/storage-buckets), [PostgreSQL HA](https://docs.railway.com/databases/postgresql-ha), [Deployment regions](https://docs.railway.com/reference/deployment-regions), [Logging](https://docs.railway.com/reference/logging), [Audit logs](https://docs.railway.com/enterprise/audit-logs)
- Railway Station answers (decision 5 and logs): [OIDC tokens](https://station.railway.com/questions/does-railway-provide-workload-oidc-token-67d87e3d), [privacy confirmations](https://station.railway.com/questions/privacy-confirmations-1f90c706), [log storage](https://station.railway.com/questions/how-long-are-logs-actually-stored-on-the-c60999d6)
- PostgreSQL and TDE (options and recommendation): [Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [pgcrypto](https://www.postgresql.org/docs/18/pgcrypto.html), [PostgreSQL 18 logging](https://www.postgresql.org/docs/18/runtime-config-logging.html), [CVE-2026-14663](https://www.postgresql.org/support/security/CVE-2026-14663/), [PostgreSQL 19 release notes](https://www.postgresql.org/docs/19/release-19.html), [percona/pg\_tde](https://github.com/percona/pg_tde), [pg\_tde FAQ](https://docs.percona.com/pg-tde/faq.html), [pg\_vault\_tde](https://github.com/labmiriade/pg_vault_tde)
- Encryption design (decisions 5 and 6): [OWASP Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html), [Google Cloud envelope encryption](https://docs.cloud.google.com/kms/docs/envelope-encryption), [AWS KMS encryption context](https://docs.aws.amazon.com/kms/latest/developerguide/encrypt_context.html)
- Standards and Node (Phase 1): [NIST SP 800-38D](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf), [NIST SP 800-57 Part 1](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-57pt1r5.pdf), [Node.js DEP0182](https://nodejs.org/api/deprecations.html#DEP0182)
- AWS and Google KMS (decisions 5 and 6): [AWS KMS pricing](https://aws.amazon.com/kms/pricing/), [AWS KMS key deletion](https://docs.aws.amazon.com/kms/latest/developerguide/deleting-keys.html), [Cloud KMS pricing](https://cloud.google.com/kms/pricing), [Cloud KMS locations](https://docs.cloud.google.com/kms/docs/locations), [Cloud KMS destruction](https://docs.cloud.google.com/kms/docs/destroy-restore)
- Other key services: [Azure Key Vault pricing](https://azure.microsoft.com/en-us/pricing/details/key-vault/), [HCP Vault tiers](https://developer.hashicorp.com/hcp/docs/vault/tiers-and-features), [Infisical pricing](https://infisical.com/pricing)
- Search, proxies and vaults (decision 4): [CipherSweet security](https://ciphersweet.paragonie.com/security), [CipherStash searchable encryption](https://cipherstash.com/docs/stack/cipherstash/encryption/searchable-encryption), [CipherStash pricing](https://cipherstash.com/pricing), [CipherStash architecture](https://cipherstash.com/docs/stack/reference/security-architecture), [Acra releases](https://www.github.com/cossacklabs/acra/releases), [Evervault pricing](https://evervault.com/pricing)
- OpenAI (decisions 1 and 2): [Data controls](https://developers.openai.com/api/docs/guides/your-data), [GPT-Live sessions](https://developers.openai.com/api/docs/guides/live-conversations), [Data residency](https://developers.openai.com/api/docs/guides/data-residency), [SIP guide](https://developers.openai.com/api/docs/guides/realtime-sip), [Enterprise Key Management](https://help.openai.com/en/articles/20000943)
- Twilio (options and Phase 2): [Elastic SIP Trunking](https://www.twilio.com/docs/sip-trunking), [Recording settings](https://www.twilio.com/docs/voice/recording-settings), [Voice Recording Encryption](https://www.twilio.com/docs/voice/tutorials/voice-recording-encryption), [Message Redaction](https://www.twilio.com/docs/messaging/guides/privacy-message-redaction), [SMS storage](https://support.twilio.com/hc/en-us/articles/223181008-Twilio-SMS-message-and-traffic-storage), [Call log availability](https://www.twilio.com/en-us/changelog/changes-call-and-conference-log-availability)
- Recording storage (Phase 2): [Cloudflare R2 SSE-C](https://developers.cloudflare.com/r2/examples/ssec/), [AWS S3 server-side encryption](https://docs.aws.amazon.com/AmazonS3/latest/userguide/serv-side-encryption.html)
- Email and analytics (decision 9 and Phase 0): [Resend pricing](https://resend.com/pricing), [Resend: sensitive data](https://www.resend.com/docs/knowledge-base/how-do-i-ensure-sensitive-data-isnt-stored-on-resend), [Resend TLS](https://resend.com/docs/dashboard/domains/tls), [PostHog events retention](https://posthog.com/docs/data/events-retention)
- Law and compliance (Recommendation): [OPC Principle 7: Safeguards](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_safeguards/), [OPC breach guidance](https://www.priv.gc.ca/en/privacy-topics/business-privacy/breaches-and-safeguards/privacy-breaches-at-your-business/gd_pb_201810/), [OPC on recording calls](https://www.priv.gc.ca/en/privacy-topics/surveillance/02_05_d_14/), [BC PIPA](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03063_01), [PCI SSC FAQ 1210](https://www.pcisecuritystandards.org/faqs/1210/)
