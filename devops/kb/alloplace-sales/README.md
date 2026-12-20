# AlloPlace's sales knowledge base

Everything AlloPlace's sales assistant needs to talk with business owners thinking of buying AlloPlace: what it is and the problem it solves, the benefits, what callers hear, the features, everyday scenarios, trades and other industries, plans and prices, owners' concerns with honest answers, comparisons, AI assistants explained, trust and privacy, getting started, integrations, what missed calls cost, sample sales conversations and quick facts. Property management companies, strata management companies in British Columbia above all, are its key business case, with a guide of their own and one on British Columbia's Strata Property Act. One command loads it into a business through the API and makes that business's receptionist AlloPlace's sales assistant, for the chat on alloplace.com and, if wanted, a sales phone line.

For AlloPlace's customers, the support knowledge base in [`../alloplace/`](../alloplace/README.md) goes into a business of its own.

## What's in this folder

| Path | What it is |
| --- | --- |
| `alloplace-sales-kb.yaml` | The import file for `lobbystack onboard`: the business, the 19 documents, 8 FAQs, the sales assistant's greeting, summary and instructions, a managed plan and finished setup steps. |
| `dev3-kb.yaml` | The same import file for dev3, with the `plan:` section left out so that a business's own key can load it. A test fails when it lists other documents than `alloplace-sales-kb.yaml`. |
| `guides/` | 19 sales guides, written for this knowledge base from the app, its billing settings, alloplace.com, the legal pages, market research done in November 2026 and the Strata Property Act. Edit them by hand. |
| `questions.yaml` | 153 questions worded the way business owners and property managers ask them before they buy, each with the documents that answer it. |

Together that's about 180 KB of text, which the knowledge base cuts into about 255 passages.

## Before you load it

1. **Use the operator's platform key.** On ca.alloplace.com it's the key bootstrap's `connect` step made for the operator's account, which signed the command line in as the profile `alloplace-ca`. `pnpm -s lobbystack whoami --profile alloplace-ca` should show a platform key with access to every business. Only that key can create the business and give it the managed plan.
2. **Check the name and time zone.** With no state file, the run creates a business named `AlloPlace Sales` in `America/Vancouver`, owned by the operator's account. It looks for that name only among the businesses the operator's key created: if it finds it there, the run stops and prints the business's ID. A business made in the dashboard isn't among them, so the run would make a second one beside it. To load into an existing business, put its ID under `business` as `id: <business id>`, with its name letter for letter.
3. **Plan room.** `plan: managed: true` puts the business on the managed Enterprise plan, which has no allowances to run out. Free answers only 5 website chats a month, too few for a sales chat on alloplace.com.

## Load it

Run these from the repository's folder, on a checkout of develop/r3 or later:

```powershell
# What a run would change. This changes nothing.
pnpm -s lobbystack onboard devops/kb/alloplace-sales/alloplace-sales-kb.yaml --profile alloplace-ca --plan

# Load it.
pnpm -s lobbystack onboard devops/kb/alloplace-sales/alloplace-sales-kb.yaml --profile alloplace-ca
```

Check the `--plan` output before the real run. Before the business exists, it says `business would create AlloPlace Sales`, then `would set up` for the receptionist, the knowledge and the plan. Once the business exists, it compares each part:

- `business found`, with the business's name and ID, and `details unchanged`.
- `plan would set the managed enterprise plan`, or `plan unchanged managed`.
- `receptionist would update` lists greeting, summary, voice_instructions, chat_instructions and booking_mode.
- 19 `files would upload` lines and 8 `FAQs would add` lines, or `unchanged` for those already loaded.
- `onboarding would finish`, or `onboarding unchanged complete`.

The run prints the new business's ID: keep it, and pass it as `--business <id>` to later commands with the same profile. The app reads each document soon after it's uploaded. `pnpm -s lobbystack knowledge sources --business <id> --profile alloplace-ca` shows each document's status, and they're all ready once every one says `indexed`.

### With a business API key instead

