# Brand a deployment

A deployment can show its own app name, logo and colour instead of LobbyStack's, and send its outside links to its own website. Each brand is a folder under `brands/`, and a deployment's address picks one, or else `BRAND_PRESET`, or else the only brand there besides LobbyStack. This page covers how to add a brand, how the admin and worker pick which to show, and where the LobbyStack brand still appears.

## Brand files

A brand is a folder under `brands/` with a `brand.json` and its logo. `brands/index.json` maps apex domains to folders and names the default:

```json
{
  "default": "lobbystack",
  "domains": {
    "alloplace.com": "alloplace",
    "alloplace.ai": "alloplace",
    "realinfobot.com": "realinfobot"
  }
}
```

| Field in `brand.json` | Accepted values | Without it |
| --- | --- | --- |
| `appName` (required) | 1 to 40 characters once whitespace is collapsed, with no control or format characters. | |
| `logo` | A PNG, JPEG, WebP or plain SVG file in the folder, up to 256 KB, checked like an uploaded logo. | The name on its own. |
| `emailLogo` | A PNG in the folder, up to 256 KB, shown 48 pixels tall above the name in HTML emails. Make it twice that, 96 pixels tall, for sharp screens. | The name on its own. |
| `ogImage` | A PNG in the folder, up to 256 KB, that link previews show for the admin's pages. 1200 by 630 pixels suits most sites. | No picture in previews. |
| `accentColor` | `#rgb` or `#rrggbb`. | The website widget's teal, `#0f766e`. |
| `links.site`, `links.docs` | An `http://` or `https://` URL without credentials, a query, or a fragment. | LobbyStack's site and docs. |
| `links.terms`, `links.privacy` | An `http://` or `https://` URL without credentials. | `/terms` and `/privacy` on the site. |
| `contactEmail` | A plain address, such as `support@example.com`. | LobbyStack's address for each place. |
| `links.zapier` | An `https://` link on zapier.com: the brand's Zapier invite link, or its page in Zapier's app directory once it's listed. | No Zapier card on the Integrations page. |
| `links.make` | An `https://` link on make.com: the invite link of the brand's app on Make. | No Make card on the Integrations page. |
| `environments` | Settings by host label, such as `"dev*": { "appNameSuffix": " (dev)", "indexing": false }`. A pattern ending in `*` matches any first label that starts with it. | The plain brand on every host. |
| `signInPage` | The panel beside the sign-in and sign-up forms: `panel` (`accent` or `dark`) and the brand's own `headline`, `tagline`, `description` and three `points`, each point with its words and, if the brand likes, its icon and a bold title, all in four languages ([the signInPage section](#the-signinpage-section)). | The accent panel and the shared words, with no tagline. |
| `receptionistsAreListings` | `true` makes each receptionist one property's listing: its Location section reads **Listing address** and **About this listing**, a listing needs its address, none gives the business's address, and its chats and calls keep to that one property ([listings](features/receptionists.md#make-each-receptionist-a-listing)). RealInfoBot's is on. | `false`: each receptionist may have a location, and one without gives the business page's address. |
| `starterKnowledge` | Which industries the brand's deployments offer at onboarding's industry step, on the Knowledge page and through the API: `include`, the only ones to offer, and `exclude`, ones to leave out, each a list of industry keys ([the starterKnowledge section](#the-starterknowledge-section)). | Every industry. |

`brands/brand.schema.json` and `brands/index.schema.json` give editors completion and checks.

After changing anything under `brands/`, run `pnpm brands:build`. It checks every brand, then writes `packages/shared/src/brands/generated.ts`, copies each image to `apps/admin/public/brand/<id>/`, and refreshes the schemas. `scripts/brands.test.ts` fails when any of them falls behind `brands/`, and the build refuses a brand with a problem, listing every one. The build never deletes a file, so when `brand.json` stops naming an image, as when a logo changes from `.svg` to `.png`, delete its old copy under `apps/admin/public/brand/<id>/` too.

The build reads only the images `brand.json` names, so a folder can also keep images used elsewhere. AlloPlace's holds `logo-zapier.png`, the 256×256 logo uploaded by hand in Zapier's developer dashboard ([`integrations/zapier/README.md`](../integrations/zapier/README.md)).

RealInfoBot's three images share one icon, its sign with a QR code and an orange pointer. `logo.png` is that sign on a white tile with rounded corners, 256 pixels square, so it still shows on a dark tab strip or in dark mode. `logo-email.png` is the same tile at 96 pixels, and `og.png` shows the sign beside the words REAL INFO BOT. They were made from the brand's original artwork, `real-info-bot.png`, which the folder holds since 2026-11-16: the sign and the words on a transparent background, 1832 by 503 pixels. Beside it are two 120-pixel squares on white for the logo field of Google's sign-in consent screen, which is filled in by hand in Google's console: `real-info-bot-google-120-icon.png` is the sign alone, and `real-info-bot-google-120.png` is the whole logo. `brand.json` names none of the three, so the build neither reads nor copies them.

The repository is public, so everything in a brand folder is public too.

### Billing

A brand folder can also hold a `billing.json`: the plans the brand sells, their prices, allowances and overage rates, and any promo plans. `pnpm billing apply` writes it to the deployment's billing catalog and sets Polar up to match, and `pnpm billing verify` checks that the three still agree. [`brands/README.md`](../brands/README.md) describes the file and the commands. The file holds no keys and no Polar product ids: the catalog keeps the ids it links, so the four `POLAR_<PLAN>_<INTERVAL>_PRODUCT_ID` variables aren't needed. Until a deployment applies a `billing.json`, it shows and enforces the four standard plans of the file its build carries, which `pnpm brands:build` writes into the code, or for a brand without a file, the code's built-in plans in US dollars (fork PR #88). Its optional `display` section words the plan screens, the onboarding plan step and the **Upgrade plan** dialog, and sells nothing ([the plan screens' words](../brands/README.md#the-plan-screens-words)). Its optional `accounts` section sets how many businesses one account may own on the brand's deployments, the same on every plan or a number for each, 10 without it ([businesses per account](../brands/README.md#businesses-per-account)).

### How a deployment picks its brand

The admin and the worker resolve the brand once when they start (`packages/shared/src/brands/resolve.ts`):

1. The brand whose domain the host of `APP_BASE_URL` sits under. `dev01.alloplace.com`, `demo.alloplace.com` and `alloplace.com` all get AlloPlace, and any address under `realinfobot.com` gets RealInfoBot. Domains match whole labels, so `notalloplace.com` doesn't.
2. Where no brand claims the domain, `BRAND_PRESET`, which names a folder, such as `alloplace` or `lobbystack`. Use it on `localhost` and on platform addresses such as `*.up.railway.app` to pick another brand than step 3 would, or one among several. On a claimed domain it has no effect, and both services log `brand.preset_ignored` at start.
3. Where neither picks one, the only brand under `brands/` besides the default, if there's exactly one. With two or more, nothing says which one an address means, so this step picks none. This repository has two since fork PR #112, AlloPlace and RealInfoBot, so `localhost` and Railway's addresses show LobbyStack unless `BRAND_PRESET` names a brand. `.env.example` sets `BRAND_PRESET=alloplace`, so local development still shows AlloPlace.
4. Otherwise the default brand, LobbyStack: in a copy of the code with no brand of its own, or with several and none picked. Only then does the choice the first owner saved in onboarding, one row in `public.deployment_branding`, set the name and logo.

Earlier releases let `BRAND_APP_NAME`, `BRAND_LOGO_URL`, `BRAND_ACCENT_COLOR`, `NEXT_PUBLIC_LANDING_SITE_URL`, `NEXT_PUBLIC_TERMS_URL`, `NEXT_PUBLIC_PRIVACY_URL`, `NEXT_PUBLIC_DOCS_SITE_URL` and `NEXT_PUBLIC_CONTACT_EMAIL` override the brand file. They no longer do anything, so put their values in a brand folder.

When the matched host's first label matches an `environments` pattern, its settings apply: `appNameSuffix` is added to the name everywhere, emails and texts included, and `"indexing": false` keeps search engines away from every page.

At start, each service logs the brand it picked, such as `[brand] alloplace (apex alloplace.com), shown as AlloPlace`, or `[brand] alloplace (preset), shown as AlloPlace` on an address no brand claims. In production it also logs `brand.unmatched` when the default brand stands in because no brand claims the address, and `brand.base_url_missing` when it stands in because `APP_BASE_URL` is missing or isn't a URL. Set `BRAND_REQUIRED=true` to make the admin and worker refuse to start instead. The admin's `/api/health/ready` reports the brand's id and how it was picked: `apex`, `preset`, `only` or `default`.

### Add a brand

1. Make a folder under `brands/` named for the brand, in lowercase letters, digits and dashes, with its `brand.json` and logo.
2. Claim its apex domains in `brands/index.json`.
3. Run `pnpm brands:build` and commit what it writes. A second brand besides the default ends step 3 above: each deployment on an address no brand claims, such as `localhost` or Railway's, then needs a `BRAND_PRESET`, or it shows LobbyStack.
4. Deploy with `APP_BASE_URL` on that domain. Set `APP_BASE_URL` on both the admin and the worker, and give it to the admin's Docker build: `Dockerfile.admin` takes it as a build argument, and on Railway the admin's service variables reach its build.

### The onboarding step

On a deployment that shows the default brand ([step 4](#how-a-deployment-picks-its-brand)), the first owner sees a **Make this app your own** step before naming their business. It never appears where a brand file applies, the only brand besides the default included, and `POST /api/branding/initial` answers 409 there. With AlloPlace and RealInfoBot both in this repository, it appears only on an address no brand claims, such as `localhost` or Railway's, while `BRAND_PRESET` is empty, and in a copy with no brand of its own. The owner can type a name, upload a logo, or skip. Skipping saves an empty row, which keeps LobbyStack and ends the choice. A row saved before a brand file applied stays in the table but no longer shows.

The step is shown only when both of these are true. `app.can_save_initial_branding()` checks them in the database, and `app.save_initial_branding()` checks them again when the choice is saved:

- No branding has been saved yet.
- The person owns every business on the deployment. A fresh deployment has no businesses, so the first person to sign up qualifies. Someone on a deployment that already serves another person's business never does.

Uploaded logos can be PNG, JPEG, WebP, or SVG files of up to 256 KB. The admin works out the type from the file's bytes rather than its name. It refuses any SVG that contains script, event handlers, `foreignObject`, embedded documents, or entity declarations. The logo route also serves every saved logo under `Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox` with `nosniff`, so an image opened on its own can't run anything.

### Change the branding later

On a deployment a brand file applies to, edit the brand file and redeploy.

Elsewhere, there's no settings page for this yet. Delete the saved row as the database superuser, because the runtime roles can't write the table, and open `/onboarding/brand` as the owner of every business:

```sql
DELETE FROM public.deployment_branding;
```

The admin caches the saved row for 30 seconds, so other admin replicas pick up a change within that time. A brand file is part of the build, so every replica always shows the same one.

## Where the name and logo appear

- The browser tab's title and icon on every admin page: the dashboard, sign-in and sign-up, onboarding, and the website widget's frame. The logo is the tab icon, so a square logo works best. Give a dark logo a light tile of its own, because a dark tab strip or the dashboard's dark mode hides a dark logo on a transparent background.
- The picture in link previews of those pages, from the brand file's `ogImage`. A business's public profile page has its own preview, without it.
- The logo and name in the brand's panel beside the sign-in, sign-up, forgot password, password reset, invitation, email change, verification, account cancellation and OAuth consent pages ([Color the sign-in pages](#color-the-sign-in-pages)), and above the onboarding steps.
- The header of the public demo page.
- The header of the help pages at `/{locale}/help`, which links to the dashboard ([help pages](features/help-pages.md)).
- The foot of each business's [public profile page](features/public-profile-and-qr.md) at `/profile/<slug>`, after "Answered by", and of the page a visitor gets for a profile that isn't published. Both link to the website.
- Every dashboard string in all four languages that used to say LobbyStack: 21 strings, which now use the `{{appName}}` i18n variable.

A deployment still named LobbyStack with no logo of its own shows LobbyStack's mark. A renamed deployment with no logo shows its name on its own, so LobbyStack's mark never appears beside another name.

## Emails and texts

Every email and text the app sends calls it by the same name as the dashboard: verification codes, password resets, email changes, invitations, the "account was made for you" and "you already have an account" emails, the founder check-in, alert emails, the SMS HELP and START replies, and the operator's phone verification code. The text a caller gets when they change an appointment opens with the business's name instead, since the caller phoned the business, and falls back to the app name when the business has none.

`deploymentAppName()` in `packages/domain/src/server/branding.ts` resolves the name in the same order as the dashboard: a matched brand file, then the saved onboarding choice, then the default brand. It caches the saved choice for 30 seconds and uses the default brand when the database can't be read. The admin builds email subjects and SMS replies with it, and the worker renders email bodies and sends the codes with it, so **set `APP_BASE_URL` on the worker as well as the admin**: the worker picks its brand from it the same way.

Every email except the founder check-in and dashboard feedback has an HTML version whose header shows the name as a wordmark, under the brand file's `emailLogo` when it has one. The logo has to be a PNG, because Gmail and Outlook don't show SVG, and it loads from the admin at `APP_BASE_URL`, so the worker needs that address to show it. Some mail clients hide remote images until the reader allows them, which is why the name stays as text.

When `EMAIL_FROM` holds only an address and a brand file applies, the worker puts the brand's name in front of it, as in `"AlloPlace" <no-reply@alloplace.com>`. A name already in `EMAIL_FROM` stays as it is. Without `EMAIL_FROM`, the worker sends as `"<app name>" <no-reply@localhost>`.

The SMS HELP and START replies are part of the registered SMS campaign or toll-free verification, so update the registration's sample messages when the name changes.

The consent text for operator alert texts uses the app name too (`OPERATOR_SMS_DISCLOSURE_TEMPLATE` and `operatorSmsDisclosureText()` in `packages/shared/src/operatorSmsConsent.ts`, and `settings:notifications.phoneVerification.*.consent`). Each opt-in records the disclosure's version, `operator-alerts-2026-10-17` since the name became configurable; consent given under earlier versions stays valid. A test in `apps/admin/src/lib/locale-parity.test.ts` fails if any dashboard string names LobbyStack.

## Send the outside links to your own site

The admin also links to pages outside itself: the website, the terms of service and privacy policy, the docs, an address to write to, and the brand's Zapier integration and Make app. The brand file's `links` and `contactEmail` point them at the brand's own site, inbox and integrations, with the values the [brand file table](#brand-files) accepts:

| Link | Field in `brand.json` | Without it |
| --- | --- | --- |
| Website | `links.site` | The original project's website |
| Terms of service | `links.terms` | `/terms` on the website |
| Privacy policy | `links.privacy` | `/privacy` on the website |
| Docs | `links.docs` | The original project's documentation site |
| Contact address | `contactEmail` | The original project's address for each place: its support address in the feedback panel, its sales address for Enterprise plans, and its general address in text messages. |
| Zapier integration | `links.zapier` | None. The original project's integration connects to its own hosted dashboard, so a brand gets no Zapier link but its own. |
| Make app | `links.make` | None. A brand gets a Make card only for its own app. |

**Give every deployment a brand file with its own links.** Where the `lobbystack` brand applies, by `BRAND_PRESET=lobbystack` or as the default, these links go to the original project's website, docs and inboxes, which this fork doesn't control (`brands/lobbystack/brand.json` and the defaults in `packages/shared/src/brandLinks.ts`). AlloPlace's brand file sets all six, with alloplace.com's home page standing in for docs and its Zapier integration's invite link (fork PR #94). RealInfoBot's sets the website, terms, privacy policy, docs and contact address, with realinfobot.com's home page standing in for docs (fork PR #112). It has no Zapier integration or Make app yet, so its **Integrations** page shows neither card. realinfobot.com sends a path without a country, such as `/legal/terms`, on to the visitor's `/ca` or `/us` page, so its links name no country.

Where each one appears:

- **Website**: the logo on the public demo page, the "visit" link in the SMS HELP reply, and the terms and privacy links when the brand file has no page for them. On the original project's website the links open the page in the reader's language, under `/fr/`, `/es/`, or `/sr/`. Any other site gets the same path in every language, such as `/terms`.
- **Terms and privacy**: the links under the sign-up form and at the foot of onboarding, and the affiliate program's terms link. With `links.terms` set, the affiliate link opens the top of that page, since only LobbyStack's terms have an `#affiliate-program` section.
- **Docs**: the "see docs." link in the dashboard's **Feedback** box, and `resource_documentation` in the MCP server's OAuth metadata, which adds `/ai/mcp`. The question mark at the top right of each screen opens the app's own help pages instead, which name no brand and don't use this link ([help pages](features/help-pages.md)).
- **Contact address**: the feedback panel's "Contact us" link, the Enterprise plan's contact button in onboarding and billing, and both SMS HELP replies. The HELP reply is part of the registered A2P 10DLC campaign, so update the campaign when the address or the website changes. Since fork PR #102 it's also the inbox told when an owner asks to cancel their account, and when they confirm. Without the brand's own address those emails go to `FEEDBACK_TO_EMAIL`, never to LobbyStack's ([cancel an account](features/account-cancellation.md#know-whos-told)).
- **Zapier integration**: the Zapier card on the **Integrations** page, whose dialog opens the link (fork PR #94). Without a link the card isn't shown ([integrations](features/api-cli-integrations.md#connect-zapier)).
- **Make app**: the Make card on the **Integrations** page, whose dialog opens the link (fork PR #95). Without a link the card isn't shown ([integrations](features/api-cli-integrations.md#connect-make)).

### The brand is part of the build

`next.config.ts` writes the address and preset the brand comes from into the admin's build, both the browser's code and the server's, as `NEXT_PUBLIC_BRAND_BASE_URL` and `NEXT_PUBLIC_BRAND_PRESET`. The server and the browser always agree, and a change takes a rebuild. When the admin starts with an `APP_BASE_URL` or `BRAND_PRESET` that would pick another brand than its build did, it logs `brand.build_mismatch`: rebuild it.

alloplace.com and realinfobot.com have no docs yet, so each brand's docs links open its home page, and the MCP metadata's `/ai/mcp` page doesn't exist there.

`packages/shared/src/brandLinks.ts` holds the checks and LobbyStack's defaults. `apps/admin/src/lib/marketing-site-url.ts` builds the website, terms, and privacy links.

## Color the public pages

Businesses' public profile pages put one color behind the chat, or behind the call card when a business has no chat, and on today's row of the opening hours. The brand file's `accentColor` sets it. Text on it is black or white, whichever contrasts more, so AlloPlace's yellow, `#FFD100`, and RealInfoBot's orange, `#F07423`, both get black text. Without it, the pages use the website widget's default teal, `#0f766e`.

## Color the sign-in pages

The signed-out pages put the brand beside the form: sign-in, sign-up and its email code step, forgot password, and the pages that links in emails open (password reset, invitation, email change, email verification and account cancellation), and also the OAuth consent page. On a screen 1024 pixels wide or more, the page splits in two: the panel fills the left half from top to bottom, edge to edge with square corners, and the form sits in the right half. The panel holds the logo on a white tile beside the name at the top, and a headline, a sentence and three points about what the receptionist does, each point with an icon in a circle. A brand can add a tagline, a short line just under the headline, as RealInfoBot does. Those words and the form both sit in the middle of the screen's height, so they line up on every signed-out page, however much the footer under the form holds. The points show on screens at least 640 pixels tall. On a phone or a tablet the panel is a band across the top, above the form, with the logo, the name, the help button, the headline and the tagline, and the sentence from 640 pixels wide; its words start where the form's do. On a narrow phone a longer tagline, such as RealInfoBot's in French or Serbian, takes two lines. The panel shows straight away while the page checks whether the visitor is already signed in. Until 2026-11-15 the panel also showed an example call; the maintainer took it out to keep the panel to its words.

Under the form, the line that leads to the other page, "Don't have an account? **Create one**" on sign-in and "Already have an account? **Sign in**" on sign-up, is 18 pixels on both pages, larger than the rest of the form's text, with its link in bold over the accent's underline. The maintainer asked for it on 2026-12-06 to make the way to the other page easier to see; it was 14 pixels before. The link never breaks across lines: on a narrow phone the longer French line wraps, and **Créer un compte** or **Se connecter** starts the second line. `apps/admin/src/components/auth-card.tsx` draws the line for both pages, and the `auth-pages` browser journey checks its size on each.

One value drives every colour: the brand file's `accentColor`, or the teal, `#0f766e`, without it. `brandPalette` measures its contrast against the light page (white) and the dark page (`#0a0a0a`), and each part uses the accent only where it reads:

| Part of the page | Colour |
| --- | --- |
| The panel in light mode | The accent, with black or white text, whichever contrasts more |
| The panel in dark mode | Near-black with 9% of the accent and a glow of it |
| The main button | The accent, with black or white text and a faint outline |
| Link underlines, the password bar on sign-up, the current progress dot | The accent, as decoration: the words keep the page's text colour |
| Input borders and focus rings | The accent where it reaches 3:1 against the page, else the page's text colour, with a soft halo of the accent |
| Text in the accent | The accent where it reaches 4.5:1 against the page, else the page's text colour |

So AlloPlace's yellow never becomes text on white, and a dark accent never becomes a focus ring in dark mode. A brand without a logo gets its first letter on the tile.

### The signInPage section

A brand can set its own words and a dark panel in `brand.json`. Every part is optional, and the pages show the shared words for any part it leaves out, except the tagline, which the shared words don't have:

```json
"signInPage": {
  "panel": "dark",
  "headline": { "en": "Make your sign come to life.", "fr": "...", "es": "...", "sr": "..." },
  "tagline": { "en": "One sign. One property. One voice.", "fr": "...", "es": "...", "sr": "..." },
  "description": { "en": "...", "fr": "...", "es": "...", "sr": "..." },
  "points": [
    { "icon": "clock", "title": { "en": "Answer 24/7.", "...": "..." }, "text": { "en": "Never miss the person at your sign.", "...": "..." } },
    { "icon": "globe", "text": { "en": "...", "fr": "...", "es": "...", "sr": "..." } },
    { "text": { "en": "...", "fr": "...", "es": "...", "sr": "..." } }
  ]
}
```

- `panel`: `accent`, the default, fills the panel with the accent. `dark` makes it near-black with touches of the accent in light mode too, for a brand whose guidelines keep its colour to small areas.
- The words, each in all four interface languages, `en`, `fr`, `es` and `sr`: `headline` up to 80 characters, `tagline` (a short line under it, in a medium weight with a little letter spacing) up to 80, and `description` (the sentence under them) up to 200.
- `points`: exactly three. Each has its `text`, up to 120 characters, and may have a `title`, up to 50, which opens the point in bold, and an `icon`: `clock`, `book`, `calendar`, `globe` or `bell`, all Lucide icons like the rest of the dashboard. A point without one gets the icon of its place, as the shared points do: a clock, a book, then a calendar. Until 2026-12-06 a point was its four languages alone, so a file that still has one is refused: put them under `text`. A file that still has the old `exampleCall` part is refused too, so take it out.
- AlloPlace sets `"panel": "dark"`, since its guidelines keep its yellow to about a tenth of a screen. RealInfoBot sets its own words: since 2026-12-06, the maintainer's own, "Make your sign come to life." with the tagline "One sign. One property. One voice.", a sentence on buyers scanning or calling the sign, and three points with titles, beside a clock, a globe and a bell.

`pnpm brands:build` checks the section like the rest of the file, and `brands/brand.schema.json` completes it in editors.

### The starterKnowledge section

Since fork PR #266, a brand can choose which industries its deployments offer where [industry starter knowledge](features/starter-knowledge.md#choose-which-industries-a-deployment-offers) is on. Both lists are optional:

```json
"starterKnowledge": {
  "include": ["real_estate_agent", "real_estate_brokerage"]
}
```

- `include` names the only industries to offer, by their keys, at least one. The picker keeps each group's industries together, the groups in their order, and shows those of one group in the order named. Without it, every industry is offered.
- `exclude` names industries to leave out of what would be offered, for a brand that wants all but a few.
- RealInfoBot includes the two real estate industries, the agent first, so its onboarding shows those two cards. AlloPlace and LobbyStack have no section and offer every industry.
- `pnpm brands:build` refuses a key no industry has, a key named twice, an empty `include`, and lists that together leave nothing. The keys are the folder names under `packages/starter-knowledge/templates/`.
- On one deployment, the admin's `STARTER_KNOWLEDGE_INCLUDE` and `STARTER_KNOWLEDGE_EXCLUDE` variables take the place of the brand's list of the same name, with no rebuild ([variables](deployment/guide/appendix-a-variables.md)).
- A business keeps an industry it already has when a later change leaves it out.

Since fork PR #273, on `develop/r3`, a brand can choose the same way which ready-made surveys the [survey template library](features/surveys.md#start-from-a-template) offers on its deployments:

```json
"surveyTemplates": {
  "include": ["customer_satisfaction", "quick_rating", "showing_feedback"]
}
```

- `include` names the only templates to offer, by their keys, at least one. The library keeps its own order, the business's own industry first, whatever order they are named in. Without it, every template is offered.
- `exclude` names templates to leave out of what would be offered.
- RealInfoBot includes 11: the 8 for any business and the 3 for real estate. AlloPlace and LobbyStack have no section and offer all 21.
- `pnpm brands:build` refuses a key no template has, a key named twice, an empty `include`, and lists that together leave nothing. The keys are `SURVEY_TEMPLATE_KEYS` in `packages/survey-templates/src/catalog.ts`, and its README lists them.
- On one deployment, the admin's `SURVEY_TEMPLATES_INCLUDE` and `SURVEY_TEMPLATES_EXCLUDE` variables take the place of the brand's list of the same name, with no rebuild ([variables](deployment/guide/appendix-a-variables.md)).
- A survey already installed from a template stays when a later change leaves the template out: it is the business's own.

## How it works

- `brands/`: the brand folders and the domain index. `packages/shared/src/brands/schema.ts` checks and compiles them; `scripts/write-brands.ts` writes `packages/shared/src/brands/generated.ts`; `packages/shared/src/brands/resolve.ts` picks the brand (`resolveBrand`, `currentBrand`).
- `packages/shared/src/branding.ts`: the limits, the order of precedence (`resolveBranding`), the logo type check (`brandLogoContentType`), the public pages' color (`brandAccentColor`, `readableTextOn`), where the sign-in pages may use the accent (`contrastRatio`, `brandPalette`), and a brand file's words in the reader's language (`localizedBrandText`).
- `apps/admin/src/components/auth-shell.tsx`: the signed-out pages' layout and the brand's panel (`AuthShell`), and the accent classes their forms use. `apps/admin/app/theme.css` defines the `brand` colours (`bg-brand`, `text-brand-foreground`, `border-brand-line`) for an element marked `data-brand-scope`, and the panel's styles.
- `packages/db/migrations/0098_deployment_branding.sql`: the one-row table and the two functions. Every runtime role can read the table, but only `app.save_initial_branding()` writes to it. Row level security is forced on it.
- `packages/domain/src/server/branding.ts`: reads and saves the branding.
- `apps/admin/src/lib/branding.ts`: loads the branding for each render with a 30-second cache. Where a brand file applies, it never reads the database. If the database can't be read, pages fall back to the default brand, and the error is reported at most once a minute.
- Routes:
  - `GET /api/branding` returns `{ appName, logoUrl }` and is never cached.
  - `GET /api/branding/logo` serves the saved logo. Its URL carries the logo's SHA-256 (`?v=`), so browsers can keep it for good.
  - `POST /api/branding/initial` saves the onboarding choice.
- `BrandingProvider` (`apps/admin/src/components/branding-provider.tsx`) gives the name and logo to every component. It sets the `{{appName}}` i18n variable, and it keeps the tab's title and icon in step when they differ from what the server rendered.

### Prerendered pages

The sign-in, sign-up, and other public pages are prerendered at build time, before any database can be read. Where the build picks a brand file, by its `APP_BASE_URL`, its `BRAND_PRESET` or as the only brand besides the default, they carry that brand and need nothing more. Otherwise, the browser asks `/api/branding` for the name and logo onboarding saved. The request carries the browser's cookies, so a test deployment closed with `PROTECTION_TOKEN` answers it too ([the access gate](features/access-gate.md)). Until it answers, the page keeps the logo's space empty instead of showing a name it would then replace, and then the tab title and icon follow.

## Text that keeps LobbyStack on purpose

- Identifiers that stored data or the public API depend on. They don't appear in the interface, and renaming them would break existing deployments:
  - Pepper labels in `packages/domain/src/server/oauth/tokens.ts` and `publicApi/apiKeys.ts`.
  - UUID namespaces in `publicApi/operations.ts` and `publicApi/users.ts`.
  - The `lobbystack-scrypt-v1` password hash format.
  - The `__lobbystack_migrations` journal and its advisory lock.
  - The `LobbyStack-Business` API header (keep it, or add an alias).
  - Cookie and storage keys, `x-lobbystack-*` headers, the Redis prefix, and telemetry names.

## API, MCP and AI text

These use the name from `deploymentAppName()` or `loadBranding()`, like emails:

- The OpenAPI document at `/api/v1/openapi.json` is titled "{name} API". Its descriptions, and the API's error messages, say "the dashboard", "an account" or "the operator" rather than a name. The committed `mintlify/api-reference/openapi.json` keeps LobbyStack's title.
- The MCP server's title and the first line of its instructions use the name; OAuth's protected resource metadata gives it as `resource_name`, and the `oauth_resources` row is named "{name} MCP server". The `WWW-Authenticate` realm is just "MCP".
- Prospect demos tell the voice agent "This is a prospect demo made with {name}."
- New businesses start with their own name as the placeholder summary, as the agent settings API already did. Migration 0102 changed the old placeholder, "… uses LobbyStack to answer calls.", to the business name; `agent-core/src/businessFacts.ts` still recognizes the old wording in snapshots cached before that.

## Still branded

These places still say LobbyStack or link to the original project's sites. Variables marked "proposed" don't exist yet. When they're added, they should come from the brand file, like the name and logo.

| Area | Where | Proposed setting |
| --- | --- | --- |
| Referral links | `apps/admin/app/api/affiliate/route.ts` falls back to the original project's dashboard address | `SITE_URL` already overrides it. |
| API wire names | The `LobbyStack-Business` header, the `LobbyStack-Webhooks/1.0` and `LobbyStack-OAuth/1.0` user agents, the `lsk_` and `lsp_` key prefixes, and the MCP server id `lobbystack` | None: API clients, the CLI, Zapier and Make send or match them, so renaming them would break integrations. Descriptions and messages around them name no product. |
| Website widget | The `window.LobbyStack` global, the `lobby-widget-*` classes, and the default color `#0f766e` (`packages/embed`, built into `apps/admin/public/embed/embed.js`) | Keep `window.LobbyStack`, because customers' sites may call it; the dashboard's embed code never shows it. Use the brand's `accentColor`, which [public profile pages](#color-the-public-pages) already read, for the default color. |
| Twilio | Numbers get the friendly name `LobbyStack <business id>` (`apps/worker/src/handlers.ts`) | The app name. Only the Twilio console shows it. |
| CLI | The `lobbystack` command, its `LOBBYSTACK_*` variables and config path, and links to the original project's docs in its help (`packages/cli`) | None: one command works with every deployment, so its help text says "the dashboard" instead of a name. |
| Zapier | The integration's logo in Zapier's developer dashboard, and its name, default address and help link when it's pushed some other way than `npm run push` | `npm run push -- --brand <id> --url <dashboard>` (fork PR #94) takes the name from the brand file and points the default address and help link at the dashboard; the brand registers the integration under that name on its own Zapier account and uploads the logo there, the 256×256 `logo-zapier.png` in its brand folder (`integrations/zapier/README.md`). |
| Marketing site and docs | `apps/landing` (about 5,600 mentions) and `mintlify` (about 1,200), including logos, favicons, Open Graph images, structured data, and the legal entity "Lobbystack Inc." | Separate sites, so they're rebranded as content rather than with a variable. |
| Observability | `lobbystack-admin` and `lobbystack-worker` service names, and `lobbystack.*` metric names | Operators see these, end users don't. `OTEL_SERVICE_NAME` already overrides the service name. |

### Still AlloPlace's

Two things look as AlloPlace designed them whichever brand applies, so a RealInfoBot deployment shows them too:

| Area | Where | Proposed setting |
| --- | --- | --- |
| Website widget's call button | "Say Allo!", a play on AlloPlace's name, and in the other languages "Dites Allo !", "¡Diga Allo!" and "Recite Allo!" (`chat.voiceStart` in `apps/admin/public/locales/*/widget.json`) | Words without a brand's name, or a label from the brand file |
| QR codes and printed signs | The yellow plate behind the name in the middle of each QR code (`QR_PLATE_COLOR`, `#FFD100`, in `apps/admin/src/lib/qr-code.ts`), and the three printed sign templates in AlloPlace's Cadre style, in the same yellow (`apps/admin/src/components/qr-code/qr-code-sign.tsx`, previewed in `live-qr-code-settings-surface.tsx`) | The brand's `accentColor`, as [public profile pages](#color-the-public-pages) use it |

### Writing translations that use the name

A configurable name can't change its form, so translated strings have to use it as it is:

- In Serbian, put the name in apposition ("sa servisom {{appName}}") or use it as a modifier ("{{appName}} nalog"). Never inflect it, as in "LobbyStack-om".
- In French, avoid "de" and "le" directly before the name, because a name that starts with a vowel needs "d'" and "l'".
- In Spanish, avoid an article before the name.
