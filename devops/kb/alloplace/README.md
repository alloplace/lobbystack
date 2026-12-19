# AlloPlace's support knowledge base

Everything an AlloPlace business needs to answer questions about AlloPlace itself: what it does, signing up and setting it up, every screen of the app, call forwarding, booking, the website chat, documents and PDFs, plans, prices and billing, privacy and the terms, how the AI works, and fixing common problems. One command loads it into a business through the API and makes that business's receptionist AlloPlace's support assistant.

For business owners thinking of buying AlloPlace, the sales knowledge base in [`../alloplace-sales/`](../alloplace-sales/README.md) goes into a business of its own.

## What's in this folder

| Path | What it is |
| --- | --- |
| `alloplace-kb.yaml` | The import file for `lobbystack onboard`: the business, the 72 documents, 8 FAQs, the support assistant's greeting, summary and instructions, a managed plan and finished setup steps. |
| `dev3-kb.yaml` | The same import file for dev3, with the `plan:` section left out so that a business's own key can load it. `pnpm help:kb` lists the screen guides in it too, and a test fails when it lists other documents than `alloplace-kb.yaml`. |
| `guides/` | 22 topic guides, written for this knowledge base from the app, its billing settings, alloplace.com and the legal pages. Edit them by hand. |
| `screens/` | 50 screen guides, one for each help page of the app. `pnpm help:kb` writes them from the help center, so don't edit them by hand. |
| `help-kb.json` | The settings `pnpm help:kb` reads: the app's name and address, and the help pages left out, each with why. |
| `questions.yaml` | 129 support questions worded the way owners and their teams ask them, each with the documents that answer it. |

Together that's about 715 KB of text, which the knowledge base cuts into about 1,300 passages.

## Before you load it

1. **Use the operator's platform key.** On ca.alloplace.com it's the key bootstrap's `connect` step made for the operator's account, which signed the command line in as the profile `alloplace-ca`. `pnpm -s lobbystack whoami --profile alloplace-ca` should show a platform key with access to every business. Only that key can create the business and give it the managed plan.
2. **Check the name and time zone.** With no state file, the run creates a business named `AlloPlace Support` in `America/Vancouver`, owned by the operator's account. It looks for that name only among the businesses the operator's key created: if it finds it there, the run stops and prints the business's ID. A business made in the dashboard isn't among them, so the run would make a second one beside it. To load into an existing business, put its ID under `business` as `id: <business id>`, with its name letter for letter.
3. **Plan room.** `plan: managed: true` puts the business on the managed Enterprise plan, which has no allowances to run out and room for every document. The documents take about 0.7 MB of Free's 1 MB of knowledge, and Free answers only 5 website chats a month, so don't load them into a business on Free.

## Load it

Run these from the repository's folder, on a checkout of develop/r3 or later:

```powershell
# What a run would change. This changes nothing.
pnpm -s lobbystack onboard devops/kb/alloplace/alloplace-kb.yaml --profile alloplace-ca --plan

# Load it.
pnpm -s lobbystack onboard devops/kb/alloplace/alloplace-kb.yaml --profile alloplace-ca
```

Check the `--plan` output before the real run. Before the business exists, it says `business would create AlloPlace Support`, then `would set up` for the receptionist, the knowledge and the plan. Once the business exists, it compares each part:

- `business found`, with the business's name and ID, and `details unchanged`.
- `plan would set the managed enterprise plan`, or `plan unchanged managed`.
- `receptionist would update` lists greeting, summary, voice_instructions, chat_instructions and booking_mode.
- 69 `files would upload` lines and 8 `FAQs would add` lines, or `unchanged` for those already loaded.
- `onboarding would finish`, or `onboarding unchanged complete`.

The run prints the new business's ID: keep it, and pass it as `--business <id>` to later commands with the same profile. It uploads the 69 documents one by one, which takes a few minutes, and the app reads each one soon after. `pnpm -s lobbystack knowledge sources --business <id> --profile alloplace-ca` shows each document's status, and they're all ready once every one says `indexed`.

### With a business API key instead

To load into an existing business with its own key, delete the `plan:` section first, since only an operator's platform key can set a managed plan, and give the business a paid plan in the dashboard. Create the key on **Settings** > **API keys** with `business:read`, `business:write`, `knowledge:read` and `knowledge:write`, log in with `pnpm -s lobbystack login --url https://ca.alloplace.com --key-stdin --profile alloplace-support`, and make `business.name` and `business.timezone` the business's own, letter for letter: a different name stops the run, and a different time zone changes the business.

### The state file

The run writes `alloplace-kb.state.json` next to the manifest, with the business's ID and the IDs of what it uploaded. Git ignores it, so it stays on your computer. Keep it: the next run uses it to replace only the documents that changed. Without it, a run uploads every document again as a second copy. If it's lost, put the business's `id` in the manifest and delete the old documents on the **Knowledge** screen first, or start over with `devops/delete-kb.ps1 -Business <business id> -Profile alloplace-ca -StateFile <state file> -DryRun`, which lists everything it would delete of the business's knowledge; without `-DryRun` it deletes it all.

A state file belongs to one dashboard. To load the same knowledge into a test deployment too, give each its own with `--state`, such as `--state devops/kb/alloplace/dev3.state.json`.

### Knowledge only

To load the documents and FAQs without changing the receptionist, delete the `receptionist:` section from the manifest before you run it.

## After loading