To load into an existing business with its own key, delete the `plan:` section first, since only an operator's platform key can set a managed plan, and give the business a paid plan in the dashboard. Create the key on **Settings** > **API keys** with `business:read`, `business:write`, `knowledge:read` and `knowledge:write`, log in with `pnpm -s lobbystack login --url https://ca.alloplace.com --key-stdin --profile alloplace-sales`, and make `business.name` and `business.timezone` the business's own, letter for letter: a different name stops the run, and a different time zone changes the business.

### The state file

The run writes `alloplace-sales-kb.state.json` next to the manifest, with the business's ID and the IDs of what it uploaded. Git ignores it, so it stays on your computer. Keep it: the next run uses it to replace only the documents that changed. Without it, a run uploads every document again as a second copy. If it's lost, put the business's `id` in the manifest and delete the old documents on the **Knowledge** screen first, or start over with `devops/delete-kb.ps1 -Business <business id> -Profile alloplace-ca -StateFile <state file> -DryRun`, which lists everything it would delete of the business's knowledge; without `-DryRun` it deletes it all.

A state file belongs to one dashboard. To load the same knowledge into a test deployment too, give each its own with `--state`, such as `--state devops/kb/alloplace-sales/dev3.state.json`.

### Load it again after a change

Run the same commands, with the same profile, manifest and state file as the first load. `--plan` then shows `would replace` for each document that changed, `would upload` for each new one, `would update` for changed FAQs and receptionist settings, and `unchanged` for the rest; the real run uploads only those and deletes the old copies. Load dev3 with `dev3-kb.yaml` and its own state file the same way; change it along with `alloplace-sales-kb.yaml`, since it must list the same documents.

### Knowledge only

To load the documents and FAQs without changing the receptionist, delete the `receptionist:` section from the manifest before you run it.

## After loading

- **Put it on alloplace.com.** Sign in to the dashboard as the operator's account and open **AlloPlace Sales** from the business menu or the **All businesses** page. Create a widget on the **Website widget** screen with alloplace.com's addresses in **Allowed origins**, with and without www, and paste its snippet into the site's pages, such as the home, pricing and contact pages.
- **Callbacks:** the assistant takes messages from owners who want a person, which wait under **Action required** on **Home**. On **Settings** > **Notifications**, turn on the alerts for whoever follows up, such as **Voice message captured** by text.
- **A sales phone line, if you want one:** the managed plan can take a number on **Settings** > **Phone Number**. Publish it, or forward the phone number alloplace.com already shows to it. With a **Default transfer number** on **AI settings**, callers who ask for a person are put through to it; without one, the assistant takes a message.

## Check it

- **Search:** `pnpm -s lobbystack knowledge search "Does this work for plumbers?" --business <id> --profile alloplace-ca` runs the search a chat or call runs and shows the passages it finds. Try the questions in `questions.yaml`: the documents under `answered_by` should be among the passages.
- **Talk to it:** select **Test Call** at the top right of the dashboard, or chat in the widget once it's on a page. Try the strata manager with 30 buildings and a leak at 2 a.m., the owner who misses calls on the job, the price shopper, "is this a real person?" and "can I get a demo?".
- **Fill the gaps:** **Agent** > **Questions** lists what the assistant couldn't answer. Answer a question there, or add the answer to the guide it belongs in and run the import again.

## How it's written

The knowledge base cuts every document at each Markdown heading, then into passages of at most 1,800 characters, and a search hands the assistant a handful of passages. So the guides follow the support knowledge base's rules, and a few of their own:

