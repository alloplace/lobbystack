# Translate the team's replies into the visitor's language

Since [translations](../features/translations.md), a team that reads English can follow a visitor who writes in Spanish, but the replies it types on **Messages** reach the visitor as typed. The research of 2026-11-30 left translating them for later, and the maintainer agreed the same day ([decision 7](../project/decisions.md)), so the first build translates one way only.

- **Status:** ready when needed, when a business that takes over chats in another language asks for it.
- **Effort:** about 3 days, the research's estimate. It wasn't designed in detail, so the sketch below is from the code as built and needs checking before planning on it.

## Know what it would do

- **The visitor's language:** the `source_locale` of the visitor's latest message that has one, which translations already save on each message.
- **Before sending:** when that language isn't the business's translation language, the reply box offers to send in the visitor's language, and shows the translation before it goes. A reply that can't be translated, as when the model fails, is sent as typed only if the team member chooses to.
- **What is kept:** the message keeps what the visitor received as its body, and what the team member typed beside it, so the thread shows the typed words under the sent ones. The bubble then says the sent words are the AI's, not the typed ones, which `TranslationBubble` doesn't do yet.
- **Where:** the reply sent from **Messages** (`POST /api/messages`, `appendMessage`), for website chats and texts. The receptionist's own replies already answer in the visitor's language, so they don't need it.

## Know what to watch

- **Texts cost more in some languages:** a text with an accent such as `á` goes in 70-character segments instead of 160, so a translated reply can take more segments than the typed one, each billed by Twilio.
- **The reply waits for the model,** a second or two, before it goes.
- **A mistranslated reply reaches a customer,** unlike a translation the team only reads, so the preview matters more than the speed.
