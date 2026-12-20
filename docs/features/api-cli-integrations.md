# Use the API, the CLI and integrations

Everything an owner does in the dashboard, a program can do through the v1 HTTP API, its `lobbystack` command line, or the MCP server for AI assistants. Webhooks tell other systems what happened. This page says which key to use, what the fork added, how to test the receptionist's knowledge search, and how Zapier, Make and n8n connect. First checked against `main` at `5682041`, with fork PR #95's changes; the counts below, and what the fork's latest pull requests added, against `develop/locations` at `8267f9a3` on 2026-12-19; the knowledge search section against `main` at `2a4004c`, with fork PR #130's.

## Know the pieces

| Piece | Where | What it is |
| --- | --- | --- |
| v1 API | `/api/v1/...` | 163 operations on `develop/r3` and `develop/sms`, 160 on `develop/locations` (99 on `main`), all listed in one registry, `packages/shared/src/publicApi/operations.ts`, which also produces the OpenAPI file (`pnpm api:openapi`). |
| MCP server | `/api/mcp` | 25 tools for AI assistants over Streamable HTTP, with an API key or OAuth, on `develop/r3` and `develop/sms`, 2 of them only where `AI_TEXT_REPLIES_ENABLED` is on; 23 on `develop/locations` (18 on `main`). |
| CLI | `packages/cli`, the `lobbystack` command | Works only through the v1 API, never the database. Every v1 operation has a command. |
| Webhooks | **Integrations > Webhooks**, or `POST /api/v1/webhooks` | Signed events (Standard Webhooks) for calls, appointments, messages and contacts, on `develop/r3`, `develop/locations` and `develop/sms` for survey responses and info package emails, and on `develop/r3` and `develop/sms` for texts, delivered by the worker. |

The [route catalog](../reference/routes.md) lists every operation with its route file and scope, and [API gaps](../reference/api-gaps.md) lists what the dashboard can do that the API can't yet.

## Pick a key

| Key | Starts with | Made by | Reaches |
| --- | --- | --- | --- |
| Business API key | `lsk_` | An owner or admin in **Settings > API keys**, with the scopes it needs | One business |
| Platform key | `lsp_` | `pnpm platform-key:create`, then added to the admin's `PLATFORM_API_KEYS` | The businesses its partner onboarded |
| Operator key | `lsp_` | `pnpm platform-key:create --access all` | Every business, plus deployment-wide operations such as the billing catalog, promo codes and top-ups |

