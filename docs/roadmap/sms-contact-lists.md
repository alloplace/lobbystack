# Send texts to a list of contacts

A business can't text its contacts first today, one at a time or as a list. This page sketches how it could. It was written on 2026-12-13, when the maintainer asked what it would take to send texts to a list of contacts, and checked against `develop/autoresponder` at `9a99c5e2`. Nothing is built. It shares its rules with [letting the receptionist answer texts](sms-ai-replies.md), and [texts the business starts](../research/sms-ai-replies-rules.md#know-the-rules-for-texts-the-business-starts) has the research behind them.

- **Status:** not started; a sketch waiting on the 8 decisions below. A full design, as for [replies](sms-ai-replies-design.md), follows once they're answered.
- **Effort:** 4 to 6 developer days for phase A, a notice to the people booked on a day; 10 to 15 for phase B, announcements to contacts who opted in; 10 to 15 for phase C, US phones, imports and toll-free verification, plus weeks of carrier review.
- **Why now:** the maintainer asked on 2026-12-13, beside the review of AI replies to texts.

## Know what the app does today

- **Contacts** (`apps/admin/src/components/live-contacts-surface.tsx`) searches, shows the blocked ones, blocks, unblocks and deletes. It can't select contacts or text them. Contacts have no tags or groups: a contact is a name, a phone, an email, a time zone, a language, its text consent and a block.
- **A contact's page** shows its text consent, where it came from and when, and **Send a package**, by email. It has no **Send text**.
- **Messages** only replies. The dashboard's `POST /api/messages` needs a `conversationId`, so the team texts someone only from a conversation already in **Messages**, one at a time. The v1 API and the CLI send no text.
- **The texts the app starts itself** are alerts to the team, appointment confirmations and reminders, and phone codes. Appointment texts go only to contacts whose `sms_consent_status` is `subscribed`. A contact gets there by saying yes on a call when the receptionist asks about appointment texts (`recordTextPreference`, consent event `reminder_consent_granted`), by texting START, by a booking through the API or MCP for a business with a number of its own, or, on `develop/sms`, by saying yes by text when the receptionist asks after a booking (fork PR #353, source `assistant:text_preference`). So `subscribed` means yes to appointment texts, and nothing more.
- **Reach** (`loadSmsReachInTransaction`, `packages/domain/src/server/sms.ts`) lets a team reply reach a contact with no consent, or one who declined, when they texted in that conversation. That is right for a reply and wrong for a list: a list checks consent of its own, never reach alone.
- **The shared sender,** `TWILIO_ALERT_SMS_FROM`, is one toll-free number for every cloud business without a number of its own. Its toll-free verification covers appointment texts, with consent the receptionist collects on calls (`packages/domain/src/server/publicApi/operations.ts`), so it never sends announcements.
- **Toll-free numbers:** the number chooser can buy one for a business, but nothing verifies it with Twilio for texting.

So no list can be texted from LobbyStack today. Sending one from Twilio's console or another tool skips the opt-outs only LobbyStack knows about, such as a plain "please stop", and the texts never show in **Messages**.

## Know the rules

- **Consent depends on what the text says.**
  - A notice about an appointment someone booked, such as a closure or a delay, needs no consent under Canada's anti-spam law, CASL, but it still names the business and offers a way out, as appointment texts already do with "Reply STOP to opt out". In the US it needs consent to informational texts, which `subscribed` gives for appointment texts.
  - An announcement or an offer is a commercial message. CASL needs express consent, or implied consent for 2 years after a purchase or 6 months after an inquiry. The US needs express written consent for marketing texts, and Florida, Oklahoma, Maryland and Washington add rules of their own. Carriers expect an express opt-in for marketing on every kind of number. A request for consent must stand apart from terms and conditions, and a box ticked in advance isn't consent ([CRTC](https://crtc.gc.ca/eng/archive/2012/2012-548.htm)).
- **Every commercial text names the business and offers a way out:** its name, its mailing address and a way to reach it, and an unsubscribe that works for 60 days and is honoured within 10 business days. In a text they may sit on a web page behind a link set out clearly in the text ([the research](../research/sms-ai-replies-rules.md#text-a-list-from-a-canadian-number)). The business's public page shows its address, phone, email and website once it's published with an address, so it can be that page.
- **Hours:** in the US, sales texts only from 8 a.m. to 9 p.m. in the recipient's time, and in Florida and Oklahoma from 8 a.m. to 8 p.m. and 3 a day on one subject. Canada sets no hours, but Twilio asks for daytime.
- **The number matters more for a list than for a reply.** In Canada a local number isn't a sanctioned channel for a business's bulk texts: carriers filter them, one carrier platform calls such traffic best effort at about 50 segments a minute per number, and Twilio names short codes and toll-free numbers as the permitted channels. Canada's new registration for local numbers may change that, but no enforcement date was found on 2026-12-13. A verified toll-free number reaches both countries at 3 segments a second; verifying it is free, takes 3 to 5 business days, and needs the business's registration number and its privacy and terms pages. US phones need a marketing use in each business's A2P 10DLC campaign, or in its toll-free verification.
- **The platform shares the risk.** The CRTC counts software developers among those who can be liable for helping a violation, and T-Mobile fines $10,000 for each content violation. So LobbyStack enforces consent, opt-outs and hours itself rather than leaving them to each business.

## Sketch it in three phases

### Phase A: tell the people booked on a day

About 4 to 6 developer days.

- **Where:** **Appointments**, with **Text the people booked** for a day or a range of days, for owners and admins.
- **What:** a short notice the business writes, such as a closure or a delay, with the business's name in front and the opt-out line every appointment text ends with (`SMS_OPT_OUT_FOOTER`, in the contact's language). A preview shows the segments and the cost. The dialog says notices are about the appointment only, with no offers.
- **Who:** contacts with an appointment in those days, a phone, `subscribed`, and not blocked or opted out. The dialog lists who is left out, and why, before anything goes.
- **How:** each text is an appointment notification, so it goes through today's notification path: the sender appointment texts use (`resolveSmsSender`), the consent check, and the plan's texts on `alert_sms_segments`, reserved for the whole list at once. A list larger than the texts left on Free or a pack is refused before it starts. The texts are spread to at most 20 a minute per number, and a notice sent between 9 p.m. and 8 a.m. in the business's time zone waits until 8 a.m.
- **Records:** who sent what, when and to how many, and each recipient's status, shown on the appointment and in a short report.

### Phase B: announcements to contacts who opted in

About 10 to 15 developer days.

- **A consent of its own:** announcements need their own yes, kept apart from appointment texts. Each contact gets an `announcements` consent with its status, source, the words they agreed to, the time and the evidence, and an opt-out of its own. STOP still stops every text from the business.
- **Ways to say yes:**
  - texting JOIN to the business's number, answered by a confirmation that names the business, says what they'll get and how often, and how to stop;
  - a sign-up box on the business's public page, never ticked in advance, confirmed by a text the person answers YES to;
  - later, the receptionist asking on a call, as it asks about appointment texts today.
- **Write and send:** an owner or admin writes the text and picks everyone who said yes, or some of them: by language, by last visit or service, or by hand on **Contacts**. Before sending they see the segments, the cost, the texts left, and everyone left out with the reason. Every text ends with the business's name, "Reply STOP to opt out" and a link to its public page, which must be published with a mailing address first.
- **The send:** a job sends the list from the business's own number, never the shared sender, at most 20 a minute, between 9 a.m. and 8 p.m. in the recipient's time zone (the contact's, else the business's), at most 4 announcements a month to one contact, and at most 500 texts a day per business. Each text is saved in the contact's text conversation, so replies land in **Messages**, where the receptionist answers them if [replies](sms-ai-replies.md) are on.
- **Canadian phones only,** since US phones need phase C.
- **Records:** who sent what, the consent each recipient gave, and each text's status, kept as long as the contact.

### Phase C: US phones, imports and toll-free numbers

About 10 to 15 developer days, plus weeks of carrier review.

- Each business's A2P 10DLC campaign with a marketing use, through Twilio's flow for software companies, shared with phase 3 of [replies](sms-ai-replies.md#follow-the-plan).
- Verifying a business's own toll-free number through Twilio's API, for lists larger than a local number carries well.
- Importing contacts with their consent from a file: the date, the source and the words they agreed to, and the business's statement that it holds that consent.
- The US hours and state rules: 8 a.m. to 9 p.m. in the recipient's time, Florida's and Oklahoma's 8 to 8 and 3 a day, and express written consent for marketing.

## Keep what works today

- **Off by default:** `SMS_LISTS_ENABLED` on the admin and the worker, off unless `true`. With it off, nothing new shows and nothing new sends.
- **Today's texts take today's paths:** alerts, appointment confirmations and reminders, phone codes and replies from **Messages**. Phase A adds one kind of appointment notification and phase B one consent, and neither changes the existing ones.
- **STOP stops everything,** as today, and the missing opt-out words of [replies' phase 0](sms-ai-replies.md#follow-the-plan) come first.

## Decide these

| # | Question | Recommended |
| --- | --- | --- |
| 1 | What are list texts for first? | A notice to the people booked on a day (phase A), then announcements to contacts who opted in (phase B) |
| 2 | Which consent counts? | Appointment-text consent for appointment notices, and a new opt-in for announcements, kept apart and never ticked in advance. Implied consent from past purchases isn't used: it needs purchase dates, it runs out, and US carriers don't accept it |
| 3 | Which number sends? | Notices: the sender appointment texts use, the shared one only once the operator confirms in Twilio's console that its verified use covers appointment notices. Announcements: the business's own Canadian number, up to 500 texts a day; for more, its own verified toll-free number in phase C |
| 4 | How are list texts paid for? | On the plan's texts, as alerts, appointment texts and replies are, reserved for the whole list before it starts; Free and the packs can't go past what's left. Review the 2-cent overage first, as for replies |
| 5 | Who may send? | Owners and admins |
| 6 | Which hours and caps? | Notices held from 9 p.m. to 8 a.m. in the business's time. Announcements from 9 a.m. to 8 p.m. in the recipient's time, 4 a month per contact, and 500 texts a day per business |
| 7 | What needs a lawyer or a policy change? | Before phase B, a lawyer's read of the opt-in words, the confirmation text and the footer, and the deployment's privacy and terms pages, which toll-free verification asks for anyway |
| 8 | Where does it merge? | Into `develop/r3` behind `SMS_LISTS_ENABLED`, after phase 0 of [replies](sms-ai-replies.md#follow-the-plan) |

## Get ready before it's built

- Answer the decisions above.
- Check each Canadian number's **Canada 10DLC registration** in Twilio's console, which today's texts need too once it's enforced ([open items](../project/open-items.md#do-these-on-the-deployments), item 24).
- Don't text lists from Twilio's console meanwhile: it skips the opt-outs only LobbyStack knows about.
- For announcements, ask each business to publish its public page with a mailing address, and line up the lawyer's read.