- **Put it where people ask for help.** Sign in to the dashboard as the operator's account and open **AlloPlace Support** from the business menu or the **All businesses** page. Create a widget on the **Website widget** screen with alloplace.com's addresses in **Allowed origins**, and paste its snippet into the help and contact pages, or publish the business's page on **Settings** > **Public profile** and link to it.
- **A phone line, if you want one:** the managed plan can take a number on **Settings** > **Phone Number**, which you then publish as the support line.
- **Alerts:** on **Settings** > **Notifications**, turn on the alerts for whoever answers the messages the assistant takes.

## Check it

- **Search:** `pnpm -s lobbystack knowledge search "How do I forward my calls on Rogers?" --business <id> --profile alloplace-ca` runs the search a chat or call runs and shows the passages it finds. Try the questions in `questions.yaml`: the documents under `answered_by` should be among the passages.
- **Talk to it:** select **Test Call** at the top right of the dashboard, or chat on the business's page once a widget is chosen on **Settings** > **Public profile**.
- **Fill the gaps:** **Agent** > **Questions** lists what the assistant couldn't answer. Answer a question there, or add the answer to the guide it belongs in and run the import again.

## How it's written

The knowledge base cuts every document at each Markdown heading, then into passages of at most 1,800 characters. A search finds passages, not documents, and hands the receptionist a handful of them. So the documents are written for that:

- **One question per section.** Every heading is a question in the words an owner would use, such as "Can I get a refund?", and the section under it answers that question alone. No section is longer than 1,500 characters, so each one stays a single passage with its heading.
- **Each passage stands alone.** Sections name AlloPlace, the screen and the buttons rather than saying "it" or "above", and give links in full, such as https://ca.alloplace.com/settings/plan.
- **"Also asked as" lines** list other words for a section's subject, so the keyword half of the search finds it whatever words the person uses.
- **The screen guides** each name their screen in every heading, because a passage from the middle of a document is read without the document's first lines. `pnpm help:kb` leaves out the help pages listed in `help-kb.json`: the white-label step and the demo operator's own screen, which AlloPlace's customers never see.
- **The 8 FAQs** are the questions asked most. Every chat and call has the 8 FAQs with the highest priority ready, without a search, so the manifest gives these 93 to 100. Keep it at 8: a ninth with a lower priority is used only when a search leaves room.
- **Order:** a chat or call names the 40 documents added or changed last as what it can look up, so the manifest lists the screen guides first and the topic guides last, which uploads the topic guides last.
- **"The receptionist"** in the guides is the customer's own receptionist. The assistant's instructions say so, since the assistant is a receptionist too.

A keyword-only run of the 129 questions in `questions.yaml`, with the app's own passage cutting and keyword ranking, found a document that answers each of them among the first 6 passages. The meaning-based half of the search, which needs the deployment's embeddings, runs alongside it in the app.

## Keep it current

- **A help page changed:** run `pnpm help:kb`, which rewrites the screen guides and the list of them in the manifest and in `dev3-kb.yaml`. A test fails until you do. Then run the import again: only the changed documents are uploaded, and their old copies deleted.
- **A fact changed,** such as a price: edit the guides that give it and the FAQ answers, in `alloplace-kb.yaml` and `dev3-kb.yaml`, then run the import again. Prices are in `guides/05-plans-and-pricing.md`, `guides/06-billing-and-payments.md`, `guides/19-quick-answers.md`, `guides/21-affiliate-program.md` and the first FAQ.
- **A document left the manifest:** the import never deletes, so delete the document on the **Knowledge** screen. `pnpm help:kb` says so when it removes a screen guide.
- **Carrier steps changed:** `guides/22-call-forwarding.md` gives carriers' forwarding codes as their help pages showed them in November 2026.
- **The receptionist starts answering texts:** it can, where the deployment sets `AI_TEXT_REPLIES_ENABLED` and a business turns on **Answer texts** ([let the receptionist answer texts](../../../docs/roadmap/sms-ai-replies.md#switch-it-on-once-its-built)). AlloPlace's deployments don't, so the guides still say the AI never replies to texts. Before AlloPlace turns it on, rewrite the texts parts of `guides/01-about-alloplace.md`, `guides/09-texts-alerts-and-notifications.md` and `guides/20-terms-and-policies.md`, the **Texts** line below, and the sales guides ([AlloPlace's sales knowledge base](../alloplace-sales/README.md#keep-it-current)), once the SMS Terms and the privacy policy say so too. The screen guides already say what happens where the app lets the receptionist answer texts.

## Where the website and the app differ

Where alloplace.com or the legal pages say something the app doesn't do, the knowledge base follows the app:

- **Phone numbers** are local numbers only, with no toll-free numbers for businesses, and the free plan has none, so its visitors only chat.
- **Prices** are in Canadian dollars for businesses in Canada and the United States alike.
- **Texts** to an AlloPlace number are never answered by the AI: they wait on the **Messages** screen for a person.
- **Website chats** past a plan's monthly allowance keep working at no charge on Starter and Pro.
- **The website step** of setup only saves the address, and the receptionist learns from documents and text.
- **Prepaid plans** are on sale in the app and missing from the Terms of Service, which name only Free, Starter, Pro and Enterprise. Their prices in `brands/alloplace/billing.json`, which the guides repeat, are still placeholders to confirm.
- **The affiliate minimum payout** is $100 in the app and US$100 in the Terms; the guides say $100.
