<div align="center">

# AI receptionist platform

### The open-source AI receptionist for phone calls, website chats, and appointments

This is an open-source AI receptionist platform for small businesses. It answers phone calls and website chats, books appointments, handles appointment changes, takes messages, and transfers calls to a person when needed.

It is built for clinics, salons, repair shops, local service companies, restaurants, property managers, and any business that loses revenue when nobody is available to answer the phone.

It gives teams a modern AI front desk under their own brand, hosted in the cloud for many businesses or self-hosted on their own infrastructure.

[Docs](./docs/README.md) &middot; [Deploy it](./docs/deployment/guide/README.md) &middot; [Develop](./docs/development/README.md) &middot; [Changelog](./docs/project/changelog.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-111111.svg)](./LICENSE) [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](https://www.typescriptlang.org/) [![PostgreSQL](https://img.shields.io/badge/backend-PostgreSQL-336791.svg)](https://www.postgresql.org/) [![Self-hostable](https://img.shields.io/badge/deploy-self--hostable-7c3aed.svg)](./docs/deployment/guide/README.md)

</div>

> The [docs](./docs/README.md) are the project's source of truth: [what the project is](./docs/project/overview.md), [how to deploy it](./docs/deployment/guide/README.md), [what changed](./docs/project/changelog.md) and [what is still open](./docs/project/open-items.md).

## Why teams use it

Most AI receptionist tools are closed, expensive, and difficult to adapt to real business workflows. This one is different.

- **Open source by default.** Inspect the code, self-host it, extend it, and keep control of your data.
- **Built for real phone calls.** Handle natural voice conversations, interruptions, live transfers, and messages for your team.
- **Calls, chats, and texts in one place.** Review calls, recordings, transcripts, website chats, and incoming texts from the same dashboard.
- **Scheduling built in.** Book, reschedule, and cancel appointments, with Google Calendar, Outlook, Cal.com, or Calendly.
- **Your own brand.** Each deployment shows its own name, logo, colour, links, and plans.
- **Designed for small businesses.** Guided setup, transparent pricing, and no enterprise-only feature gatekeeping.
- **Human fallback.** Transfer calls or escalate messages when the AI should not handle something alone.

## Core features

### ☎️ AI phone receptionist

The receptionist answers inbound calls with a natural voice agent trained on your business information. It can answer common questions, collect caller details, take messages, qualify requests, offer appointment slots, and transfer to a human when required.

### 🌐 Website chat and calls

One script tag puts the receptionist on a business's own website: a chat, a button that calls the receptionist from the browser, and live chat with the team when the business turns it on. A second snippet puts only a call button on a page. Each business can also publish a public page with the chat built in, and print QR code signs that open it.

### 💬 Text messages

Texts sent to the business's number land in the dashboard, and the team gets an alert. The team reads the thread and replies by hand. The AI doesn't answer texts: STOP and the other opt-out words opt the sender out, HELP and START get fixed replies, and ARRÊT and AIDE, their French forms, are answered in French.

### 📅 Appointment scheduling

The receptionist checks availability against the business's opening hours, staff, and services, offers time slots, books appointments, and sends a confirmation text and one reminder text 24 hours before, if the caller agrees. Callers can also reschedule or cancel during a later call. Bookings go into a connected Google Calendar or Outlook calendar, whose busy times the receptionist avoids, and a service can book in a Cal.com or Calendly event type instead, which sends its own emails.

### 📚 Knowledge base

Upload business information, FAQs, services, pricing, policies, and internal notes, or import pages from the business's website. The AI uses this knowledge to answer accurately and consistently, and keeps the questions it couldn't answer for the team to answer once.

### 🧑‍💼 Human handoff

The receptionist can transfer a live call, take a message, or notify the team by email or opt-in SMS when a person needs to respond.

### 📥 Shared inbox

Review calls, website chats, SMS threads, transcripts, recordings, appointments, and customer details from one dashboard, with an AI translation under anything said in a language other than the team's.

### 🔌 Integrations

The v1 HTTP API, a command-line tool, and an MCP server for AI assistants reach a business's calls, contacts, appointments, and settings, and signed webhooks tell other systems what happened. Apps for Zapier and Make are in `integrations/`, and n8n connects through the API and webhooks. It doesn't connect to CRMs yet.

## Use cases

The platform can be adapted for many local business workflows:

- Clinics and healthcare offices
- Salons, spas, and barbershops
- Auto repair shops
- Home service companies
- Restaurants
- Dental offices
- Law firms and professional services
- Property managers and real estate agents
- Any business that receives appointment, pricing, hours, or availability questions by phone

## Product areas

| Area | What it gives you |
| --- | --- |
| Voice reception | Inbound phone and browser calls answered by OpenAI GPT-Live, with Twilio phone numbers. |
| Receptionists | One or more per business, for each location, team, or language, each with its own name, greeting, location, opening hours, knowledge, numbers, and page. A brand can make each one a property's listing. |
| Business knowledge | Answers from structured business facts, text entries, documents, and imported website pages. |
| Booking | Service-aware scheduling with availability checks, mirrored to Google Calendar or Outlook, or booked in Cal.com or Calendly event types. Each calendar shows only on a deployment that has its settings. |
| Appointment changes | Safer cancellation and rescheduling flows with appointment lookup and verification. |
| Human handoff | Live transfer and follow-up tasks for calls that need staff attention. |
| Messages | Incoming texts with manual replies, connected to customer history. |
| Website widget | Embeddable chat, lead capture, browser calls, and a call-only Talk button, with per-site access controls. Restricted: new widget keys are off unless you set `WIDGET_KEY_ISSUANCE_ENABLED=true`. |
| Public pages and QR codes | A public page for each business and each receptionist, and printable QR code signs, which can also open a page on another website, with their scans counted. |
| Dashboard | Calls, messages, contacts, appointments, recordings, transcripts, follow-ups, and analytics together, in English, French, Spanish, or Serbian, with a help page for every screen and one page for all of an account's businesses. |
| Usage and billing | Plans from a file per brand, billed through Polar or Stripe: voice minutes, alert SMS, transfer attempts, website chats, storage, promo codes, prepaid packs, top-ups, and spending caps. |
| Branding | Each deployment's name, logo, colour, outside links, and plans come from a folder under `brands/`, picked by the deployment's address. |
| Off until switched on | Surveys a receptionist runs on calls and chats (`SURVEY_ENABLED`), packages of documents emailed to people who ask for them (`PACKAGES_ENABLED`), and an industry's starter knowledge at sign-up (`STARTER_KNOWLEDGE_ENABLED`). |
| Bring your own API keys | Self-hosted deployments can use your own Twilio, OpenAI-compatible AI, calendar, email, analytics, and billing provider credentials. |

## Technology

| Layer | Main components |
| --- | --- |
| App | Next.js, React, Tailwind CSS, shadcn/ui |
| Backend | PostgreSQL, Drizzle ORM, Redis, BullMQ |
| Voice | OpenAI GPT-Live over SIP and WebRTC, Twilio Elastic SIP Trunking |
| Agent | Vercel AI SDK, `gpt-6-luna` or any OpenAI-compatible model |

## Cloud or self-hosted

A deployment runs in one of two modes, set by `DEPLOYMENT_MODE`:

- **Cloud** (`cloud`): businesses sign up, pick a plan, and pay through Polar or Stripe, by the plans in the brand's `billing.json`. Each business still controls its receptionist's behavior, knowledge, services, rules, numbers, integrations, and team workflow from the app.
- **Self-hosted** (`self_hosted_standard`, Docker Compose's default): your team runs the stack on its own infrastructure, with its own PostgreSQL, Twilio, OpenAI-compatible AI, calendar, analytics, and email provider accounts, and every business gets the self-hosted plan, with no billing.

In both modes one deployment serves many businesses, and PostgreSQL's row-level security keeps each business's data apart.

To deploy on Railway, or with Docker Compose on one server, follow the [deployment guide](./docs/deployment/guide/README.md): it covers every variable, the phone path, email, billing, and the first run, and [part 0](./docs/deployment/guide/part-0-start-here.md) helps you pick a path. On Railway, the [bootstrap script](./docs/deployment/guide/part-4-test-environment.md#411-set-it-all-up-with-the-bootstrap-script) sets up most of an environment from one settings file.

Same open-source core either way.

## Architecture for contributors

The platform is a TypeScript monorepo with PostgreSQL as the durable source of truth. OpenAI hosts call audio; the admin app starts each call and the worker runs it.

```text
apps/
  admin/           Next.js dashboard and HTTP API
  worker/          asynchronous jobs, outbox dispatch, and live calls
  control/         read-only control panel for the deployment's operator
packages/embed/    Vite bundle for the embeddable website widget loader
packages/          database, domain, agent core, jobs, providers, telemetry, CLI, and shared contracts
brands/            each deployment's name, logo, colour, outside links, and plans
integrations/      the Zapier and Make apps
devops/            Railway setup and operations scripts, and support and sales knowledge bases
docs/              the project's documentation and source of truth
mintlify/          help pages and API reference for a Mintlify site, not published
```

The [code map](./docs/project/overview.md#find-your-way-around-the-code) says what each package holds, and the [architecture overview](./docs/architecture/overview.md) how they fit together.

## Get started

### Set up a business

1. Sign up on your deployment's dashboard.
2. Name the business, and add its owner's name and address if you like.
3. Choose a plan, on a deployment that takes payments.
4. Give the business's website, or skip. Onboarding saves the address and reads nothing: import the site from **Knowledge** once the dashboard opens.
5. Upload documents or paste text, or skip and add knowledge later.
6. Write the greeting callers hear, and pick the language calls open in.
7. Claim a business number, on a plan that includes one.
8. Configure AI settings, services, knowledge, and rules before sending live calls.

[Part 6 of the deployment guide](./docs/deployment/guide/part-6-first-run.md) walks through the first account and business.

### Make it your own

Each deployment shows the name, logo, colour, outside links, and plans of a folder under `brands/`: the one that claims the domain of its `APP_BASE_URL`, or else the one `BRAND_PRESET` names, as on `localhost`. [Brand a deployment](./docs/branding.md) says how to add yours.

### Run local development

```bash
pnpm install
pnpm env:generate
docker compose up -d postgres redis
pnpm db:migrate
pnpm --filter ./packages/telemetry build
pnpm dev
```

`pnpm env:generate` writes `.env` from `.env.example` with new random secrets. The admin loads the telemetry package from its build output, so build it again after you pull changes to `packages/telemetry`.

Open the dashboard at `http://localhost:13000`. Use `localhost`, not `127.0.0.1`. From any other address, sign-in says "Incorrect email or password" and the admin logs `Invalid origin`.

Local development stores recordings and uploads on disk, in the folder `LOCAL_STORAGE_PATH` names. Set `STORAGE_PROVIDER=s3` when you need to test an S3-compatible service.

The dashboard, sign-up, onboarding, and knowledge you type in work with no outside accounts. Website chat and browser test calls need an OpenAI API key, and any other feature whose account isn't set up fails when you use it. [Part 2 of the deployment guide](./docs/deployment/guide/part-2-local-development.md) is a step-by-step local setup that says what works on your computer, and [part 3](./docs/deployment/guide/part-3-outside-services.md) sets up each provider.

### Deploy with Docker Compose

```bash
git clone https://github.com/<owner>/<repository>.git
cd <repository>
node scripts/generate-env.mjs
# Set APP_BASE_URL, OPENAI_API_KEY, and your Twilio credentials in .env.
docker compose --env-file .env up -d --build
```

The stack uses stdout logs and health endpoints without running monitoring containers. Set `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS` to send server telemetry to PostHog or another OTLP-compatible backend.

For prerequisites, going live, helper scripts, and troubleshooting, see [production with Docker Compose](./docs/deployment/guide/part-5-production.md#53-alternative-production-on-your-own-server-with-docker-compose) in the deployment guide.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](./CONTRIBUTING.md) and [develop and test](./docs/development/README.md), keep durable business logic in the domain and database layers, and put the receptionist's tools in the agent core. A pull request updates the docs it changes.

Before opening a PR, run:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## License

Licensed under the [MIT License](./LICENSE).
