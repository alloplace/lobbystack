# Take industry starter knowledge further

Since fork PR #265 of 2026-12-01, on `develop/r3`, a new business can start with its industry's starter knowledge: guides, FAQs, safety rules and suggested services for 13 industries, in English and French, picked at the end of onboarding or on the Knowledge page ([industry starter knowledge](../features/starter-knowledge.md)). The design of the same day left these for later. Checked against the code of fork PR #265.

- **Status:** ready when needed. The two checks come first, before the templates change much.
- **Effort:** estimates, a quarter of a day to 2 days each, and half a day of writing for each industry in each language, plus its review.

## Know what's left

| Feature | What it gives | Effort |
| --- | --- | --- |
| A retrieval check, `pnpm starter:eval` | Each template loaded into a sample business on a local database, every question in its `questions.yaml` asked through the receptionist's own search (`searchKnowledgeEvidence`), and a failure when the guides and FAQs it names aren't among the passages found, so a change to a guide can't quietly lose an answer. It needs an embedding key where it runs, so it would run on the maintainer's computer or a CI job with the key, not in every pull request | 1 to 2 days |
| Call scenarios for `pnpm voice:eval` | A few for each industry, such as a gas smell, a burst pipe, sparks from an outlet or a child locked in a car, each checking that the receptionist gives the safety line first and takes an urgent message ([testing](../voice/testing.md)) | 1 to 2 days, with an OpenAI key |
| A newer version from the Knowledge page | The card says when a newer template version is out, and **Update** shows what it would add, rewrite and delete, as `lobbystack starter upgrade --plan` does, then applies it to that business | 1 day |
| A brand's own list of industries | `offeredStarterIndustries` in `packages/starter-knowledge/src/catalog.ts` already takes a list of keys: a brand's `brand.json` would name the industries it offers, in its order, for the picker and the API | Half a day |
| More industries | Whichever businesses sign up as **Other local business** most, written and reviewed as [the templates' README](../../packages/starter-knowledge/README.md#adding-an-industry) says | Half a day each, and the reviews |
| Spanish templates | Starter knowledge in Spanish for a business whose calls open in Spanish, which gets the English today | Half a day for each industry, and a Spanish speaker's review |

## Know the smaller items

- **A safety rule for every business.** The receptionist's own instructions say nothing about emergencies, so only a business with starter knowledge has the rule for someone in danger. The same lines in the instructions every call and chat gets would cover every business, and the starter rule would then be dropped from `_common`.
- **The reviews** that version 1 waits for: the maintainer's, someone in each trade for its safety lines, and a French speaker for the French ([open items](../project/open-items.md)).