A business API key may leave out the `LobbyStack-Business` header; a platform key names the business in it. The business ID is shown above the keys in **Settings > API keys**, with a Copy button (fork PR #31), and `GET /me` returns it.

The **Create an API key** dialog preselects the read scopes for calls, contacts, appointments, messages and the business, but not `webhooks:manage`, which Zapier and Make triggers and n8n's webhook setup need. Its **Set up for Zapier** button names the key Zapier, unless it already has a name, and ticks the nine scopes the Zapier integration's steps use, `webhooks:manage` included (fork PR #94). **Set up for Make** does the same for the Make app's modules, which need the same nine scopes, and names the key Make (fork PR #95). `/settings/api-keys?setup=zapier` and `?setup=make` open the dialog set up either way.

## Use the CLI

```bash
pnpm lobbystack login --url https://<dashboard domain> --key-stdin --profile ops
pnpm lobbystack --profile ops business get
pnpm lobbystack onboard manifest.yaml
```

`--key-stdin` reads the key from standard input, so it stays out of the shell history. Profiles are saved in `~/.config/lobbystack/config.json`. `lobbystack onboard` creates or updates a business from a YAML manifest: its details, services, hours, knowledge, public profile, team and phone number. Leave `plan` out of a self-hosted deployment's manifests.

## Test the receptionist's knowledge search

`POST /knowledge/search` runs the receptionist's knowledge search for one query, with the code a call or website chat runs, and returns every stage. It changes nothing in the business, so the same questions can be asked before and after a change to how documents are read, and the answers compared. It needs `knowledge:read`.

```bash
pnpm lobbystack knowledge search "parking fees"
pnpm lobbystack knowledge search "parking fees" --json > parking-before.json
```

The command prints the passages the search handed over in full, the candidates it dropped and why, how many matches the receptionist's model gets, and what a phone call's voice model hears. `--json` prints the whole answer:

| Field | What it holds |
| --- | --- |
| `evidence` | What the search returned from the database after ranking, the revision check and the 3,000-token budget, best first: the passages the `searchKnowledge` tool gets. Each has its chunk and source IDs, its text joined with the neighboring chunks that fit, where the ranked chunk sits in that text, its fused score, its place in each search, and its size in tokens. |
| `receptionist_result` | What the receptionist's model receives: the evidence, then the business's text entries and FAQs that share the query's words and fit, at most 6. It is the tool's own output, so its keys are camelCase. Since fork PR #310, on `develop/autoresponder`, a match from a page of the business's website has the page's address in `url`, which a website chat can give as a link ([give links in answers](../knowledge/architecture.md#give-links-in-answers)). |
| `call_answer` | What a phone call's voice model hears after a step that only searched knowledge: the same matches as facts, cut to about 380 tokens. |
| `trace` | The query's terms and text search queries; the keyword search's results with their two `ts_rank_cd` scores and the semantic search's with their cosine distances, at most 12 each; every candidate after fusion with its text and what became of it (`evidence`, `below_limit`, `stale`, `unverified` or `over_budget`); and how many sources, chunks and embedded chunks the search can reach. |

- **Where it runs.** In the admin app, with the worker database role, the Redis snapshot cache and the embedding settings a website chat's search uses. Phone calls run the same code in the worker, so a call's search matches when the worker has the same `OPENAI_API_KEY` and `AI_EMBEDDING_*` settings; `trace.semantic.embedding_fingerprint` names the model.
- **Which receptionist.** Since fork PR #129 it searches as the business's default receptionist: the articles the default may use, its text entries and FAQs, and `trace.index` counts only those sources and chunks. A business without other receptionists gets every article, as before. On `releases/r2`, `receptionist_id` (`--receptionist-id`) searches as another one, as its calls and chats do, and a paused, archived or unknown one as the default; the answer's `receptionist_id` says which one it ran as ([API gaps](../reference/api-gaps.md)).
- **Which query.** The receptionist's model writes its own query. A call's or chat's AI trace (`lobbystack calls trace <trace_id>`) shows it in the `searchKnowledge` tool call, so that search can be repeated.
- **Comparing runs.** Reading a source again replaces its chunks, so chunk IDs change: compare titles, text and ranks.
- **Telemetry.** `duration_ms` is the search's own time; the score reads come after it. Each search counts in the `rag.search.*` metrics and the `knowledge.search_executed` event with `source: "api"`, so dashboards can leave these out, and both say how each half ended (`keyword` and `meaning` on the metrics, `keywordHalf` and `meaningHalf` on the event). It never logs or sends passage text.

### Save each answer in a folder

`--log-dir <folder>` also saves the answer as a JSON file in that folder, so a run can be read again later or compared with the next one. The CLI makes the folder when it's missing, and stops before searching when it can't. `LOBBYSTACK_KNOWLEDGE_LOG_DIR` saves every search the same way without the flag. The flag wins, and `--log-dir ""` saves nothing.

```bash
pnpm lobbystack knowledge search "parking fees" --log-dir .lobbystack/knowledge-searches/before
```

Each search gets a file of its own, named by when it was asked and then the question's words, such as `2026-11-03T18-45-12-345Z-parking-fees.json`. So a folder lists the searches in the order they ran, and one question's files end the same way in every run. A file is never written over: a second search of one question in the same millisecond gets `_2`. The text output ends with the file's path, and `--json` still prints only the answer.

| Field | What it holds |
| --- | --- |
| `requested_at` | When the search was sent, in UTC. |
| `cli_version` | The CLI's version. |
| `request` | The method, the full URL, the business ID and the body. The business ID is `null` when the command named none, so the key's own business was searched. The API key is never saved. |
| `response` | The API's answer as it came, with its `data` envelope: `response.data` is what `--json` prints. |
| `error` | In place of `response` when the search failed: the message and exit code, and the HTTP status, code and details when the API answered, as `--json` reports an error. |

`.lobbystack/` is in `.gitignore`, so searches saved there from the repository's root stay out of commits. The files hold passages from the business's documents, so keep them where those documents may be kept.

To ask a list of questions, one per line in `questions.txt`, before a change, and again into an `after` folder once it's deployed:

```bash
while IFS= read -r question; do
  pnpm lobbystack knowledge search "$question" --log-dir .lobbystack/knowledge-searches/before > /dev/null
done < questions.txt
```

```powershell
Get-Content questions.txt | ForEach-Object { pnpm lobbystack knowledge search $_ --log-dir .lobbystack/knowledge-searches/before | Out-Null }
```

Then compare the two folders file by file, pairing the files by the part of the name after the time, or by `request.body.query`.

## Set a receptionist's location

Since fork PR #315, on `develop/locations`, each receptionist can have a location of its own, an address and About this location, which its chats and calls read first ([receptionists](receptionists.md#give-each-receptionist-its-location)). It has its own path, since the v1 API uses no `PUT`:

| Request | Scope | What it does |
| --- | --- | --- |
| `GET /receptionists/{receptionist_id}/location` | `business:read` | The location: `unit_number`, `street_number`, `street_name`, `city`, `state_or_province`, `postal_code`, `country_code`, `summary`, a property listing's details (`list_price`, `list_price_currency`, `standard_status`, `bedrooms_total`, `bathrooms_total_integer`, `living_area`, `living_area_units`, `year_built` and `listing_id`, each `null` when not set) and `updated_at`. A 404 says the receptionist has none, so it gives the business page's address while the page is published. |
| `PATCH /receptionists/{receptionist_id}/location` | `business:write` | Saves the fields sent and keeps the others; `null` clears one. On a receptionist without a location it creates one, its `country_code` the business page's country unless sent. It answers with the location as saved: trimmed, empty text as `null`, the country and a Canadian or US region in capitals, the postal code in capitals for every country (Canada's as `A1A 1A1`, a ZIP code as `12345` or `12345-6789`), the currency in capitals, a price and an area to the cent. A body with no field is a 400. |
| `DELETE /receptionists/{receptionist_id}/location` | `business:write` | Removes the location and answers `{ "id": ..., "deleted": true }`, whether or not it had one. Where receptionists are listings, a listing keeps its address: a 409 `conflict` whose `details` name `street_name`, code `listing_address`. |
| `POST /receptionists` | `business:write` | Takes the same fields as `location`, so a receptionist and its location are added in one change. |

A location the rules refuse is a 400 `invalid_request` whose `details` give the field (`path`, such as `postal_code`) and the rule (`code`): `country`, `ungrounded` (no street, city or postal code), `street_parts` (a unit or street number without its street), `region`, `postal_code`, `summary_tokens` (About this location past 1,000 tokens), `price_currency` (a `list_price` without `list_price_currency`, named on `list_price_currency`) or `area_units` (a `living_area` without `living_area_units`). A `list_price_currency` without a `list_price`, or `living_area_units` without a `living_area`, is dropped rather than refused and comes back `null`, so `list_price: null` clears both. A detail of the wrong kind, such as a `standard_status` outside RESO's nine or `bedrooms_total` past 99, is a 400 naming it. Another business's receptionist, or an id that isn't one, is a 404, and an archived receptionist a 409. Every receptionist the v1 API returns has `location`, the same object or `null`. A change writes `api.receptionist_location.saved` or `api.receptionist_location.removed` to the audit log, with the fields it changed, beside the dashboard's own row, and refreshes the snapshot, so the receptionist's next chat message and call use it.

A location sent with `POST /receptionists` follows the same rules, and one they refuse adds nothing: its `details` name the field under `location`, such as `location.postal_code`. Where receptionists are listings (the brand's `receptionistsAreListings`), a body without `location`, or with a country alone, is a 400 naming `location.street_name`, code `listing_address`.

- **CLI:** `lobbystack receptionists add <name> --location '<json>'` adds a receptionist with its location; `lobbystack receptionists location <receptionist_id>` prints the address on one line, About this location and when it was saved; `lobbystack receptionists set-location <receptionist_id>` takes a flag per field, such as `--street-name "Sample Street"` or `--unit-number null`, and `--summary-file` for About this location, and a listing's details by flag, such as `--list-price 1250000 --list-price-currency CAD`, which `location` prints when they are set; `lobbystack receptionists remove-location <receptionist_id>` removes it.
- **MCP:** `update_receptionist_location` (`business:write`) sets one, and `list_receptionists` shows each receptionist's. It takes a listing's details too, `standard_status` as an enum. Where receptionists are listings, the tool's description speaks of a listing's address and About this listing, which can be changed but not removed, and of its details.
- **Manifests:** `location` on `receptionist`, for the default receptionist, and on each of `receptionists`, with the same fields. `lobbystack onboard` sends only what differs from the saved location, compared as the API saves it, and `location: null` removes it. A new receptionist's location goes in the request that adds it, so a refused location is reported and nothing is added; a refused change to one the business has is reported too, and the run goes on ([the CLI's page](../../mintlify/api/cli.mdx)).
- **Zapier and Make** list receptionists only for their drop-downs and have no step that sets a location; the Zapier app's receptionist sample has `location: null`.


