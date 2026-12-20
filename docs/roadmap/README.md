# Find the future features

This folder holds the features that research or a review proposed and nobody has built yet, one page each: what the feature would do, how to build it, the effort, and what it waits on. The studies behind them keep their findings as of their dates in [research](../research/README.md) and [reviews](../reviews/README.md); these pages are kept current instead. Nothing here is started unless its page says so. Efforts are the studies' rough estimates for one developer, so check them against the code before planning on them. Checked against `develop/r2` at `88830a3` (2026-11-23).

Each feature has a status:

- **Waiting on a decision:** the research is done, and the maintainer's answers decide what gets built. They are listed on its page and in [open items](../project/open-items.md#decide-these).
- **Ready when needed:** recommended work with no open question, to build when traffic, a customer or a deadline calls for it.
- **Started:** partly built; its page says what is built and what is left.
- **On hold:** designed, but later evidence points elsewhere.

## Know the features

**Sign-in and providers**

| Feature | What it gives | Effort | Status | Study |
| --- | --- | --- | --- | --- |
| [Sign in with Google and Microsoft](google-microsoft-sign-in.md) | Google and Microsoft buttons beside the password, joining existing accounts safely | About 11 days in 2 pull requests; Google alone about 8 | Waiting on 8 decisions | [2026-10-25](../research/google-microsoft-sign-in.md) |
| [Let businesses bring their own OpenAI and Twilio keys](business-provider-keys.md) | Each business on its own provider bills and limits, with the deployment's keys as the default | 32 to 49 days in 6 pull requests; own OpenAI keys for chat and browser calls first, in 11 to 17 | Waiting on 9 decisions | [2026-10-25](../research/business-provider-keys.md) |

**Onboarding**

