import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "info-package-editor",
  title: "Info package editor",
  section: "agent",
  summary: "Change a package's name and when it is offered, its files and links, its email, how long its link works and which receptionists offer it, switch it on or pause it, and send yourself a test.",
  screenPaths: ["/agent/packages/{packageId}"],
  location: ["Sidebar", "Agent", "Info packages", "a package's name"],
  access: "Everyone on the team can open a package to read it. Only owners and admins can change it, switch it on or pause it, and send a test.",
  purpose: [
    "Here you put together what a person receives when they ask for the package: the files and links, in order, and the email's subject and text above the button that opens them.",
    "Receptionists don't read a package's files to answer questions. To have them answer from a file, add it to **Knowledge** too.",
  ],
  areas: [
    { name: "Buttons", description: "At the top of the screen and again at the bottom: **Save**, **Switch on** or **Pause**, and **Send a test to me**, which emails the package to you as a recipient would get it. Save your changes before you switch a package on or send a test." },
    { name: "Before you switch it on", description: "A list of what the package still needs, shown until it has everything." },
    { name: "Package", description: "The package's **Name** and its **When to offer** line." },
    { name: "Files and links", description: "What the person receives, in order. **Upload a file** adds a PDF, Word, PNG or JPEG file of up to 25 MB; **Add link** adds an address that starts with `https://`. Each item's name can be changed, and the arrows move it up or down. A package holds up to 10 items." },
    { name: "Email", description: "The email's **Subject** and **Text**, and a **Preview** of them with sample values. The email adds a button to open the documents, the list of files, why it was sent, the mailing address and an unsubscribe link." },
    { name: "Receptionists", description: "**Every receptionist** offers the package, or only the **Chosen receptionists**. Each receptionist offers up to 10 packages." },
  ],
  fields: [
    {
      title: "Package",
      fields: [
        { name: "Name", requirement: "required", description: "What callers and visitors hear and read. Up to 80 characters." },
        { name: "When to offer", requirement: "optional", description: "One line the receptionist goes by, such as \"when someone asks about move-in day, the elevator or building rules\". When two packages fit, it asks which one." },
      ],
    },
    {
      title: "Email",
      fields: [
        { name: "Subject", requirement: "conditional", description: "Required before the package is switched on. Up to 150 characters." },
        { name: "Text", requirement: "optional", description: "Plain text of up to 4,000 characters. The hint under the box shows three words in double curly brackets you can put in the subject or the text: they become the person's first name when they gave one, the sender name and the package's name when the email goes out." },
        { name: "Link works for (days)", requirement: "required", description: "How long the download page works, from 1 to 90 days. It starts at 30." },
        { name: "Attach the files too", description: "Attaches the files as well as linking them, when they add up to 10 MB or less." },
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
      title: "Send yourself a test",
      steps: [
        "Save your changes.",
        "Select **Send a test to me**. The email goes to the address you sign in with, and shows in the Sent log as a test.",
      ],
    },
    {
      title: "Switch the package on",
      steps: [
        "Check that **Before you switch it on** lists nothing.",
        "Select **Switch on**. Receptionists offer it from their next conversation.",
      ],
    },
  ],
  notes: [
    "Removing a file from a package also removes it from links already emailed.",
    "A package that is on can't be saved without a subject or without files and links: pause it first.",
    "You can send 10 tests a day. Tests don't count toward your plan's package emails, and a draft can be tested once it has a subject and something to send.",
  ],
  troubleshooting: [
    {
      question: "Why can't I upload a file?",
      answer: "Files must be PDF, Word, PNG or JPEG, of up to 25 MB, and fit in the room your plan gives package files.",
    },
  ],
  related: ["info-packages", "knowledge"],
};

export default article;
