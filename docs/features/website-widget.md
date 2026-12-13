# Run the website widget

The website widget puts the receptionist on a business's own website: a chat, a "Say Allo!" button that starts a browser call, and, when the business turns it on, live chat with its team. One script tag adds it. A second script tag puts only a Talk button on a page instead, which starts a call and has no chat ([below](#put-only-a-talk-button-on-a-page)). This page covers how it works, how to switch it on, its limits, and what the fork changed. Checked against `main` at `f30fce3`; the Talk button against `develop/r3` with fork PRs #279 to #281, both widgets on phones with fork PR #282, and the dashboard's **Website widget** screen against `develop/r3` with fork PR #290.

## Know how it works

1. The site adds one script tag, which the dashboard's Widget page shows: `<script src="https://<dashboard domain>/embed.js?key=<key>" data-widget-key="<key>" defer></script>` (`packages/shared/src/widget.ts`). The loader is built from `packages/embed` and served at `/embed.js`.
2. The loader opens an iframe panel at `/embed/<key>`, the widget app in `apps/admin/app/(app)/embed`.
3. The panel talks to `/api/widget/*`: `session`, `session/verify`, `config`, `history`, `chat`, `lead` and `stream`. Each request checks the key, the website's origin against the key's allowed websites, and the rate limits below. On a deployment with Turnstile's keys, the panel passes Cloudflare Turnstile's check before the receptionist answers it ([below](#stop-scripts-from-spending-a-businesss-chats)).
4. A chat message runs the receptionist agent from `packages/agent-core` on the `web_chat` channel. The conversation keys on the widget visitor's ID, so no phone number is needed.
5. "Say Allo!" starts a browser WebRTC call to GPT-Live through `/api/voice/live/session`, the same route as the dashboard's test call, on the `web_voice` channel. No Twilio or SIP is involved. The worker attaches to the call as it does for phone calls ([voice runtime](../voice/runtime.md)). Since fork PR #84, a line under the button says calls are answered by an AI assistant and are recorded and transcribed, as the call says after its greeting, unless the business turned that off ([calls](calls.md#tell-callers-theyre-speaking-with-an-ai-and-the-call-is-recorded)).
6. Team replies, take-overs and new messages reach the panel through `/api/widget/stream` (server-sent events) and the dashboard's Messages page through `/api/realtime`. Both read one Redis channel per business that the worker publishes to.

## Switch it on

| Setting | Where | What it does |
| --- | --- | --- |
| `WIDGET_KEY_ISSUANCE_ENABLED=true` | Admin, then redeploy | Lets the dashboard create widget keys. Without it, the Widget page says new widgets aren't available yet. |
| `WIDGET_SESSION_SECRET` | Admin | Signs widget sessions. Set a long random value. |
| `TRUSTED_CLIENT_IP_HEADER` | Admin | The header that holds the visitor's real IP: `x-real-ip` on Railway, also with Cloudflare's proxy in front, or `cf-connecting-ip` where nothing but Cloudflare can reach the admin. Without it, no per-IP limit runs. Since fork PR #174, a production admin on Railway doesn't start without it ([below](#stop-scripts-from-spending-a-businesss-chats)). |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Admin | The Turnstile keys sign-up uses. With both, the chat runs Turnstile's check before the receptionist answers (fork PR #174). |
| `WIDGET_TURNSTILE=false` | Admin | Turns the chat's check off while keeping it on sign-up. The admin then logs `widget.turnstile_off` as it starts. |
| `WIDGET_CHAT_DAILY_PERCENT` | Admin | The share of a business's chats for the month that the receptionist may start in one UTC day, from 1 to 99. Unset, 25; `100` or `off` turns the daily limit off. |
| `LIVE_PROTOTYPE_ENABLED=true`, `OPENAI_API_KEY` | Admin and worker | Needed for "Say Allo!". |
| `WEB_CALL_MAX_DURATION_MS` | Admin | Shortens website calls below the 30-minute default. |
| `LIVE_RECORDED_GREETING` | Admin | Unset or anything but `false` (since fork PR #139; before, `true`): opens browser calls, and phone calls, with a recording of the greeting ([calls](calls.md#open-calls-with-a-recorded-greeting)). |

Then, in the dashboard, open **Settings** > **Website widget**, select **New widget**, name it, list the websites allowed to use it and copy its code. Its look (colour, position, greeting) and chat options are in the widget's dialog ([below](#manage-widgets-in-the-dashboard)). A widget's **Let visitors chat with your team** is off until the business turns it on.

Since fork PR #161 on `releases/r2`, that list starts on a new key with the deployment's own address, `APP_BASE_URL`'s origin (`https://<APP_HOST>` on a deployment the setup script made). Since fork PR #290, on `develop/r3`, the field is **Allowed websites**, one tag per website: the owner adds the business's website beside the address, or removes the address with its **X**. Before, it was **Allowed origins (list of websites allowed to host a chat widget)**, one line of addresses separated by commas. The page reads `APP_BASE_URL` on the server each time it opens (`defaultWidgetKeyOrigin` in `apps/admin/src/lib/widget-keys.ts`), and without it the field starts empty, as before. Listed, the deployment's address lets the key run on the deployment's own pages and nowhere else; the business's published profile page runs the widget it shows either way.

On a test deployment closed to strangers with `PROTECTION_TOKEN` (fork PR #176 on `releases/r2`), the widget keeps working on the business's website for visitors who never opened the access link: the loader, the chat window, `/api/widget/` and the call's session are among the routes the gate leaves open, behind the widget's own checks. The dashboard's Widget page and the business's published profile page are closed like every other page ([close a test deployment to strangers](access-gate.md#know-what-stays-open)).

The call button shows when `LIVE_PROTOTYPE_ENABLED=true` and `OPENAI_API_KEY` are set and the plan has minutes left (`voiceEnabled` from `/api/widget/config`). Since fork PR #279, on `develop/r3`, a business needs no phone number for it: a website call is answered in the browser, as the dashboard's test call is, and `/api/voice/live/session` no longer refuses a website call with `voice_unavailable` when the business's snapshot names no number. Before, the button also needed an active voice number named in the snapshot (fork PR #30 refreshed the snapshot when a number was claimed or released).

## Manage widgets in the dashboard

Since fork PR #290, on `develop/r3`, **Settings** > **Website widget** lists the business's widgets in a table and edits each one in a dialog: Option B of the maintainer's usability review of 2026-12-06, which found the screen unmanageable with 10 widgets. It was built beside Option A, folded cards (fork PR #289), so both could be deployed and compared, and the maintainer picked Option B ([decisions](../project/decisions.md#run-the-project)).

- **The list.** One row per widget, newest first: its colour, its name, its first website and how many more it has (the deployment's own address, which a new widget starts with, comes after the business's websites, there and at the top of a widget's dialog, and names a widget only when it has no other website), who answers it (only with several receptionists), its status, when it was last used, **Copy code** for the chat's code or the Talk button's, and a menu with **Edit** (**View** for people who can't change widgets), **Duplicate**, **Pause** or **Resume**, and **Revoke…**. A row opens the widget. From two widgets on, **Search by name or website** and a **Status** filter with counts show above it. Revoked widgets stay out of **All**, behind **Show revoked widgets**. The list shows 20 widgets a page, and it's read again when the page gets focus back (from 10 seconds after the last read), since there's no **Refresh** button: someone who just put a widget on their website comes back to see it used. Its status, last use and actions are as wide as their words in each language; on a narrower page the table leaves out the last use, then who answers (a widget's dialog shows both), and on a phone or in a narrow window (a content area under 768 pixels) it's a plain list whose menu also holds the two codes.
- **New widget.** A dialog asks only what a widget needs to work: **Name**, **Allowed websites** and, with several receptionists, **Receptionist**, plus **Start from**, which gives the new widget another widget's look and chat options; revoked widgets come last there, marked **(revoked)**. A name left empty becomes the widget's website, never the deployment's address it starts with. A click beside the dialog doesn't close it, so what was typed isn't lost; **Cancel** and Escape do. Once created, the dialog shows both codes, **Chat widget** and **Talk button only**, one under the other, each with its own **Copy code** (no switch between them, as the maintainer asked on 2026-12-07), and **Change look and options**, which opens the new widget's **Look** tab. **Duplicate** opens the same dialog with **Start from** set; a duplicate doesn't copy the other widget's websites.
- **A widget's dialog.** Four tabs: **General** (name, websites, receptionist), **Look** (an accent colour from a picker, a code field or seven preset colours, which screen readers name, **Teal** to **Black**; **Left**, **Center** or **Right**; title, subtitle, greeting and language), **Chat options** (the contact details form and chatting with the team) and **Install** (the two codes, one under the other, each with its own **Copy code**, named for its code for screen readers). **Look** and **Chat options** show a drawn **Preview** of the chat beside their fields: the colour, the corner, the title, subtitle and greeting, and the contact form or its button, in the language chosen, or the dashboard's while it's the visitor's. It's a drawing, so it starts no session and loads nothing from the widget; the chat's own words come from the widget's translations (`widget.json`, plus `preview.sampleQuestion` for the visitor's sample message). Its footer stays in view with **Unsaved changes**, **Cancel** and **Save changes**, which saves the widget once. Closing it, or leaving the page, with unsaved changes asks first. The open dialog is in the page's address, `?widget=<id>`, or `?widget=new` for **New widget**, so the browser's Back closes it on the page, asking first about unsaved changes, and a link or a reload opens it; a link to a widget that isn't there, or to **New widget** for someone who can't make widgets, shows the list (`use-dialog-address.ts`). A colour code that isn't one keeps it from saving and opens **Look**; colours are saved in six digits. **Pause** and **Resume** in the dialog's own menu take effect at once. Members who aren't owners or admins, and anyone opening a revoked widget, get the same tabs to read, with **Close**.
- **Allowed websites.** One tag per website, added on Enter, a comma, a paste or leaving the field. Each is checked and kept as its origin (`parseWebsite` in `apps/admin/src/components/widget-settings/widget-model.ts`), so a path is dropped and `https://` added; a repeat, an email address or a word without a dot is refused in words. A widget can be saved with none, for a public page, with a warning.
- **The person's own alerts** for website chats stay at the bottom of the screen, under a line that says each person chooses their own and that changes save at once.
- **Measured** with 10 widgets (8 active, 1 paused, 1 revoked): the page is 1,800 pixels tall on a 1366 by 768 laptop, from 11,109 on `develop/r3` at `b05059c7`, and 2,264 on a 390 by 844 phone, from 15,561.

The code is `apps/admin/src/components/live-widget-settings-surface.tsx` and the `widget-settings/` folder beside it. The API (`/api/widget-keys`), the database and the widget itself didn't change, and there's no migration. Not built from the review's list: a count of chats per widget, which needs conversations to record their widget, a badge on the widget the public page uses, and a preview in the widget's own frame (the drawn preview stands in for it).

## Put only a Talk button on a page

Since fork PR #279, on `develop/r3`, each widget has a second snippet. Since fork PR #290 it's the code under **Talk button only**, below the chat's, on the widget's **Install** tab and when the widget is created, and **Talk button code** under each row's **Copy code**; before, it was the **Talk button snippet** below each key's **Embed snippet**. It puts only a button on the page, **Talk to us** in the widget's colour, which starts a call with the receptionist in the visitor's browser, as the dashboard's **Test call** does. There's no chat, no contact form and no live chat with the team. A page takes one snippet or the other, not both.

```html
<script src="https://<dashboard domain>/embed.js?key=<key>&mode=talk" data-widget-key="<key>" data-mode="talk" defer></script>
```

- **One loader.** It's the same `/embed.js`, in the talk mode that `mode=talk` in its address or `data-mode="talk"` turns on (`packages/embed/src/talk.ts`; the snippet is `widgetTalkSnippet` in `packages/shared/src/widget.ts`). The key's colour, position and language from the dashboard apply as they do to the chat's bubble, and so do its allowed websites, its receptionist, the call limits and the plan's minutes.
- **The button is drawn in the widget's frame.** The loader puts the frame, `/embed/<key>?mode=talk`, in the page's corner, sized to the button (`apps/admin/src/components/widget/widget-talk-client.tsx`). The visitor's press lands in the frame itself, which the browser asks for before it lets the frame use the microphone and play the receptionist's voice. The frame loads once the page itself has, the visitor can see it and the browser has a moment to spare (since fork PR #282), so it never slows the page down.
- **The call.** The press opens the call's card in the button's place: who answers, the receptionist's aura, what's happening, **Hang up**, and the line that says calls are answered by an AI and recorded, unless the business turned that line off. Only then does the loader ask for a widget session, and the frame reads the widget's settings while the browser asks for the microphone. The call starts at `/api/voice/live/session` like the chat's call button. When it ends the card gives way to the button again, as the test call's dialog closes; a call that failed keeps its card, says why, and offers **Call again**.
- **No words on screen.** Since fork PR #281, on `develop/r3`, the card shows none of the call's words, as the maintainer asked on 2026-12-05: the Talk button is only for talking, and the chat's call keeps its captions. The frame doesn't keep the words either (`captions: false` on `useWebVoiceCall` in `packages/web-voice`), so it does nothing as they're spoken. The call's record still has every word, as every call's does: the worker writes the transcript from its own connection to the call, not from the browser ([calls](calls.md#follow-a-call)).
- **Only its own code.** The frame downloads the Talk button's code and never the chat's: `WidgetFrame` (`apps/admin/src/components/widget/widget-frame.tsx`) imports the one it shows on demand, with `next/dynamic`, since a page downloads every client component it imports, shown or not. On a production build the Talk button's frame downloads 351 KB of compressed JavaScript; before fork PR #281 it downloaded the chat's code too, the same 411 KB as the chat's frame. Fork PR #282 brought it to 222 KB, from 343 KB measured the same way ([below](#know-how-it-behaves-on-phones)).
- **The site's own buttons.** `window.LobbyStack.open()` starts a call, `close()` ends it, and `toggle()` does whichever fits, as they open and close the chat.
- **In a page's own element.** With `data-inline-target="<CSS selector>"` the button sits in that element instead of a corner, and the card grows the element to its height. The frame loads when the element comes within 200 pixels of the screen, and whatever the page put in the element stays over the frame until the frame shows what it's for, so the element never stands empty while the frame loads (since fork PR #280).
- **The call's card from the start.** Since fork PR #280, on `develop/r3`, `data-layout="card"` beside `data-inline-target`, or `layout=card` in the loader's address, puts the call's card in the element in place of the button, ready for a call: the widget's name, the receptionist's aura, **Talk to us**, and the line about the AI and the recording. **Talk to us**, or the aura, starts the call in the card, whose **X** then ends it; when the call ends the card is ready for the next one. To name the widget and show that line from the start, this card asks for a widget session and reads the widget's settings as it loads, as the chat does, and stays under the page's placeholder until it has them. The card takes the element's width and draws its own round corners; the element's own edge, if any, is the site's. A business's public page shows its Talk button this way ([public profile](public-profile-and-qr.md#show-the-chat-or-only-the-talk-button)).
- **Leaving during a call.** As with the chat, the browser asks before the visitor leaves or reloads the page mid-call, which would end it.

The button shows wherever the snippet is, also on a deployment that runs no calls or for a business with no minutes left: the press then says calls aren't available right now. The chat's call button, by contrast, hides in those cases, since its settings are read when the chat opens.

## Know how it behaves on phones

Since fork PR #282, on `develop/r3`, both widgets are built for phones first, Android's Chrome and iOS's Safari above all, as the maintainer asked on 2026-12-05. Nothing changes in the snippets.

- **The chat covers the screen.** On a screen up to 480 pixels wide or up to 500 pixels tall, as a phone is upright or on its side (`PHONE_LAYOUT` in `packages/embed/src/panel.ts`), the open chat takes the whole screen, clear of the notch and the home indicator. The chat's own **X**, at its top right, closes it (**Close chat**, in the widget's four languages), and so does Escape; the bubble steps aside once the chat has loaded, and until then it stays over the chat, as an **X**, so a visitor can close a chat that's slow to load. On a computer the chat still opens above the bubble, with the same **X**. Closing it puts the focus back on the bubble. A chat in a page's own element (`data-inline-target`) has no **X**, since it doesn't close.
- **The keyboard.** When the on-screen keyboard opens, Chrome and Safari shrink only the part of the screen the visitor sees. The chat follows that part (`visualViewport`), so its message box stays above the keyboard and its header on the screen. A visitor who zoomed in on the page keeps the page's layout, and turning the phone switches between the two layouts.
- **The page behind stays put.** While the chat covers the screen, the website under it doesn't scroll, and it gets its own scrolling back as the chat closes.
- **Fingers and mice.** The bubble is 60 pixels across and the chat's **X** 44, the size Apple and Google ask of a finger's target. The bubble grows under a mouse only, so it never stays "hovered" after a tap, and it answers a tap without the double-tap zoom's delay. When the phone asks for reduced motion, nothing slides.
- **The website's own styles stay out.** Every element the loader adds starts from `all:initial`, so a theme's rules for every button, frame, picture or box can't reshape the bubble, the chat's panel or the Talk button. Before, on a site with such rules, the phone's panel opened in the wrong place, the bubble stretched into a pill and the Talk button was cut off.
- **Light, in the phone's own typeface.** The frames keep their light colours when the phone is in dark mode, as the chat was designed and as the website around them most likely is; before, the Talk button's card turned dark. They write in the phone's own system typeface, so they download no web font.

**Less to download and run.** Each frame now loads only what it draws with:

- The frames' providers are their own, `WidgetProviders` (`apps/admin/src/app/widget-providers.tsx`): the words, and nothing else. The chat brings its query client with it (`widget-chat-frame.tsx`); the widget shows no toasts and has no theme.
- The frames import the shared package's small entry points, `@lobbystack/shared/brandName`, `@lobbystack/shared/locales` and `@lobbystack/shared/transcript`, never its index, which brings zod and every API schema, about 100 KB. A test in `apps/admin/app/(app)/layout.test.tsx` fails if the Talk button's frame reaches the index, zod, the query client or the toasts again.
- The frames have their own stylesheet, `apps/admin/app/widget.css`, for which Tailwind reads only the files they draw with: 8 KB instead of the dashboard's 31 KB. `apps/admin/app/widget-css.test.ts` fails when a file the frames reach isn't among them, so no class goes missing.
- The loader grew from 5.6 to 7.2 KB compressed, for the phone layout and the guards below.

| Measured on emulated phones | Talk button, before | Talk button, after | Chat, before | Chat, after |
| --- | --- | --- | --- | --- |
| JavaScript, compressed | 343 KB | 222 KB | 402 KB | 326 KB |
| Stylesheet, compressed | 31 KB | 8 KB | 31 KB | 8 KB |
| Web font | 29 KB | none | 29 KB | none |
| Requests | 19 | 15 | 21 | 18 |
| Ready to use, Android | 3.05 s | 1.97 s | 3.40 s | 2.44 s |
| Ready to use, iPhone | 3.00 s | 1.99 s | 3.38 s | 2.38 s |
| Main thread blocked, Android | 343 ms | 107 ms | 357 ms | 225 ms |
| Main thread blocked, iPhone | 301 ms | 101 ms | 344 ms | 204 ms |

On a website, with the frame in the page's own process as phones usually run it, the Talk button showed after 2.33 s on Android and 2.35 s on the iPhone instead of 3.37 s and 3.40 s, and blocked the website for 94 ms and 98 ms instead of 329 ms and 337 ms. A tap on the bubble had the chat ready after 2.51 s and 2.54 s instead of 3.42 s and 3.45 s, blocking the website for 221 ms and 247 ms instead of 380 ms and 348 ms. How: Chromium emulating a Pixel 7 and an iPhone 14, with the processor slowed 4 times and slow 4G (150 ms, 1.6 Mbps), as Lighthouse's phone test does; the median of 5 runs each, on production builds of `develop/r3` at `a1df9534` and of fork PR #282, measured one after the other on 2026-12-05. "Ready" is when the frame has drawn the Talk button, or when the chat's code runs; "blocked" adds up each long task's time past 50 ms.

**Loading and reliability:**

- **The Talk button waits its turn.** The corner's frame loads once the page has loaded, the visitor can see it and the browser has a moment to spare: never while a browser prepares the page in advance, nor in a background tab. Safari, which doesn't tell pages when it's idle, loads it right after the page. A Talk button in a page's own element loads when the element comes within 200 pixels of the screen, and only in a tab the visitor sees.
- **A head start on the connection.** The first touch, hover or focus on the bubble opens the connections the chat is about to use, which saves a phone a few round trips when the chat opens.
- **Requests that give up.** A session request that takes more than 15 seconds, as on a phone that lost its signal, is given up and tried again (`fetchWithin` in `packages/embed/src/dom.ts`). Before, it could hang the widget for minutes.
- **One widget per snippet.** A page with the snippet twice, as when a theme and a tag manager both add it, shows one bubble or Talk button. A single-page site that adds it again after moving to another page gets it back only once the first one has left the page.
- **Nothing breaks the website.** An error while the loader starts is caught and written to the browser's console as `[LobbyStack] The widget could not start.`, and the website goes on. When the frame shows its error page, the loader brings the bubble back, since that page has no **X**, and the corner's Talk button hides.
- **The loader's cache.** `/embed.js` sends an `ETag`, and a browser asking again for a loader it has gets `304 Not Modified` with no loader. A keyed loader stays fresh for 60 seconds, as before, and the look saved in the dashboard is read for every request, so a website's new visitor sees a saved change at once.

Only Chromium's emulation was measured: Safari on a real iPhone and Chrome on a real Android phone are the maintainer's to try ([open items](../project/open-items.md#test-these)).

## Choose the widget's receptionist

Since fork PR #129 a business can have several receptionists. Each widget key names the one that answers its chats and calls: **Receptionist** in **Settings > Website widget**, in the **New widget** dialog and on a widget's **General** tab, and the list's **Receptionist** column says who answers each widget (since fork PR #290, on `develop/r3`). A new widget gets the default receptionist unless the dialog picks another; a duplicate gets the receptionist of the widget it copies, unless that one was archived. While that receptionist is paused or archived, the default one answers.

- **On the business's own pages,** the page decides instead. `/profile/<slug>` and `/profile/<slug>/<handle>` sign a token naming their receptionist (`createReceptionistPageToken` in `apps/admin/src/lib/widget-keys.ts`, with a key derived from `WIDGET_SESSION_SECRET`), the page's script tag carries it as `data-receptionist-token`, the loader sends it with the session request as `receptionistToken`, and `/api/widget/session` checks it was signed for this business and this key before it puts the receptionist in the session token. A token that doesn't check out is logged as `widget.receptionist_token_rejected` and the key's receptionist answers. Since fork PR #273, on `develop/r3`, a receptionist's page that a QR sign opened also signs the sign's link into the token, when its receptionist runs a survey, and the session keeps it, so the survey's response can name the sign ([surveys](surveys.md#know-which-qr-sign-a-response-came-from)).
- **The chat and the call** answer with that receptionist's view of the business's snapshot, and `/api/widget/config` returns its name (`receptionist`), never what it helps with.
- **A receptionist that runs a survey,** on `develop/r3` since fork PR #273: its chats are the survey. `/api/widget/config` also returns `survey`, with the survey's purpose, who reads the answers, how long it takes, its opening in the four languages and, where the deployment deletes responses, the months they are kept, and the chat's agent is given one question at a time and saves each answer ([surveys](surveys.md#know-how-a-website-chat-runs-a-survey)). Before the visitor's first message, the chat shows a card that says what the survey is in place of its welcome and greeting, and the survey's opening as its first message ([what the widget shows](surveys.md#know-what-the-widget-shows-before-a-survey-starts)).
- **A visitor's chat belongs to its receptionist.** On another receptionist's page, `/api/widget/history` shows no earlier chat and the next message starts one with this receptionist, unless the team has taken the earlier chat over, which stays the visitor's.

The v1 API's widget key fields don't include the receptionist yet ([receptionists](receptionists.md#know-what-visitors-see)).

## Know what the receptionist says on the website

- On `web_chat` and `web_voice`, the receptionist never says it is transferring or connecting anyone (fork PR #18). If a phone call to the business could reach a person, it gives the business's own number, never the transfer number. Otherwise it says it can't connect them. It always offers to take a message.
- The keypad PIN and text-message codes are phone-only, so website callers who want to change an appointment get a message taken for the team.
- Chat replies stay short and on topic, and are capped in length (fork PR #8).
- Web addresses in chat become links (fork PR #21). Every bubble goes through `renderSafeMarkdown` (`apps/admin/src/lib/widget-markdown.ts`), which escapes all HTML first, then formats code, bold and `http(s)` links. HTML links, `mailto:`, `tel:` and addresses without a scheme stay text on purpose.
- On `develop/autoresponder`, with info packages on, a visitor who asks for a package gets its download link in the chat: the chat route puts it under the receptionist's reply, and the widget shows the lines that end a reply with a link to its own `/d/` page as download cards that open in a new tab (`WidgetMessageBody` in `apps/admin/src/components/widget/widget-message-body.tsx`). A link anywhere else stays a plain link ([info packages](info-packages.md#share-a-link-in-a-chat)). Since fork PR #307, a call from the chat's **Say Allo!** shows the link too: the receptionist says it's in the chat window, and the window shows it as the same card under the call's captions, read from the server during and just after the call. The Talk button's calls only email ([show a link during a website call](info-packages.md#show-a-link-during-a-website-call)).

## Know which language the chat uses

- **The widget's words** are in English, French, Spanish or Serbian. **Settings** > **Website widget** > **Language** sets one of them. Left at "Visitor's language", the widget shows the first of the visitor's browser languages it has, and otherwise the business's **Default customer language** when it's one of those four, or else English (`widgetLocale` in `apps/admin/src/components/widget/widget-chat-client.tsx`). Until fork PR #81 it always showed the business's language, English or French.
- **The replies** start in the widget's language. When the visitor writes in another language, or asks for one, the receptionist answers in it and keeps it for the rest of the chat, even when the documents it answers from are in another language, until the visitor switches again (the chat's `extraInstructions` in `apps/admin/app/api/widget/chat/route.ts`). Until fork PR #81 it switched only when the visitor asked.
- **"Say Allo!"** opens in the business's **Default customer language**, any of the 13 that calls open in since fork PR #82, as a phone call does, and follows the caller from there ([calls](calls.md#know-which-language-a-call-uses)).

## Hand a chat to the team

With **Live chat** on, the agent's `requestTeamMember` tool lets a visitor ask for a person during opening hours (fork PR #19, migration `0099`):

1. The chat is marked as waiting for the team, and the business gets a live chat alert, by email or by opt-in text.
2. The visitor sees a waiting banner. If nobody joins within 3 minutes, the receptionist takes the chat back and offers a callback.
3. When someone joins from Messages, the visitor sees their first name, never their email. The first person to join keeps the chat.
4. If the team goes quiet for 10 minutes after taking over, the receptionist answers the visitor's next message (`TEAM_CHAT_QUIET_MS`).

A chat whose last message is a day old closes, and the visitor's next message starts a new one (`WIDGET_CHAT_IDLE_CLOSE_MS`). Live updates and the 3-minute hand-back need the worker running, with the same `REDIS_URL` and `REDIS_PREFIX` on the admin and the worker.

## Stop scripts from spending a business's chats

The widget's key is public: it's in the snippet on the business's website. Since fork PR #174 on `releases/r2` (AUDIT-004 in the technical audit of 2026-11-14), three things stop a script that uses it from spending the business's chats.

1. **Turnstile's check before the receptionist answers.** On a deployment with both Turnstile keys, the chat window runs Cloudflare Turnstile as soon as the loader's session arrives, invisibly unless Cloudflare wants the visitor to tick a box. It sends Turnstile's token with the session to `POST /api/widget/session/verify`, which asks Cloudflare and signs the same session again, marked as checked. The chat route answers only a checked session; any other gets 403 `widget_challenge_required` before anything is saved. Each new session from the loader gets its own check, which has usually passed by the time the visitor sends a message. Until it has, the Send button spins and the message stays in the box; when it can't pass, the widget says so and keeps the message.
2. **A daily limit for each business.** The receptionist starts at most a quarter of the business's chats for the month in one UTC day, rounded up and never fewer than 10: 13 a day on Starter's 50, 50 a day on Pro's 200. On a pack, it's a quarter of the pack's chats. A plan without a chat limit has no daily limit. Past it, the visitor's message still reaches **Messages**, where the team can answer, but the receptionist doesn't reply, and the widget says "Today's chat limit has been reached. Our team will reply shortly." The team gets one "Your website chat reached today's limit" email a day, the **Website chat reached its daily limit** notification. A chat that started before the limit keeps its receptionist.
3. **The limits per IP address always run on Railway.** A production admin on Railway doesn't start without `TRUSTED_CLIENT_IP_HEADER` set to `x-real-ip` or `cf-connecting-ip`, and Railway keeps the running version until a deploy has it. The Railway template, `.railway/railway.ts` and the setup script set `x-real-ip`. Off Railway, the admin can't tell which proxy is in front of it, so the setting stays optional there.

The check runs in the chat's own frame, on the dashboard's address, so the Turnstile widget's hostname list needs only the dashboard's domain, never the businesses' websites, and a loader a website cached keeps working. The other widget requests, the settings, history, live updates and lead form, keep the loader's session. A chat window open when the deploy that brought the check lands can't send until the visitor reloads the page.

What to look for when it goes wrong:

| What happens | Why | What to do |
| --- | --- | --- |
| The admin's log has `widget.turnstile_off` at startup | The deployment has no Turnstile keys (`keys_missing`), or `WIDGET_TURNSTILE=false` (`turned_off`), so the chat answers without the check | Add both keys ([guide, 3.5](../deployment/guide/part-3-outside-services.md#35-cloudflare-turnstile)), or remove `WIDGET_TURNSTILE` |
| Visitors see "Your browser couldn't be checked" | `widget.verify_refused` lines say why: `widget_challenge_failed` (Cloudflare turned the token down), `widget_challenge_unavailable` (Cloudflare couldn't be asked) or a rate limit | Check that the Turnstile widget lists the dashboard's domain. To let chats through while you look, set `WIDGET_TURNSTILE=false` |
| A deploy on Railway fails with `[trusted-client-ip] TRUSTED_CLIENT_IP_HEADER is not set` | The admin has no trusted IP header | Set `TRUSTED_CLIENT_IP_HEADER=x-real-ip` on the admin and deploy again. It serves with Cloudflare's proxy in front too; `cf-connecting-ip` is only for an admin that nothing but Cloudflare can reach |
| A business's chats stop answering with `chat_daily_limit_reached` in `widget.chat_refused` | It started as many chats today as its daily limit allows | The line's `dailyLimit` and `plan` say which limit. A busy but genuine day needs a bigger plan or a higher `WIDGET_CHAT_DAILY_PERCENT` |

## Know the limits

Limits are fixed windows in Redis, checked before the request does its work. A refused request uses no quota. When Redis is down, every widget route answers 503.

Each count's Redis key names what it counts by its id, such as the business, the key or the visitor, and an IP address only by its SHA-256 digest, so Redis never holds an address. Before fork PR #152 every key was a digest, so the counts named by ids started again from zero once after that deploy.

**Chat and the other widget requests** (`apps/admin/src/lib/widget-policy.ts`):

| Count | Chat messages | Other requests (session, the chat's check, history, config, lead, live updates) |
| --- | --- | --- |
| Per key, each minute | 60 | 180 |
| Per key, each hour | 600 | 1,000 |
| Per business, new sessions each minute | | 60 |
| Per visitor, hour and day | 60 and 300 | 120 and 600 |
| Per IP, hour and day (only with `TRUSTED_CLIENT_IP_HEADER`) | 60 and 300 | 120 and 600 |

Each kind of request has counts of its own, so opening the widget doesn't spend the chat's. On top of these, the receptionist starts at most the business's daily share of its chats each UTC day ([above](#stop-scripts-from-spending-a-businesss-chats)), and one admin process keeps at most 1,000 live update streams open; past that, a chat falls back to its slower history check. Since fork PR #174 the stream is counted before its first wait, so a burst can't open more, and each one ends after 9 to 10 minutes, at random, so the streams a deploy cut off don't all come back at the same moment.

**Browser calls** (`apps/admin/src/lib/web-voice-policy.ts`):

| Count | Website calls | Dashboard test calls |
| --- | --- | --- |
| Per visitor | 10 an hour, 50 a day | 30 an hour, 100 a day |
| Per IP (only with `TRUSTED_CLIENT_IP_HEADER`) | 20 an hour, 100 a day | 30 an hour, 100 a day |
| Per website origin | 30 every 10 minutes | 120 every 10 minutes |
| Per business | 60 an hour, 300 a day | 120 an hour, 600 a day |
| The whole deployment | 120 a minute | 120 a minute |

Every allowed call start counts, even one that then fails at OpenAI. A refused start logs `live.browser_refused` with the status and reason, and the widget says why (fork PR #49). OpenAI's own refusals are reported as errors ("OpenAI refused to create the live session").

A website call lasts at most 30 minutes. A minute before the end, the receptionist warns the caller, and at the end it says goodbye before hanging up ([calls](calls.md#end-calls-politely-at-the-time-limit)). On a plan with included minutes, a website call reserves its whole length when it starts.

## Find out why a reply failed

When the receptionist can't answer, the widget says "Your message couldn't be sent. Please try again." and shows an Error ID under it (fork PR #79). By then the visitor's message is saved and the "New website chat message" alert has gone out, so the message waits in **Messages**.

1. Copy the Error ID from the widget. The browser has it too: in the developer tools' **Network** tab, the `chat` request's answer ends with an `error` part whose `errorText` holds `"code":"chat_reply_failed"` and the `errorId`.
2. Filter the admin's log with `@errorId:<id>` ([guide, 7.11](../deployment/guide/part-7-operations.md#711-logs-error-ids-and-following-one-call)). The line starts with `[admin] exception:` and the error's own message, such as OpenAI's explanation. With PostHog set up, Error Tracking has the same report, with the operation `widget.chat_reply`.
3. Read the line's fields. None of them holds what the visitor or the receptionist wrote.

| Field | What it says |
| --- | --- |
| `category` | Why the reply failed, from the table below |
| `providerErrorStatus`, `providerErrorCode`, `providerErrorKind`, `providerErrorParam` | What OpenAI answered: the HTTP status, its error code and type, and the request field it objected to |
| `retryable`, `attempts` | Whether trying again could help, and, when the AI SDK retried, how many tries it made (3 at most) |
| `stage` | How far the reply got: `load_context` (the business's details and the chat so far), `generate` (the AI) or `save_reply` |
| `modelSteps`, `tools`, `durationMs` | The model steps that finished, the tools they called, and how long the reply ran |
| `businessId`, `conversationId` | The business, and the chat |

| `category` | What it usually means | What to check |
| --- | --- | --- |
| `provider_auth` | OpenAI answered 401 or 403: the key is wrong or revoked, or its project may not use the model | `AI_CHAT_API_KEY` on the admin, or `OPENAI_API_KEY` when that isn't set, and the key's project at OpenAI |
| `provider_rejected` | Another 4xx, such as 400 or 404: a model the account can't use, a setting the model doesn't take, or a request that's too big. `providerErrorParam` names the setting | `AI_CHAT_MODEL`, `AI_CHAT_REASONING_EFFORT` and `AI_CHAT_SERVICE_TIER` on the admin |
| `provider_rate_limited` | 429. `insufficient_quota` means the OpenAI account is out of credit; any other code is a rate limit | Billing and limits at OpenAI ([guide, 7.13](../deployment/guide/part-7-operations.md#713-costs-and-usage-limits)) |
| `provider_unavailable` | 408, 409 or 5xx, still failing after the AI SDK's retries | OpenAI's status page. It usually passes |
| `provider_unreachable` | No answer from OpenAI: the name lookup, the network or TLS failed | The admin's outbound network, and `AI_CHAT_BASE_URL` when it's set |
| `invalid_response` | An answer the AI SDK couldn't read | The `ai` and `@ai-sdk/openai` versions, against the model |
| `output_limit` | The model used the reply's 4,000 output tokens, usually on reasoning, before writing anything | `AI_CHAT_REASONING_EFFORT` |
| `content_filter` | The provider's filter stopped the reply | The chat in **Messages** |
| `step_limit` | The model called tools in all 4 of its steps and never wrote a reply | The reply's AI trace ([calls](calls.md#trace-what-the-ai-was-given)) |
| `no_reply` | The model stopped without writing anything | The reply's AI trace |
| `generation_failed` | Anything else, such as a tool that threw, or the database while the chat loaded | `stage`, and the error's stack in PostHog |

A message turned away before the reply starts shows the same words without an Error ID, or, since fork PR #174, words of its own for the day's limit, a visitor sending too fast, and a session that didn't pass Turnstile's check. The admin's `widget.chat_refused` line has its `status` and `code`, and for a rate limit the `reason`, which names the count that ran out, such as `rate_limit_visitor_hour`. The codes are `widget_challenge_required` (403, a session without Turnstile's check), `widget_rate_limited` (429), `chat_daily_limit_reached` (429, with the business's `dailyLimit`) and `chat_ai_limit_reached` (402, the month's chats). The check itself logs `widget.verify_refused` with its `status` and `code`. When the admin fails before the reply starts, such as while saving the message, the widget shows an Error ID, and the report's operation is `widget.chat`.

Each answer logs `widget.chat_reply`, with `durationMs`, `timeToFirstTokenMs`, `modelSteps`, `tools`, `finishReason` and the token counts. A visitor's request for a person logs `widget.team_request` with its `outcome`: `requested`, `closed` (outside opening hours), `team_has_chat` or `not_found`. These lines carry `businessId` and `conversationId`, and never the chat's words.

## Know what was changed in the fork

| Pull request | Change |
| --- | --- |
| #6, #7 | Widgets in the dashboard menu, settings checked, the bubble's look set from the dashboard, and the snippet shown again. |
| #8, #9, #10, #11 | Replies stay on topic; live captions during calls, and a question before leaving mid-call; one panel size that follows streaming replies, and the "Say Allo!" button; the loader paints in the widget's colour. |
| #18, #19 | What the receptionist says about transfers on the website; live chat with the team. |
| #20, #21 | The send arrow points right; clickable links. |
| #22 | Six bugs from the [widget review](../reviews/widget-2026-10-15.md): a site's fixed elements covered the panel, a taken-over chat never returned to the AI, a reply was lost when the visitor changed page, a snippet in `<head>` without `defer` failed, an unlisted website got a generic error, and the panel painted in the browser's language first. PostHog left the widget, so a first open loads about 100 KB less and stores nothing for analytics. |
| #23 to #26 | The history loads with the settings, the visitor is saved once per session, allowance checks stop writing, and the conversation starts with the first message. A returning visitor's chat opens in about 250 ms instead of 360 ms, and a first open writes 2 rows instead of 8. |
| #30 | The call button appears as soon as the business gets its number (migration `0101` refreshes existing snapshots). |
| #43 | Messages and the widget keep updating after a dropped connection, such as during a deploy. Streams reopen with backoff, and the loader renews its session before it expires. |
| #45, #49, #52, #54 | The recorded greeting, clearer call refusals and higher limits, the greeting on the caller's first audio, and 30-minute calls with a polite ending. |
| #79 | A failed reply shows an Error ID, and the admin logs and reports why ([above](#find-out-why-a-reply-failed)). A reply cut off by an error is no longer saved as if it were whole, and a request that fails its checks answers 400 instead of 500. |
| #80 | A call's captions leave out the sounds GPT-Live's transcription marks in square brackets, such as "[tongue click]" or "[laughs]", and a caption that was only a sound goes. The saved transcript and the receptionist's agent leave them out too ([calls](calls.md#follow-a-call)). |
| #81 | The chat answers in the language the visitor writes in and keeps it, and "Visitor's language" follows the visitor's browser ([above](#know-which-language-the-chat-uses)). |
| #82 | "Say Allo!" opens in any of the 13 languages a business can pick, and the widget's words fall back to English for a business language they aren't translated into. |
| #84 | A line under "Say Allo!" says calls are answered by an AI assistant and are recorded and transcribed, and the call says so after its greeting. A website call can send the team an email after it ([email](email.md#email-the-team-after-each-call)). |
| #174, on `releases/r2` | AUDIT-004: Turnstile's check before the receptionist answers, a daily chat limit for each business with an email to its team, and no production start on Railway without `TRUSTED_CLIENT_IP_HEADER` ([above](#stop-scripts-from-spending-a-businesss-chats)). Reliability: the loader tries a failed first session again three times, renews its session when the page wakes, comes back online or returns from the back button, times its renewal by the seconds the server gives rather than the visitor's clock, and asks for a new session when the chat finds its own turned down; streams reopen at random moments and are counted before their first wait. |
| #176, on `releases/r2` | The widget stays open on a test deployment closed with `PROTECTION_TOKEN`: the loader, the chat window, `/api/widget/` and the call's session answer without the access cookie ([close a test deployment to strangers](access-gate.md)). Nothing in the widget changed. |
| #161, on `releases/r2` | A new key's allowed origins start with the deployment's own address, and the field is labelled "Allowed origins (list of websites allowed to host a chat widget)" in all four languages ([above](#switch-it-on)). A key whose list names that address no longer passes the origin check for every website when the check isn't strict; every widget route checks strictly, so nothing changed for them. |
| #279, on `develop/r3` | The Talk button: a second snippet below the embed snippet that puts only a call button on a page ([above](#put-only-a-talk-button-on-a-page)). A website call no longer needs the business to have a phone number, as the maintainer chose on 2026-12-04, for the Talk button and the chat's call button alike. A business's public page can show the Talk button instead of the chat ([public profile](public-profile-and-qr.md#show-the-chat-or-only-the-talk-button)). |
| #280, on `develop/r3` | The call's card from the start in a page's own element (`data-layout="card"`), which a business's public page shows in place of its Talk panel; the page's placeholder stays over the frame until the frame is ready ([above](#put-only-a-talk-button-on-a-page)). |
| #281, on `develop/r3` | The Talk button shows none of the call's words and keeps none, as the maintainer asked; the chat's call keeps its captions, and the call's record its transcript. Each widget frame downloads only the code of what it shows, so the Talk button's no longer downloads the chat's ([above](#put-only-a-talk-button-on-a-page)). |
| #282, on `develop/r3` | Both widgets for phones, as the maintainer asked: the chat covers a phone's screen with its own **X** and follows the keyboard, the website's styles can't reshape the widget, the frames stay light in dark mode and use the phone's typeface, and they download about a third less, so the Talk button is ready about a second sooner on emulated phones. The Talk button waits for an idle moment, requests give up after 15 seconds, a doubled snippet shows one widget, the loader's errors never reach the website, and `/embed.js` answers 304 to a browser that has it ([above](#know-how-it-behaves-on-phones)). |
| #307, on `develop/autoresponder` | A call from the chat's **Say Allo!** shows an info package's download link as a card under the call's captions, as the maintainer chose on 2026-12-13, instead of only emailing it ([info packages](info-packages.md#show-a-link-during-a-website-call)). |
| #290, on `develop/r3` | **Settings** > **Website widget** as a table with a **New widget** dialog and a dialog per widget, Option B of the usability review, which the maintainer picked over Option A, with a drawn preview of the chat on **Look** and **Chat options**, the browser's Back closing a widget's dialog, and both codes shown at once, each with its own **Copy code** ([above](#manage-widgets-in-the-dashboard)). |

## Know the gaps

- Bots: since fork PR #174 the receptionist answers a website chat only after Turnstile's check, and starts at most the business's daily share of its chats. Nothing but rate limits stops a script from opening sessions, sending the lead form or starting calls: one script can use a business's hourly session allowance, and a business can be called for about $75 a day (only a business with a phone number until website calls stopped needing one, on `develop/r3`). Turnstile before a call, Cloudflare in front, and a per-business call concurrency cap are recommended and not built ([widget scalability](../reviews/widget-scalability-2026-10-15.md), [roadmap](../roadmap/protect-the-deployment.md)).
- The Talk button has made no real call: its tests stand in for the microphone and GPT-Live, and its browser journey only sees the button on the public page. The first call from it on a deployment that runs calls, in Chrome, Safari and Firefox, is the maintainer's to try ([open items](../project/open-items.md#test-these)). Safari and Firefox may also ask for the microphone differently in a frame from another site.
- The Talk button's frame loads on every page view of a website that has its snippet, after the page itself, while the chat's frame loads only when a visitor opens the bubble. Since fork PRs #281 and #282 it downloads only its own code, 222 KB of compressed JavaScript, and waits for a moment the phone has to spare, and the browser keeps those files for the site's next pages, but each view is still one page render on the admin, which a busy website adds to its load. A frame that loads only on a hover or a press would save that, at the cost of a delay before the call.
- Turnstile's check inside the widget's frame, on a customer's website, hasn't been tried in a real browser with real keys. Its tests use a stand-in for Turnstile. Safari and Firefox may ask visitors to tick the box more often in a frame from another site.
- Capacity: one admin process handled about 400 people chatting at once in a local test. Past that, add admin replicas, which first needs connection pooling ([scalability](../reviews/scalability-2026-10-18.md)).
- Left from the review's improvement list: stop the 45-second fallback poll, measure time to the first word, a panel-only layout, and a spending cap per website rather than per business. The loader's `ETag` came with fork PR #282.
- The phones were Chromium's emulation of a Pixel 7 and an iPhone 14 (fork PR #282). On a real iPhone, Safari may handle the keyboard, the locked page and the home indicator its own way; the chat's **X** in French, Spanish and Serbian hasn't been read by a native speaker ([open items](../project/open-items.md#test-these)).
- Left from the realtime work: hand back an overdue team request when the visitor writes, keep polling whenever live updates are down, link a website call to its widget visitor, and show who replied on Messages.
- When only the reply fails, the widget still says "Your message couldn't be sent. Please try again.", though the message was saved and the team alerted, and sending it again saves it twice.
- A real GPT-Live call through the widget on a website hasn't been run since fork PRs #18, #52, #54 and #84. `pnpm voice:eval --browser --recorded-greeting` ran on 2026-11-07 and passed 23 of 24 ([calls](calls.md#know-what-hasnt-been-tried)).
