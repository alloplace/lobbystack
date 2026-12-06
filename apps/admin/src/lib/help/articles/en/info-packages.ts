import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "info-packages",
  title: "Info packages",
  section: "agent",
  summary: "Keep packages of files and links your receptionists email to callers and website visitors who ask for them, fill in the sending settings, and follow every package email in the Sent log.",
  screenPaths: ["/agent/packages", "/agent/packages/sent"],
  location: ["Sidebar", "Agent", "Info packages"],
  access: "Everyone on the team can see the packages, the sending settings and the Sent log. Only owners and admins can add, switch on, pause, archive, restore or delete a package, change the sending settings or resume sending. Everyone but viewers can send a package again or turn a link off from the Sent log.",
  purpose: [
    "An info package is a set of files and links, such as a price list, a brochure or a move-in guide, with an email of your own words. When a caller or a website visitor asks for something a package covers, the receptionist offers it, confirms the person's email address, and the package arrives within minutes with a button that opens a page to download the files.",
    "Each package says when to offer it in one line, and which receptionists offer it. The receptionist only sends a package you made, to an address the person confirmed. In a chat it repeats the typed address and asks whether it's right. On a call it asks the caller to spell the address and reads it back, letter by letter before the @, before it sends.",
    "This screen lists your packages with what each is doing, and holds the **Sending settings** every package email goes out under. **Sent** lists every package email.",
  ],
  areas: [
    { name: "Packages and Sent", description: "The two views at the top. **Packages** shows the library and the sending settings; **Sent** shows every package email." },
    { name: "Plan line", description: "Under the introduction: how many packages the business keeps, how much room its files use and how many package emails went out this month, each against what your plan allows. A plan without info packages says so instead." },
    { name: "Show", description: "Chooses which packages the list shows: **Packages in use**, the ones that aren't archived, or **Archived packages**." },
    { name: "New package", description: "Opens the form for a new package. Only owners and admins see this button, and only on a plan that includes info packages." },
    { name: "Packages table", description: "One row for each package, the newest first. **Package** shows its name, which opens it, and its \"When to offer\" line. **Status** shows **Draft**, **On**, **Paused** or **Archived**. **Offered by** shows **Every receptionist** or the receptionists chosen. **Files and links** counts its items, and **Sent this month** its emails this month, tests aside." },
    { name: "More options", description: "The menu at the end of each row, for owners and admins: **Edit**, **Switch on** or **Pause**, **Archive** and **Delete**. An archived package's menu has **Restore** and **Delete**." },
    { name: "Sending settings", description: "The card under the table. Every package email goes out under these settings, and a package can't be switched on until the sender name, reply-to email and mailing address are filled in. When package emails were paused because too many bounced or were marked as spam, the card says why and offers **Resume sending**." },
    { name: "Sent log", description: "Under **Sent**: one row for each package email, the newest first. **Sent** is when it was sent, **Package** which package, **To** the address it went to, **From** where it was asked for, a call (which opens the call), a chat on your website or the dashboard, and how, **Status** whether it was queued, sent, delivered, bounced, marked as spam, not sent because the address unsubscribed, or failed, and **Downloads** how many times its files were downloaded. The menu at the end of a row has **Send again**, except for a test, and **Turn link off** while the link works. **Show more** under the table loads older emails." },
  ],
  fields: [
    {
      title: "New package",
      description: "The form that opens from **New package**.",
      fields: [
        { name: "Name", requirement: "required", description: "What callers and visitors hear and read, such as \"Move-in package\". Up to 80 characters, and not the name of another package in use." },
        { name: "When to offer", requirement: "optional", description: "One line on when the receptionist offers the package, such as \"when someone asks about move-in day, the elevator or building rules\". Up to 300 characters." },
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
        "Open **Info packages** in the sidebar.",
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
      title: "Stop a link from working",
      steps: [
        "Select **Sent** at the top of the screen.",
        "Open **More options** at the end of the email's row and select **Turn link off**. The email's download page then says the link no longer works.",
      ],
    },
  ],
  notes: [
    "Your plan sets how many packages the business keeps, the room for their files and how many package emails go out each month. Archived packages don't count.",
    "A package that was ever sent can't be deleted, only archived, so its sends stay in the Sent log.",
    "A call or chat gets each package once and two packages at most, and a website visitor can ask for three package emails an hour. The same address gets at most three package emails a day from the business, and the same package once a day unless you send it again. A person who unsubscribes gets no more packages from the business, and an address whose emails bounce or are marked as spam gets none from any business.",
    "Every package email names the business, shows the mailing address and has an unsubscribe link.",
    "The Sent log keeps each email for 30 days on the free plan and for a year on paid plans.",
    "When too many package emails bounce or are marked as spam, sending pauses for the whole business until an owner or admin selects **Resume sending**.",
  ],
  troubleshooting: [
    {
      question: "Why isn't Info packages in the sidebar?",
      answer: "Info packages show only where the app offers them. Where it doesn't, nobody on the team has the **Info packages** link or its screens, whatever their role.",
    },
    {
      question: "Why can't I see the New package button?",
      answer: "Only owners and admins can add packages, and only on a plan that includes them. The plan line under the introduction says when yours doesn't.",
    },
    {
      question: "Why does Switch on fail?",
      answer: "A package needs an email subject, at least one file or link, at least one receptionist when it is for chosen receptionists, and the sending settings filled in. Open the package: the top of the screen lists what it still needs.",
    },
    {
      question: "Why didn't the receptionist offer a package?",
      answer: "It offers a package when the conversation matches the package's **When to offer** line, the package is on and offered by that receptionist, the sending settings are filled in, package emails aren't paused, and your plan includes them. It offers none on a survey call or chat. A call or chat that started before a change offers what it had when it started.",
    },
    {
      question: "Where do I see the package emails from one call?",
      answer: "On the call's page, under **Call events**: each package, the address it went to and whether it arrived. **Open the Sent tab** opens every package email.",
    },
    {
      question: "A package email says Not sent: unsubscribed. What happened?",
      answer: "The person used the unsubscribe link in an earlier package email from the business, so no more packages go to that address.",
    },
    {
      question: "Why did Send again fail?",
      answer: "The message says why: the address unsubscribed, or its emails bounced; the person already got three package emails today; your plan's package emails for the month are used up; or package emails are paused for the business.",
    },
  ],
  related: ["info-package-editor", "knowledge", "questions"],
};

export default article;
