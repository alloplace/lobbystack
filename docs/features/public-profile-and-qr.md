# Publish a business's page and QR code

Each business can publish a public page at `/profile/<slug>` on its deployment, with the website chat and call built in, and print QR code signs that open it. Both came from the fork (fork PRs #28, #29 and #33). Since fork PR #129, a business with several receptionists also has a page for each receptionist, and QR links that open one and count the sign's scans ([receptionists](receptionists.md)). Checked against `main` at `da1f548`, and the receptionist parts against the code of fork PR #129.

## Publish the public profile

An owner or admin opens **Settings > Public profile** (`/settings/profile`), fills in what the page shows and publishes it. The page lives at `<dashboard domain>/profile/<slug>`, where `<slug>` is the business's existing unique slug. A new business's slug is made from its name. When another business has it, the new one gets a 12-character suffix, and since fork PR #105 so does a business whose slug another sign-up is creating at the same moment, instead of waiting for that sign-up to finish (`insertBusinessInTransaction` in `packages/domain/src/server/tenancy.ts`).

The page shows, in the deployment brand's colour:

- the business's name, a short description and its "Call now", "Book a visit" and "Send a message" actions;
- whether it is open now and when it next opens, from its opening hours (cached for 5 minutes);
- its services, hours and location, with a Google map when `GOOGLE_MAPS_EMBED_API_KEY` is set on the admin, or a drawn map that links to Google Maps without it;
- the website widget, docked into the page, using the business's widget key: the chat, or since fork PR #279, on `develop/r3`, only the Talk button ([below](#show-the-chat-or-only-the-talk-button)). The widget API accepts the deployment's own origin only for the key of a published page;
- a footer that links to the brand's website.

The business's name heads the page at 40 px on a phone and, from 1,024 px wide, at 5% of the window's width, between 48 and 68 px (`apps/admin/src/components/public-profile/profile-page.tsx`). Fork PR #162 on `releases/r2` made it about a fifth smaller, from 48 px and 56 to 88 px, so that a long name, such as a street address, no longer fills the top of the page.

Unpublished pages answer 404. **Publish page** in **Settings > Public profile** saves the form and publishes the page at once, and then reads **Unpublish page**, which saves the form too. Publishing or unpublishing writes an audit log entry and refreshes the business's snapshot, whose links chats give only while the page is public. Since fork PR #315, on `develop/locations`, a save that changes any part of a published page's address refreshes the snapshot too, since receptionists without a location of their own give that address. The page has its own root layout (`apps/admin/app/(profile)`) and allows Google's map frame in its content security policy.

With several receptionists, the default one answers the business page, and a **You're talking to** dropdown under the business's name lets visitors pick one of the others the business listed in the **Receptionists on your page** card, in **Settings > Public profile**. Each receptionist also has its own page, `/profile/<slug>/<handle>`, answered by it whether it's listed or not; its chat and browser call go to that receptionist through a signed token ([what visitors see](receptionists.md#know-what-visitors-see)). Both pages show the same business; what differs is who answers, which the dropdown and the page's title name, and the phone number: a receptionist's own, or the business's main line, the default receptionist's, when it has none.

Since fork PR #315, on `develop/locations`, a receptionist with a location of its own shows that address on its page, with its map and **Directions**, its unit in the page's language ("Unit 1504", "Unité 1504"), its street in the page's title and schema.org `LocalBusiness` data with its `PostalAddress`; a receptionist's page without one shows the business page's address and has no such data, as before. The business page is the default receptionist's, so it shows the default's location when it has one, and the address of **Settings > Public profile** otherwise. **About this location** is for the AI alone and never reaches a page. The **You're talking to** dropdown shows each receptionist's street and city, or its city, under its name, and its search finds a receptionist by place ([receptionists](receptionists.md#give-each-receptionist-its-location)).

Where receptionists are listings, as on RealInfoBot (fork PR #316), no page borrows an address: a listing's page shows its own location or none, and the business page the default listing's or none, never the address of **Settings > Public profile**, which says so. A paused or archived listing's page sends visitors to the business page with `?from=<handle>`, and its QR sign's redirect adds `via=<code>`, so the default listing's chat can say that listing isn't taking questions ([listings](receptionists.md#make-each-receptionist-a-listing)).

Since fork PR #317, on `develop/locations`, a receptionist's page answers by its own opening hours when it has them: its hours, whether it's open now and its next opening, cached per business, page receptionist and service, and its `openingHoursSpecification`; the business page always shows the business's ([own opening hours](receptionists.md#give-a-receptionist-its-own-opening-hours)). A receptionist's page with a listing's details shows a **Listing details** card with its status, asking price, bedrooms, bathrooms, living area, year built and MLS® number, whichever are set, in the page's language, and the details section is labelled "Listing details, hours, services and location". Beside its `LocalBusiness` data, such a page has a second schema.org block, `RealEstateListing`, named after the page's receptionist, with an offer of the asking price and an availability for the status, about an `Accommodation` with its rooms, floor size, year built and address ([listing details](receptionists.md#give-a-listing-its-details)).

| Piece | Where |
| --- | --- |
| Table | `business_public_profiles` (migration `0100`, and `0166` for `widget_mode`), opt-in, with forced row-level security; `app.resolve_public_profile` finds a published page by slug. |
| Logic | `packages/domain/src/server/publicProfiles.ts`. `getPublicProfilePage` reads a page, and with a handle a receptionist's page. |
| Pages | `apps/admin/app/(profile)/profile/[slug]/page.tsx` and, since fork PR #129, `[slug]/[handle]/page.tsx`, both rendered by `apps/admin/src/components/public-profile/profile-route.tsx`, with the dropdown in `receptionist-picker.tsx`. |
| Dashboard API | `GET` and `PUT /api/business-profile`, and since fork PR #129 `PUT /api/receptionists/listed` for the receptionists the page lists and their order. |
| v1 API (fork PR #33) | `GET` and `PATCH /public-profile` (`business:read`, `business:write`). The first `PATCH` saves the dashboard's defaults, and a `PATCH` that changes nothing writes nothing. |
| CLI | `lobbystack public-profile get`, `set`, `address`, `publish` and `unpublish`, and `public_profile:` in a `lobbystack onboard` manifest. |

Not built: changing a business's slug, custom domains or subdomains per business.

### Show the chat or only the Talk button

Since fork PR #279, on `develop/r3`, the **Chat or Talk button** card in **Settings > Public profile** has, under the page's **Website widget**, a choice of **Show on the page**: **Chat**, the website chat with its own call button, as every page had before, or **Talk button**, which shows only a button that starts a call with the receptionist in the visitor's browser ([the Talk button](website-widget.md#put-only-a-talk-button-on-a-page)). It's one or the other, never both, and with **None** as the widget the page shows neither, so the choice waits.

With **Talk button**, the chat's place beside the business's name holds the Talk button's call card, no wider than on a computer's screen, as a call from a website's corner shows it: the widget's name (its title, or the business's name), the receptionist's aura, **Talk to us**, and the line that says calls are answered by an AI and recorded, unless the business turned it off. The same loader draws it in its talk mode, with the card from the start (`data-mode="talk"`, `data-layout="card"`, `data-inline-target="#profile-talk"`; [the card](website-widget.md#put-only-a-talk-button-on-a-page)). A press of **Talk to us**, or of the aura, starts the call in the card, which then shows what's happening and **Hang up**, and is ready for the next call once it ends. Since fork PR #281 it shows none of the call's words, which the call's record keeps, as for every call. Until the card has the widget's settings, the page shows the card's outline, as tall as the card, with "Getting the call ready…" in the button's place, and its region is named "Talk to <name>" for screen readers. The page's token goes with it as it goes with the chat, so a call from a receptionist's page, or from a page a QR sign opened, reaches that receptionist and names that sign. The next opening's line then says to book it on a call. A preview of a page that isn't published shows the card's outline with a note, without the card. Before fork PR #280, a white panel read "Talk to <name>", said that an AI receptionist answers in the browser, and held only the button.

The choice is `business_public_profiles.widget_mode`, `chat` or `talk` (migration `0166`, `chat` for every page that existed). The v1 API reads and changes it as `widget_mode` on `GET` and `PATCH /public-profile`, so `lobbystack public-profile set --widget-mode talk` and a manifest's `public_profile:` take it too. A save from a dashboard loaded before the choice existed keeps `chat`.

## Print QR code signs

**Settings > QR code** (`/settings/qrcode`, fork PR #29) makes printable signs, in the browser. Until fork PR #129 a sign could only carry the public page's address, and nothing was stored. Since then the page starts with **Your QR codes**: the business page's own address, then the business's QR links, each a short address, `/q/<code>`, stored in `entry_links`, that opens one receptionist's page and counts the scans of the signs that carry it. The sign below the table is made for the address picked in its **Link** dropdown, and a link's sign has a chart of its scans per day ([use QR links](receptionists.md#use-qr-links)). A sign printed before QR links carries the business page's address, which keeps working.

- Templates: Signal, Front desk and Night.
- Sizes on an A4 sheet: one A4, two A5, four A6 or eight A7, with cut lines, each piece 5 mm inside its edge.
- In the centre of the code: the business's name, the brand's logo or nothing. A dark logo gets a white tile on black.
- A message of up to 80 characters, and the sign's language.
- Downloads: the code alone as PNG or SVG.
- If the page isn't published, the tab says so, since the code would open a 404.
- A link's sign opens with its receptionist's name, such as "Questions? Ask Sales.", and since fork PR #315, on `develop/locations`, with its street when it has a location of its own: "Questions about 100 Sample Street? Ask Harbour desk." Where receptionists are listings, the default listing is a listing too, whose address the business page shows, so the business page's sign and a link to it name its street the same way; elsewhere they keep the general words. It names the file it downloads for the business, the link's label and its code.

The centre mark covers part of the code, so it fits only codes up to version 6, which holds an address of up to 58 bytes. A longer address gets a plain code with more error correction. A QR link's address, the domain followed by `/q/` and 6 characters, is usually shorter than the business page's, so it keeps the mark on longer domains.

The code is in `apps/admin/src/lib/qr-code*.ts` and `apps/admin/src/components/qr-code/`, with the links in `qr-links.tsx` and `scans-chart.tsx`, their routes in `apps/admin/app/api/entry-links/` and `apps/admin/app/q/[code]/route.ts`, and their logic in `packages/domain/src/server/entryLinks.ts`. The browser test `apps/admin/e2e/qr-code-settings.e2e.ts` prints all 12 template and size combinations to PDF, checks each is one A4 page with its margins, and scans the codes.

## Know what to check

- A business needs a published page and a widget key for the page's chat or Talk button. Since fork PR #279, on `develop/r3`, calls from the page need no phone number; before, the call button also needed the business's number in its context snapshot ([website widget](website-widget.md#switch-it-on)).
- On a deployment with a long domain, check that the page's address is 58 bytes or less if you want the brand's mark in the code, or print a QR link's sign, whose address is shorter.
- Since fork PR #273, on `develop/r3`, a QR link of a receptionist that runs a survey opens the receptionist's page with the link's code in the address, `?via=<code>`, and a survey's response that starts on that page names the sign ([surveys](surveys.md#know-which-qr-sign-a-response-came-from)). The page's **Share** button gives the address without the code. A survey's results count its responses by sign, under the link's label ([a survey's results](surveys.md#read-a-surveys-results)).
- A QR link counts a scan only when a phone opens it with `GET` while the page is published. Link previews that ask with `HEAD` aren't counted, nor are scans while the page isn't published, which answer 404, and the business page's own address is never counted.
