import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "survey-editor",
  title: "Survey editor",
  section: "agent",
  summary: "Write one survey: what it is for, what the receptionist says around it, its questions and who asks it, then save your work and publish it.",
  screenPaths: ["/agent/surveys/{surveyId}"],
  location: ["Sidebar", "Agent", "Surveys", "Select a survey"],
  access: "Everyone on the team can open a survey and read it. Only owners and admins can change, save and publish it, or pause, resume, archive, restore or delete it. An archived survey can't be changed until it is restored.",
  purpose: [
    "A survey's page holds everything about one survey, in the order a conversation meets it: what the survey is for, what the receptionist says first, the questions, what it says last and which receptionists ask it.",
    "You work on a draft. **Save** keeps the draft without changing what people are asked, and **Publish** makes it the version that new conversations get. Each publication gets a version number, and a published version never changes.",
    "Three things are not part of the draft and apply as soon as you save: the survey's name, the receptionists under **Who asks**, and the days before the same person counts again.",
    "A survey that was never published can start from a first draft that AI writes from your own words. You read it and change it like anything else in the draft.",
  ],
  areas: [
    { name: "Surveys", description: "The link at the top goes back to the **Surveys** list. With unsaved changes, it asks before it leaves." },
    { name: "Name and status", description: "The survey's name with what it is doing: **Draft**, **Running**, **No receptionist**, **Paused** or **Archived**. **Unpublished changes** shows beside it when the draft on the page differs from the published version. The line under the name gives the published version and the day it was published." },
    { name: "Results", description: "The button at the top of a survey that was published, for everyone on the team. It opens what people answered. With unsaved changes, it asks before it leaves." },
    { name: "Save and Publish", description: "For owners and admins. **Save** keeps your changes, and is greyed out when there is nothing to save or when the name or the days field can't be saved as typed. **Publish** saves first, then publishes the draft. On a survey that already has a published version it reads **Publish changes**, and is greyed out while the draft is the same as that version." },
    { name: "More options", description: "The menu beside **Publish**, for owners and admins: **Pause** on a published survey that isn't paused or **Resume** on a paused one, **Archive**, and **Delete** on a survey that was never published. **Archive** first saves what you changed on the page, so a restored survey has it. An archived survey shows **Restore** in place of the buttons." },
    { name: "The same buttons at the bottom", description: "The buttons at the top of the page stand again at the bottom, under **Who asks**. They do the same as the ones at the top, so you can save or publish a long survey from where you stopped typing, without scrolling back up." },
    { name: "Things to finish before publishing", description: "A list above the cards of what the draft still needs before it can be published, such as an opening or a question's short name. It shows up to 8 lines and counts the rest, and it goes away when nothing is left. A draft can be saved with things still to finish." },
    { name: "Start with a first draft", description: "The card above the others on a survey that was never published, for owners and admins. **Write a draft** opens a form where you say what you want to learn, and AI writes the survey's wording and questions into the page for you to change." },
    { name: "About the survey", description: "The card with the survey's name, what it is for, who reads the answers and how long it takes." },
    { name: "Opening and closing", description: "The card with what the receptionist says before the first question and after the last." },
    { name: "Questions", description: "One card for each question, numbered in the order asked. The arrows at the top of a card move the question up or down, and the button beside them removes it. Below the cards, choose a **Type of answer** and select **Add question** to add a question at the end. A survey can have up to 20 questions." },
    { name: "Closings by answer", description: "Closings for people who gave a certain answer, such as an apology after a low score. **Add closing** adds one, up to 5, once the survey has a question. When several fit a person's answers, the first one is used, and when none fits, the survey's usual closing is." },
    { name: "Who asks", description: "The receptionists that ask this survey, the days before the same person counts again, and **Add a receptionist**, which opens the **AI agents** screen with its form for a new receptionist." },
  ],
  fields: [
    {
      title: "Write a first draft",
      description: "The form that opens from **Write a draft**. What you type stays in the form while the page is open, so you can ask again in other words.",
      fields: [
        { name: "What should the survey ask about?", requirement: "required", description: "What you want to learn and who answers, or the questions you already ask, pasted as a list. Write in the language the survey should be in. From 10 to 6,000 characters." },
      ],
    },
    {
      title: "About the survey",
      description: "A website chat also shows what the survey is for, who reads the answers and how long it takes on a card, before the visitor's first message. The card also says that the answers are kept for 13 months and then deleted.",
      fields: [
        { name: "Name", requirement: "required", description: "What your team calls the survey. The people who answer never hear it. Up to 80 characters. A change applies as soon as you save." },
        { name: "What the survey is for", requirement: "conditional", description: "One line the receptionist can say, such as \"To hear how your visit went\". Up to 200 characters. A draft saves without it, and publishing needs it." },
        { name: "Who reads the answers", requirement: "conditional", description: "Who sees what people say, such as \"The clinic's manager\". The receptionist tells people. Up to 120 characters. A draft saves without it, and publishing needs it." },
        { name: "How long it takes", description: "From 1 to 15 minutes, 3 to start with. The receptionist tells people, and keeps the survey to about this long." },
      ],
    },
    {
      title: "Opening and closing",
      fields: [
        { name: "Opening", requirement: "conditional", description: "What the receptionist says first. It then says that it is an AI and that the conversation is recorded, and asks whether to start, so don't end your words with a question. A website chat shows the opening as its first message, with the same question after it. Up to 400 characters. Publishing needs it." },
        { name: "Closing", requirement: "conditional", description: "What the receptionist says after the last question. Up to 300 characters. Publishing needs it." },
      ],
    },
    {
      title: "Questions",
      description: "The fields on each question's card. Some show only for certain types of answer.",
      fields: [
        { name: "Question", requirement: "conditional", description: "The question as the receptionist asks it. A question with fixed answers is asked in these exact words. Up to 300 characters. Publishing needs it." },
        { name: "Short name", requirement: "conditional", description: "What results and exports call the question, such as \"Recommend\" or \"Wait time\". Up to 80 characters. Publishing needs it." },
        { name: "Type of answer", description: "What counts as an answer: **Open answer**, **Number**, **Yes or no**, **One choice**, **Several choices**, **Rating from 1 to 5**, **Score from 0 to 10** or **Date**. Every answer is checked against it. Changing the type clears what the new type doesn't use, such as the choices." },
        { name: "Choices", requirement: "conditional", description: "For **One choice** and **Several choices**: the answers people can give, from 2 to 10. Each choice has a name of up to 60 characters, which the receptionist reads, and up to 8 other words of up to 40 characters each, typed with commas between them, that count as the same choice. A word that is another choice's name, or one of its other words, can't be used. **Add choice** adds one, and the button at the end of a choice removes it." },
        { name: "Read the choices in a different order each time", description: "For **One choice** and **Several choices**. Turn it on for choices with no natural order, because on the phone people favour the last one they hear. A choice that takes the keypad keeps its own key in every order, so a caller may hear the keys out of order, such as 3, then 1, then 2." },
        { name: "Lowest number and Highest number", requirement: "optional", description: "For **Number**: the lowest and the highest answer taken. Leave either one empty for no limit. The lowest can't be above the highest." },
        { name: "What 0 means and What 10 means", requirement: "optional", description: "For **Score from 0 to 10**: what the lowest and the highest number stand for, such as \"Not at all likely\" and \"Extremely likely\". On **Rating from 1 to 5** the two fields are **What 1 means** and **What 5 means**. Up to 60 characters each." },
        { name: "Ask again when the answer is unclear", description: "The receptionist asks once more, then moves on. Nobody is made to answer. A rating or a score starts with this turned on." },
        { name: "Take the answer on the phone keypad", description: "A caller can press the answer instead of saying it, and the receptionist says which keys to use: the rating or the score itself, a number followed by the pound key, 1 for yes and 2 for no, or a choice's key, from 1 for the first choice on the card. It shows for **Number**, **Yes or no**, **Rating from 1 to 5**, **Score from 0 to 10** and **One choice** with up to 9 choices. Only phone calls take keys, and saying the answer always works too." },
        { name: "Don't read the answer back", description: "For an answer people may not want to hear repeated aloud." },
        { name: "This question asks whether you may follow up", description: "For **Yes or no** only, and for one question of the survey. Without a yes, the response counts in the totals only." },
        { name: "Only ask if", description: "Asks the question only of people who gave a certain answer to an earlier question. Turn it on, then choose the **Question**, the **Comparison**, such as **is at most**, and the **Answer**. The first question has no earlier answer to depend on." },
      ],
    },
    {
      title: "Closings by answer",
      fields: [
        { name: "When", description: "The answer this closing is for: a **Question**, a **Comparison** and an **Answer**, as for **Only ask if**. A new closing starts on the survey's first rating or score, at a low answer, or on its first question when it has neither." },
        { name: "The receptionist says", requirement: "conditional", description: "What the receptionist says last to those people, in place of the usual closing. Up to 300 characters. Publishing needs it." },
      ],
    },
    {
      title: "Who asks",
      description: "What you choose here applies as soon as you save, with nothing to publish.",
      fields: [
        { name: "Receptionists", requirement: "optional", description: "The receptionists whose every call and chat becomes the survey while it is running. Only receptionists that are free are offered: the default one never is, and one that already asks another survey is named under the field with that survey. A survey published with none chosen waits with the status **No receptionist**." },
        { name: "Days before the same person counts again", requirement: "required", description: "A phone or browser that answers again within this many days is the same person, and counts once. The survey's results leave their other responses out as repeats until you count them there. A whole number from 0 to 365, 30 to start with. 0 counts every response. A change applies to the responses that come after it." },
      ],
    },
  ],
  tasks: [
    {
      title: "Write a survey and publish it",
      steps: [
        "On the **Surveys** screen, select **New survey**, enter a name and select **Add survey**.",
        "In **About the survey**, say what the survey is for and who reads the answers, and choose how long it takes.",
        "In **Opening and closing**, write what the receptionist says first and last.",
        "Under **Questions**, choose a **Type of answer** and select **Add question**. Write the **Question** and its **Short name**, and repeat for each question.",
        "Under **Who asks**, choose the receptionists that ask the survey.",
        "Select **Publish**. If a list of things to finish shows above the cards, fix each line and select **Publish** again.",
      ],
    },
    {
      title: "Start a survey from a first draft",
      steps: [
        "Open a survey that was never published. On the **Start with a first draft** card, select **Write a draft**.",
        "Under **What should the survey ask about?**, say what you want to learn and who answers, or paste the questions you already ask.",
        "Select **Write draft** and wait. It can take up to a minute.",
        "Read the draft on the page and change what doesn't fit. Check each question's **Type of answer** and its choices.",
        "Select **Save**, or **Publish** when the survey is ready.",
      ],
    },
    {
      title: "Ask a question only after a certain answer",
      steps: [
        "Put the question below the one it depends on, with the arrows at the top of its card.",
        "Turn on **Only ask if** on its card.",
        "Choose the earlier **Question**, a **Comparison** and the **Answer**, such as a score that **is at most** 6.",
        "Select **Save**, or **Publish** when the survey is ready.",
      ],
    },
    {
      title: "Change a survey that is running",
      steps: [
        "Open the survey and make your changes. People keep getting the published version meanwhile.",
        "Select **Save** to keep the draft. **Unpublished changes** shows beside the survey's name.",
        "Select **Publish changes** when the new version is ready. Conversations that start after that get it.",
      ],
    },
    {
      title: "Say something else at the end after a certain answer",
      steps: [
        "Under **Closings by answer**, select **Add closing**.",
        "Under **When**, choose the question, the comparison and the answer the closing is for.",
        "In **The receptionist says**, write the closing, such as an apology after a low score.",
        "Select **Save**, or **Publish** when the survey is ready.",
      ],
    },
    {
      title: "Give a survey to another receptionist",
      steps: [
        "Under **Who asks**, open **Receptionists** and select the receptionist, or remove one with the cross beside its name.",
        "Select **Save**. The change applies at once, with nothing to publish.",
      ],
    },
  ],
  notes: [
    "**Save** never changes what people are asked. Only **Publish** does, and only for conversations that start after it.",
    "A first draft only fills the page. Nothing is saved until you select **Save**, and nobody is asked until you select **Publish**.",
    "A new first draft takes the place of the wording, the questions and the closings by answer on the page. The survey's name, its receptionists and its days stay. To go back to what was saved, reload the page without saving.",
    "A first draft has no closings by answer and no question that depends on an earlier answer. Add those yourself.",
    "What you write for a first draft is sent to the AI model that writes it, so leave out anything private. One person can ask for up to 10 drafts an hour, and a business for up to 60 a day.",
    "Once a question or a choice has been published, you can rename it and it stays the same question or choice. A question you add later is always a new one, even under a name that was used before.",
    "When you move or remove a question, or change its type, a later question or a closing that depended on its answer may no longer fit. The list above the cards names each one until you fix it.",
    "The browser asks before you reload or close the page with unsaved changes, and so do the **Surveys** link, **Results** and **Add a receptionist**. The sidebar doesn't ask, so save before you open another screen.",
    "A paused receptionist can be chosen for a survey. The survey reaches people on its calls and chats once the receptionist resumes on the **AI agents** screen.",
    "On a call, the receptionist starts the questions once the caller agrees to start, and ends the call itself after the closing.",
    "A call doesn't tell the caller how long their answers are kept. To have callers hear it, write it into **Opening**, such as \"We keep your answers for 13 months\".",
    "When **Caller verification** on the **AI settings** screen is set to **Keypad PIN**, calls keep every key a caller presses private. A survey's answers are then spoken only, whatever its questions say about the keypad.",
    "Archiving a survey frees its receptionists. After **Restore**, choose them again.",
  ],
  troubleshooting: [
    {
      question: "Why is Publish changes greyed out?",
      answer: "The draft on the page is the same as the published version, so there is nothing to publish. A change to the name, the receptionists or the days before the same person counts again needs only **Save**.",
    },
    {
      question: "Publishing says to finish what the list at the top names. What do I do?",
      answer: "Go to the top of the page. The list names each thing the draft still needs, with the question or closing it is about. After you select **Publish** once, each field that needs something says so too. Fix them and select **Publish** again.",
    },
    {
      question: "Publishing says the survey is too long for a call. What do I do?",
      answer: "The receptionist is given the whole survey at the start of each call, and this one doesn't fit. Shorten its questions and choices, or remove some, then select **Publish** again. A survey written in Chinese, Japanese, Russian or a similar script reaches the limit sooner.",
    },
    {
      question: "A message says someone else saved this survey while I was editing it. What now?",
      answer: "Two people changed the same survey. Copy anything you typed that you want to keep, then select **Reload** to see their version. What you typed since your last save is lost when you reload.",
    },
    {
      question: "Why isn't a receptionist offered under Who asks?",
      answer: "The default receptionist never asks a survey, and an archived receptionist isn't offered. A receptionist that already asks another survey is named under the field: open that survey, remove the receptionist under **Who asks** and select **Save**, then choose it here.",
    },
    {
      question: "The survey is published, but nobody is asked. What can I check?",
      answer: "Look at the status beside the survey's name. **No receptionist** means you still need to choose one under **Who asks** and select **Save**. **Paused** means the survey needs **Resume** from **More options**. If the status is **Running**, check on the **AI agents** screen that its receptionist isn't paused.",
    },
    {
      question: "Why is there no Start with a first draft card?",
      answer: "The card shows only on a survey that was never published, and only to owners and admins. A published survey keeps its questions, so that the answers people already gave still count. To start from a new draft, add a new survey.",
    },
    {
      question: "A message says nothing to ask about was found. What do I do?",
      answer: "Say more about what you want to learn, such as the visit, the service or the product you ask about, or list your questions one to a line. Then select **Write draft** again.",
    },
    {
      question: "A message says many drafts were asked for. What now?",
      answer: "You asked for 10 drafts within an hour, or your business asked for 60 within a day. Try again later, or write the survey yourself.",
    },
    {
      question: "The first draft left out some of my questions. Why?",
      answer: "A survey can have up to 20 questions. The message that follows the draft says how many more were proposed. Shorten your list, or put the rest into a second survey.",
    },
    {
      question: "Why can't I change anything on the page?",
      answer: "Only owners and admins can change a survey, and the page says so under the survey's name for everyone else. An archived survey can't be changed by anyone until an owner or admin selects **Restore**.",
    },
  ],
  related: ["surveys", "survey-results", "ai-agents", "ai-settings", "team"],
  keywords: ["questionnaire", "survey questions", "question types", "rating", "score from 0 to 10", "skip logic", "conditional questions", "publish a survey", "first draft", "AI draft", "write with AI"],
};

export default article;
