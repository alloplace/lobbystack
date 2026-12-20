import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "info-package-editor",
  title: "Info package editor",
  section: "agent",
  summary: "Change a package's name, when it is offered, its files and links, its email in each language, how long its link works, which receptionists offer it and whether a chat or text gives its link, switch it on or pause it, and send a test.",
  screenPaths: ["/agent/packages/{packageId}"],
  location: ["Sidebar", "Agent", "Autoresponders", "a package's name"],
  access: "Everyone on the team can open a package to read it. Only owners and admins can change it, switch it on or pause it, and send a test.",
  purpose: [
    "Here you put together what a person receives when they ask for the package: the files and links, in order, and the email's subject and text above the button that opens them.",
    "Receptionists don't read a package's files to answer questions. To have them answer from a file, add it to **Knowledge** too.",
  ],
  areas: [
    { name: "Buttons", description: "At the top of the screen and again at the bottom: **Save**, **Switch on** or **Pause**, and **Send a test to me**, which emails the package to you as a recipient would get it. Save your changes before you switch a package on or send a test." },
    { name: "Fix these before this package can be sent", description: "A red box under the buttons. It appears when you select **Save**, **Switch on** or **Send a test to me** while the package lacks something it needs to be switched on and sent: an email subject, at least one file or link, at least one receptionist when it is for chosen receptionists, and the sending settings filled in and saved. It goes once the package has them. Select an item to go to its field, which is marked in red too. The sending settings are on the Autoresponders screen: **Open the sending settings** goes to them." },
    { name: "Red asterisks", description: "A red asterisk after a field's name, or after **Files and links**, marks what the package can't be saved or sent without: its **Name**, at least one file or link, the **Subject**, how long the link works and, when it is for chosen receptionists, at least one receptionist." },
    { name: "Fields marked in red", description: "Nothing is red when a package opens. When you select **Save**, **Switch on** or **Send a test to me**, each field to fix is marked in red, with what to fix under it: something the package needs before it can be sent, or a value that keeps it from being saved, such as an empty name, a language's text without a subject or link days outside 1 to 90. A value that keeps the package from being saved stops the save. What it needs before it can be sent doesn't, so a draft can be saved and finished later, and its marks stay until it has it. A mark goes as soon as its field is fixed. When a save is refused, the field it was refused for is marked with the reason." },
    { name: "Package", description: "The package's **Name**, its **When to offer** line, and whether a website chat, or a text where the app lets your receptionist answer texts, gives its download link." },
    { name: "Files and links", description: "What the person receives, in order. **Upload a file** adds a PDF, Word, PNG or JPEG file of up to 25 MB; **Add link** adds an address that starts with `https://`. Each item's name can be changed, and the arrows move it up or down. A package holds up to 10 items." },
    { name: "Email", description: "The email's **Subject** and **Text**, the same in **other languages**, and a **Preview** with sample values. Once the email has another language, **Preview in** shows what someone in each language gets. The email adds a button to open the documents, the list of files, why it was sent, the mailing address and an unsubscribe link." },
    { name: "Receptionists", description: "**Every receptionist** offers the package, or only the **Chosen receptionists**. Each receptionist offers up to 10 packages." },
  ],
  fields: [
    {
      title: "Package",
      fields: [
        { name: "Name", requirement: "required", description: "What callers and visitors hear and read. Up to 80 characters." },
        { name: "When to offer", requirement: "optional", description: "One line the receptionist goes by, such as \"when someone asks about move-in day, the elevator or building rules\". When two packages fit, it asks which one." },
        { name: "Share a download link in website chats", description: "On unless you turn it off. When a visitor asks for the package in the website chat, the receptionist shows its download link right in the chat, and emails it only if they ask for an email. On a call from the chat's call button, the link shows in the chat window too. Where the app lets your receptionist answer texts, it's called **Share a download link in website chats and texts**, and someone who asks for the package by text gets its download link at the end of the receptionist's reply in the same way. Off, the package goes by email only. Phone calls and calls from a Talk button always email it." },
      ],
    },
    {
      title: "Email",
      fields: [
        { name: "Subject", requirement: "conditional", description: "Required before the package is switched on. Up to 150 characters." },
        { name: "Text", requirement: "optional", description: "Plain text of up to 4,000 characters. The hint under the box shows three words in double curly brackets you can put in the subject or the text: they become the person's first name when they gave one, the sender name and the package's name when the email goes out." },
        { name: "In other languages", requirement: "optional", description: "A subject and text in English, French, Spanish or Serbian. Someone whose call, chat or text was in that language gets them; everyone else gets the main subject and text. A language's subject is required once it has text, and the same three words in double curly brackets work in it." },
        { name: "Link works for (days)", requirement: "required", description: "How long the download page works, from 1 to 90 days. It starts at 30." },
        { name: "Attach the files too", description: "Attaches the files as well as linking them, when they add up to 10 MB or less. When the email service won't take the attachments, the email goes with the links alone." },
      ],
    },
  ],
  tasks: [
    {
      title: "Put a package together",
      steps: [
        "Under **Files and links**, select **Upload a file** for each file, or enter a link's name and address and select **Add link**.",
        "Under **Email**, write the **Subject** and the **Text**, and check them in the **Preview**.",
        "Under **Receptionists**, choose who offers it.",
        "Select **Save**.",
      ],
    },
    {
      title: "Add the email in another language",
      steps: [
        "Under **Email**, select **Add a language** and choose the language.",
        "Write its subject and text.",
        "In the **Preview**, choose the language under **Preview in** to check what someone in it gets.",
        "Select **Save**. To send yourself that language's email, leave it chosen under **Preview in** and select **Send a test to me**.",
      ],
    },
    {
      title: "Send yourself a test",
      steps: [
        "Save your changes.",
        "Select **Send a test to me**. The email goes to the address you sign in with, and shows in the Sent log as a test.",
        "If a red box appears at the top instead, fix what it lists, save, and select **Send a test to me** again. A test needs everything but the receptionists.",
      ],
    },
    {
      title: "Switch the package on",
      steps: [
        "Select **Switch on**. Receptionists offer it from their next conversation.",
        "If the red box **Fix these before this package can be sent** appears at the top instead, select each item, fix it, save, and select **Switch on** again.",
      ],
    },
  ],
  notes: [
    "Removing a file from a package also removes it from links already emailed.",
    "A package that is on can't be saved without a subject or without files and links: pause it first.",
    "An email goes out in the language of the person's call, chat or text, or, when it is sent by hand from a contact's page, in the contact's preferred language. When that language isn't English, French, Spanish or Serbian, the email goes in English, and when the person's language isn't known, in the business's. The words the email adds around your text, such as the button and the unsubscribe line, are in that language too.",
    "You can send 10 tests a day. Tests don't count toward your plan's package emails, and a draft can be tested once it has a subject and something to send.",
  ],
  troubleshooting: [
    {
      question: "Why can't I upload a file?",
      answer: "Files must be PDF, Word, PNG or JPEG, of up to 25 MB, and fit in the room your plan gives package files.",
    },
    {
      question: "Why does Send a test to me say the package can't be sent yet?",
      answer: "A test needs an email subject, at least one file or link, and the sending settings filled in and saved. When something is missing, a red box at the top of the package lists it. The sending settings are on the Autoresponders screen, under the table: until you save them, the sender name and mailing address there are only suggestions, so select **Save settings** even when they look right.",
    },
    {
      question: "Why does saving say someone else changed the package?",
      answer: "Someone saved the package, or you saved it in another tab, after you started your changes. Your changes stay on the screen and nothing is saved, so theirs aren't lost. Copy anything you want to keep, reload the page to see their version, then make your changes again.",
    },
  ],
  related: ["info-packages", "knowledge"],
};

export default article;
