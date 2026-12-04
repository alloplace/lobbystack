import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "surveys",
  title: "Surveys",
  section: "agent",
  summary: "Keep the surveys your receptionists ask, see which ones are running and who asks them, add a survey or install a ready-made one, and pause, archive, restore or delete a survey.",
  screenPaths: ["/agent/surveys"],
  location: ["Sidebar", "Agent", "Surveys"],
  access: "Everyone on the team can see the surveys and open one to read it, and preview the survey templates. Only owners and admins can add a survey or install a template, change or publish a survey, and pause, resume, archive, restore or delete it.",
  purpose: [
    "A survey is a short list of questions that a receptionist asks one at a time. You write the questions once, with the kind of answer each one takes, and everyone who reaches that receptionist is asked the same questions in the same order.",
    "Each survey is asked by receptionists of its own: every call and chat such a receptionist answers becomes the survey. The default receptionist never asks one, because it answers the business's own calls, so add a receptionist for a survey on the **AI agents** screen.",
    "This screen lists your surveys with what each one is doing, who asks it and what was last published. Changes to what a survey says and asks reach conversations only once you publish them, so you can work on a survey that is running without disturbing it.",
  ],
  areas: [
    { name: "Show", description: "Chooses which surveys the list shows: **In use**, the surveys that aren't archived, or **Archived**." },
    { name: "Browse templates", description: "At the top of the screen, beside **New survey** for owners and admins, where the app offers survey templates. Jumps down to **Survey templates**." },
    { name: "New survey", description: "Opens the form for a new survey. Only owners and admins see this button." },
    { name: "Surveys table", description: "One row for each survey, the newest first, or the most recently archived first under **Archived**. **Survey** shows its name, which opens the survey, and how many questions its draft has, with **Results** beside that on a survey that was published, which opens what people answered. **Status** shows **Draft** for a survey that was never published, **Running** for a published survey with a receptionist, **No receptionist** for a published survey that waits for one, **Paused**, or **Archived** with the day it was archived. **Receptionists** names who asks it, or says that none is chosen. **Published** shows the version that conversations get and the day it was published, or **Not published yet**, with **Unpublished changes** under it when the saved draft differs from that version. Before any survey is added, the table says \"No surveys yet. Add one to start asking your questions.\", or \"No surveys yet. Install a template below, or add an empty survey.\" where the app offers survey templates." },
    { name: "More options", description: "The menu at the end of each row, for owners and admins: **Edit**, which opens the survey, **Pause** on a published survey that isn't paused or **Resume** on a paused one, and **Archive**. A survey that was never published also has **Delete**. An archived survey's menu has **Restore**." },
    { name: "Survey templates", description: "Ready-made surveys under the table, shown only where the app offers them and only while **Show** is on **In use**. Templates for your kind of business come first, read from the industry you chose for the business, then those for any business, then the rest. **Template** shows its name, which opens its preview, and a line on what it finds out. **For** names the kind of business it was written for, and **Length** how many questions it asks and about how long it takes. **Kind of business** shows the templates for one kind at a time." },
    { name: "Preview", description: "Opens a template's whole survey in the order a person hears it: what the receptionist says first, each question with its kind of answer, its choices or what the ends of its scale mean, which questions are asked again when the answer is unclear and which are asked only after a certain answer, and what the receptionist says at the end. **Language of the survey** shows it in another language it is written in, starting with the language your calls open in. The preview only reads: you change the survey once it is installed." },
    { name: "Install", description: "In each template's row and in its preview, for owners and admins. Adds a copy of the template's survey to your surveys as a draft, and opens it. From the preview, the copy is in the language the preview shows. From the row, it is in the language your calls open in where the template is written in it, else English." },
  ],
  fields: [
    {
      title: "New survey",
      description: "The form that opens from **New survey**.",
      fields: [
        { name: "Name", requirement: "required", description: "What your team calls the survey, such as \"Visit survey\". The people who answer never hear it. Up to 80 characters." },
      ],
    },
  ],
  tasks: [
    {
      title: "Add a survey",
      steps: [
        "Open **Surveys** in the sidebar and select **New survey**.",
        "Enter a **Name** and select **Add survey**.",
        "The survey opens as a draft that no conversation uses. Write its questions there, or select **Write a draft** to start from a first draft that AI writes. Then choose who asks it and publish it.",
      ],
    },
    {
      title: "Start from a ready-made survey",
      steps: [
        "Open **Surveys** in the sidebar and select **Browse templates**, or scroll down to **Survey templates**.",
        "Select **Preview** in a template's row to read its questions, and change **Language of the survey** to read it in another language.",
        "Select **Install**, in the preview or in the row. The copy opens as a draft that no conversation uses, named after the template.",
        "Read the questions and change anything you like, choose who asks it under **Who asks**, and select **Publish**.",
      ],
    },
    {
      title: "Read what people answered",
      steps: [
        "Find the survey in the list. A survey that was published has **Results** under its name.",
        "Select **Results**. The survey's results open, with every response so far.",
      ],
    },
    {
      title: "Pause a survey and start it again",
      steps: [
        "Open **More options** at the end of the survey's row and select **Pause**. The status changes to **Paused**, and its receptionists answer as usual.",
        "To start it again, open the same menu and select **Resume**.",
      ],
    },
    {
      title: "Archive a survey you no longer use",
      steps: [
        "Open **More options** at the end of the survey's row and select **Archive**.",
        "Confirm with **Archive**. The survey stops running and leaves the list, and its receptionists answer as usual and are free for another survey.",
      ],
    },
    {
      title: "Restore an archived survey",
      steps: [
        "Under **Show**, choose **Archived**.",
        "Open **More options** at the end of the survey's row and select **Restore**.",
        "A survey that was published comes back paused, with no receptionist. Open it, choose its receptionists and select **Save**, then select **Resume** in its menu. A survey that was never published comes back as a draft.",
      ],
    },
    {
      title: "Delete a survey that was never published",
      steps: [
        "Open **More options** at the end of the survey's row and select **Delete**.",
        "Confirm with **Delete**. A deleted survey can't be brought back.",
      ],
    },
  ],
  notes: [
    "A business can keep up to 50 surveys, not counting archived ones.",
    "A receptionist asks one survey at a time, and the default receptionist none. How many receptionists you can have depends on your plan.",
    "A survey that was published can't be deleted, only archived. Archiving keeps every version that was published and every response, and **Results** still opens them from the **Archived** list.",
    "A response is kept for 13 months from the day it started, then deleted with its answers, whether its survey is published, paused or archived.",
    "While a survey is paused, its receptionists stay chosen, and they answer calls and chats as they would without a survey.",
    "Nobody is asked a draft's questions. A survey starts with its first publication.",
    "An installed template is your own survey, which you change, publish, archive or delete like any other. A later change to the template never reaches it. Installing the same template again adds a second copy, with \" 2\" after its name.",
    "A template's survey is written in English and in French. A receptionist asks a survey in the caller's language, whatever language its questions are written in.",
  ],
  troubleshooting: [
    {
      question: "Why isn't Surveys in the sidebar?",
      answer: "Surveys show only where the app offers them. Where it doesn't, nobody on the team has the **Surveys** link or its screens, whatever their role.",
    },
    {
      question: "Why can't I see the New survey button?",
      answer: "Only owners and admins can add or change surveys. Ask an owner or admin of the business to add it, or to change your role on the **Team** screen.",
    },
    {
      question: "A survey's status is No receptionist. What does that mean?",
      answer: "The survey is published, but nobody asks it. Open the survey, choose a receptionist under **Who asks** and select **Save**. If no receptionist is offered there, add one on the **AI agents** screen first.",
    },
    {
      question: "Why does a survey's menu have no Delete?",
      answer: "Only a survey that was never published can be deleted. Select **Archive** instead: the survey stops running and moves under **Archived**.",
    },
    {
      question: "Adding a survey fails with a message about 50 surveys. What can I do?",
      answer: "The business keeps the most surveys it can. Archive a survey you no longer use, then add the new one. The same goes for installing a template.",
    },
    {
      question: "Why don't I see Survey templates under the list?",
      answer: "The templates show only where the app offers them, and only while **Show** is on **In use**. If you see them but have no **Install** button, ask an owner or admin of the business to install the template, or to change your role on the **Team** screen.",
    },
  ],
  related: ["survey-editor", "survey-results", "ai-agents", "ai-settings", "team"],
  keywords: ["questionnaire", "feedback", "poll", "customer satisfaction", "voice survey", "phone survey", "survey list", "survey template", "ready-made survey", "install a survey"],
};

export default article;
