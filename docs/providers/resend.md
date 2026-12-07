# Configure transactional email

LobbyStack sends authentication and operational email through the worker's SMTP provider. The current flows include verification, password reset, email changes, notifications, and feedback delivery.

## Configure the environment

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_SECURE`
- `SMTP_USERNAME`
- `SMTP_PASSWORD`
- `EMAIL_FROM`
- `EMAIL_REPLY_TO` when replies should go elsewhere
- `APP_BASE_URL` for links in email
- `FEEDBACK_TO_EMAIL` for dashboard feedback delivery
- `ONBOARDING_FOLLOWUP_FROM` and `ONBOARDING_FOLLOWUP_SENDER_NAME` for the founder check-in email (worker only)

For local development, start Mailpit with `docker compose --env-file .env --profile development up -d mailpit` and point SMTP at port `1025`.

## Verification

1. Start PostgreSQL, Redis, admin, worker, and the SMTP provider.
2. Open `/forgot-password` and request a reset.
3. Confirm the worker consumes the email outbox job.
4. Open the message and complete the reset flow.
5. Repeat with signup verification and email change.
6. Submit dashboard feedback and confirm asynchronous delivery to `FEEDBACK_TO_EMAIL`.

## What the emails look like

`packages/providers/src/email/templates.ts` writes each email twice: as plain text, with a blank line between paragraphs and every link on a line of its own, and as HTML with the brand header (see [branding](../branding.md#emails-and-texts)). The founder check-in and dashboard feedback are plain text only. Every email ends by saying why the reader got it.

- Account emails (verification and reset codes, email changes, "you already have an account", the account a platform key made) use the account's dashboard language.
- An invitation uses the inviter's dashboard language, or English when it comes from the API. It names the business, who sent it and the role.
- Alerts and the daily summary are in English, like their texts. They name the business and link to the dashboard page to act on, and to Settings > Notifications, at `APP_BASE_URL`.

## Operate email in production

- Use a verified sender domain with SPF and DKIM.
- Keep SMTP credentials on admin/worker server runtimes only.
- Monitor outbox retries and dead-letter jobs.
- Store feedback before attempting delivery so provider outages do not lose submissions.

## Send the onboarding check-in email

The worker emails each new owner 24 hours after they finish onboarding and asks what they thought of LobbyStack. It skips owners who came back: a sign-in or any call more than an hour after onboarding counts as a return. It also skips owners whose email domain matches the sender's, so your team's test accounts don't get it.

Set both variables on the worker to turn it on:

- **`ONBOARDING_FOLLOWUP_FROM`**: the sender, such as `Sam from AlloPlace <sam@example.com>`. Replies go to this address, so use an inbox you read. The domain must be verified in Resend.
- **`ONBOARDING_FOLLOWUP_SENDER_NAME`**: the first name used in the email body and signature, such as `Sam`.

Leave either one empty to turn the email off. Each workspace gets the email at most once, and workspaces that finished onboarding before this feature shipped never get it.

## Send info package emails through Resend's API

On `develop/autoresponder`, the emails that carry a business's [info packages](../features/info-packages.md#sending) to callers and website visitors go through Resend's HTTP API when the worker has `RESEND_API_KEY`, with no SMTP. The API hands back each email's ID, which Resend's webhook events name, so each email becomes delivered, bounced or marked as spam, and an address that bounces for good or complains gets no package again ([what became of an email](../features/info-packages.md#know-what-became-of-an-email)). Without the key they go through the SMTP settings above, and their status stops at **Sent**.

- **`RESEND_API_KEY`**: a Resend API key with sending access, on the worker only.
- **`PACKAGE_EMAIL_FROM`**: the address they come from, such as `packages@send.example.com`, on a sending subdomain of its own and verified in Resend with SPF and DKIM. Complaints about a business's packages then count against that subdomain, not against the domain that sends sign-in codes. Unset, they use `EMAIL_FROM`'s address. The name shown is the business's sender name "via" the app's name.
- **`PACKAGE_EMAILS_PER_HOUR`**: the most package emails the deployment sends in an hour, on the admin and the worker; 500 unless set.
- **`RESEND_WEBHOOK_SECRET`**, on the admin: the signing secret of the Resend webhook that tells the dashboard what became of each email. Without it, package emails stay **Sent**, and no bounce or complaint stops an address or pauses a business ([when sending pauses](../features/info-packages.md#know-when-sending-pauses)). [Set up the webhook](#set-up-the-webhook) says how.

Each email carries an idempotency key, `info-package:<delivery id>`, so a retried job can't send it twice within Resend's 24 hours, and `List-Unsubscribe` headers for one-click unsubscribing.

### Set up the webhook

Resend signs every call a webhook makes with a secret that belongs to that webhook. The admin's `/api/webhooks/resend` (`apps/admin/app/api/webhooks/resend/route.ts`) checks each call against `RESEND_WEBHOOK_SECRET`, so only Resend can tell it that an email was delivered, bounced or marked as spam. Without the secret, the route answers 503 and package emails stay **Sent**.

Do this on each deployment that runs `develop/autoresponder`:

1. In Resend's dashboard, open **Webhooks** and click **Add Webhook**.
   - **Endpoint URL**: `https://<admin address>/api/webhooks/resend`, such as `https://test.example.com/api/webhooks/resend`.
   - **Events**: `email.delivered`, `email.bounced`, `email.complained`, `email.suppressed` and `email.failed`. Other events, such as opens and clicks, change nothing.
