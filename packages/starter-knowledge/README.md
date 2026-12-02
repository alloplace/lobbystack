# Industry starter knowledge

The industries onboarding's last step offers, and the starter knowledge each one loads into a business: guides, FAQs, safety rules and suggested services, written once here and loaded through the same paths as an owner's upload, FAQ, rule and service. How the loading, the Knowledge page card, the API and upgrades work is in [docs/features/starter-knowledge.md](../../docs/features/starter-knowledge.md). This page is for writing and changing the templates.

## What's in this folder

| Path | What it is |
| --- | --- |
| `templates/_common/<language>/starter.yaml` | What every industry gets: four managed answers (how to reach the business, its hours, where it is, what it is), written from the business's own facts, and the rule for someone in danger. |
| `templates/<industry>/industry.yaml` | The industry: its key, version, place in the picker, group, icon, names, the line under its name in the picker, phrases, search keywords and allowed claims. |
| `templates/<industry>/<language>/starter.yaml` | Its guides, FAQs, rules and suggested services, in the `lobbystack onboard` manifest's own field names. |
| `templates/<industry>/<language>/guides/` | The guides, each loaded as an uploaded Markdown document. |
| `templates/<industry>/<language>/questions.yaml` | Callers' questions in their own words, each with the guides or FAQs that answer it. |
| `templates/<industry>/README.md` | What the industry covers, who has reviewed it, and the source of each safety line. |
| `templates/versions.lock.json` | A hash of what each version of each industry loads. `pnpm starter:build` keeps it. |
| `src/generated/` | The templates as TypeScript, written by `pnpm starter:build`, so the worker never reads files at run time. Don't edit it. |
| `src/catalog.ts` | The industries without their text, for the picker, the API and the dashboard, and the industries a deployment offers of them (`offeredStarterIndustries`, `resolveStarterIndustryOffer`). |
| `src/render.ts` | Fills the managed answers' placeholders. |
| `src/index.ts` | The template the loader applies for an industry in a language. |
| `authoring/prompt.md` | The prompt for a first draft of a new industry. |

## The industries

| Order | Key | Name | Group | Languages | Guides, FAQs, rules, services |
| --- | --- | --- | --- | --- | --- |
| 1 | `strata_management` | Strata property management | property | English, French | 3, 11, 2, 3 |
| 2 | `property_management` | Property management (rentals) | property | English, French | 3, 12, 2, 4 |
| 3 | `real_estate_brokerage` | Real estate brokerage | real_estate | English, French | 3, 13, 2, 3 |
| 4 | `real_estate_agent` | Real estate agent | real_estate | English, French | 3, 13, 2, 3 |
| 5 | `plumbing` | Plumbing | home_services | English, French | 3, 12, 3, 4 |
| 6 | `hvac` | Heating and air conditioning | home_services | English, French | 3, 12, 2, 4 |
| 7 | `electrical` | Electrical | home_services | English, French | 3, 12, 2, 4 |
| 8 | `roofing` | Roofing | home_services | English, French | 3, 12, 2, 4 |
| 9 | `cleaning` | Cleaning services | home_services | English, French | 3, 12, 2, 4 |
| 10 | `landscaping` | Landscaping and snow removal | home_services | English, French | 3, 11, 2, 4 |
| 11 | `pest_control` | Pest control | home_services | English, French | 3, 12, 2, 4 |
| 12 | `locksmith` | Locksmith | home_services | English, French | 3, 12, 2, 4 |
| 13 | `auto_repair` | Auto repair | auto | English, French | 3, 12, 2, 4 |
| 14 | `salon_spa` | Hair salon, barber or spa | personal_services | English, French | 3, 12, 2, 4 |
| 99 | `other` | Other local business | other | English, French | 3, 8, 0, 3 |

Every industry also gets `_common`'s four managed answers and its rule. Each industry's README says who has reviewed it: all of version 1 waits for review.

The picker shows the industries in one grid, each group's together, in the order of `STARTER_INDUSTRY_GROUPS` in `src/types.ts`: property management, real estate services, home services, auto, personal services, then other. Within a group they follow `order`. The picker doesn't show the groups' names, so that every row of two cards is full. A deployment may offer only some of them, by its brand's `starterKnowledge` section or the admin's `STARTER_KNOWLEDGE_INCLUDE` and `STARTER_KNOWLEDGE_EXCLUDE` variables: [docs/features/starter-knowledge.md](../../docs/features/starter-knowledge.md#choose-which-industries-a-deployment-offers) says how. A template is the same whoever offers it, so nothing here changes for a deployment's list.

## What a template holds