## Set a receptionist's opening hours

Since fork PR #317, on `develop/locations`, a receptionist can keep opening hours of its own, which its calls and chats give, its page shows and the bookings from its calls and chats must fit ([receptionists](receptionists.md#give-a-receptionist-its-own-opening-hours)). Without them it keeps the business's, and the default receptionist always does. The windows are the business's own format, `{ "day": "saturday", "open": "10:00", "close": "14:00" }`, in the business's time zone.

| Request | Scope | What it does |
| --- | --- | --- |
| `GET /receptionists/{receptionist_id}/hours` | `business:read` | `{ "own": true, "hours": [...] }` with its own week, or `own: false` with the business's, the week it answers by. Archived receptionists' too. |
| `PATCH /receptionists/{receptionist_id}/hours` | `business:write` | Replaces its whole week with `hours`, 1 to 28 windows: a day left out is closed for it, a day with a break has two windows, and a day has at most four, none overlapping. The same week again changes nothing. It answers like `GET`. |
| `DELETE /receptionists/{receptionist_id}/hours` | `business:write` | Takes its own week away, so it keeps the business's again, and answers `{ "id": ..., "deleted": true }`, whether or not it had one. |

Windows that overlap, more than four on a day or a close before its open are a 400 `invalid_request` whose `details` name `hours`. The default receptionist's own week is a 409 `conflict`, as it keeps the business's hours (`PATCH /business`), and so is an archived receptionist's, until it's restored. Another business's receptionist, or an id that isn't one, is a 404. Every receptionist the v1 API returns has `hours`, its own week or `null` for the business's. A change writes `api.receptionist_hours.saved`, with how many windows, or `api.receptionist_hours.removed` to the audit log, beside the dashboard's own row, and refreshes the snapshot, so its next chat message and call use it. Closures stay the business's, and dashboard and API bookings keep the business's hours, as an appointment doesn't record a receptionist.

- **CLI:** `lobbystack receptionists hours <receptionist_id>` prints the week it answers by and whether it's its own; `lobbystack receptionists set-hours <receptionist_id>` takes a flag per day, as `lobbystack hours set` does, such as `--saturday 10:00-14:00 --sunday closed`, starting from the week it answers by now, and refuses a week closed every day, pointing at `remove-hours`; `lobbystack receptionists remove-hours <receptionist_id>` gives it the business's hours again.
- **MCP:** `update_receptionist_hours` (`business:write`) replaces its week, and an empty list gives it the business's hours again, as the tool's description warns; `list_receptionists` shows each receptionist's own hours.
- **Manifests:** `hours` on each of `receptionists`, a list of `day`, `open` and `close`. `lobbystack onboard` replaces the whole week when the list differs from the week the receptionist has, in any order, and `hours: []` gives it the business's hours again. A new receptionist is added first and gets its hours in a second request, so a week LobbyStack refuses is reported, the receptionist stays added, and the next run tries again. `receptionist`, the default, has no `hours`: they go in `business`.
- **Zapier and Make** have no step that sets a receptionist's hours.

## Turn answering texts on or off

Since fork PR #345, on `develop/sms`, the API reads and changes **Answer texts**, the switch on **AI settings** that has the receptionist answer the texts people send the business's number, and since fork PR #347 each receptionist's **Answer its texts**, which leaves the texts that come to that receptionist to the team while **Answer texts** is on ([let the receptionist answer texts](../roadmap/sms-ai-replies.md)). Both operations answer 404 `not_found` while the deployment's `AI_TEXT_REPLIES_ENABLED` is off, as the dashboard's own route does.

