# Find your way around the docs

This folder is the project's source of truth: what the fork is and how it got here, how to deploy, run and change it, how each feature works, what was decided and why, and what is still open. Pages that describe code say which commit of `main` they were checked against. When a page and the code disagree, fix the page in the same pull request as the code, or in the next one.

## Start here

- [Understand the project](project/overview.md): what the fork is, where it runs, its branches, how a change reaches `main`, and where things are in the code.
- [Deploy it from GitHub](deployment/guide/README.md): the step-by-step guide, from accounts to the first business.
- [Develop and test](development/README.md): set up a checkout and run the checks a pull request needs.
- [Track the open items](project/open-items.md): what only the maintainer can do, try or decide, the code to build, and what each triage closed.
- [Find the future features](roadmap/README.md): what research proposed and nobody has built yet, one page each, with the plan, the effort and the decisions it waits on.

## Know the project

| Page                                 | What it holds                                                                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Overview](project/overview.md)      | The fork, the demo, the branches, making a change, a map of the code, what stays out of a public repository                                                                  |
| [History](project/history.md)        | The original project from March to October 2026, and the fork since                                                                                                          |
| [Changelog](project/changelog.md)    | Every pull request merged into the fork's `main`, newest first                                                                                                               |
| [Decisions](project/decisions.md)    | The maintainer's decisions, and the architecture decisions (ADRs)                                                                                                            |
| [Open items](project/open-items.md)  | What is waiting, and on whom                                                                                                                                                 |
| [Future features](roadmap/README.md) | Sign-in with Google and Microsoft, intake forms, custom voices, each business's own provider keys and the rest of what was researched, each with its plan, effort and status |

## Deploy and run it

| Page | What it holds |
| --- | --- |
| [Deployment guide](deployment/guide/README.md) | Parts 0 to 8, from preparing accounts to troubleshooting, and appendices with every variable, command, checklist and outside site |
| [Run the platform](platform.md) | The local stack in Docker, health checks, certification, backups |
| [Run and debug on your desktop](voice/local-debugging.md) | Docker, VS Code and a tunnel for real calls and texts |
| [Brand a deployment](branding.md) | The name, logo, colour and outside links each deployment shows |
| [Polar](providers/polar.md), [Stripe](providers/stripe.md) and [email](providers/resend.md) | Setting up payments and email |
| [Alerts](operations/alerts.md), [backup and restore](operations/backup-restore.md), [error tracking alerts](telemetry/provider-failure-error-tracking.md) | Runbooks for a running deployment |
| [Move a Railway deployment to PostgreSQL 18](../devops/redeploy.md) | A new Railway project beside the old one, the data copied from a computer at a quiet hour, and the address moved, step by step, with `devops/redeploy.mjs status` showing where a move stands, its `prepare`, `trial`, `cutover`, `check`, `finish` and `retire` doing the steps, and `back` going back; on `develop/r2` |
| [Railway infrastructure as code](deployment/railway.md) | The original project's `.railway/railway.ts`; the fork deploys by the guide instead |

## Understand the features

