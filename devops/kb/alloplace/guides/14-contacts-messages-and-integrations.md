# AlloPlace contacts, messages, analytics and integrations

Where calls, messages and follow-ups show up, how contacts work, what Analytics shows, and how to connect AlloPlace to Google Calendar, Zapier, Make, webhooks, the API and AI assistants.

## Where do I see new calls, messages and follow-ups?

- **Home** gathers what needs a person under **Action required**: a callback or appointment request the receptionist took on a call, a cancellation request, a website chat waiting for your team, and the count of unanswered questions. It also shows upcoming appointments and how calls and bookings in the last 30 days compare with the 30 days before.
- **Calls** lists every call with its summary, transcript and recording.
- **Messages** is the team's inbox: text threads with your number, website chats, and messages the receptionist took on calls.
- **Questions** lists what customers asked that the receptionist couldn't answer.

The app updates by itself as calls and messages come in.

Also asked as: inbox, leads, where are my messages, who called, follow up, callbacks, missed calls.

## How do contacts work?

**Contacts** lists the people your receptionist talked to. A contact is added by itself when someone calls or texts your number for the first time, calls from a browser, books an appointment, or leaves an email or phone number in a website chat. Calls and texts from the same number are grouped on one contact. Open a contact to see their whole history: calls, messages, transcripts and appointments, and to add notes.

Details come from the conversations, such as the caller's name after a call. Owners and admins can block a contact, which stops texts to them and hangs up their calls, and delete a contact that has no history. Your contacts are yours: AlloPlace doesn't sell them, share them or use them for anything else.

## Can I export my contacts or calls?

There's no export button on the **Contacts** or **Calls** screens. You can download a call's recording from its page. To copy calls, contacts and messages into your own tools, use an API key, webhooks, Zapier or Make, or a connected AI assistant, or email support@alloplace.com for help.

Also asked as: export, download contacts, CSV, spreadsheet, Excel, back up my data.

## What does the Analytics screen show?

**Analytics** turns calls, messages and bookings into charts: how busy your business is, how calls end and how customers reach you, across phone calls, browser calls, texts and website chats. Choose the dates and how to group them at the top. The cards show totals, charts over time and a comparison with the same number of days just before.

## Which tools does AlloPlace connect to?

- **Google Calendar,** on the **Integrations** screen, for booking around your events and keeping appointments in step.
- **Zapier** and **Make,** on the **Integrations** screen where AlloPlace offers them, to connect thousands of other apps without code, such as a CRM, a spreadsheet or Slack.
- **Webhooks,** from the **Webhooks** card on **Integrations**, which send events, such as a finished call or a new message, to your own systems as they happen.
- **API keys,** on **Settings** > **API keys**, which let another tool or a script work with your business, with only the access you choose. Tools such as n8n connect this way.
- **Connected apps,** on **Settings** > **Connected apps**, which lists the AI assistants an owner or admin connected to the business.

Also asked as: CRM, integrations, Zapier, Make, n8n, HubSpot, Salesforce, Slack, Google Sheets, sync leads, automation.

## How do I connect Zapier or Make?

1. On the **Integrations** screen, select **Connect** on the **Zapier** or **Make** card. If there's no card, it isn't offered yet: use webhooks and API keys instead.
2. Open AlloPlace's app in Zapier or Make, from the link in the dialog.
3. Create a key with **Create a key for Zapier** or **Create a key for Make**, and copy it. The whole key is shown only once.
4. Sign in from Zapier or Make with that key, and build your Zap or scenario, such as "When a call ends, add a row to Google Sheets".

Only owners and admins can create keys. Revoke a key on **Settings** > **API keys** to disconnect.

## What are webhooks?

A webhook sends a message to an address you choose every time something happens in AlloPlace, such as a call ending, a new message or a booking, so your own system or automation can react at once. Owners and admins add an endpoint from the **Webhooks** card on the **Integrations** screen, choose its events and copy its signing secret, which lets your system check each message came from AlloPlace. An endpoint that keeps failing is turned off, and you can get a **Webhook endpoint turned off** alert.

## What is the AlloPlace API?

The API lets software read and change your business without signing in as a person: calls, contacts, messages, appointments, knowledge, settings and more. Create a key on **Settings** > **API keys**, choose only the access it needs, such as reading calls or writing knowledge, and store it safely: its full value is shown once. Revoke it the moment you no longer need it, or if it may have leaked.

Never share an API key in an email or a chat, including with support. Anyone with the key has the access it grants.

## Can I connect AlloPlace to ChatGPT, Claude or another AI assistant?

Yes, where your AI assistant or automation tool can connect to outside apps with a secure sign-in, often called a connector. You start the connection in that app. AlloPlace then asks you to sign in and, on the **Connect an app** page, to choose the one business it may work with and tick what it may do. The assistant can then, for example, read calls and messages, look up and add contacts, book appointments or add knowledge for you. Only owners and admins can connect one. **Settings** > **Connected apps** lists the connected assistants: disconnect any you no longer use. Removing a team member also stops the apps they connected.

## What is the Preferences tab?

**Preferences** in **Settings** holds your own display choices: the **Dashboard language** (English, French, Spanish or Serbian), the theme and the time format. They change only what you see, not what the receptionist says to customers. The app writes its emails to you in your dashboard language.