- **One question per section,** with the heading in an owner's words, such as "Does AlloPlace work for plumbers?" or "It's too expensive", and no section longer than 1,500 characters.
- **Each passage stands alone,** naming AlloPlace and the screen rather than saying "it" or "above".
- **"Also asked as" lines** list other words for a section's subject, for the keyword half of the search.
- **Selling notes** start with "Say it simply:", "Example:", "Good question to ask:", "Best fit:" and "Next step:". The instructions tell the assistant to use them and never read the labels out. `guides/16-sales-conversation-scripts.md` holds sample conversations that set the tone.
- **Honest about limits:** the guides say what AlloPlace doesn't do wherever it matters, such as replying to texts, booking outside Google Calendar or handling health information, and the instructions repeat the list.
- **Property management leads.** The instructions make property management, strata management in British Columbia above all, the key business case: the assistant uses it for its first example when a visitor hasn't said what they do, and `guides/18-property-management.md` covers the calls, an emergency at night, many buildings, Form B requests, plans and limits.
- **The Strata Property Act, as general information.** `guides/19-strata-property-act-for-managers.md` gives what the Act, as current to September 22, 2026, and its Standard Bylaws say about the questions strata managers get, with section numbers, written from the Act's text. Amounts the Strata Property Regulation sets, such as certificate fees, aren't quoted. The guide and the instructions say it's general information, never legal advice, and send a strata owner with a problem of their own to their council or manager, the Civil Resolution Tribunal or a lawyer.
- **Statistics come with their source and year,** such as Quo's 2026 data on 16.7 million missed calls, and the instructions forbid any number the knowledge doesn't give. Widely repeated figures with no traceable study, such as "85% of callers never call back", are named only to say AlloPlace doesn't use them.
- **No competitor names.** Other answering services and AI receptionists are described by type and compared on AlloPlace's own facts; software an owner may already use, such as Jobber or Outlook, is named only to say how AlloPlace works with it.
- **The 8 FAQs** carry priorities 93 to 100, so every chat and call has them ready without a search.
- **"The receptionist"** in the guides is the one a prospect's business would set up. The instructions say the assistant is one too, which is the pitch: the conversation is the demo.

A keyword-only run of the 153 questions in `questions.yaml`, with the app's own passage cutting and keyword ranking, found a document that answers each of them among the first 6 passages. The meaning-based half of the search, which needs the deployment's embeddings, runs alongside it in the app.

## Keep it current

- **A price changed:** edit `guides/08-plans-and-choosing.md`, the other guides that give prices (`02`, `03`, `05`, `09`, `10`, `15`, `16` and `17`), the first and fourth FAQs, and the summary and both instructions, in `alloplace-sales-kb.yaml` and `dev3-kb.yaml`. Then run the import again: only the changed documents are uploaded, and their old copies deleted.
- **A feature changed:** the support knowledge base's guides in `../alloplace/guides/` are the reference for what the app does; update both.
- **Statistics and market prices** date from November 2026: the missed-call and survey figures in `guides/15-cost-of-missed-calls.md` and `guides/09-concerns-and-honest-answers.md`, and the price ranges for answering services and other AI receptionists in `guides/10-comparisons.md`. Check them once a year.
- **The Strata Property Act changed:** `guides/19-strata-property-act-for-managers.md` follows the Act as current to September 22, 2026. After an amendment, check the sections it names against the Act's current text on BC Laws, and update the date in that guide's opening and in both instructions, in `alloplace-sales-kb.yaml` and `dev3-kb.yaml`.
- **A document left the manifest:** the import never deletes, so delete the document on the **Knowledge** screen.
- **The receptionist starts answering texts:** where a deployment turns it on ([let the receptionist answer texts](../../../docs/roadmap/sms-ai-replies.md#switch-it-on-once-its-built)), the guides' line that the AI doesn't reply to texts stops being true. Before AlloPlace turns it on, rewrite it in `guides/01-why-alloplace.md`, `guides/04-features-owners-use.md`, `guides/09-concerns-and-honest-answers.md`, `guides/10-comparisons.md` and `guides/12-trust-privacy-and-compliance.md`, and in both instructions, in `alloplace-sales-kb.yaml` and `dev3-kb.yaml`, with the support guides ([AlloPlace's support knowledge base](../alloplace/README.md#keep-it-current)).

## Where the website and the app differ

Like the support knowledge base, the guides follow the app where alloplace.com or the legal pages say otherwise: local numbers only and none on Free, prices in Canadian dollars for Canada and the United States, texts answered by people and never by the AI, and website chats past the allowance free on Starter and Pro. The prepaid plans' prices in `brands/alloplace/billing.json`, which `guides/08-plans-and-choosing.md` repeats, are still placeholders to confirm, and the Terms of Service don't name prepaid plans yet.
