import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "all-businesses",
  title: "All businesses",
  section: "account",
  summary: "See every business your account belongs to on one page, with what waits for a person in each, its calls, chats and minutes, and a button to open it.",
  screenPaths: ["/businesses"],
  location: ["Sidebar", "Your email address", "All businesses"],
  access: "Everyone who signs in can open this screen. It lists the businesses you belong to, whatever your role in each, and nobody else's. The menus show **All businesses** once you belong to two or more.",
  purpose: [
    "The **All businesses** screen is for an account with many businesses, such as a company that manages a building or a location as a business of its own. It puts them on one page, so you can see which ones need you without opening each in turn.",
    "For each business, the page shows what waits for a person now, its calls and its chats and texts over the last 30 days, the minutes it has used, and when it was last active. The numbers at the top add up all your businesses.",
    "The page is also the quickest way into a business. **Open** makes it the business you work in and shows its **Home** screen, and the items that wait for you open the screen where you deal with them.",
    "The screen only shows and opens. Nothing on it changes a business, so everything you can do in a business still happens on that business's own screens.",
  ],
  areas: [
    { name: "Create business", description: "At the top right, starts the setup of a new business, like **Create Business** in the business menu at the top of the sidebar. It is greyed out when your account owns as many businesses as it's allowed, and a line under the page's title says so." },
    { name: "Totals", description: "Five numbers over all your businesses, whatever you search or filter. **Businesses** counts them, with how many are answering and how many are not set up. **Needs attention** counts the businesses with something open, with the number of open items in all. **Calls, last 30 days** and **Chats and texts, 30 days** add up every business, each with the change from the 30 days before. **Live now** counts the calls in progress and the businesses they are in. A narrower screen leaves out the first of the five." },
    { name: "Search by name or number", description: "Type part of a business's name or of one of its phone numbers, and the list keeps the businesses that match. Capital letters and accents don't matter, and a number matches however it is spaced, from three digits on. The cross in the box clears the search." },
    { name: "Filters", description: "**All**, **Needs attention**, **Near minutes limit**, **Not set up** and **Live now**, each with the number of businesses in it within your search. **Near minutes limit** holds the businesses that have used 80% or more of their minutes, or all of them. **Not set up** holds those whose setup isn't finished or that have no phone number yet." },
    { name: "Sort", description: "The order of the list. **Needs attention** puts the businesses with the most open items first and is the order the page opens in. The others are **Name**, **Most calls** over the last 30 days, **Most minutes used**, by the share of its minutes each business has used, and **Latest activity**, which puts a business with a call in progress first." },
    { name: "Business", description: "The business's name with its phone number, **no number yet** when it has none, and how many more numbers it has when it has several. Select the name to open the business." },
    { name: "Needs attention", description: "What waits for a person in the business right now: website chats waiting for someone on your team, follow-ups from calls, and questions your AI receptionist couldn't answer. A business that isn't ready to answer shows **Not set up** first. A wide screen shows the first two and counts the others, such as **+1**, and **None** means nothing waits. Select one to open the business on the screen where you deal with it." },
    { name: "Calls", description: "The calls that started in the last 30 days, today included, by the business's own calendar. The small arrow and percentage beside the number compare it with the 30 days before." },
    { name: "Chats and texts", description: "The messages in website chats and text conversations over the same 30 days. The table leaves this column out where the screen is too narrow for it." },
    { name: "Minutes used", description: "The call minutes the business has used this month, out of the minutes its plan includes, with the plan's name. The bar turns amber from 80% and red with **Limit reached** when the minutes are used up and calls can't start. For a business on prepaid packs, it shows the minutes used out of what its packs hold. A line under it shows the minutes still left in top-ups. A business whose plan sets no number shows only the minutes it used, or **No limit**." },
    { name: "Last activity", description: "How long ago the business last had a call, a message or a booking. **Live call** shows instead while a call is in progress, and **No activity yet** for a business that has had none." },
    { name: "Open", description: "Makes the business the one you work in and opens its **Home** screen. The button with three dots beside it opens the business straight on its **Calls**, **Messages**, **Agent** or **Settings** screen. A business whose setup isn't finished shows **Finish setup** instead, which opens its setup where it was left." },
    { name: "Pages", description: "Under the list, a line says which businesses are showing and how many match. With more than 25, **Rows per page** sets 25, 50 or 100 to a page, and **Previous** and **Next** move between pages." },
    { name: "Phones and tablets", description: "On a narrower screen, each business is a card instead of a table row, with the same name, open items, numbers, minutes and buttons." },
  ],
  tasks: [
    {
      title: "Open a business",
      steps: [
        "Open the menu with your email address at the bottom of the sidebar and select **All businesses**.",
        "Find the business in the list, or type part of its name or phone number in the search box.",
        "Select **Open** on its row. The business's **Home** screen opens, and the sidebar shows its name.",
      ],
    },
    {
      title: "See which businesses need you",
      steps: [
        "Select the **Needs attention** filter. The list keeps the businesses with something open, the one with the most first.",
        "Read what waits in each one in the **Needs attention** column.",
        "Select an item, such as **2 chats waiting**, to open that business on the screen where you deal with it.",
      ],
    },
    {
      title: "Find the businesses that are running out of minutes",
      steps: [
        "Select the **Near minutes limit** filter.",
        "Set the order to **Most minutes used** to see the fullest first.",
        "Select the three dots beside **Open** and choose **Settings** to open the business's **Usage** tab. Its **Plan** tab is where you change the plan.",
      ],
    },
    {
      title: "Finish setting up a business",
      steps: [
        "Select the **Not set up** filter.",
        "Select **Finish setup** on a business whose setup isn't finished. Its setup opens at the step where it was left.",
        "For a business that only lacks a phone number, select **Not set up** on its row to open the **Phone number** tab of its **Settings**.",
        "To come back before the setup is done, select **All businesses** at the top right of the setup screen.",
      ],
    },
    {
      title: "Switch business from the sidebar",
      steps: [
        "Select the business's name at the top of the sidebar.",
        "With more than 10 businesses, the menu shows a search box and up to eight names. Type part of a name to find another.",
        "Select the business. The screen you are on reloads for it.",
        "Select **All businesses** in the same menu to open this page.",
      ],
    },
  ],
  notes: [
    "The calls and the chats and texts are counted every five minutes, so a call that just ended can take a few minutes to show in them. What waits for a person, the calls in progress and the minutes are read when the page loads.",
    "The page refreshes its numbers every minute while it is open, and when you come back to its tab.",
    "The 30 days follow each business's own time zone and include today. The change beside a number compares them with the 30 days before that.",
    "The questions your receptionist couldn't answer count only in the businesses where you are an owner or an admin, as on the **Home** screen.",
    "The page's address keeps your search, filter, order and rows per page, so a bookmark or a link you share opens the same view for someone with their own businesses.",
    "Opening a business here is the same as choosing it in the business menu at the top of the sidebar. The dashboard stays on that business until you choose another.",
    "A new business shows a dash in place of its 30-day numbers until its first count, which takes a few minutes. A message above the list says how many businesses are still being counted.",
    "An account can own up to 500 businesses, and fewer where its plans say so. The businesses you only belong to as an admin, a scheduler or a viewer don't count toward that number, and they are all listed here.",
  ],
  troubleshooting: [
    {
      question: "I can't find All businesses in the menu. Where is it?",
      answer: "The menus show **All businesses** once your account belongs to two or more businesses. With one business, there is nothing to switch to, so the entry stays hidden. Create a second business with **Create Business** in the business menu at the top of the sidebar, or accept an invitation to one, and the entry appears.",
    },
    {
      question: "A business I belong to isn't in the list. Why?",
      answer: "Check the search box and the filters first: clear the search and select **All**. The list holds the businesses your account belongs to now, so a business you were removed from, or one that was deleted or canceled, is no longer in it. If you were invited with another email address, sign in with that address to see it.",
    },
    {
      question: "The calls here don't match the number on a business's Home screen. Which is right?",
      answer: "Both are right. They count slightly different days. This page counts whole days by the business's calendar: today and the 29 days before. **Home** counts back 30 days from the minute it loads, so it can show a few more calls, those from the same hours 30 days ago. This page also counts every five minutes, so a call that just ended can take a few minutes to show. A message above the list says so when the numbers are still being counted or were last counted a while ago.",
    },
    {
      question: "Why does a business show Not set up?",
      answer: "Either its setup isn't finished, or its plan includes a phone number and it doesn't have one yet. Hold the pointer over **Not set up** to see which. **Finish setup** opens the setup, and for a missing number, **Not set up** opens the **Phone number** tab of the business's **Settings**.",
    },
    {
      question: "I opened a business that isn't set up, and now I only see its setup. How do I get back?",
      answer: "Select **All businesses** at the top right of the setup screen. It opens this page under one of your businesses that is set up, and the unfinished business keeps its setup where you left it.",
    },
    {
      question: "The page says the 30-day numbers may be behind. What does that mean?",
      answer: "The calls and the chats and texts were last counted more than two hours ago, so the newest ones may be missing. The open items, the calls in progress and the minutes are still current. If the message stays, contact support.",
    },
    {
      question: "Why is Create business greyed out?",
      answer: "Your account owns as many businesses as it's allowed. If the line under the title says to upgrade, a higher plan on one of your businesses lets you add more. Otherwise, delete a business you no longer need on its **Team** tab before you create another.",
    },
    {
      question: "It says a business couldn't be opened. What can I do?",
      answer: "Check your connection and select **Open** again. If it keeps happening, reload the page: you may no longer belong to that business, and it then leaves the list.",
    },
    {
      question: "The page says my businesses couldn't be loaded.",
      answer: "Select **Try again**. If it keeps happening, check your connection and reload the page.",
    },
  ],
  related: ["home", "usage", "plan", "phone-number", "messages", "questions", "team", "onboarding-business", "account"],
  keywords: ["master dashboard", "multiple businesses", "all locations", "all buildings", "portfolio", "switch business", "business list", "overview of businesses", "property management", "search businesses", "multi-location"],
};

export default article;
