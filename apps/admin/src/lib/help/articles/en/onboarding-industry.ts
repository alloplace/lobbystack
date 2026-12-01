import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "onboarding-industry",
  title: "What kind of business is it?",
  section: "getting-started",
  summary: "The last setup step: pick your business's industry to add starter answers for its callers, or skip it, to finish setup and open the dashboard.",
  screenPaths: ["/onboarding/industry"],
  location: ["Sign up", "Onboarding", "Step 8 of 8, or step 7 of 7"],
  access: "Anyone on the team of a business that hasn't finished setup can be brought to this step, but only owners and admins of the business can finish setup here.",
  purpose: [
    "This is the last step of setup. It asks what kind of business yours is, such as strata property management, and adds starter knowledge written for that industry: short guides, answers to the questions its callers ask most, rules for urgent and unsafe situations, and suggested services.",
    "A few starter answers are written from what you entered during setup, such as your business's name, phone number, website and opening hours. They change by themselves when you change those details, until you edit them.",
    "Everything the starter knowledge adds shows on the **Knowledge**, **Rules** and **Services** screens, where you can review, change or remove it. It never replaces your own documents, answers, rules or services.",
  ],
  areas: [
    { name: "Logo and name at the top", description: "The app's own logo and name, as on the sign-in page." },
    { name: "Industries", description: "The industries, in groups, as cards two to a row, or one to a row on a phone. Each card has an icon, the industry's name and, under the name in smaller text, a line on who it's for and what its starter knowledge covers. Where the app offers every industry, **Strata property management** comes first, the real estate industries come right after property management, and **Other local business** comes last, for any business the list doesn't name. Some apps offer only the industries they're made for, so your list may be shorter. Select a card to choose it, and it's highlighted. Selecting another card changes your choice." },
    { name: "Add starter answers for this industry", description: "A box that is ticked at first. Untick it to save the industry you picked without adding its starter knowledge. You can add it later from the **Knowledge** screen." },
    { name: "How did you hear about the app?", description: "An optional list of fifteen answers, such as **Google** or **From work**. Your answer helps the people who run the app learn how businesses find it, and it doesn't change any of your settings." },
    { name: "Finish", description: "Saves your choices, completes setup and opens the dashboard. It stays off until you pick an industry, and says **Finishing...** while it works. A problem with finishing shows just above it." },
    { name: "Skip", description: "The link under **Finish**. It completes setup without an industry or starter knowledge and opens the dashboard." },
    { name: "Progress dots", description: "The dots at the bottom show where you are in setup: the first is sign-up, and this step is the last: the eighth, or the seventh where setup has no plan step. From the second dot on, the dot of an earlier step opens that step." },
    { name: "All businesses", description: "At the top right, when your account has other businesses and at least one of them is set up. Opens the **All businesses** screen under one of those, where you can open any business. This one keeps its setup where you left it." },
    { name: "Sign out", description: "At the top right, signs you out. When you sign in again, setup opens at this step until you finish it." },
    { name: "Terms and Privacy", description: "At the bottom, open the terms of service and the privacy policy in a new tab." },
  ],
  tasks: [
    {
      title: "Pick your industry and finish setup",
      steps: [
        "Read the line under each industry's name, and select the industry that best describes your business. If none fits, select **Other local business** where the list has it.",
        "Leave **Add starter answers for this industry** ticked.",
        "Select **Finish**. Setup is complete and the dashboard opens. The starter knowledge is added within a minute or two.",
        "Open the **Knowledge** screen and check the **Starter knowledge** card, then read the starter guides and answers, which have a **Starter** badge.",
      ],
    },
    {
      title: "Pick your industry without its starter answers",
      steps: [
        "Select your industry.",
        "Untick **Add starter answers for this industry**.",
        "Select **Finish**. The industry is saved, and the **Knowledge** screen offers its starter knowledge whenever you want it.",
      ],
    },
    {
      title: "Finish setup without picking an industry",
      steps: [
        "Select **Skip** under **Finish**.",
        "Setup is complete and the dashboard opens. You can add an industry's starter knowledge later from the **Knowledge** screen.",
      ],
    },
  ],
  notes: [
    "Starter knowledge is written for any business of its kind, not for yours, so check it once it's added. Change any answer that doesn't fit how you work, or delete it.",
    "Once you edit a starter item it's yours: changing the industry or removing the starter knowledge later never changes or deletes it.",
    "Suggested services are added switched off, so callers can't book them until you check them and switch them on from the **Services** screen.",
    "Starter knowledge comes in English, and in French where the industry has it. A business whose calls are answered in French gets the French version where there is one, and any other business gets the English one.",
    "If you came to the app through someone's referral link in this browser, finishing this step, with **Finish** or **Skip**, also passes that referral on, in case it wasn't recorded when you created the business.",
    "About a day after setup is finished, the business's owner may get a short email asking how they like the app. It isn't sent if they've been back to the app, or the business has had a call, since then.",
  ],
  troubleshooting: [
    {
      question: "Why is the Finish button turned off?",
      answer: "Pick an industry first. To finish without one, select **Skip**.",
    },
    {
      question: "My industry isn't in the list. What should I pick?",
      answer: "Select **Other local business**. Its starter knowledge covers what callers ask most local businesses: how to reach you, your hours, bookings, prices and messages. If the list has no **Other local business**, the app offers only the industries it's made for. Select **Skip** to finish without one, then add your own documents and answers on the **Knowledge** screen.",
    },
    {
      question: "Why does the list show only a few industries?",
      answer: "The people who run the app choose which industries it offers. An app made for one kind of business may show only the industries that fit it.",
    },
    {
      question: "The step says \"You do not have access to this business.\" Why?",
      answer: "Only owners and admins can finish the business's setup. If you joined a business someone else owns, ask one of its owners or admins to finish it.",
    },
    {
      question: "The step says \"Attribution cannot be submitted at this onboarding stage.\" Why?",
      answer: "The business isn't on this step yet. Reload the page: setup opens at the step the business is on, so you can finish that step first and then come back here.",
    },
    {
      question: "I picked the wrong industry. Can I change it?",
      answer: "Yes. On the **Knowledge** screen, select **Change industry** on the **Starter knowledge** card and pick the right one. Starter items you haven't edited are replaced with the new industry's.",
    },
  ],
  related: ["knowledge", "rules", "services", "onboarding-attribution", "onboarding-number", "home", "setup-guide"],
  keywords: ["industry", "kind of business", "starter knowledge", "starter answers", "templates", "strata", "finish setup", "last step", "skip", "how did you hear about us"],
};

export default article;