| Request | Scope | What it does |
| --- | --- | --- |
| `GET /text-reply-settings` | `business:read` | `{ "mode": "always", "canadian_number": true, "receptionists": [...] }`: `mode` is `off` while the team answers every text, and `canadian_number` says whether the business texts from a Canadian local number of its own, the only kind replies go out from. `receptionists` lists each receptionist that isn't archived, the default first, with `receptionist_id`, `name`, `is_default` and `answers`, false where its texts are switched off. |
| `PATCH /text-reply-settings` | `business:write` | Takes `mode`, `always` or `off`, for the whole business; `receptionists`, a list of `{ "receptionist_id": "...", "answers": false }`, each receptionist once, the others staying as they are; or both, and nothing else. It saves the mode first, then each receptionist, all or nothing, and answers like `GET`, with `kept_with_team`: when it turned the setting, or a receptionist, on, how many open text conversations a team member wrote in during the last 12 hours, which stay with the team until someone selects **Resume AI** in **Messages** or a text comes after 12 hours with nothing from the team; 0 for any other change. |

Turning it on for a business without a Canadian local number of its own is a 409 `conflict`, as **AI settings** won't either. Turning it off, or keeping `always` after the number went, is never refused, and without the number the receptionist stays quiet. A receptionist the business doesn't have is a 404 `not_found`, and an archived one a 409 `conflict`; then nothing in the request changes. What already is changes nothing. A change writes the dashboard's `text_reply_settings.updated`, or `text_reply_settings.receptionist_updated` for a receptionist, to the audit log, with the key in its payload. A receptionist switched off answers no text, whoever it came from: the webhook alerts the team as with **Answer texts** off, and a team member's text there doesn't take the conversation over. The alert for a reply the receptionist couldn't send, `text_reply_failed`, is among a person's alerts in `GET` and `PATCH /notification-preferences`.

- **CLI:** `lobbystack text-replies get` prints the setting, with a line for each receptionist and its id where there are several or one is switched off, and `lobbystack text-replies set --mode always` or `--mode off` changes it and says how many conversations stay with the team. `--receptionists '{"receptionist_id":"...","answers":false}'`, repeated or as a JSON list, switches receptionists.
- **MCP:** `get_text_reply_settings` (`business:read`) and `update_text_reply_settings` (`business:write`), which takes `mode`, `receptionists` or both, and which the server lists only while `AI_TEXT_REPLIES_ENABLED` is on.
- **Manifests, Zapier and Make** have no step for it.

## Read texts

Since fork PR #351, on `develop/sms`, the API gives one text of a business's conversations, and two webhook events send each text as it comes in and as it goes out ([SMS](sms.md#send-texts-to-other-systems)). Both work on every deployment, whether or not the receptionist answers texts there, since the team's texts and the fixed replies to STOP and HELP are texts too.

| Request | Scope | What it does |
| --- | --- | --- |
| `GET /texts/{text_id}` | `texts:read` | One text, either way: `id`, `conversation_id`, `contact_id` and `contact_phone`, null once the contact is deleted, `receptionist_id`, the conversation's, `direction`, `inbound` or `outbound`, `sent_by`, `body`, `media`, `status` and `created_at`. `sent_by` is `customer` for an inbound text, `receptionist` for a reply the receptionist wrote, `team` for one a team member sent from **Messages**, and `automatic` for a fixed reply such as STOP's confirmation, as the reply job's history reads them. `body` reads `[Expired by the retention policy]` once the plan no longer keeps the words, and is empty for a text of only a picture. Since fork PR #357, `media` lists the pictures and files a customer's text came with, in order, by their type only, such as `{ "content_type": "image/jpeg" }`: the team sees the files in **Messages**, and the API doesn't serve them ([see the pictures people text](sms.md#see-the-pictures-people-text)). It is empty for a text without any, for the business's own texts and once the text's content expired. A website chat's message, another business's text and an unknown id are a 404 `not_found`. |

Both events carry that object, under the same scope (`textResources.ts` reads it for the route and the events alike):

- `text.received` goes out once for each text a customer sends the business's number, STOP and HELP included. It is written in the transaction that saves the text (`receiveInboundSms` in `sms.ts`), so Twilio sending the same text again sends nothing more.
- `text.sent` goes out once for each text to a customer, when its status first moves from `queued` or `sending` to `sent`, `delivered` or `undelivered`: from the sending job's record that Twilio took it (`markSmsSent`) or from Twilio's status callback (`updateSmsDeliveryStatus`), whichever comes first. Both lock the text's row, so the two can't both send it. A text that fails without going out sends nothing, and what Twilio says of it afterwards changes `status` without another event. Appointment confirmations and reminders are notifications rather than messages of a conversation, so they send nothing.

`texts:read` is a scope of its own rather than `messages:read`, which reads the messages the receptionist took for the team, so no key made before it reads texts. The **Create an API key** dialog offers it and doesn't preselect it. A platform key's entry in `PLATFORM_API_KEYS` lists its scopes, so an existing one reads texts once `texts:read` is added there. The **Webhooks** screen lists both events, and a new endpoint starts with every event ticked.

- **CLI:** `lobbystack texts get <text_id>`.
- **MCP, manifests, Zapier and Make** have nothing for texts, and no request lists a conversation's texts yet ([API gaps](../reference/api-gaps.md#know-whats-still-missing)).
- **AI traces:** since fork PR #363, the trace of a reply the receptionist wrote to a text (`channel` `sms`) needs `texts:read` as well as `calls:read`, since its input holds the customer's texts. Without it, `GET /ai-traces` leaves those traces out and `GET /ai-traces/{trace_id}` answers 404 for one (`AiTraceAccess` in `packages/domain/src/server/aiTraces.ts`). A key with `calls:read` alone still reads every call's and website chat's traces.