| Page | What it covers |
| --- | --- |
| [Several receptionists](features/receptionists.md) | A receptionist for each location, team or language: the Receptionists page, plan limits, who answers each number, widget and QR link, knowledge for chosen receptionists, receptionist pages and QR links with scan counts |
| [Phone and browser calls](features/calls.md) | GPT-Live, the recorded greeting, the time limit, AI traces, archiving a call |
| [Caller authentication](features/caller-authentication.md) | The four ways to verify a caller before an appointment change, including keypad PINs |
| [Phone numbers](features/phone-numbers.md) | Picking or claiming a business's Twilio number, and debugging a failed pick |
| [Text messages](features/sms.md) | Texts in and out: hand replies, consent, alerts and who they come from |
| [Read calls and chats in the team's language](features/translations.md) | An AI translation under each call turn, website chat message and text that isn't in the business's translation language, English unless the business changes it: the bubble, **Show translations**, **Translate** for older ones, the setting on **AI settings**, the email after each call and the API; on `develop/r3` |
| [Run a survey through a receptionist](features/surveys.md) | A list of questions a receptionist asks on a call or in a chat, with typed answers to count and group: what a survey, a version and a question are, the **Surveys** page, a survey's editor and its results page with a chart, each question's figures and a CSV export, how answers are checked and counted, and the tables; built on `develop/survey` and on `develop/r3` since fork PR #273, off unless `SURVEY_ENABLED` is on, where a call is told to run its receptionist's survey and starts a response to it, a website chat shows what the survey is, runs it one question at a time and saves each checked answer, a response from a page that a QR sign opened names the sign, a job reads a finished call's answers from its transcript, keeping only what the caller said, and closes a chat its visitor left, the results page counts the responses a team member chooses to see, each response is sorted into the cohorts its answers meet, which owners and admins add on the results page and everyone on the team reads there, a cohort can alert the team to each new response that joins it, with a button in the email that opens the response, a person who answers again within a survey's days counts once, with their other responses kept as repeats that the results leave out unless asked, the team is told when one QR sign brings 10 responses to a survey within an hour, an owner or an admin can have AI write a survey's first draft in its editor, the v1 API reads surveys and their responses under a scope of its own and adds, changes and publishes a survey under a second one, two webhook events send a response to a business's own system when it ends and when it joins a cohort, and a response is deleted with its answers 13 months after it started; untried on a real call or with a real text model |
| [Email a package of documents to people who ask](features/info-packages.md) | Info packages, **Autoresponders** in the dashboard, on `develop/autoresponder` and, since 2026-12-15, `develop/r3`, off unless `PACKAGES_ENABLED` is set: files and links a business prepares once, emailed with a download link to a caller or website visitor who asks, under six limits, with a Sent log, one-click unsubscribing and the plan limits beside billing; the packages callers asked for and didn't get wait there for the team, the team sends a package by hand from a contact or a call; a package's email can have its own subject and text in French, Spanish, Serbian or English; and the API, the CLI and a webhook event reach packages, with the Sent log saved as a CSV file |
| [Archive conversations in Messages](features/messages.md) | Taking a conversation off the Messages list without deleting it, finding it under **Archived** and restoring it |
| [Help pages for every screen](features/help-pages.md) | A help page for each screen of the app, brand-neutral, opened from the question mark at the top right of every screen in a panel beside it, public at `/en/help`, and in one Markdown file for AI assistants |
| [Answer support and sales questions about the app with its own AI agents](features/support-knowledge-base.md) | A brand's knowledge bases in `devops/kb/`: for support, screen guides that `pnpm help:kb` writes from the help pages and topic guides written for the brand; for sales, a separate business's guides with selling notes, scenarios and plan advice; the FAQs every call keeps ready, and loading each with `lobbystack onboard`; RealInfoBot's on `develop/r2`, AlloPlace's on `develop/r3` |
| [Use the dashboard on a phone](features/dashboard-on-phones.md) | The menu button's row and the space above page titles on a phone, the rules that keep it tight, and what still doesn't fit a phone |
| [Email](features/email.md) | Every email the worker sends, and its layout |
| [Website widget](features/website-widget.md) | Chat, browser calls and live chat on a business's website, or only a Talk button that calls the receptionist |
| [Public page and QR code](features/public-profile-and-qr.md) | `/profile/<slug>` and the printable QR code |
| [Time zones and calendars](features/timezone-and-calendar.md) | A business's time zone and Google Calendar, and what each symptom means |
| [Outlook, Cal.com and Calendly](features/calendar-integrations.md) | Outlook as a second mirrored calendar, and services that book in Cal.com or Calendly event types: setup at each provider, what each does, and what each symptom means. On `develop/calendars`, on `develop/autoresponder` since 2026-12-12, and on `develop/r3` since 2026-12-15 |
| [Many businesses on one deployment](features/multitenancy.md) | What each business has to itself and what the deployment shares |
| [See all your businesses on one page](features/all-businesses.md) | The **All businesses** page for an account with many businesses, up to 500, such as a company with a business for each building: every business with what waits for a person there, its calls, chats and minutes, a search, filters and a button that opens it, read with one statement from a daily count the worker keeps; on `develop/r3` |
| [Set up a business in onboarding](features/onboarding.md) | The steps from sign-up to the dashboard, and the website step, which since fork PR #127 saves the address and reads nothing |
| [Start a business with its industry's knowledge](features/starter-knowledge.md) | The industry step at the end of onboarding, strata management first, its cards two to a row with a line on what each covers, and the starter knowledge each of 15 industries loads through the upload, FAQ, rule and service paths: guides, common questions, safety rules and suggested services, in English and French; which industries a deployment offers, from its brand file or two variables; the Knowledge page's card, the API, `lobbystack starter`, the operator's upgrade to a new template version, and how the templates are written and checked; off until `STARTER_KNOWLEDGE_ENABLED` is set, on `develop/r3` |
| [Delete a business](features/business-deletion.md) | An owner deleting one of their businesses for good, never an account's first, and what goes with it |
| [Cancel an account](features/account-cancellation.md) | An owner closing their account's last business without deleting anything, confirmed by email, and bringing it back |
| [API, CLI and integrations](features/api-cli-integrations.md) | The v1 API, MCP server, CLI, webhooks, Zapier, Make and n8n |
| [Unanswered questions](features/unanswered-questions.md) | The questions the receptionist couldn't answer, and answering them as text entries |
| [Logs, errors and alerts](features/observability.md) | Logs, PostHog, following one call, watching every copy of the admin and the worker, and what to alert on |
| [Close a test deployment to strangers](features/access-gate.md) | One variable on the admin, `PROTECTION_TOKEN`, that answers a bare 404 at every page and API until a browser opens the access link once, while webhooks, health checks, the website widget, the API and MCP stay open; on `releases/r2` |
| [See every business and account in the control panel](features/control-panel.md) | A read-only website for the deployment's operator: every business and account with their emails and phone numbers, usage and billing, on a Railway service of its own behind a Cloudflare Tunnel and Cloudflare Access, reading the database as `lobbystack_control`. The bootstrap script sets it up with `CONTROL=yes`; on `develop/r2` |
| [Billing](billing/README.md), [its data](billing/data-model.md) and [its design history](billing/design-history.md) | Plans, usage, Polar and Stripe, promo codes, and why it is built this way |
| [Prepaid minute packs](features/prepaid-packs.md) | Minutes paid once that last a set number of days, beside the plans: the packs on sale, buying one, how calls draw on it, switching to and from a subscription, refunds, disputes and the end of a pack |
| [Top-ups](features/top-ups.md) | Extra minutes, texts, transfers and chats on top of any plan, which never change it: an operator's grant, a top-up code under **Have a promo code?**, or a top-up on sale that a business on Free or a prepaid pack buys once; how uses draw on them, refunds and disputes, and which promotion fits which way; on `develop/r2` |
| [Sign-in email addresses](auth-email-normalization.md) | How addresses are compared |

## Understand the architecture

- [Platform architecture](architecture/overview.md), [the voice runtime](voice/runtime.md) and [knowledge](knowledge/architecture.md).
- [Telemetry](telemetry/architecture.md): its [events](telemetry/event-taxonomy.md), [KPIs](telemetry/kpi-spec.md) and [data quality checks](telemetry/data-quality-checklist.md).
- [Test a voice change](voice/testing.md) with `pnpm voice:eval` and `pnpm voice:call`.
- [Test a change to the receptionist's text replies](features/sms-replies-testing.md) with `pnpm text:eval`, on `develop/sms`.
- The architecture decisions, [ADR 0001](adr/0001-monorepo.md) to [ADR 0012](adr/0012-book-in-the-business-scheduler.md), listed in [decisions](project/decisions.md#read-the-architecture-decisions).

## Look things up

- [Route catalog](reference/routes.md): every page and HTTP route, its file and who can reach it.
- [API gaps](reference/api-gaps.md): what the dashboard can do that the v1 API can't yet.
- [Environment variables](deployment/guide/appendix-a-variables.md) and [commands](deployment/guide/appendix-b-commands.md).
- [Bootstrap script variables](deployment/bootstrap-variables.md): every setting, secret and Railway variable `devops/bootstrap.mjs` reads, keeps or writes, where each comes from, and how it is checked.
- [The admin API's conventions](validation/api-contracts.md).

## Read the reviews and research

- [Reviews](reviews/README.md): the phone call path, the website widget and how far it scales, the whole codebase, what limits scale, billing, running two or more copies, the code's technical quality, the survey feature's code, the info packages code after a merge, and the calendar integrations' code, each with what has happened since.
- [Research](research/README.md): voice platforms, an Azure port, Cloudflare, Railway automation, observability, sign-in with Google and Microsoft, forms filled from calls, a cloned voice, each business's own provider keys and protecting a test deployment's address, plus the voice agent market, a QR place guide and the brand name.
- [Conversation privacy and encryption at rest](../devops/conversation-encryption-at-rest.md): what protects conversations today, what is stored and for how long, who can read it, and how to encrypt transcripts and recordings so that nobody querying the database can read them, researched on `develop/r3` on 2026-12-08.
- [Future features](roadmap/README.md): what the reviews and research proposed and isn't built, kept current where the studies keep their dates.

## Read the original project's records

The original project wrote these before the fork, while it moved from Convex to this stack and readied it for production in September and early October 2026. They keep their evidence as it was and aren't kept up to date; each says so at the top. Some still describe tooling the repository runs.

- Certification: the [runbook](validation/certification-runbook.md), [PostHog and OpenTelemetry checks](validation/posthog-otel-validation.md), [production readiness](validation/production-readiness.md) and the [soak tooling](operations/soak-certification.md).
- Reports: the [Next.js audit](validation/nextjs-mcp-audit-2026-09-11.md), [performance](validation/performance-optimization.md), [query plans](validation/query-plan-remediation.md), [voice answers from knowledge](validation/voice-knowledge.md), [readiness on 09-12](validation/readiness-implementation-2026-09-12.md) and [09-13](validation/readiness-progress-2026-09-13.md), the [staging release](validation/staging-release-2026-09-11.md) and the [staging repairs](deployment/staging-environment-report-2026-09-08.md).
- Plans: [provider events](operations/provider-ingress-plan.md) and the [reliability rollout](operations/remediation-rollout.md).
- The original's landing site on [Cloudflare Pages](deployment/landing-cloudflare-pages.md), which the fork doesn't publish.

The `*.json` files in `validation/` are inputs to the parity scripts and browser tests, not documents.

## Keep this folder true

- **Update the docs in the pull request that changes the code:** the feature page it changes, a row in the [changelog](project/changelog.md), [open items](project/open-items.md) for anything left to do after the deploy, the [deployment guide](deployment/guide/README.md) for a new variable or step, the [route catalog](reference/routes.md) for a new page or route, and [decisions](project/decisions.md) for a new decision.
- **Say what you checked.** A page that describes code names the branch and the commit it was checked against, such as `develop/r2` at `88830a3`; update it when you check the page again.
- **Triage the open items when they stop being easy to act from.** Check each item against the code and the deployments, move what is done or obsolete to a dated group under [done or obsolete](project/open-items.md#done-or-obsolete) with the reason, and update the page's first line. Between triages, a pull request that finishes an item moves it to the group for the day it merges.
- **Give each proposed feature a roadmap page.** Research or a review that proposes a feature adds a page to the [roadmap](roadmap/README.md); the pull request that builds it describes the feature on its features page and removes the roadmap page.
- **Keep dated records as they were.** Reviews, research and the original project's records keep what they found on their date, with a note on what has happened since. Fix a wrong fact, but don't rewrite history.
- **Keep it public.** The repository is public: no secrets, keys, personal names, emails or phone numbers, no customer or demo business data, and no links to private documents ([what stays out](project/overview.md#keep-public-things-public)).
- **Don't link to the original project's sites.** Name them in words, such as "the original project's documentation".
- **Keep the paths code points to.** Code and scripts name `branding.md`, `deployment/railway.md`, `operations/alerts.md`, `operations/backup-restore.md`, `telemetry/provider-failure-error-tracking.md`, `validation/certification-runbook.md`, `validation/posthog-otel-validation.md`, `validation/production-readiness.md`, `voice/runtime.md`, `voice/testing.md` and the `validation/*.json` files, and `pnpm replacement:drift` fails when some of them are missing. Move one only with the code that names it.
- **Write for someone who wasn't there.** Lead with what is true now, use the screens' and commands' own words, and link to the page that explains something rather than repeating it.

`mintlify/` and `apps/landing/` hold the original project's help pages and website, which the fork doesn't publish. `pnpm api:openapi` still writes the API reference's OpenAPI file into `mintlify/`.
