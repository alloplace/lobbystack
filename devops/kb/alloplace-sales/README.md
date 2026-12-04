# AlloPlace's sales knowledge base

Everything AlloPlace's sales assistant needs to talk with business owners thinking of buying AlloPlace: what it is and the problem it solves, the benefits, what callers hear, the features, everyday scenarios, trades and other industries, plans and prices, owners' concerns with honest answers, comparisons, AI assistants explained, trust and privacy, getting started, integrations, what missed calls cost, sample sales conversations and quick facts. One command loads it into a business through the API and makes that business's receptionist AlloPlace's sales assistant, for the chat on alloplace.com and, if wanted, a sales phone line.

For AlloPlace's customers, the support knowledge base in [`../alloplace/`](../alloplace/README.md) goes into a business of its own.

## What's in this folder

| Path | What it is |
| --- | --- |
| `alloplace-sales-kb.yaml` | The import file for `lobbystack onboard`: the business, the 17 documents, 8 FAQs, the sales assistant's greeting, summary and instructions, a managed plan and finished setup steps. |
| `dev3-kb.yaml` | The same import file for dev3, with the `plan:` section left out so that a business's own key can load it. A test fails when it lists other documents than `alloplace-sales-kb.yaml`. |
| `guides/` | 17 sales guides, written for this knowledge base from the app, its billing settings, alloplace.com, the legal pages and market research done in November 2026. Edit them by hand. |
| `questions.yaml` | 126 questions worded the way business owners ask them before they buy, each with the documents that answer it. |

Together that's about 150 KB of text, which the knowledge base cuts into about 230 passages.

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
- 17 `files would upload` lines and 8 `FAQs would add` lines, or `unchanged` for those already loaded.
- `onboarding would finish`, or `onboarding unchanged complete`.

The run prints the new business's ID: keep it, and pass it as `--business <id>` to later commands with the same profile. The app reads each document soon after it's uploaded. `pnpm -s lobbystack knowledge sources --business <id> --profile alloplace-ca` shows each document's status, and they're all ready once every one says `indexed`.

### With a business API key instead

To load into an existing business with its own key, delete the `plan:` section first, since only an operator's platform key can set a managed plan, and give the business a paid plan in the dashboard. Create the key on **Settings** > **API keys** with `business:read`, `business:write`, `knowledge:read` and `knowledge:write`, log in with `pnpm -s lobbystack login --url https://ca.alloplace.com --key-stdin --profile alloplace-sales`, and make `business.name` and `business.timezone` the business's own, letter for letter: a different name stops the run, and a different time zone changes the business.

### The state file

The run writes `alloplace-sales-kb.state.json` next to the manifest, with the business's ID and the IDs of what it uploaded. Git ignores it, so it stays on your computer. Keep it: the next run uses it to replace only the documents that changed. Without it, a run uploads every document again as a second copy. If it's lost, put the business's `id` in the manifest and delete the old documents on the **Knowledge** screen first, or start over with `devops/delete-kb.ps1 -Business <business id> -Profile alloplace-ca -StateFile <state file> -DryRun`, which lists everything it would delete of the business's knowledge; without `-DryRun` it deletes it all.

A state file belongs to one dashboard. To load the same knowledge into a test deployment too, give each its own with `--state`, such as `--state devops/kb/alloplace-sales/dev3.state.json`.

### Knowledge only

To load the documents and FAQs without changing the receptionist, delete the `receptionist:` section from the manifest before you run it.

## After loading

- **Put it on alloplace.com.** Sign in to the dashboard as the operator's account and open **AlloPlace Sales** from the business menu or the **All businesses** page. Create a widget on the **Website widget** screen with alloplace.com's addresses in **Allowed origins**, with and without www, and paste its snippet into the site's pages, such as the home, pricing and contact pages.
- **Callbacks:** the assistant takes messages from owners who want a person, which wait under **Action required** on **Home**. On **Settings** > **Notifications**, turn on the alerts for whoever follows up, such as **Voice message captured** by text.
- **A sales phone line, if you want one:** the managed plan can take a number on **Settings** > **Phone Number**. Publish it, or forward the phone number alloplace.com already shows to it. With a **Default transfer number** on **AI settings**, callers who ask for a person are put through to it; without one, the assistant takes a message.

