import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "info-packages",
  title: "Autoresponders",
  section: "agent",
  summary: "Keep packages of files and links your receptionists email, or give as a link in a website chat or text, fill in the sending settings, follow every email and link in the Sent log, and send the packages callers didn't get.",
  screenPaths: ["/agent/packages", "/agent/packages/sent"],
  location: ["Sidebar", "Agent", "Autoresponders"],
  access: "Everyone on the team can see the packages, the sending settings and the Sent log. Only owners and admins can add, switch on, pause, archive, restore or delete a package, change the sending settings or resume sending. Everyone but viewers can send a package again, turn a link off, send or dismiss a request that wasn't sent, and send a package from a contact's or a call's page.",
  purpose: [
    "**Autoresponders** is where your info packages are kept. An info package is a set of files and links, such as a price list, a brochure or a move-in guide, with an email of your own words. When a caller or a website visitor asks for something a package covers, the receptionist offers it, confirms the person's email address, and the package arrives within minutes with a button that opens a page to download the files. In the website chat, and on a call from the chat's call button, the receptionist shows the package's download link right in the chat window instead, and emails it only when the person asks for an email. Where the app lets your receptionist answer texts and **Answer texts** is on, someone who asks for a package by text gets its download link at the end of the receptionist's reply in the same way.",
    "Each package says when to offer it in one line, and which receptionists offer it. The receptionist only sends a package you made, to an address the person confirmed. When a chat visitor or someone texting asks for an email, it repeats the typed address and asks whether it's right. On a call it asks the caller to spell the address and reads it back, letter by letter before the @, before it sends.",
    "This screen lists your packages with what each is doing, and holds the **Sending settings** every package email goes out under. **Sent** lists every package email, and every download link a website chat or call showed or a text gave.",
    "When a caller asks for a package and doesn't get it, most often because the address wasn't clear on the line, the call's summary leaves a request **Waiting for the team** on the **Sent** tab and on the call's page, with the address heard on the call if there was one. Someone on the team checks the address with the caller and sends it, or dismisses it. Anyone but viewers can also send a package by hand with **Send a package** on a contact's or a call's page.",
  ],
  areas: [
    { name: "Packages and Sent", description: "The two views at the top. **Packages** shows the library and the sending settings; **Sent** shows every package email. A number beside **Sent** counts the requests waiting for the team." },
    { name: "Plan line", description: "Under the introduction: how many packages the business keeps, how much room its files use and how many package emails went out this month, each against what your plan allows. A plan without info packages says so instead." },
    { name: "Show", description: "Chooses which packages the list shows: **Packages in use**, the ones that aren't archived, or **Archived packages**." },
    { name: "New package", description: "Opens the form for a new package. Only owners and admins see this button, and only on a plan that includes info packages." },
    { name: "Packages table", description: "One row for each package, the newest first. **Package** shows its name, which opens it, and its \"When to offer\" line. **Status** shows **Draft**, **On**, **Paused** or **Archived**. **Offered by** shows **Every receptionist** or the receptionists chosen. **Files and links** counts its items, and **Sent this month** its emails this month, tests aside." },
    { name: "More options", description: "The menu at the end of each row, for owners and admins: **Edit**, **Switch on** or **Pause**, **Archive**, and **Delete** for a package that never had an email. An archived package's menu has **Restore**, and **Delete** when it never had an email." },
    { name: "Sending settings", description: "The card under the table. Every package email goes out under these settings, and no package can be switched on or sent until the sender name, reply-to email and mailing address are filled in and saved. Those three have a red asterisk after their names. Until they are saved, a note at the top of the screen says so and links down to the card. **Save settings** saves nothing while any of the three is empty: it marks each one left empty in red and takes you to the first. The suggested sender name and mailing address count only once you save them. When package emails are paused, the card says why: more than 5% of the emails from the last 30 days bounced, or 2 from the last 7 days were marked as spam. Owners and admins see **Resume sending** there." },
    { name: "Sent log", description: "Under **Sent**: one row for each package email, the newest first. **Sent** is when it was sent, **Package** which package, **To** the address it went to, or **Shown in the chat** for a download link a website chat or call showed and **Sent by text** for one the receptionist texted, **From** where it was asked for, a call (which opens the call), a chat on your website, a text or the dashboard, and how, **Status** whether it was queued, sent, delivered, bounced, marked as spam, not sent because the address unsubscribed or bounced before, or failed, and **Downloads** how many times its files were downloaded. Hold the pointer over **Bounced** to see whether the address doesn't take mail or the mailbox turned the email away for now. The menu at the end of a row has **Send again**, except for a test or a link a chat or text gave, and **Turn link off** while the link works. A download link a website chat or call showed, or a text gave, is **Link shared**. A package a caller asked for and didn't get shows **Waiting for the team**, with the address heard on the call marked **Heard on the call, not checked**, or **No address yet**; its menu has **Send** and **Dismiss**. **Show more** under the table loads older emails." },
    { name: "Show, on Sent", description: "Above the Sent log: **Every email, link and request**, only the requests **Waiting for the team**, with how many there are, or only the **Links shared in chats and calls**, called **Links shared in chats, calls and texts** where the app lets your receptionist answer texts." },
    { name: "Export CSV, on Sent", description: "Beside **Show**: saves the rows the log shows, under the choice in **Show**, as a CSV file a spreadsheet opens, with one row for each email or request. Its dates are in the business's time zone, with a copy in UTC. It is greyed out while the log is empty, and everyone on the team can use it." },
    { name: "Send a package", description: "A button at the top of a contact's page and a call's page, for everyone but viewers. It opens a form to send any package that is on to an address you checked with the person." },
  ],
  fields: [
    {
      title: "New package",
      description: "The form that opens from **New package**. A red asterisk after a name marks a required field.",
      fields: [
        { name: "Name", requirement: "required", description: "What callers and visitors hear and read, such as \"Move-in package\". Up to 80 characters, and not the name of another package in use." },
        { name: "When to offer", requirement: "optional", description: "One line on when the receptionist offers the package, such as \"when someone asks about move-in day, the elevator or building rules\". Up to 300 characters." },
      ],
    },
    {
      title: "Send a package",
      description: "The form that opens from **Send a package** on a contact's or a call's page, or from **Send** on a request. A red asterisk after a name marks a required field.",
      fields: [
        { name: "Package", requirement: "required", description: "A package that is on. A request already names its package, so its form has no choice." },
        { name: "Email address", requirement: "required", description: "Where the package goes. It starts as the contact's email, or the address heard on the call. Check it with the person first: a misheard address bounces." },
        { name: "First name", requirement: "optional", description: "The name the email greets the person by: one or two words of letters, with a space, hyphen or apostrophe between them. Leave it empty for no name." },
      ],
    },
    {
      title: "Sending settings",
      fields: [
        { name: "Sender name", requirement: "required", description: "The name package emails come from, followed by \"via\" and the app's name. It starts as the business's name." },
        { name: "Reply-to email", requirement: "required", description: "The inbox that gets replies to a package email." },
        { name: "Mailing address", requirement: "required", description: "Shown at the bottom of every package email, as anti-spam law asks. It starts as the address on your public page, if you have one." },
        { name: "Contact line", requirement: "optional", description: "A phone number, email or website people can reach the business at, shown beside the mailing address." },
        { name: "Privacy policy link", requirement: "optional", description: "An address that starts with `https://`, linked from the email and the download page." },
      ],
    },
  ],
  tasks: [
    {
      title: "Get ready to send packages",
      steps: [
        "Open **Autoresponders** in the sidebar.",
        "In **Sending settings**, check the **Sender name**, enter a **Reply-to email** and the **Mailing address**, and select **Save settings**.",
      ],
    },
    {
      title: "Add a package",
      steps: [
        "Select **New package**.",
        "Enter a **Name** and a **When to offer** line, and select **Add package**.",
        "The package opens as a draft that no receptionist offers. Add its files and links and its email there, then select **Switch on**.",
      ],
    },
    {
      title: "Pause a package",
      steps: [
        "Open **More options** at the end of the package's row and select **Pause**.",
        "Receptionists stop offering it. To offer it again, select **Switch on** in the same menu.",
      ],
    },
    {
      title: "Archive a package you no longer offer",
      steps: [
        "Open **More options** at the end of the package's row and select **Archive**.",
        "Confirm with **Archive**. Links already emailed keep working until they expire.",
      ],
    },
    {
      title: "Send a package again",
      steps: [
        "Select **Sent** at the top of the screen.",
        "Open **More options** at the end of the email's row and select **Send again**. The person gets a new email with a new link.",
      ],
    },
    {
      title: "Send a package a caller asked for and didn't get",
      steps: [
        "Select **Sent** at the top of the screen. To see only the requests, choose **Waiting for the team** under **Show**.",
        "Open **More options** at the end of the request's row and select **Send**. On the call's page, select **Send** beside the package instead.",
        "Check the **Email address** with the caller, correct it if needed, and select **Send**. The request becomes the team's package email.",
      ],
    },
    {
      title: "Dismiss a request",
      steps: [
        "Select **Sent** at the top of the screen.",
        "Open **More options** at the end of the request's row and select **Dismiss**, then confirm with **Dismiss**. Nothing is sent.",
      ],
    },
    {
      title: "Send a package from a contact or a call",
      steps: [
        "Open the contact's page from **Contacts**, or the call's page from **Calls**, and select **Send a package** at the top.",
        "Choose the **Package**, check the **Email address** and the **First name**, and select **Send**.",
      ],
    },
    {
      title: "Save the Sent log as a spreadsheet",
      steps: [
        "Select **Sent** at the top of the screen. To save only the requests, choose **Waiting for the team** under **Show**.",
        "Select **Export CSV**. The file, named for what it holds and the day, such as `package-emails-2026-12-07.csv`, holds the newest 20,000 rows at most.",
      ],
    },
    {
      title: "Stop a link from working",
      steps: [
        "Select **Sent** at the top of the screen.",
        "Open **More options** at the end of the email's row, or the row of a link a chat or call showed or a text gave, and select **Turn link off**. The download page then says the link no longer works.",
      ],
    },
    {
      title: "Resume sending after a pause",
      steps: [
        "Select **Sent** at the top of the screen and look over the emails marked **Bounced** or **Marked as spam**. An address that bounced was often misheard or mistyped, and a spam mark means someone didn't expect the email.",
        "If a package goes out when nobody asked for it, change its **When to offer** line or pause it.",
        "Select **Packages** at the top of the screen and, under **Sending settings**, select **Resume sending**. Package emails go out again, and the bounces and spam marks that count toward a pause start again from that moment.",
      ],
    },
  ],
  notes: [
    "Your plan sets how many packages the business keeps, the room for their files and how many package emails go out each month, and **Settings** > **Usage** shows the month's package emails too. Archived packages don't count, and neither do test emails or emails that weren't sent. In any 24 hours, the business can send a quarter of the month's emails. When either limit is reached, the receptionist offers to take a message instead, and the team gets an alert at most once a day.",
    "A package that was ever sent can't be deleted, only archived, so its sends stay in the Sent log. Deleting a package that was never sent takes its waiting requests with it.",
    "When a call, a chat or a contact is deleted, its package emails leave the Sent log together with the address they went to, and their links stop working. They still count toward the limits and your plan's package emails, and one that hadn't gone out yet isn't sent.",
    "Send a package by hand only to someone who asked for it: the email tells them it came at their request.",
    "A request waiting for the team counts toward no limit and none of your plan's emails until someone sends it. A package the team sends, by hand or from a request, goes under the same limits as the receptionist's, except that it goes at once, where the receptionist waits 30 seconds after the last email of the same package to the same address, and its email counts in the month's package emails.",
    "A call, chat or text conversation emails two packages at most, and a website visitor can ask for five package emails an hour, in chats and website calls together. The same address gets at most four package emails a day from the business, so a person whose email was deleted, went to spam or never came can have the package sent again up to three more times. A call, chat or text conversation sends a package again only to the address it first went to. A person's texts stay one conversation for as long as they keep texting, so the team sends any further package by hand. A person who unsubscribes gets no more packages from the business, and an address whose emails bounce or are marked as spam gets none from any business.",
    "Every package email names the business, shows the mailing address and has an unsubscribe link.",
    "In the website chat, a package's download link shows under the receptionist's reply as a card that opens the download page. It isn't an email, so it counts toward none of the limits on package emails and none of your plan's emails, and a visitor can have 10 links shown an hour. Asking again in the same chat shows the same link, which works again for the package's days if it had expired, unless someone turned it off. On a call from the chat's call button, the receptionist says the link is in the chat window, and it shows there as the same card under the call's words, counted toward the same 10 links an hour. A package whose **Share a download link in website chats** is off goes by email only, and phone calls and calls from a Talk button always email.",
    "Where the app lets your receptionist answer texts and **Answer texts** is on in **AI settings**, a package someone asks for by text comes as its download link at the end of the receptionist's reply: a line with the package's name and the link to its download page. It isn't an email, so it counts toward none of the limits on package emails and none of your plan's emails; it goes with one of the receptionist's replies, under the limits on its replies to texts. Asking again in the same conversation gives the same link, which works again for the package's days if it had expired, unless someone turned it off. When the person asks for an email instead, the receptionist repeats the address they typed and asks whether it's right before it sends. A package whose **Share a download link in website chats and texts** is off goes by email only. The download page of a text's link that expired or was turned off asks the person to reply to the text.",
    "The Sent log keeps each email for 30 days on the free plan and for a year on paid plans. After that the email leaves the log, but an address that unsubscribed, bounced or marked an email as spam stays blocked.",
    "Sending pauses for the whole business when more than 5% of the package emails from the last 30 days bounced because the address doesn't take mail, once at least 20 went out, or when 2 emails from the last 7 days were marked as spam. Test emails don't count. The team gets the **Info package emails paused or at their limit** alert, which each person chooses on the **Notifications** tab, and nothing more is sent until an owner or admin selects **Resume sending**.",
    "**Delivered**, **Bounced** and **Marked as spam** come from the email service once the person's mail server answers, which can take from seconds to a few days. Where the app doesn't hear back from the email service, emails stay at **Sent**.",
    "Your own systems can read the packages and the Sent log, and send a package as your team does, through the app's API with a key that has the **Info packages** access on **Settings** > **API keys**. A webhook endpoint can also be told each time a package email goes out.",
  ],
  troubleshooting: [
    {
      question: "Why isn't Autoresponders in the sidebar?",
      answer: "Autoresponders shows only where the app offers info packages. Where it doesn't, nobody on the team has the **Autoresponders** link or its screens, whatever their role. Where it does, the link is the last one under **Agent**.",
    },
    {
      question: "Why can't I see the New package button?",
      answer: "Only owners and admins can add packages, and only on a plan that includes them. The plan line under the introduction says when yours doesn't.",
    },
    {
      question: "Why does Switch on fail?",
      answer: "A package needs an email subject, at least one file or link, at least one receptionist when it is for chosen receptionists, and the sending settings filled in and saved. Open the package and select **Switch on**: a red box at the top lists what it still needs, and each field to fix is marked in red. When the note at the top of this screen says the sending settings need filling in, fill in and save the **Sending settings** first.",
    },
    {
      question: "Why didn't the receptionist offer a package?",
      answer: "It offers a package when the conversation matches the package's **When to offer** line, the package is on and offered by that receptionist, the sending settings are filled in, package emails aren't paused, and your plan includes them. It offers none on a survey call or chat. A call or chat that started before a change offers what it had when it started.",
    },
    {
      question: "Where do I see the package emails from one call?",
      answer: "On the call's page, under **Call events**: each package, the address it went to and whether it arrived, and each package the caller asked for and didn't get, with **Send**. **Open the Sent tab** opens every package email.",
    },
    {
      question: "Why is a request waiting for the team?",
      answer: "The caller asked for a package and the receptionist didn't email it, most often because the address wasn't clear on the line. The address the receptionist heard, if any, was never confirmed: check it with the caller before you select **Send**. A request that isn't needed any more can be dismissed.",
    },
    {
      question: "Why can't I see Send a package?",
      answer: "Viewers can't send packages, and the button shows only where the app offers info packages. To send from a request, use **Send** on the **Sent** tab or the call's page.",
    },
    {
      question: "Can a person get a package again?",
      answer: "Yes. When the email was deleted, went to spam or never came, the person can ask the receptionist for it again, in the same call or chat or a later one, and it goes to the same address once they confirm it, up to three more times a day. A request made again within 30 seconds is taken for the same one, so the receptionist says the email is on its way instead. You can also select **Send again** on the email's row.",
    },
    {
      question: "A package email says Not sent: unsubscribed. What happened?",
      answer: "The person used the unsubscribe link in an earlier package email from the business, so no more packages go to that address.",
    },
    {
      question: "Why did Send again fail?",
      answer: "The message says why: the address unsubscribed, or its emails bounced; the person already got four package emails today; your plan's package emails for the month are used up; or package emails are paused for the business.",
    },
    {
      question: "A package email says Bounced. What happened?",
      answer: "The person's mail server turned the email away. Hold the pointer over **Bounced** to see why. When the address doesn't take mail, often because it was misheard or mistyped, no package goes to it again from any business. If the person calls or chats again, the receptionist can send the package to the right address. When the mailbox turned the email away for now, such as when it was full, you can select **Send again** later.",
    },
    {
      question: "A package email says Not sent: bounced before. What happened?",
      answer: "The email service held it back, because earlier emails to that address bounced or were marked as spam. No package goes to that address again.",
    },
    {
      question: "Why are package emails paused?",
      answer: "More than 5% of the package emails from the last 30 days bounced because the address doesn't take mail, once at least 20 went out, or 2 emails from the last 7 days were marked as spam. The card under **Sending settings** says which. Look over the **Sent** tab, then an owner or admin selects **Resume sending** on the same card. While sending is paused, the receptionist offers no package.",
    },
    {
      question: "Why did the receptionist email a package someone asked for by text instead of texting its link?",
      answer: "The person asked for it by email, or the package's **Share a download link in website chats and texts** is off in its editor, so it goes by email only.",
    },
    {
      question: "Why did the chat email a package instead of showing its link?",
      answer: "The visitor asked for it by email, or for both, or the package's **Share a download link in website chats** is off in its editor, so it goes by email only. On a phone call, or a call from a Talk button, the receptionist always emails a package, since a link can't be shown there; a call from the chat's call button shows it in the chat window.",
    },
    {
      question: "Why does a package email stay at Sent?",
      answer: "The person's mail server hasn't answered yet, which can take up to a few days. Where the app doesn't hear back from the email service, every package email stays at **Sent**, even once it arrived.",
    },
    {
      question: "I got an alert that package emails reached their limit. What now?",
      answer: "Your plan's package emails for the month are used up, or the business sent a quarter of them in the last 24 hours. Until the month ends, or the 24 hours pass, the receptionist offers to take a message instead of emailing a package. **Settings** > **Usage** shows what's used, and an owner or admin can move to a plan that includes more on the **Plan** screen.",
    },
  ],
  related: ["info-package-editor", "knowledge", "questions", "usage", "notifications", "api-keys", "webhooks"],
};

export default article;
