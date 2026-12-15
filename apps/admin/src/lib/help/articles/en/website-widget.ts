import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "website-widget",
  title: "Website widget",
  section: "manage",
  summary: "Put a chat with your AI receptionist on your website, or only a Talk button that calls it: create a widget, choose how it looks, what it asks and who answers it, copy its code, and choose your own alerts for website chats.",
  screenPaths: ["/settings/widget"],
  location: ["Sidebar", "Manage", "Website widget"],
  access: "Everyone on the team can open **Website widget**, see the widgets, open one to read its settings and copy its code. Only owners and admins can create, change, duplicate, pause, resume or revoke a widget: others see a widget's settings without **Save changes**. Each person sets their own website chat alerts at the bottom of the screen.",
  purpose: [
    "The website widget puts a chat button on your website. Visitors select it to chat with your AI receptionist, which answers their questions and can book appointments the way it does on calls. The widget can also ask visitors for their contact details, offer a call from the browser, and bring someone from your team into the chat when a visitor asks for a person.",
    "Each widget has its own key, its own list of allowed websites, its own look and its own settings. You add a widget to your website by pasting its code, a short line, into your pages. Make one widget for each website, or for each part of a website that needs different settings. Each widget has two codes: the **Chat widget** code puts the chat button in a corner of your pages, and the **Talk button only** code puts only a **Talk to us** button there, which calls your AI receptionist from the visitor's browser, the way **Test Call** does on your dashboard. A page takes one code or the other, not both.",
    "When the business has several AI agents, each widget names the receptionist that answers its chats and calls, so a website for one location can reach that location's receptionist. A new widget starts with the default receptionist.",
    "The bottom of the screen holds your own alerts for website chats. Each person on the team chooses theirs, and your choices never change what anyone else gets.",
  ],
  areas: [
    { name: "Your widgets", description: "A table with one row for each widget: its name, its first allowed website and how many more it has (the app's own address comes after the others), the receptionist that answers it when the business has several AI agents, its status, **Active** or **Paused**, and the date a visitor last used it. The list is read again when you come back to the screen from another tab or window, so a widget you just put on your website shows the date it was first used. Select a row to open the widget. On a smaller screen the table leaves out the date of last use, and then the receptionist, which the widget's dialog shows; on a phone or in a narrow window the widgets show as a list. The list says **No widgets yet.** until you create one, **No active or paused widgets.** once every widget has been revoked, and **Widgets are unavailable.** with **Try again** when it can't load. It shows 20 widgets at a time, with page buttons below when there are more." },
    { name: "Search and Status", description: "Shown once the business has more than one widget. **Search by name or website** finds widgets by their name or one of their websites. **Status** shows **All**, **Active** or **Paused** widgets, each with how many there are, and **Revoked** once a widget has been revoked. When no widget matches, the list says so." },
    { name: "Show revoked widgets", description: "Revoked widgets stay out of the list. This link under the list says how many there are and shows them." },
    { name: "New widget", description: "The button above the list that opens the **New widget** dialog. When creating new widgets isn't available for the business, owners and admins see the notice **New website widgets are not available yet** instead. Widgets you already have keep working, and you can still change or pause them." },
    { name: "Copy code", description: "The button on each row, which copies the widget's **Chat widget code** or its **Talk button code**, as you choose. A message at the bottom of the screen says which one was copied. A revoked widget has no code." },
    { name: "More options", description: "The button with three dots on each row. It holds **Edit**, or **View** for people who can't change widgets, **Duplicate**, **Pause** or **Resume**, and **Revoke…**. In the list on a phone or in a narrow window, it also holds the two codes." },
    { name: "Your widget is ready", description: "What the **New widget** dialog shows once the widget is created: its two codes, for the **Chat widget** and for the **Talk button only**, one under the other, each with its own **Copy code**, then **Change look and options**, which opens the widget's **Look** tab, and **Done**." },
    { name: "Widget dialog", description: "Opens when you select a widget. Its top shows the widget's name, its status, the date it was last used and its websites, and the same **More options** button as its row. Its settings are on four tabs, **General**, **Look**, **Chat options** and **Install**, and **Look** and **Chat options** show a **Preview** of the chat beside their fields. Its bottom shows **Unsaved changes** once you change something, with **Cancel** and **Save changes**. Closing it with unsaved changes asks first, with **Discard changes** and **Keep editing**, and so do your browser's Back button and leaving the page. Back closes the dialog and keeps you on this screen. The address of the page with a widget open opens that widget, to bookmark or to send to someone on your team." },
    { name: "Your alerts for website chats", description: "At the bottom of the screen: your own **Email** and **SMS** switches, the same ones as on the **Notifications** screen, and the alerts below them. While a channel is off, its column disappears and you get nothing that way. These save as soon as you change them." },
  ],
  fields: [
    {
      title: "New widget",
      description: "Only what a widget needs to work. Everything else starts at the defaults, or as another widget has it, and you change it in the widget's dialog. A click beside the dialog doesn't close it, so nothing you typed is lost: **Cancel** or Escape closes it.",
      fields: [
        { name: "Name", requirement: "optional", description: "A name your team sees in the list and on the **Public profile** screen, such as `Main website`. Visitors never see it. Up to 120 characters. Left empty, the widget takes its website's name, such as `example.com`, never the app's own address." },
        { name: "Allowed websites", requirement: "required", description: "The websites where this widget can run. Type an address, such as `example.com`, and press Enter, or paste several at once. Each becomes a tag with an **X** that removes it. Each covers every page of that website, and `https://` is added for you. An address still in the field when you save or create the widget is added too, and one that isn't a website address stops it, with the reason under the field. The field may start with the app's own address: remove it with its **X** if you don't need it." },
        { name: "Receptionist", description: "Shown when the business has several AI agents. The receptionist that answers this widget's chats and calls. It starts with the default receptionist." },
        { name: "Start from", description: "Shown once the business has a widget. **Default look and options**, or **Copy of** another widget, which gives the new widget that widget's look and chat options, and its receptionist unless you chose one. Revoked widgets come last, marked **(revoked)**. **Duplicate** in a widget's **More options** opens this dialog with that widget already chosen." },
      ],
    },
    {
      title: "General",
      description: "The first tab of a widget's dialog.",
      fields: [
        { name: "Name", requirement: "optional", description: "The same as in **New widget**. Emptied and saved, the name becomes the website's." },
        { name: "Allowed websites", description: "The same as in **New widget**. A widget can be saved with none, as a widget shown only on your public page is, and a note then says it can't show on any website." },
        { name: "Receptionist", description: "Shown when the business has several AI agents. While the receptionist chosen is paused, the default receptionist answers, and a note under the field says so. If it was archived, the default receptionist answers, and a note asks you to pick another one." },
      ],
    },
    {
      title: "Look",
      description: "How the chat button and the chat look on your website. The **Preview** beside the fields draws the chat with your changes before you save them, in the language chosen under **Language**, or in yours while it is **Visitor's language**.",
      fields: [
        { name: "Accent color", description: "The color of the chat button and of the chat's highlights. Pick it with the color circle, type its code, such as `#0f766e`, or select one of the colors beside them. A code that isn't one keeps **Save changes** from saving and says so." },
        { name: "Position at the bottom of the page", description: "Where the chat button sits on your pages: **Left**, **Center** or **Right**, the default." },
        { name: "Title", requirement: "optional", description: "The name at the top of the chat, such as `Chat with us`. Left empty, the chat shows your business name. Up to 160 characters." },
        { name: "Subtitle", requirement: "optional", description: "A short line under the title, such as `We reply within a few minutes`. Left empty, no line shows. Up to 320 characters." },
        { name: "Greeting", requirement: "optional", description: "A first message the chat shows under its welcome line before the visitor writes, such as `Hi there. How can we help?` Left empty, the chat opens with the welcome line alone. Up to 400 characters." },
        { name: "Language", description: "The language of the chat's own words, such as its buttons and notices. **Visitor's language**, the default, uses the first of the visitor's browser languages that the chat comes in. If the chat comes in none of them, it uses the business's default language from the **AI settings** screen when the chat comes in that one, and English otherwise. Choose **English**, **French**, **Spanish** or **Serbian** to always use that one. The receptionist starts replying in the chat's language and switches when the visitor writes in another language or asks for one." },
      ],
    },
    {
      title: "Chat options",
      description: "What the chat asks visitors, and whether your team can join it. The **Preview** beside them shows the **Leave your details** button, or the contact form when it is asked for first.",
      fields: [
        { name: "Ask visitors for their contact details", description: "Off to start with. When it's on, the chat shows a **Leave your details** button after the visitor's first message, which opens a form for their name, email and phone number, and the three boxes below show." },
        { name: "Require email", description: "The contact form then needs a valid email address before the visitor can send it. Visitors can still select **Skip**." },
        { name: "Require phone", description: "The contact form then needs a valid phone number before the visitor can send it. Visitors can still select **Skip**." },
        { name: "Ask before the chat starts", description: "The contact form shows as soon as the visitor opens the chat, before their first message, instead of waiting behind **Leave your details**. The visitor can fill it in, select **Skip**, or just send a message, which puts it away. While it shows, the welcome line and **Greeting** wait until the visitor sends the form or selects **Skip**." },
        { name: "Let visitors chat with your team", description: "Off to start with. During opening hours, a visitor who asks for a person gets someone from your team in the chat. Your team gets an alert and replies from **Messages**, and if nobody replies within 3 minutes, the receptionist offers to take a message." },
      ],
    },
    {
      title: "Install",
      description: "The widget's two codes, one under the other, also shown when the widget is created. Put one or the other on a page, not both.",
      fields: [
        { name: "Chat widget", description: "The code for a chat button in a corner of the page. Visitors chat with your receptionist and can call it from the chat." },
        { name: "Talk button only", description: "The code for a **Talk to us** button alone, which calls your receptionist from the visitor's browser, without the chat." },
        { name: "Copy code", description: "Each code has its own. It copies that code, and the button reads **Copied**. If your browser doesn't allow it, a message under the code says so: select the code and copy it yourself." },
      ],
    },
    {
      title: "Channels",
      description: "At the bottom of the screen. These are your own settings and save as soon as you change them. If a change can't be saved, you see \"Notification preferences were not saved.\" and can try again.",
      fields: [
        { name: "Email", description: "Receive your alerts by email, at the address you sign in with. It starts on." },
        { name: "SMS", description: "Receive your alerts by text message on your mobile phone. The first time you turn it on, it asks you to confirm your mobile number with a code or, if your number is already confirmed, to agree to alert texts. Once you've agreed in this business, it turns on and off without asking again, as long as your number stays the same. It is greyed out with \"Unavailable. This workspace has no alert SMS sender.\" when the business has no number that alert texts can be sent from." },
      ],
    },
    {
      title: "Communication",
      description: "Tick the box in the **Email** or **SMS** column to get an alert that way. Each column shows only while its channel is on. All three alerts start ticked in the **Email** column and not in the **SMS** column.",
      fields: [
        { name: "New website chat message", description: "When a visitor sends a message through your website widget. You get at most one alert per chat each day." },
        { name: "Website chat reached its daily limit", description: "When the AI receptionist has started as many new website chats as it may in one day. Until midnight UTC, new visitors' messages wait for your team in **Messages**. You get at most one alert each day." },
        { name: "Visitor asking for a person", description: "When a website visitor asks to talk with someone from your team. Reply from **Messages** within 3 minutes to join the chat." },
      ],
    },
  ],
  tasks: [
    {
      title: "Put a chat on your website",
      steps: [
        "Open **Website widget** in the sidebar and select **New widget**.",
        "Enter a **Name**, such as the website's name, or leave it empty to use the website's.",
        "In **Allowed websites**, type your website's address, such as `example.com`, and press Enter. Add every address the website uses, such as the one with `www.` too.",
        "Select **Create widget**.",
        "Under **Your widget is ready**, select **Copy code** beside **Chat widget**, then select **Done**, or **Change look and options** to set the widget's color and words first.",
        "Paste the code into every page that should show the chat, or into the place your website builder takes custom code for all pages, and publish your website.",
        "Open your website, select the chat button and send a test message. The chat shows on the **Messages** screen.",
      ],
    },
    {
      title: "Put only a Talk button on your website",
      steps: [
        "Create a widget as in **Put a chat on your website**, or use one you already have. Its **Allowed websites** must list your website.",
        "Select **Copy code** on the widget's row, then **Talk button code**. Or open the widget, select the **Install** tab and select **Copy code** beside **Talk button only**.",
        "Paste the code into every page that should show the button, in place of the chat widget's code where a page has it, and publish your website.",
        "Open your website, select **Talk to us** and allow the microphone when your browser asks. Your receptionist answers, and the call shows on the **Calls** screen.",
      ],
    },
    {
      title: "Change a widget",
      steps: [
        "Select the widget in the list.",
        "Change its settings on the **General**, **Look** and **Chat options** tabs.",
        "Select **Save changes**. A message at the bottom of the screen says the widget was saved, and the dialog closes.",
        "Your website picks up the change with the code it already has. Color and position changes can take about two minutes to show.",
      ],
    },
    {
      title: "Make a widget like another one",
      steps: [
        "Select **More options** on the widget's row, then **Duplicate**.",
        "Enter the new widget's **Name** and **Allowed websites**. **Start from** already names the widget you duplicated.",
        "Select **Create widget**. The new widget has the other widget's look and chat options, and its own code.",
      ],
    },
    {
      title: "Copy a widget's code again",
      steps: [
        "Select **Copy code** on the widget's row.",
        "Select **Chat widget code** or **Talk button code**. A message at the bottom of the screen says it was copied.",
      ],
    },
    {
      title: "Ask visitors for their contact details",
      steps: [
        "Select the widget in the list, then the **Chat options** tab.",
        "Turn on **Ask visitors for their contact details**.",
        "Tick **Require email** or **Require phone** if the form must have them, and **Ask before the chat starts** to show the form as soon as the chat opens.",
        "Select **Save changes**. Details that include an email address or phone number add the chat to a contact on the **Contacts** screen.",
      ],
    },
    {
      title: "Let visitors chat with your team",
      steps: [
        "Select the widget in the list, then the **Chat options** tab.",
        "Turn on **Let visitors chat with your team** and select **Save changes**.",
        "At the bottom of the screen, under **Communication**, make sure **Visitor asking for a person** is ticked in the **Email** or **SMS** column. Each person on the team chooses their own.",
        "When the alert comes, open the chat on the **Messages** screen and reply within 3 minutes. Otherwise the receptionist offers to take a message.",
      ],
    },
    {
      title: "Pause or resume a widget",
      steps: [
        "Select **More options** on the widget's row, then **Pause**. Its status changes to **Paused**, and the chat stops working on your website.",
        "To turn it back on, select **Resume** in the same menu.",
      ],
    },
    {
      title: "Revoke a widget",
      steps: [
        "Select **More options** on the widget's row, then **Revoke…**.",
        "Select **Revoke widget** to confirm. The widget leaves the list, and websites that use its code stop showing a working chat.",
        "Remove the code from your website, or replace it with a new widget's code. A revoked widget can't be turned back on, but **Duplicate** makes a new one with its settings.",
      ],
    },
    {
      title: "Choose who answers a widget",
      steps: [
        "Select the widget in the list. **Receptionist** shows on the **General** tab only when the business has several AI agents.",
        "Choose the receptionist in **Receptionist**.",
        "Select **Save changes**.",
      ],
    },
    {
      title: "Find a widget",
      steps: [
        "Type part of its name or one of its websites in **Search by name or website**.",
        "To see only paused widgets, choose **Paused** in **Status**. Revoked widgets show under **Show revoked widgets**.",
      ],
    },
    {
      title: "Get alerts for website chats",
      steps: [
        "At the bottom of the screen, under **Channels**, turn on **Email**, **SMS** or both.",
        "Under **Communication**, tick the alerts you want, **New website chat message**, **Website chat reached its daily limit** or **Visitor asking for a person**, in the **Email** or **SMS** column.",
        "Each change saves as soon as you make it.",
      ],
    },
  ],
  notes: [
    "Anyone can see a widget's key in your website's code. That's expected: only the websites in **Allowed websites** can run the chat, and your public page can run the widget chosen for it on the **Public profile** screen while the page is published.",
    "A website has to match one in **Allowed websites** exactly. An address with www and one without it are different, and so are http and https, so list each one your website uses.",
    "On a website with the code of a paused or revoked widget, the chat button still shows, but the chat says the widget is not available.",
    "On a phone, the open chat covers the whole screen, and the **X** at its top closes it. On a computer, it opens above the chat button, with the same **X**. The chat and the Talk button keep their light colors when a visitor's phone is in dark mode.",
    "Changes reach your website without new code. Color and position take up to about two minutes, and the other settings apply the next time a page with the chat loads.",
    "Website chats show on the **Messages** screen, where your team can read them, reply and take over. A chat closes when the visitor writes again after a day without messages.",
    "A visitor's message can be up to 1,000 characters, about 150 to 200 words. The message box takes no more: typing stops there, a longer text pasted in is cut, and a red line under the box says the limit is reached. In the contact form, a name can be up to 160 characters, an email address up to 320 and a phone number up to 32.",
    "Chatting with your team works during the opening hours set on the **AI settings** screen, or at any time when no hours are set. The visitor sees the first name of the person who joins. If your team goes quiet for 10 minutes, the receptionist answers the visitor's next message.",
    "When a visitor's contact details include an email address or phone number, the chat is added to a contact on the **Contacts** screen: a new one, or the contact that already has that email or phone number. An existing contact isn't changed by what the visitor typed. A name alone doesn't make a contact.",
    "The chat offers a call from the browser when calls from the browser are available for your account and the business has voice minutes left. The business doesn't need a phone number for it. These calls use voice minutes like phone calls do. A line under the call button says calls are answered by an AI assistant and are recorded and transcribed, unless **Tell callers about AI and recording** is turned off on the **AI settings** screen.",
    "When the business has used all the website chats its plan or packs include, chats the receptionist already answers keep getting replies, but it doesn't answer new ones, and those visitors are told your team will reply. Their messages still reach **Messages** and still send alerts.",
    "In one day, the receptionist starts at most a quarter of the website chats your plan or packs include, and never fewer than 10, so a program sending messages through your widget can't use them all at once. Past that, new visitors are told your team will reply, their messages still reach **Messages**, and chats the receptionist already answers keep getting replies. It starts again at midnight UTC.",
    "The Talk button uses the same widget as the chat: its color, position and language, its **Allowed websites** and its **Receptionist**. Its calls use voice minutes like the chat's calls do, and the business doesn't need a phone number for them.",
    "A Talk button call shows its card in the button's place, with the receptionist's aura and **Hang up**, but none of the call's words: the Talk button is only for talking. The call's whole transcript is on the **Calls** screen, as for any call. When the call ends, the button comes back.",
    "Before the receptionist answers, the chat quietly checks that the visitor is a person and not a program. Most visitors never notice it. Now and then it asks them to tick a box above the message field.",
    "With several AI agents, the widget's receptionist answers chats on your website. Your business page is answered by the default receptionist, and choosing another one under **You're talking to** opens that receptionist's own page, where it answers. A widget's **Greeting** shows only when the widget's own receptionist answers.",
    "This screen is also the **Website widget** tab in **Settings**.",
  ],
  troubleshooting: [
    {
      question: "The chat button doesn't show on my website. What can I check?",
      answer: "Check that the code is on the page and that your website builder published the change, then reload the live page rather than a preview. The button shows wherever the code is, even when the website isn't in **Allowed websites** or the widget is paused or revoked: those problems show inside the chat once it's opened.",
    },
    {
      question: "The chat says \"This website is not authorized to load this widget.\" Why?",
      answer: "The website's address isn't in the widget's **Allowed websites**, or it's listed differently, such as without www or with http instead of https. Add the exact address your browser shows, select **Save changes** and reload your website.",
    },
    {
      question: "The chat says \"This widget is not available.\" Why?",
      answer: "The widget is paused or revoked. Select **Resume** in a paused widget's **More options** to turn it back on. A revoked widget can't be turned back on, so create a new widget, or duplicate the revoked one, and replace the code on your website.",
    },
    {
      question: "The chat says \"The widget could not be loaded.\" or \"Your message couldn't be sent. Please try again.\" What can I check?",
      answer: "The chat couldn't start or send just then. Reload the page and try again in a moment. If it keeps happening, check that the widget is **Active** in the list, and if the chat shows an **Error ID**, give it to support.",
    },
    {
      question: "Why don't I see New widget?",
      answer: "Only owners and admins can create widgets. If you are one, creating new widgets isn't available for the business right now, and a notice says so above the list. The widgets you already have keep working, and you can still change, pause or revoke them.",
    },
    {
      question: "Why can't I change a widget?",
      answer: "Only owners and admins can change widgets, so the widget's dialog shows its settings to read and a note that says so. Ask an owner or admin of the business to make the change, or to change your role on the **Team** screen. A revoked widget can't be changed by anyone.",
    },
    {
      question: "Why doesn't the chat offer a call?",
      answer: "The call button shows only when calls from the browser are available for your account and the business has voice minutes left. Check your minutes on the **Usage** screen. The business doesn't need a phone number for it.",
    },
    {
      question: "The Talk button says \"Calls aren't available right now. Please try again later.\" Why?",
      answer: "Calls from the browser aren't available for your account just now, or the business has used its voice minutes. Check your minutes on the **Usage** screen. The button shows wherever its code is, so it can show even then.",
    },
    {
      question: "The Talk button says \"Microphone access was blocked. Allow it for this page to talk with us.\" What can visitors do?",
      answer: "The browser was told not to let the page use the microphone. The visitor allows it in the browser's settings for the website, usually from the icon beside its address, then selects **Call again**.",
    },
    {
      question: "A visitor asked for a person, but nobody from the team joined. Why?",
      answer: "Check that **Let visitors chat with your team** is on in the widget's **Chat options** and that the visitor asked during your opening hours. Only people who ticked **Visitor asking for a person** get an alert, and they have 3 minutes to reply from **Messages** before the receptionist offers to take a message.",
    },
    {
      question: "Visitors see \"This month's chat session limit has been reached.\" What does it mean?",
      answer: "The business has used all the website chats its plan or packs include, so the receptionist isn't answering more of them. Visitors' messages still reach **Messages**, so reply from there. On a plan, website chats start again on the first day of each month, with the other allowances, and with packs they last until each pack ends. Neither the **Usage** screen nor **What's included** on the **Plan** screen lists website chats.",
    },
    {
      question: "Visitors see \"Today's chat limit has been reached.\" What does it mean?",
      answer: "The receptionist has started as many new website chats today as it may in one day, a quarter of the chats your plan or packs include, and at least 10. Visitors' messages still reach **Messages**, so reply from there, and people who ticked **Website chat reached its daily limit** got an alert. It starts again at midnight UTC. If today wasn't unusually busy, someone may be sending messages through your widget with a program.",
    },
    {
      question: "A visitor saw \"Your browser couldn't be checked, so the message wasn't sent.\" What can they do?",
      answer: "The chat couldn't finish its check that the visitor is a person, as can happen with some privacy extensions or a weak connection. Their message stays in the box, so they can send it again, or reload the page and try once more. If many visitors see it, contact support.",
    },
    {
      question: "A widget's Install tab has a note instead of its code. Why?",
      answer: "Widgets created before codes were kept can't show theirs, and their row has no **Copy code**. The code already on your website keeps working. To get a code you can copy at any time, create a new widget and use its code instead.",
    },
    {
      question: "Allowed websites says an address isn't a website address. What do I type?",
      answer: "Type the address as your browser shows it, such as `example.com` or `https://www.example.com`, one at a time or separated by commas. An email address, a word without a dot, or an address with spaces isn't one.",
    },
    {
      question: "Saving says \"That receptionist was archived. Refresh the page and pick another one.\" What do I do?",
      answer: "Someone archived the receptionist you picked after the screen loaded. Reload the page, choose another one in **Receptionist** and select **Save changes**.",
    },
    {
      question: "Saving says \"That isn't there any more. Refresh the page.\" Why?",
      answer: "Someone revoked or removed the widget after the screen loaded. Reload the page to see the widgets as they are now.",
    },
    {
      question: "The list says \"Widgets are unavailable.\" What can I do?",
      answer: "The widgets couldn't load. Select **Try again** or reload the page. If it keeps happening, check your connection and try again later.",
    },
  ],
  related: ["public-profile", "qr-code", "messages", "notifications", "contacts", "ai-agents", "ai-settings", "phone-number", "usage", "plan"],
  keywords: ["chat widget", "website chat", "live chat", "web chat", "embed code", "widget code", "widget key", "chat button", "allowed websites", "allowed origins", "lead form", "contact form", "install chat on website", "talk to a person", "chat alerts", "pause widget", "revoke widget", "duplicate widget", "talk button", "call button", "call from website", "web call"],
};

export default article;