| Feature | What it gives | Effort | Status | Study |
| --- | --- | --- | --- | --- |
| [Carry the brand's colours into onboarding](onboarding-brand-colours.md) | The brand's accent on onboarding's main buttons and progress dots, as on the sign-in pages | About 1 day | Ready when needed | None; the sign-in pages' design of 2026-11-15 ([branding](../branding.md#color-the-sign-in-pages)) |
| [Read the business's website during onboarding, as an option](onboarding-website-option.md) | The website read during onboarding again, where and when the deployment chooses, now that fork PR #127 makes the website step only save the address | Not estimated; most of the code is kept | Waiting on 3 decisions | None; the maintainer's request of 2026-11-02 |
| [Take industry starter knowledge further](starter-knowledge-next.md) | A retrieval check and call scenarios for the templates, a newer version from the Knowledge page, a brand's own list of industries, more industries and Spanish | A quarter of a day to 2 days each, and half a day for each industry in each language | Ready when needed | None; the design of 2026-12-01, approved the same day |

**Receptionists**

| Feature | What it gives | Effort | Status | Study |
| --- | --- | --- | --- | --- |
| [Take several receptionists further](receptionists-next.md) | A chat handed to another receptionist, alerts and closures per receptionist, more numbers per business, and team members limited to some receptionists | 1 to 5 days each; 5 or more for limited members | Ready when needed; more numbers waits on a decision about plans | The design of 2026-11-02, built on `releases/r2` ([receptionists](../features/receptionists.md)) |

**Calls and conversations**

| Feature | What it gives | Effort | Status | Study |
| --- | --- | --- | --- | --- |
| [Fill intake forms from calls and chats](intake-forms.md) | The receptionist asks a business's questions, and the form fills itself with the caller's words as evidence | A first version in 15 to 23 days and 5 pull requests | Waiting on 9 decisions | [2026-10-25](../research/intake-forms.md) |
| [Give calls a custom voice](custom-voices.md) | A voice of the deployment's own, a clone of a real person's voice, or a choice per business | 2 days for one voice; 3 to 4 for a picker; 8 to 12 for clones per business | Waiting on OpenAI and 7 decisions | [2026-10-25](../research/custom-voices.md) |
| [Make the voice engine swappable](voice-provider-seam.md) | Calls that can move off GPT-Live, or add a second voice source, by configuration | 3 to 5 weeks for phone calls | Waiting on a decision | [2026-10-06 to 10-08](../research/voice-platforms.md) |
| [Show why a call went wrong](call-diagnostics.md) | A diagnostics tab on each call page | 1 to 2 days for a first cut, 4 to 6 in full | Waiting on a decision | [2026-10-09](../research/observability-options.md) |
| [Take number blocking further](number-blocking-next.md) | Blocking a number before it calls, blocking it in all of an account's businesses, declining calls with no caller ID, and a blocked number's texts left out of **Messages** | A quarter of a day to a day each | Ready when needed; declining hidden numbers waits on the spam settings | The plan of 2026-11-30 behind [blocking a caller's number](../features/calls.md#block-a-callers-number), fork PR #262 |
| [Translate the team's replies into the visitor's language](reply-translation.md) | A reply typed in the team's language reaching a visitor who wrote in Spanish in Spanish, with the typed words kept beside it | About 3 days | Ready when needed | The research of 2026-11-30 behind [translations](../features/translations.md) |
| [Encrypt conversations at rest](conversation-encryption.md) | Transcripts, chats, texts and call recordings that nobody with only a database password, a dump, a new backup or the bucket keys can read | 19 to 28 days for Phases 0 to 2, or about 10 to 17 hours of Claude build time; 8 to 12 more days for a key service and a key for each business | Waiting on 11 decisions | [2026-12-08](../../devops/conversation-encryption-at-rest.md) |
| [Let the receptionist answer texts](sms-ai-replies.md) | Short replies from the receptionist to the texts people send a business's number, with STOP, the team's take-over and an allowance of their own handled first; off until a deployment and a business switch it on | 0.5 to 1 day for the opt-out words, then 12.5 to 16.5 days in 4 pull requests for Canadian texters, and 8 to 13 for phase 2; US texters later, after each business's registration | Started on `develop/sms`: the opt-out words built (fork PR #329); the maintainer answered the 17 decisions on 2026-12-19 | [2026-12-06](../research/sms-ai-replies-rules.md), and [the design](sms-ai-replies-design.md), checked again on 2026-12-13 and 2026-12-19 |
| [Send texts to a list of contacts](sms-contact-lists.md) | A notice to the people booked on a day, then announcements to contacts who opted in, with consent, STOP, hours and the plan's texts checked first; off until a deployment switches it on | 4 to 6 days for notices, 10 to 15 for announcements; US phones and imports later | Waiting on 8 decisions | The sketch of 2026-12-13, and [texts the business starts](../research/sms-ai-replies-rules.md#know-the-rules-for-texts-the-business-starts) |
| [Run the phone path on Azure in C#](azure-phone-path.md) | The phone path as Azure Functions, for needs only Azure meets | 44 to 65 days, plus a pilot | On hold | [2026-10-07](../research/azure-port.md) |

**The website, scale and operations**

| Feature | What it gives | Effort | Status | Study |
| --- | --- | --- | --- | --- |
| [Protect the widget and the deployment](protect-the-deployment.md) | Floods and scripts stopped before they reach the app, and no business able to use up what all share | Four settings, then about nine code changes, not estimated | Started: fork PR #174 checks website chats with Turnstile and limits each business's chats a day, and fork PR #176 closes a test deployment to strangers; the rest is ready when needed | [2026-10-15](../reviews/widget-scalability-2026-10-15.md) |
| [Grow past one stack](scale-past-one-stack.md) | More people at once, then surviving a failed machine, then cells | Phase 1 first; not estimated in days | Started: two admins and two workers possible since fork PR #168, set with `devops/scale.mjs` since fork PR #182, and watched copy by copy since fork PR #185; first run on Railway on 2026-11-20, on a test environment | [2026-10-18](../reviews/scalability-2026-10-18.md), [2026-11-13](../reviews/replicas-2026-11-13.md) |
| [Remove a Railway deployment's last manual steps](railway-bootstrap.md) | No sign-up before onboarding, numbers bought ahead, one admin image for every deployment, and a sign-up allowlist, on top of the bootstrap script | Not estimated | The script is built; the rest waits on a decision | [2026-10-14](../research/railway-automation.md) |

**Integrations and a new product**

| Feature | What it gives | Effort | Status | Study |
| --- | --- | --- | --- | --- |
| [Publish the n8n and Zapier integrations](n8n-and-zapier.md) | A dedicated n8n node, and the brands' private Zapier integration (fork PR #94) listed in Zapier's directory. The Make app (fork PR #95) is shared by invite link | 3 to 5 days for the node; 1.5 to 2.5 days for the listing | Ready when needed | 2026-10-13, in [integrations](../features/api-cli-integrations.md#connect-n8n) |
| [Offer a QR place guide](qr-place-guide.md) | A no-login guide at a place, paid for by the place's owner | A pilot with no code; a minimum product in 16 to 23 days at the time | Waiting on 2 decisions | [2026-10-10](../research/qr-place-guide-market.md) |

## Know the smaller items

These are tracked only in [open items](../project/open-items.md), since each is a pull request or a choice rather than a project:

- **More call languages:** Serbian calls, a starter greeting in the business's language, texts in all 13 call languages, saving the language a caller spoke, and GPT-Live 1.1 once OpenAI's API offers it ([calls](../features/calls.md#know-which-language-a-call-uses)).
- **The rest of the widget review:** stop the history poll while live updates are up, measure time to the first word in chats, cache the loader, and a panel-only layout about 150 KB lighter. A standalone panel built like the loader would take one to two weeks, worth it only if load time on phones becomes the main complaint ([widget review](../reviews/widget-2026-10-15.md#follow-the-code-improvements)).
- **A middle plan** between Pro and Enterprise, where rivals sell one at $129 to $299 ([voice agent market](../research/voice-agent-market.md#estimate-the-profit)). Plans live in `brands/<brand>/billing.json`, but extra public plans don't show in the plan screens and checkout yet ([billing](../billing/README.md#know-the-known-problems)).
- **Smaller gaps:** appointment emails, changing a public page's address and custom domains, the API's remaining gaps, a check after each deploy, and the rest of the list in [open items](../project/open-items.md#build-these-when-theyre-needed).

## Know what was studied and not planned

| Idea | Why not | Study |
| --- | --- | --- |
| Move to Cloudflare Workers | A rebuild of the runtime layer, 52 to 81 days, with calls cut by deploys and runtime updates; pieces such as R2 for files or an AI Search trial remain options | [Cloudflare](../research/cloudflare.md) |
| A log page that reads Railway's API, or a full log search in the dashboard | The admin would hold a token for the environment that holds every secret, or rebuild a log tool over every business's data | [Observability options](../research/observability-options.md#weigh-logs-inside-the-dashboard) |
| A hosted identity service, or single sign-on per business | 4 to 8 weeks and per-user fees, or 2 to 4 weeks for something few small businesses ask for. Google One Tap waits for signs of sign-in friction | [Sign-in study](../research/google-microsoft-sign-in.md#compare-the-ways-to-add-it) |
| Outbound AI calls for surveys | OpenAI must enable outbound SIP, Twilio must enable Opus on the trunk, and a lawyer must sign off; texted links reach people first | [Forms study](../research/intake-forms.md#know-why-outbound-calls-wait) |
| Distributed Postgres, such as Citus | Every key would need the business, and its image has no pgvector; cells are the long-term answer | [Scalability](../reviews/scalability-2026-10-18.md#weigh-the-database-options) |
| Custom AI endpoints for each business | Requests to internal addresses, and embeddings that don't match | [Provider keys study](../research/business-provider-keys.md#know-the-security-risks) |
| A cloned voice through a bridge to another company's speech | The most work and the slowest of the ways to a cloned voice | [Voice study](../research/custom-voices.md#know-the-ways-out-if-openai-says-no) |

## Keep this folder true

- **Add a page when research proposes a feature,** linking the study, and a row above. The findings stay on the study's page, as of its date.
- **Record the maintainer's decisions** in [decisions](../project/decisions.md), and update the page's decisions and status in the same pull request.
- **When a feature ships,** describe it on its features page, add its changelog row, take it off [open items](../project/open-items.md), and remove its page and row here. Its study keeps a note of what was built.
- **When an idea is dropped,** move its row to the table above with the reason.