## Check it

- **Search:** `pnpm -s lobbystack knowledge search "Does this work for plumbers?" --business <id> --profile alloplace-ca` runs the search a chat or call runs and shows the passages it finds. Try the questions in `questions.yaml`: the documents under `answered_by` should be among the passages.
- **Talk to it:** select **Test Call** at the top right of the dashboard, or chat in the widget once it's on a page. Try the owner who misses calls on the job, the price shopper, "is this a real person?" and "can I get a demo?".
- **Fill the gaps:** **Agent** > **Questions** lists what the assistant couldn't answer. Answer a question there, or add the answer to the guide it belongs in and run the import again.

## How it's written

The knowledge base cuts every document at each Markdown heading, then into passages of at most 1,800 characters, and a search hands the assistant a handful of passages. So the guides follow the support knowledge base's rules, and a few of their own:

- **One question per section,** with the heading in an owner's words, such as "Does AlloPlace work for plumbers?" or "It's too expensive", and no section longer than 1,500 characters.
- **Each passage stands alone,** naming AlloPlace and the screen rather than saying "it" or "above".
- **"Also asked as" lines** list other words for a section's subject, for the keyword half of the search.
- **Selling notes** start with "Say it simply:", "Example:", "Good question to ask:", "Best fit:" and "Next step:". The instructions tell the assistant to use them and never read the labels out. `guides/16-sales-conversation-scripts.md` holds sample conversations that set the tone.
- **Honest about limits:** the guides say what AlloPlace doesn't do wherever it matters, such as replying to texts, booking outside Google Calendar or handling health information, and the instructions repeat the list.
- **Statistics come with their source and year,** such as Quo's 2026 data on 16.7 million missed calls, and the instructions forbid any number the knowledge doesn't give. Widely repeated figures with no traceable study, such as "85% of callers never call back", are named only to say AlloPlace doesn't use them.
- **No competitor names.** Other answering services and AI receptionists are described by type and compared on AlloPlace's own facts; software an owner may already use, such as Jobber or Outlook, is named only to say how AlloPlace works with it.
- **The 8 FAQs** carry priorities 93 to 100, so every chat and call has them ready without a search.
- **"The receptionist"** in the guides is the one a prospect's business would set up. The instructions say the assistant is one too, which is the pitch: the conversation is the demo.

A keyword-only run of the 126 questions in `questions.yaml`, with the app's own passage cutting and keyword ranking, found a document that answers each of them among the first 6 passages. The meaning-based half of the search, which needs the deployment's embeddings, runs alongside it in the app.

## Keep it current

- **A price changed:** edit `guides/08-plans-and-choosing.md`, the other guides that give prices (`02`, `03`, `05`, `09`, `10`, `15`, `16` and `17`), the first and fourth FAQs, and the summary and both instructions, in `alloplace-sales-kb.yaml` and `dev3-kb.yaml`. Then run the import again: only the changed documents are uploaded, and their old copies deleted.
- **A feature changed:** the support knowledge base's guides in `../alloplace/guides/` are the reference for what the app does; update both.
- **Statistics and market prices** date from November 2026: the missed-call and survey figures in `guides/15-cost-of-missed-calls.md` and `guides/09-concerns-and-honest-answers.md`, and the price ranges for answering services and other AI receptionists in `guides/10-comparisons.md`. Check them once a year.
- **A document left the manifest:** the import never deletes, so delete the document on the **Knowledge** screen.

## Where the website and the app differ

Like the support knowledge base, the guides follow the app where alloplace.com or the legal pages say otherwise: local numbers only and none on Free, prices in Canadian dollars for Canada and the United States, texts answered by people and never by the AI, and website chats past the allowance free on Starter and Pro. The prepaid plans' prices in `brands/alloplace/billing.json`, which `guides/08-plans-and-choosing.md` repeats, are still placeholders to confirm, and the Terms of Service don't name prepaid plans yet.