## Know what the fork added

| Pull request | Change |
| --- | --- |
| #5 | Onboarding through the API: platform keys create and list businesses, claim, replace and release numbers, manage the team and hand a business over to its owner (migrations `0092` to `0095`), and the `lobbystack onboard` command. |
| #14 | Contact keypad PINs: `POST /contacts/passcodes` and `POST /contacts/passcodes/generate` ([caller authentication](caller-authentication.md)). |
| #31 | The business ID above the API keys, and a scrolling Create dialog. |
| #33 | `GET` and `PATCH /public-profile`, `lobbystack public-profile`, and `public_profile:` in manifests. |
| #34 | Fields the API was missing: the business slug and hours source, a contact's text consent and block, a message's request and appointment, a widget key's key and snippet, a knowledge source's content type and tags, the live chat alert, and the onboarding stage. |
| #35 | `GET /business` and `GET /businesses` show the same onboarding stage as the dashboard. |
| #36, #37 | The API, MCP, demos and Zapier name the deployment's brand, not LobbyStack. |
| #51 | `GET /ai-traces` and `GET /ai-traces/{trace_id}`. |
| #58 to #75 | Billing operations: the catalog, Polar links, plans, checkout, promo codes and promo plans ([billing](../billing/README.md#run-billing-from-the-command-line)). |
| #94 | The Zapier integration under each brand's own name and account: `npm run push` for a brand, a Zapier card on the **Integrations** page, **Set up for Zapier** in the Create dialog, and the contact and service fields its samples were missing. |
| #95 | The Make app under each brand's own name and account: `npm run build` for a brand, a Make card on the **Integrations** page and **Set up for Make** in the Create dialog. |
| #129 | With several receptionists, `GET` and `PATCH /receptionist` stay the business's default receptionist, with the settings every receptionist shares; knowledge added through the API is for every receptionist unless `audience` says otherwise; and the plans and the catalog say how many receptionists each plan includes (`receptionists`). On `releases/r2`, `/receptionists` and `lobbystack receptionists` list, add, change, pause, archive, restore, order and make default the others, `?receptionist_id=` on `/receptionist` reaches each one's settings, numbers and widget keys say and change who answers them, calls and messages say which receptionist answered, with a filter on their lists, `/qr-links` and `lobbystack qr-links` make, list, change and pause QR links, with their scans, and knowledge entries and sources say and change who they're for, many at once with `POST /knowledge/audience` (`lobbystack knowledge audience`), with website rules giving a site's pages under a path to one receptionist (`/knowledge/website-rules`, `lobbystack knowledge rules`), and `/knowledge/questions` lists, answers and dismisses the questions the receptionist couldn't answer (`lobbystack knowledge questions`, `answer`, `dismiss`). The MCP server's `list_receptionists`, `list_questions` and `answer_question`, `receptionist_id` on `list_calls` and `list_messages`, and `receptionist_ids` on `add_knowledge` do the same for AI assistants, which may now be granted `knowledge:read`. The Zapier and Make apps fill a receptionist drop-down from `GET /receptionists`, and Add Knowledge (Add a knowledge entry in Make) takes the receptionists an entry is for. `lobbystack onboard` adds and updates the receptionists a manifest's `receptionists` lists, with each one's own `settings` ([API gaps](../reference/api-gaps.md#know-whats-still-missing), [receptionists](receptionists.md)). |
| #130 | `POST /knowledge/search` and `lobbystack knowledge search`: the receptionist's knowledge search with every stage shown ([above](#test-the-receptionists-knowledge-search)). |
| #131 | `lobbystack knowledge search --log-dir <folder>` and `LOBBYSTACK_KNOWLEDGE_LOG_DIR`: each answer saved as a JSON file ([above](#save-each-answer-in-a-folder)). |
| #250 | `priority` and `tags` on a manifest's `knowledge.faqs` and `knowledge.texts`, on `develop/r2`: `lobbystack onboard` sets them with `PATCH /knowledge/{entry_id}` right after creating an entry, and on a rerun changes only what differs, so the FAQs every call and chat keeps ready are the manifest's choice ([support knowledge base](support-knowledge-base.md#rank-the-faqs-every-call-keeps-ready)). |
| Migration `0148` | Prepaid minute packs, built on `releases/r2` ([prepaid packs](prepaid-packs.md#see-packs-in-the-api-and-the-cli)). `POST /billing/packs/checkout` starts a checkout for a pack, named by its code, and `GET /billing/packs/checkout/{checkout_id}` follows it until its page is `ready`, then `paid`; `lobbystack billing buy-pack <pack>`, with `--wait` for the page, and `lobbystack billing pack-status <checkout_id>` do the same. Both need `billing:manage`. A business makes one purchase at a time, so a pack checkout still pending or processing holds plan checkouts and plan changes (409), and the other way round. A business on a pack can buy a plan through `POST /billing/checkout`; its packs end once the plan is live. `GET /billing` lists the packs bought under `packs`, which `lobbystack billing status` shows after the plan, and `plan` reads `prepaid` while an active pack has time left. |
| Migration `0149` | The prepaid packs' review, also on `releases/r2`. `GET /billing/packs/checkout/{checkout_id}` adds `pack_status`, what became of the pack a paid checkout added: `active` or `frozen` while the business has it, `expired` once its days ran out, `replaced` once a plan the business bought ended it, at once when the plan started before the payment arrived, and `refunded` when its payment went back. `paid` stays true for all of them. `lobbystack billing buy-pack --wait` says which, and a plan that starts closes the business's open pack checkouts, which then read `expired` or `failed` with an `error` saying a plan started, which `--wait` tells apart from a provider's failure. A promo code the business already used finds no plan once a pack's payment replaced its subscription, as once that plan ended, so `POST /billing/checkout` with it is a 400 rather than a 409; a code it never used can sell that plan again. |
| Migration `0154` | Top-ups, fork PR #243, on `develop/r2` ([top-ups](top-ups.md#grant-a-top-up)). With an operator key, `POST /billing/top-ups` grants a business extra voice seconds, alert text segments, transfers and website chats on top of its plan, and `DELETE /billing/top-ups/{top_up_id}` revokes one; `GET /billing` lists them under `top_ups`. `POST /billing/codes` takes `top_up` in place of `plan` for a top-up code, and `GET /billing/codes` takes `kind`. The CLI adds `lobbystack billing top-up`, `top-up-revoke` and `top-up-code`, and `billing status` prints the top-ups. |
| Migration `0155` | Selling top-ups, fork PR #244, on `develop/r2` ([top-ups](top-ups.md#buy-one-through-the-api-or-the-cli)). `POST /billing/top-ups/checkout` starts a checkout for a top-up on sale, named by its code as `top_up`, and `GET /billing/top-ups/checkout/{checkout_id}` follows it until its page is `ready`, then `paid`, with `top_up_id` and `top_up_status`; `lobbystack billing buy-top-up <top-up>`, with `--wait` for the page, and `lobbystack billing top-up-status <checkout_id>` do the same. Both need `billing:manage`, and only a business on Free or a prepaid pack may buy; any other plan is a 409. `GET /billing`'s `top_ups` add `purchase` to `source`, `frozen` and `refunded` to `status`, and `top_up`, `amount_cents`, `refunded_cents` and `currency`; the catalog lists a top-up on sale among the packs, with `kind` `top_up`. |
| Migration `0159` | Translations, on `develop/r3` ([translations](translations.md)). `GET /business` has `translation_locale`, the language the team reads conversations in, `en` unless changed and null when translation is off, which `PATCH /business` changes, audited as `translation_settings.updated`; `lobbystack business update --translation-locale es` sets it, and `null` turns it off. Each line of a call's `transcript` in `GET /calls/{call_id}`, which the MCP server's `get_call` returns, adds `language`, the language it was in once translated, and `translation`, its translation into the business's current translation language, or null; the Make app's Get a call lists both among its outputs once the app is published again. |
| Migration `0160` | Industry starter knowledge, fork PR #265, on `develop/r3` ([starter knowledge](starter-knowledge.md#use-it-from-the-api-and-the-cli)), where `STARTER_KNOWLEDGE_ENABLED` is on and a 403 `forbidden` elsewhere. `GET /starter-knowledge/industries` lists the industries; `GET /starter-knowledge` shows the business's industry and its starter knowledge, item by item, with what someone changed; `POST /starter-knowledge` with an `industry` adds it or changes the industry, `202`, and `DELETE /starter-knowledge` removes what nobody changed, audited as `api.starter_knowledge.applied` and `api.starter_knowledge.removed`. With an operator's platform key, `POST /starter-knowledge/upgrades` moves the businesses on an older template version, or in another language than their calls, to the current one, `dry_run` first, audited as `api.starter_knowledge.upgrade_queued`. `lobbystack starter industries`, `status`, `apply <industry> [--wait]`, `remove` and `upgrade --industry <key> [--plan] [--limit] [--per-hour]` run them, and `starter: { industry: <key> }` in a manifest adds it with `lobbystack onboard`. Since fork PR #266, with no migration, the list holds the industries the deployment [offers](starter-knowledge.md#choose-which-industries-a-deployment-offers), in the picker's order, and each one adds `summary` and `summaries`, the line the picker shows under its name; `POST /starter-knowledge` with an industry the deployment doesn't offer is a 400 `invalid_request`, as for one that doesn't exist, unless it is the industry the business already has. An operator's upgrade still reaches every industry. |
| Fork PR #273, on `develop/r3` | Reading and changing surveys, from `develop/survey` ([surveys](surveys.md#read-surveys-through-the-api)). `GET /surveys` lists a business's surveys, `GET /surveys/{survey_id}` gives one with its draft and what conversations ask now, `GET /surveys/{survey_id}/responses` lists its responses with their answers and takes the filters of the survey's results page, and `GET /surveys/{survey_id}/responses/{response_id}` gives one. All four need a new scope, `surveys:read`, which the **Create an API key** dialog offers and doesn't preselect, and `lobbystack surveys list`, `get`, `responses` and `response` call them. A response names its respondent only when they agreed to be contacted about their answers, and it is deleted 13 months after it started ([surveys](surveys.md#know-how-long-a-response-is-kept)), so a program that keeps answers for longer copies them before then. `GET` and `PATCH /notification-preferences` name the two alerts about a survey's responses among a person's alerts, `survey_cohort` and `survey_burst` ([surveys](surveys.md#know-what-the-team-is-told-of-a-cohort)). Two webhook events, `survey_response.completed` and `survey_response.cohort_assigned`, send a response to an endpoint when it ends and when it joins a cohort ([surveys](surveys.md#send-a-response-to-another-system-when-it-ends)): a key needs `surveys:read` to subscribe to them, and the Zapier integration and the Make app don't offer them. Eight operations change a survey under a second scope, `surveys:write`, offered and not preselected like the first ([surveys](surveys.md#change-a-survey-through-the-api)): `POST /surveys` adds one as a draft, `PATCH /surveys/{survey_id}` changes its name, its repeat window, its draft or its receptionists, `POST /surveys/{survey_id}/publish` makes the draft the version conversations ask, `POST` to its `/pause`, `/resume`, `/archive` and `/restore` stops it, runs it again, puts it away and brings it back, and `DELETE /surveys/{survey_id}` deletes one that was never published. `lobbystack surveys add`, `update`, `publish`, `pause`, `resume`, `archive`, `restore` and `remove` call them. Each makes the dashboard's own change under the dashboard's rules, a draft is sent whole with the `draft_revision` it was read at, and a refusal is a 404, a 400 or a 409 in the dashboard's words. A survey's figures, its cohorts and a first draft stay in the dashboard, and the MCP server has no survey tools. |
| Fork PR #315, on `develop/locations` | Each receptionist's own location ([above](#set-a-receptionists-location)): `GET`, `PATCH` and `DELETE /receptionists/{receptionist_id}/location`, `location` on every receptionist the API returns, `update_receptionist_location` for AI assistants, `lobbystack receptionists location`, `set-location` and `remove-location`, and `location` in manifests. |
| Fork PR #317, on `develop/locations` | A listing's details on the location ([above](#set-a-receptionists-location)): `list_price` with `list_price_currency`, `standard_status`, `bedrooms_total`, `bathrooms_total_integer`, `living_area` with `living_area_units`, `year_built` and `listing_id`, `null` when unset, which `PATCH` and `POST` take and `null` clears. Each receptionist's own opening hours ([above](#set-a-receptionists-opening-hours)): `GET`, `PATCH` and `DELETE /receptionists/{receptionist_id}/hours`, `hours` on every receptionist, the `update_receptionist_hours` MCP tool, the CLI's `receptionists hours`, `set-hours` and `remove-hours`, and `hours` in manifests. |
| Fork PR #325, on `develop/locations` | External QR links, which open a page on another website ([public profile](public-profile-and-qr.md#point-a-code-at-another-website)): `POST /qr-links` takes `external_url` instead of `receptionist_id`, `PATCH /qr-links/{qr_link_id}` changes it, and every QR link gives `external_url`, `null` for a link to a receptionist's page, with `receptionist_id` `null` for an external link. A refused address is a 400 `invalid_request` with the dashboard's message. `lobbystack qr-links create --external-url <address>` and `qr-links update --external-url` send it, and `qr-links list` shows it. |
| Fork PR #327, on `develop/locations` | A booking for a service that books in Cal.com or Calendly, which may need the person's email ([calendars](calendar-integrations.md#know-how-a-booking-goes)): `book_appointment` for AI assistants takes `contact_email`, and `POST /appointments` with `contact_id` and no `contact_email` books with the contact's saved email. Zapier's **Book Appointment** and Make's **Book an appointment** have no email field yet, so they book such a service only for a contact they choose that has a saved email ([API gaps](../reference/api-gaps.md#know-whats-still-missing)). |
| Fork PR #312, on `develop/r3` and `develop/locations` | Info packages, off unless `PACKAGES_ENABLED` ([info packages](info-packages.md#the-api)). `GET /packages` lists a business's packages, `GET /packages/{package_id}` gives one with its email in each of its languages, its files and links and what keeps it from being switched on, `GET /package-emails` lists the Sent log, the requests that wait for the team included, with its filters, and `GET /package-emails/{email_id}` gives one email, all under a new scope, `packages:read`. `POST /packages/{package_id}/send` emails a package as the team does by hand, with the same checks and limits, under a second scope, `packages:write`; a refusal's reason is in its details' `code`. The **Create an API key** dialog offers both and preselects neither. A webhook event, `info_package.sent`, goes out once for each email the worker sends and never for a test, and a key needs `packages:read` to subscribe to it; the Zapier integration and the Make app don't offer it. `lobbystack packages list`, `get`, `send`, `emails` and `email` call them. Changing packages, their files and the sending settings stays in the dashboard, and the MCP server has no package tools. |
| Fork PR #345, on `develop/sms` | Answering texts ([above](#turn-answering-texts-on-or-off)): `GET` and `PATCH /text-reply-settings`, a 404 while `AI_TEXT_REPLIES_ENABLED` is off, `lobbystack text-replies get` and `set`, `get_text_reply_settings` and `update_text_reply_settings` for AI assistants, and `text_reply_failed` among a person's alerts in `GET` and `PATCH /notification-preferences`. |
| Fork PR #347, on `develop/sms` | Each receptionist's own texts ([above](#turn-answering-texts-on-or-off)): `receptionists` in `GET` and `PATCH /text-reply-settings`, in `update_text_reply_settings` and in `lobbystack text-replies`. |
| Fork PR #351, on `develop/sms` | Texts ([above](#read-texts)): `GET /texts/{text_id}` under a new scope, `texts:read`, the `text.received` and `text.sent` webhook events, and `lobbystack texts get`. |
| Fork PR #352, on `develop/sms` | Info packages by text ([info packages](info-packages.md#give-a-package-by-text)): a package email's `channel` can be `text`, for one a text conversation asked for, in `GET /package-emails`, `GET /package-emails/{email_id}` and the `info_package.sent` event. A client that reads `channel` as one of `call`, `chat` and `dashboard` should take a fourth. The links a text gave aren't emails, so the API lists them no more than a chat's. |
| Fork PR #357, on `develop/sms` | The pictures and files customers text ([above](#read-texts)): `media` on `GET /texts/{text_id}` and in the `text.received` and `text.sent` events, the type of each file, as `content_type`, in order; `lobbystack texts get` prints it as **Media**. A client that compares the text's whole object should expect the new field. |
| Fork PR #363, on `develop/sms` | The traces of replies to texts ([above](#read-texts)): `GET /ai-traces` lists them, and `GET /ai-traces/{trace_id}` gives one, only to a key that also has `texts:read`. A key with `calls:read` alone no longer sees them. |

## Connect Zapier

`integrations/zapier` is a Zapier Platform app outside the pnpm workspace. It only calls the v1 API with a business key. It has 6 triggers (call completed, appointment booked, rescheduled or cancelled, message taken, contact created), 6 actions, 3 searches and Find or Create Contact. Turning a trigger Zap on creates a webhook named "Zapier: &lt;label&gt;". On `releases/r2`, the call and message triggers take an optional receptionist and keep only what it answered, Add Knowledge takes the receptionists the entry is for, and calls, messages and knowledge entries show `receptionist_id` and the audience fields.

Each brand publishes it on its own Zapier developer account, under its own name (fork PR #94). `npm run push -- --brand <id> --url <dashboard address>` uploads it with the name from the brand file, the dashboard's address as each new connection's default, and a help link to that dashboard's Zapier dialog. AlloPlace's is a private integration, on a Zapier account under an alloplace.com address, that people join through its invite link, which AlloPlace's brand file has as `links.zapier`. The [integration's README](../../integrations/zapier/README.md#publish-it-for-a-brand) has the steps. The original project registered its own copy on its own Zapier account, and this folder no longer points at it.

With the invite link in the brand file as `links.zapier` ([branding](../branding.md#send-the-outside-links-to-your-own-site)), the **Integrations** page shows a Zapier card. Its dialog:

1. opens the invite in Zapier;
2. links to the Create dialog set up for Zapier (`/settings/api-keys?setup=zapier`);
3. says to pick the brand in a Zap, paste the key, and check that the connection's address is this dashboard's.

A brand without a Zapier link, such as LobbyStack, shows no card. `/integrations?setup=zapier` opens the dialog, and the help link in the integration's API key field goes there. Book Appointment needs the agent's **Booking** set to **Books appointments**.

`zapierOperationIds` in `packages/shared/src/publicApi/operations.ts` lists every operation the integration calls, and the scopes **Set up for Zapier** ticks come from it. `packages/shared/src/publicApi/zapier.test.ts` checks in every CI run that the integration's samples have the fields the API returns.

Without the brand's integration, Webhooks by Zapier, on a paid Zapier plan, works with a webhook from **Integrations > Webhooks** and the v1 API.

## Connect Make

`integrations/make` is an app for Make, in the local format of Make Apps Editor, Make's extension for VS Code (fork PR #95). It sits outside the pnpm workspace, has no dependencies, and only calls the v1 API with a business key. It has 6 instant triggers, for the same events as Zapier's, 12 modules for calls, appointments, contacts and knowledge, Make an API call for any other path, and 6 drop-down lists. On `releases/r2`, Add a knowledge entry chooses the receptionists the entry is for from the receptionist list, and calls, messages and knowledge entries show `receptionist_id` and the audience fields; a scenario's filter keeps one receptionist's calls or messages. Creating a trigger's webhook in Make creates a webhook named "Make: &lt;module name&gt;".

Each brand creates it in its own Make account, under its own name. `npm run build -- --brand <id> --url <dashboard address> --app-id <app> --zone <zone>` fills in the name from the brand file, the dashboard's address as each new connection's default, and a help link to that dashboard's Make dialog, for the editor's **Deploy to Make** to upload. AlloPlace's will be published from a Make account under an alloplace.com address and shared through its invite link. Publishing can't be undone, so the steps test a private copy first. The [app's README](../../integrations/make/README.md#deploy-it-for-a-brand) has them.

With the invite link in the brand file as `links.make` ([branding](../branding.md#send-the-outside-links-to-your-own-site)), the **Integrations** page shows a Make card. Its dialog:

1. opens the invite in Make;
2. links to the Create dialog set up for Make (`/settings/api-keys?setup=make`);
3. says to add the brand's module to a scenario, create a connection with the key, and check that its address is this dashboard's.

A brand without a Make link, such as LobbyStack, shows no card. `/integrations?setup=make` opens the dialog, and the help link in the app's API key field goes there. Book an appointment needs the agent's **Booking** set to **Books appointments**.

Two things differ from Zapier. A webhook's code in Make doesn't see the raw request, so it can't check signatures: the long, random webhook address that only the dashboard learns is the secret. And Make has nothing to make an Idempotency-Key from, so the modules send none; none of their operations require one. `makeOperationIds` and `makeWebhookEvents` in `operations.ts` list what the app uses, and the scopes **Set up for Make** ticks come from them. `packages/shared/src/publicApi/make.test.ts` checks in every CI run that each request fits its operation and that each module's output fields match what the API returns.

Without the brand's app, Make's own HTTP module and its custom webhook trigger work with a key and a webhook from **Integrations > Webhooks**.

## Connect n8n

n8n works with what's there, with no LobbyStack changes:

- **Actions:** the MCP Client node at `/api/mcp`, Streamable HTTP with a Bearer `lsk_` key, runs the MCP tools (25 on `develop/r3` and `develop/sms`, 23 on `develop/locations`). The HTTP Request node covers the v1 API.
- **Triggers:** a webhook made in **Integrations > Webhooks** that posts to an n8n Webhook node. LobbyStack delivers only to public `https://` addresses: it refuses `localhost`, `*.local`, `*.internal` (so `*.railway.internal`) and private IPs.
- **Signatures:** check them in a Code node with `crypto` (on self-hosted n8n, allow it with `NODE_FUNCTION_ALLOW_BUILTIN=crypto`).

A dedicated n8n node, porting the Zapier app's actions and a trigger that manages its own webhook, would take about 3 to 5 days and isn't built. n8n Cloud shows only verified nodes, which have publishing rules of their own ([roadmap](../roadmap/n8n-and-zapier.md)).
