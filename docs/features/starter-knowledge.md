# Start a business with its industry's knowledge

A new business has nothing for its receptionist to answer from until the owner adds it. Industry starter knowledge fills that gap: at the end of onboarding the owner picks what kind of business it is, such as strata management or plumbing, and the worker adds that industry's guides, common questions and safety rules, with services to switch on, written once for every business of the kind. Each item goes in through the same function an owner's upload, FAQ, rule or service takes, so the knowledge base reads, cuts and searches a starter guide exactly as it does an uploaded document. Since fork PR #265, on `develop/r3` as one of the maintainer's exceptions to its dashboard-only rule, with migration `0160`. It's off until a deployment sets `STARTER_KNOWLEDGE_ENABLED=true` on the admin. Checked against the code of fork PR #265.

## Pick the industry

Where it's on, onboarding's last step asks "What kind of business is <name>?" in place of "How did you hear about <app>?" (`/onboarding/industry`, `OnboardingIndustrySurface`).

- **The industries** show as cards in groups (Property, Home services, Auto, Personal services, Other), each with its icon and its name in the dashboard's language. Strata property management is first, as the maintainer asked. The 13 are in [the templates' README](../../packages/starter-knowledge/README.md#the-industries).
- **Add starter answers for this industry** is ticked. Unticking it saves the industry but adds nothing, for an owner who wants only what they write; the Knowledge page offers the industry's starter knowledge later.
- **How did you hear about <app>? (optional)** keeps the attribution step's question as a list under the cards.
- **Finish** needs an industry. **Skip** finishes onboarding without one.
- The step finishes onboarding as the attribution step did, crediting a referral too: in the same transaction, `POST /api/onboarding/industry` saves the industry in `businesses.industry` and queues the starter knowledge (`submitOnboardingIndustry` in `packages/domain/src/server/onboardingIndustry.ts`). It keeps the attribution step's stored stage and its dot on the progress bar, and `/onboarding/attribution` sends a visit to the industry step.
- Where it's off, onboarding ends on the attribution step as before.
- Telemetry: `web.onboarding.industry_selected` with the industry and whether starter answers were added, or `web.onboarding.industry_skipped`, and `web.onboarding.attribution_submitted` when the list was answered ([events](../telemetry/event-taxonomy.md)).

## Know what a business gets

| Item | Goes in as | How the receptionist uses it |
| --- | --- | --- |
| Guides, 3 to 6 | Markdown documents, stored and completed as an owner's upload, tagged `starter`, so `knowledge.extractDocument` reads, cuts and embeds them | Found by the knowledge search, like any document |
| FAQs, 8 to 25 | Knowledge entries tagged `faq` and `starter`, at priority -2 | The 8 entries with the highest priority are in every call's and chat's instructions (`PROMPT_MAX_FAQS`), so the owner's own, at priority 0 unless they set another, come first. A knowledge search matches the rest by their words |
| Four managed answers: how to reach the business, its hours, where it is and what it is | Knowledge entries at priority -1, written from the business's name, call number, website and hours, and from its public page's email and city while that page is published | As the FAQs, ahead of them |
| Rules: one every business gets for someone in danger, then the industry's own | Rules, switched on, put first on the Rules page | In every call's and chat's instructions. Live calls read the first 1,000 tokens or so of rules (`LIVE_RULES_TOKENS`), and the starter rules come first, at most about 250 tokens |
| Suggested services, 3 or 4 | Services switched off, without prices | None until the owner switches one on. One is left out when the business has a service with its name or slug |

An answer or a rule is left out too when the business has an active one of its own with the same title, so the receptionist never has two answers to one question. The load lists each item it left out with `service_exists`, `entry_exists` or `rule_exists`.


- **The language:** the template in the language the business's calls open in, where the industry has one, and English otherwise. Every industry has English and French, so a French business gets French and a Spanish one English, which the receptionist answers Spanish callers from.
- **What it holds** is written for any business of the kind in Canada or the United States: no prices, hours, areas served, response times, licences, guarantees or discounts, which `pnpm starter:build` refuses. The safety lines say only what a utility, fire service or health agency says, each with its source in the industry's README.
- **Size:** at most 40,000 bytes of text for each language, a small part of any plan's knowledge storage.
- **Readers that describe the business itself leave it out while it's as written:** the AI summary and the opening hours read from knowledge skip a starter entry that still holds what its load wrote, and with the setup guide's "add your own sources" a starter guide that still holds the file its load stored, since those say what any business of the kind would. An entry the owner rewrote is theirs and is read like any other, so hours typed into the starter answer about hours are found (`isOwnKnowledgeSnippet` and `isOwnKnowledgeDocument` in `starterKnowledgeTracking.ts`, where PostgreSQL hashes an entry as the loader did).

## Know how it loads

A request records a load in `starter_knowledge_loads` (industry, version, language, origin and who asked) and queues the `knowledge.loadStarter` job on the worker's bulk queue. The job (`loadStarterKnowledge` in `packages/domain/src/server/starterKnowledgeLoader.ts`) renders the template with the business's facts and writes it in this order: rules, so the safety rule is in place first, then the answers, the guides and the services.

- **One transaction for each item,** which records the item in `starter_knowledge_items` with the SHA-256 of what it wrote. Each one locks the business row, then the load, and stops if the load is no longer loading, so removing the starter knowledge or picking another industry stops a running load at its next item.
- **Guides** are recorded as pending uploads, stored, then completed with `completeUploadInTransaction`, which checks the plan's knowledge storage. A guide past it fails with `knowledge_storage_full`, and the load ends `partial`. A guide that was to take the place of an earlier version's or language's leaves that one where it is, recorded with the new load, so callers still get it and the next try replaces it.
- **Entries, rules and services** go through `createKnowledgeSnippetInTransaction`, `insertAgentRuleInTransaction` and `insertServiceInTransaction`, which the dashboard and the API use too, so the receptionist's snapshot follows.
- **A rule it adds** goes in its place in the template's order as it's added: right after the nearest rule before it in the template that the business has from this load, or ahead of all the business's rules when there's none, so the safety rule comes first. No other rule moves, so the order an owner gave the rest stays, also when a load starts again or keeps an earlier load's rules.
- **Status:** `queued`, `loading`, then `loaded`, or `partial` when some items couldn't be added. A failed attempt starts again where it stopped: an item it already recorded is kept while it holds what the template says now, and rewritten when a release changed the template in between, so a load never ends with two versions' text under one version number. The last attempt marks the load `failed`, with "The worker gave up after repeated errors." as its `error` for the API and the CLI; what it added before stays. The Knowledge page says so in the dashboard's language rather than showing that English text. Asking again for the same industry, at the same version and in the same language, retries a `partial` or `failed` load from where it stopped, and otherwise changes nothing.
- **A stalled load:** a job can be lost, as when Redis loses its queue, or the worker can die before it marks the load `failed`, as when the database is down for its last attempt. A load still `queued` or `loading` ten minutes after anything last happened to it (`STARTER_LOAD_STALLED_MS`) counts as stalled: the Knowledge page shows it as stopped, with **Try again**, and asking again for the same industry queues it again. A job that was only waiting its turn finds the work done and skips.
- **When it finishes,** it lets go of what an earlier load wrote and this one didn't take over, rewrites the managed answers from facts that changed while it ran, and records `knowledge.starter_loaded` with the industry and status.
- **Another industry, version or language** replaces the live load (`replaced`). The new one rewrites the items nobody touched that both have, adds the new ones, and deletes the untouched ones the new template doesn't have.

## Know whose an item is

An item is the template's while it's exactly as the loader left it: still there, with the content written, switched on (a service off), and for every receptionist. Then it follows the template: a new version rewrites it, and removing the starter knowledge deletes it. Anything an owner or admin does to it, such as editing it, switching it, limiting it to some receptionists or deleting it, makes it theirs, and nothing touches it again. Removing or replacing the starter knowledge says which items it left as the owner's: a load's `owner_kept` names those it took over and still lists, and those its template no longer has.

Removing the starter knowledge ends the record of every item, so adding the industry again adds its items anew, including ones the owner had deleted or switched off. An answer or rule they changed and kept isn't added a second time while theirs is active under the same title.

A load that replaces another keeps the record of each item the owner changed or deleted that its own template has too, with the SHA-256 of what was first written, so the item still reads as theirs: every later load leaves it alone, never adds it again beside the owner's, and never brings back one they deleted. An upgrade's plan counts both kinds as kept.

The four managed answers are written again from the business's facts when one changes: its name, website, call number or opening hours, or its public page's email or city. The page's email and city are used only while the page is published, since what an owner typed into a page they haven't published is a draft; publishing or unpublishing it rewrites the answers. Each change queues `knowledge.refreshStarterFacts`, and changes within the same minute share one rewrite, which reads the facts as they are then; it also rewrites those a `failed` load wrote before it stopped, while a queued or running one reads the facts as it finishes. An answer someone edited stays as they wrote it. French answers keep the space French sets before `:`, `;`, `!` and `?`, and in either language only the template's own spaces are tidied where a fact is missing: a fact keeps the spaces the business gave it.

## Manage it on the Knowledge page

The Knowledge page has a card for it (`StarterKnowledgeCard`), on deployments where it's on. Everyone on the team sees it; owners and admins change it.

- **Without starter knowledge:** **Add starter knowledge for your industry**, with **Choose an industry**, which opens the same cards as onboarding.
- **With it:** "Starter knowledge: <industry>" with its status (Adding, Ready, Partly added, Couldn't add), what it added, and a prompt to check it until someone selects **Mark as reviewed**. A stalled load reads as Couldn't add. **Show what was added** lists the guides, answers, rules and suggested services, marking those **Changed by you**. Starter documents and entries carry a **Starter** badge in the lists below.
- **Change industry** replaces the starter items nobody changed with the new industry's. **Remove** asks first, then deletes the starter items nobody changed and keeps the rest as the owner's; the industry stays picked. **Try again** retries a partial, failed or stalled load, and a full plan says to make room or upgrade first. When the request is refused, a message says why.
- The card reads and changes it at `/api/knowledge/starter` (`GET` for the team, `POST` and `DELETE` for owners and admins) and records the review at `/api/knowledge/starter/review`. Each answers 404 while the switch is off.
- The help pages for the industry step and the Knowledge page explain it. The brands' support knowledge bases describe the card on the Knowledge screen and leave the industry step out, in `help-kb.json`, until their deployment turns it on.

## Use it from the API and the CLI

| Endpoint | Scope | What it does |
| --- | --- | --- |
| `GET /api/v1/starter-knowledge/industries` | `knowledge:read` | The industries in onboarding's order, with their names, group, version and languages |
| `GET /api/v1/starter-knowledge` | `knowledge:read` | The business's industry and its live load: status, version and `latest_version`, language, origin, what failed or was left out, the owner's items it kept, each item with `changed`, and when it was reviewed |
| `POST /api/v1/starter-knowledge` | `knowledge:write` | `{ "industry": "plumbing" }`: picks the industry and queues its starter knowledge, `202`, with `origin` `api`. Another industry replaces it; the same one retries a partial, failed or stalled load, or moves the business to a newer version |
| `DELETE /api/v1/starter-knowledge` | `knowledge:write` | Removes it as **Remove** does: `{ "deleted": 21, "owner_kept": [...] }` |
| `POST /api/v1/starter-knowledge/upgrades` | `knowledge:write`, an operator's platform key | [Moves businesses to a new version](#move-businesses-to-a-new-version) |

- Where the switch is off, each answers 403 `forbidden`. An industry not on offer is a 400.
- `api.starter_knowledge.applied`, `api.starter_knowledge.removed` and `api.starter_knowledge.upgrade_queued` go in `audit_logs`, with the industry and version.
- `lobbystack starter industries`, `status`, `apply <industry>` and `remove` call them. `apply --wait` follows the load until it's done, and exits 1 when some of it couldn't be added. `lobbystack onboard` takes `starter: { industry: plumbing }` in a manifest: it adds the industry's starter knowledge to a business without it, changes another industry's, retries a partial or failed one, and notes a newer version without moving to it ([the CLI](../../mintlify/api/cli.mdx)).
- Marking it reviewed is the dashboard's only ([API gaps](../reference/api-gaps.md)).

## Move businesses to a new version

A business keeps the template version it loaded. When an industry's template changes, its version goes up ([versions](../../packages/starter-knowledge/README.md#versions-and-upgrades)), and the deployment's operator moves the businesses on it, with an operator's platform key:

```bash
pnpm -s lobbystack starter upgrade --industry strata_management --plan
pnpm -s lobbystack starter upgrade --industry strata_management --limit 100 --per-hour 60
```

- **What it takes:** active businesses whose live starter knowledge for the industry is on an older version, or in another language than their calls now open in, oldest first. `app.list_starter_knowledge_upgrades` (migration `0160`) finds them across businesses; only `lobbystack_worker` may run it.
- **`--plan`** changes nothing and lists, for each business, what it would get: items added, rewritten, deleted and kept, and the titles of those someone changed, which stay as they are.
- **Without it,** each business is queued in a transaction of its own, so one that fails is reported as `skipped` with `error` and the rest go on. `--limit`, 1 to 500 and 100 when left out, bounds a run, and "More businesses wait" asks for another. `--per-hour`, 1 to 1,000 and 60 when left out, spreads the starts evenly over the hours ahead, so the worker and the embeddings see a trickle. The table shows when each starts.
- **Until its turn,** a business's starter knowledge stays as it is, on the Knowledge page too: the run queues a `knowledge.upgradeStarter` job for its time, and the listing leaves the business out while that job waits, so the next run takes the ones after it. At its time the job plans the upgrade again and queues the load, which starts at once, unless the owner removed the starter knowledge, picked another industry or brought it up to date in between. A job that never ran lets the business be listed again.
- **Left for later:** a business whose load is still running (`loading`), one already current (`up_to_date`) and one without starter knowledge. An industry dropped from the templates can't be upgraded (`industry_retired`), which is why the build refuses to drop one.
- One business moves with `lobbystack starter apply <industry>`, or `POST /starter-knowledge` with the same industry.

## Write and change the templates

The templates are YAML and Markdown in `packages/starter-knowledge/templates/`, in the `lobbystack onboard` manifest's own field names. `pnpm starter:build` checks them and writes them into the package as TypeScript, so the worker never reads files at run time, and `scripts/starter-knowledge.test.ts` fails when what's built is behind them. How to write one, the checks, versions, languages and adding an industry are in [the templates' README](../../packages/starter-knowledge/README.md), and the prompt for a new industry's first draft is in `packages/starter-knowledge/authoring/prompt.md`.

Every industry is at version 1, written on 2026-12-01. Each one's README says who has to review it: the maintainer for all of them, someone in the trade for the safety lines, and a French speaker for the French ([open items](../project/open-items.md)).

## Switch it on

Set `STARTER_KNOWLEDGE_ENABLED=true` on the admin, once the templates are reviewed ([variables](../deployment/guide/appendix-a-variables.md)). The Railway template and `docker-compose.yml` hand it to the admin. It shows the industry step, the Knowledge page's card and the API's routes. The worker loads whatever is queued either way. Switching it off hides them again; knowledge already added stays, and loads already queued finish.

## Know how it's tested

- **The templates:** `scripts/starter-knowledge.test.ts` fails when a template breaks a rule or what's built is behind it, checks that the checks refuse what they should, and fills every template for four sample businesses, from every fact to a name alone, reading each as a `lobbystack onboard` manifest. `packages/starter-knowledge/src/render.test.ts` checks the placeholders, a fact's own spaces left alone, the phone number and hours as sentences in English and French, the picker's order and the language a business gets.
- **Loading,** against a real database, in `packages/domain/src/server/starterKnowledge.integration.test.ts`: a template written through the upload, FAQ, rule and service paths; a stopped load starting again without writing anything twice; managed answers following the facts but not the owner's edits; changing the industry and removing it, keeping what the owner changed; a partial load past the plan's storage and its retry; starter items left out of the summary and the setup guide; planning and running an upgrade, also into another language, with the starter knowledge left as it is until its turn and an owner's change in between winning; an answer the owner changed or deleted kept as theirs through two later loads; a rule placed as it's added, and the owner's order kept when a load starts again; the managed answers of a failed load following the facts; what an earlier attempt wrote from a template changed since, rewritten; a stalled load tried again; the public page's email and city left out while the page isn't published; the industry added again after a removal without a second copy of what the owner kept; earlier guides kept when their replacements don't fit the plan's storage; an answer the owner rewrote read for the summary and the hours; the API's audits; and the onboarding step's industry saved with the completion, or nothing on a step not reached. `apps/worker/src/starterKnowledge.test.ts` checks the jobs' retries, the failed state and the upgrade job.
- **The dashboard:** `onboarding-industry-surface.test.tsx` and `starter-knowledge-card.test.tsx` in `apps/admin/src/components`, the routes' tests beside them, which answer 404 while the switch is off, and the browser journey `apps/admin/e2e/starter-knowledge.e2e.ts`, which picks Strata property management on the industry step, runs the worker's load, then reviews and removes it on the Knowledge page ([development](../development/README.md)).
- **The API and the CLI:** `apps/admin/src/lib/public-api/routes.test.ts` checks the scopes, the 403 where it's off and that only an operator's platform key runs an upgrade; `packages/cli/src/starter.test.ts` and `onboard.test.ts` the commands and the manifest's `starter:`.

## Know the limits

- **Not tried on a real call:** the build was checked by tests and the browser journey only. A test call to a business with each industry's starter knowledge is still to do.
- **No retrieval check yet:** each industry's `questions.yaml` lists callers' questions with the guides and FAQs that answer them, and the build checks only that those exist. A check that asks them through the receptionist's own search, and call scenarios for `pnpm voice:eval`, are [planned](../roadmap/starter-knowledge-next.md).
- **Canada and the United States:** the safety lines say to call 911.
- **English and French only.** Other call languages get the English.
- **The owner can't move to a new version on the Knowledge page:** **Change industry** offers only another industry, and the operator's run or the CLI moves a business.