- **Guides**, 3 to 6 for each language. The loader stores each one as the owner's upload of a Markdown file would be, tagged `starter`, so it goes through the same extraction, cutting into passages and embedding as any document. A guide is the same for every business: it holds no placeholders.
- **FAQs**, 8 to 25, each added as a knowledge entry. They load at priority -2, below the managed answers at -1 and anything the owner adds at 0, so every call keeps the owner's own entries ready first.
- **Rules**, added switched on, so every call's instructions hold them. An industry's rules and `_common`'s together stay within about 250 tokens, so a live call always has room for them. Keep rules for safety and for what the receptionist must never do.
- **Services**, suggested and added switched off, for the owner to check, price and switch on. A suggestion is left out when the business already has a service with that name or slug.
- **Texts**, knowledge entries that aren't questions. No template uses them yet.

All of it comes to at most 40,000 bytes of text for each language, a small part of any plan's knowledge storage.

## Writing the text

The receptionist reads these to callers. Write them so a sentence read aloud on a call is right for any business of the kind, anywhere in Canada or the United States.

- **Speak for no one.** Write about "the team" and "the receptionist", never "we". Say what the team usually does, such as "the team follows up with a price", not what this business does.
- **Promise nothing a business would have to confirm.** No prices, hours, areas served, arrival or response times, licences, insurance, bonds, certifications, guarantees, warranties, discounts, free estimates or reputation. The owner adds what's true of their business. `pnpm starter:build` refuses the words that say these, in English and French, in everything the receptionist would say: guide text, FAQ answers, rules and service descriptions. Headings, FAQ questions and "Also asked as" lines are callers' words, so they may use them.
- **An exception** needs a line in the industry's `allowed_claims`, with the text it allows and why, such as a guide that tells callers the receptionist can't promise a warranty. No industry has one yet.
- **Nothing from a real business**: no names, numbers, addresses, prices or policies of any company or person.
- **Short spoken sentences**, one idea each, with no tables, footnotes or "see above".
- **The receptionist takes a message** for anything that needs a person: a booking the business takes by hand, a price, a complaint, a dispute, an exception to a policy. Say so, and say what details the receptionist asks for.

### Guides

The knowledge base cuts every document at each Markdown heading, then into passages of at most 1,800 characters, and a search hands the receptionist a handful of passages, not whole documents. So, as in `devops/kb`:

- A guide starts with a `# ` title.
- Each `## ` heading asks one question, in the words a caller would use, ending with a question mark, and the section under it answers that question alone.
- A section, heading included, is at most 1,500 characters, so it stays one passage with its heading.
- Each section has an `Also asked as:` line (`Aussi demandé comme :` in French) with other words for its subject, so the keyword half of the search finds it whatever words the caller uses.
- There are no `###` headings.
- A section stands alone: it names its subject instead of saying "it" or "as above".

### FAQs

The questions callers ask most, answered in two to four sentences. A question a guide answers in more depth can still be an FAQ: the FAQ gives the short answer, and the guide holds the rest. Two entries never share a title, and none uses a key `_common` has (`contact`, `hours`, `location`, `about`, `danger`).

### Safety lines

A line that tells a caller what to do when someone or something may be in danger, such as a gas smell, a burst pipe, sparks or a child locked in a car, says only what a public source says: a utility, a fire service, a health agency or a regulator.

- Each one is in the industry README's "Safety lines and their sources" table, with the page and the date it was read. Read the page itself, not a summary of it, and change the line when the page no longer says it.
- The receptionist gives the first step the source gives, such as leaving the building or turning off the water if it's safe, and never steps of a repair.
- Danger comes before everything else: call 911 now. The emergency number is 911 throughout, so the templates are for Canada and the United States.
- Someone who works in the trade checks the safety lines before the industry is offered, and their review goes in the industry's README.

## Placeholders

Only `_common`'s managed answers use placeholders. They're a small, logic-less part of Mustache:

| Placeholder | What it becomes |
| --- | --- |
| `{{business.name}}` | The business's name. |
| `{{business.phone}}` | Its phone number, written as people read it. |
| `{{business.email}}` | The email address on its public page, while that page is published. |
| `{{business.website}}` | Its website. |
| `{{business.city}}` | The city on its public page, while that page is published. |
| `{{business.hours}}` | Its opening hours, as a sentence in the template's language. |
| `{{#business.phone}}...{{/business.phone}}` | The text between, only when the business has that fact. Works for any of the facts. |
| `{{^business.phone}}...{{/business.phone}}` | The text between, only when it doesn't. |
| `{{industry.phrase}}` | How a sentence names the business's kind, from `phrases` in `industry.yaml`, such as "a plumbing business". |