2. Open the new webhook's page and copy its **Signing Secret**, which starts with `whsec_`. Copy all of it, `whsec_` included.
3. Set `RESEND_WEBHOOK_SECRET` to it on the **admin**, not the worker, and redeploy the admin.
4. On the **worker**, set `RESEND_API_KEY` and `PACKAGE_EMAIL_FROM`, an address on a domain verified in Resend, and redeploy it. Without the key, package emails go over SMTP and carry no ID for the webhook's events to find. `PACKAGES_ENABLED=true` goes on both the admin and the worker.

On a deployment with `PROTECTION_TOKEN`, the access gate lets Resend's calls through, since `/api/webhooks/` is on its open list ([access gate](../features/access-gate.md)).

### Check that the webhook works

1. Send a package to each of Resend's test addresses, `delivered@resend.dev`, `bounced@resend.dev` and `complained@resend.dev`, [by hand](../features/info-packages.md#sending-by-hand) from a contact's page or from a website chat. They count against Resend's quota like any email.
2. Within a minute or so, the **Sent** tab of **Autoresponders** shows them as **Delivered**, **Bounced** and **Marked as spam**.
3. If they stay **Sent**, open the webhook's page in Resend, which shows the admin's answer to each call:
   - **200**: the call worked.
   - **401**: the secret doesn't match this webhook. Check that it was copied whole and that it is this deployment's webhook.
   - **503**: the admin doesn't have the secret yet, or hasn't been redeployed since it was set.

Send to `complained@resend.dev` only once: two emails marked as spam within 7 days pause the business on purpose ([when sending pauses](../features/info-packages.md#know-when-sending-pauses)), and **Resume sending** clears the pause. An address that bounced for good or complained gets no package again, so try it again with a label, such as `bounced+2@resend.dev`.

### Know these before you set it up

- **Each deployment gets its own webhook and secret.** When several deployments share one Resend account, a webhook can get events about emails another deployment sent. The admin stores such an event without a business and does nothing with it.
- **Set the variable right after you make the webhook.** Until the admin has it, Resend's calls fail, and Resend tries them again later. It may turn off a webhook that keeps failing; turn it back on from the webhook's page.
- **A deployment that doesn't run this branch** keeps `RESEND_WEBHOOK_SECRET` empty ([variables](../deployment/guide/appendix-a-variables.md)): its emails go over SMTP, so no event finds an email.
- **If the secret leaks,** rotate it on the webhook's page and put the new one in the admin's variable. For 24 hours Resend signs with both ([rotating a webhook's secret](https://resend.com/docs/api-reference/webhooks/rotate-signing-secret)).