Sections don't nest. A fact goes in as one line of plain text and is never read again, so a business named `{{business.phone}}` or `**Bold**` reads as just that. Where a missing fact leaves two spaces or a space before a full stop, the template's own text is tidied; a fact keeps the spaces it has. A managed answer is written again whenever one of its facts changes, until someone edits it: from then on it's the owner's.

## Languages

- Every industry is written in English first. French follows once the English is reviewed.
- A French template has the same items under the same keys as the English, the same guide file names, the same service durations and the same priorities. The build checks all of these.
- French is Canadian French: courriel, la réceptionniste, fournaise, thermopompe, le distributeur de gaz. "Garantie" is a claim the build refuses, so write "dépôt de sécurité", not "dépôt de garantie".
- A business gets the template in the language its calls open in, where the industry has one, and English otherwise. The receptionist answers in other languages from the English.
- `names` gives the industry's name in each interface language (English, French, Spanish and Serbian), for the picker. `summaries` gives, in the same four languages, the line the picker shows under the name: who the industry is for and what its starter knowledge covers, in 20 to 140 characters, which the build checks. It describes the template, never a business, so it promises nothing either. `phrases` gives how a sentence names the business, in each template language.
- Someone fluent in the language reviews a translation before businesses get it, and the review goes in the industry's README.

## Checks and building

Run these from the repository's folder:

```bash
pnpm starter:build                    # checks every template, then writes src/generated and the version lock
pnpm starter:build --check            # fails when either is behind the templates
pnpm starter:build --relock plumbing  # takes a changed template at the version it has, for a version that never shipped
pnpm --filter @lobbystack/starter-knowledge build   # so the admin, the worker and the domain code see the change
```

`scripts/starter-knowledge.test.ts`, which `pnpm test` runs, makes the same check. `pnpm starter:build` lists every problem it finds, such as a section over 1,500 characters, a heading that doesn't ask one question, a claim, a French item English doesn't have, or a guide no question in `questions.yaml` is answered by. The test also fills every template for four sample businesses, from one with every fact to one with nothing but a name, and reads each as a `lobbystack onboard` manifest, so a template always meets the API's own checks.

## Versions and upgrades

- `version` in `industry.yaml` is a whole number. Raise it with every change to what the industry loads, once that version could have reached a business. `templates/versions.lock.json` holds a hash of everything each version loads, `_common` included, and the build fails when the text changed but the version didn't. A change to `_common` raises every industry's version.
- `--relock <key>` takes the change at the same version instead, for a version no deployment has offered yet.
- Versions only go up, and an industry is never deleted: a business may still have it. The build refuses both.
- A business keeps the version it loaded. `lobbystack starter status` says when a newer one is out, and `lobbystack starter apply <key>` moves that business to it. For every business on an older version, an operator runs `lobbystack starter upgrade --industry <key> --plan` to see what each would get, then the same without `--plan`, which queues up to `--limit` of them a run and spreads their start over the hours ahead with `--per-hour`. Either way, what someone changed stays as they left it, and only what nobody touched is rewritten.

## Adding an industry

1. Draft it with [authoring/prompt.md](authoring/prompt.md), then rewrite the draft by hand against the rules on this page. Find each safety line's source and read it.
2. Make `templates/<key>/` with `industry.yaml`. The key is the folder's name, in lowercase letters, digits and underscores. Give it the next `order`: `other` keeps the highest. Pick its `group` from `STARTER_INDUSTRY_GROUPS` and an `icon` from `STARTER_INDUSTRY_ICONS`, both in `src/types.ts`. A new icon is added there and in the admin's `src/components/starter-industry-grid.tsx` together. A new group's place in `STARTER_INDUSTRY_GROUPS` sets where its industries show. Write its `names` and `summaries` in all four interface languages: the build refuses an industry without them.
3. Write `en/starter.yaml`, the guides, `en/questions.yaml` and the industry's README with its sources and review table.
4. Run `pnpm starter:build` until it passes, then build the package and run `pnpm vitest run --config scripts/vitest.config.ts scripts/starter-knowledge.test.ts`.
5. Have it reviewed: the maintainer, and someone in the trade for the safety lines. Then translate it.

## A retrieval check, planned

`questions.yaml` is checked today only for sources that exist and for every guide being the answer to at least one question. A retrieval check, planned in [docs/features/starter-knowledge.md](../../docs/features/starter-knowledge.md), will load each template into a sample business, ask each question through the receptionist's own search, and expect the sources named among the passages it finds.
