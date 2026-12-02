import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "survey-results",
  title: "Survey results",
  section: "agent",
  summary: "Read what people answered to one survey: how many responded and how far they got, what each question's answers come to, which cohorts the responses fall into, and every response, which you can save as a file.",
  screenPaths: ["/agent/surveys/{surveyId}/results"],
  location: ["Sidebar", "Agent", "Surveys", "Results under a survey's name"],
  access: "Everyone on the team can read a survey's results and its cohorts, open a response and export the responses. Only owners and admins can add, change and remove cohorts. On this screen and in the export, a respondent's name, phone number and email show only when they agreed to a follow-up.",
  purpose: [
    "A survey's results count what people answered. The row of choices at the top says which responses are in view, such as those of the last 30 days or of one channel, and every number, chart and list below it counts exactly those responses. The team's own calls from the **Test Call** button are left out of every number until you turn on the switch that counts them. A person counts once within the days their survey sets, so the other responses they give in those days, the repeats, are left out in the same way.",
    "A response is one call or chat with a receptionist that asks the survey, and it is listed as soon as the conversation starts. A chat's answers are saved as the visitor gives them. A call's answers are read from the call shortly after it ends, and the call shows as **Under way** until then.",
    "People decide for themselves whether to answer, so the results describe the ones who did, not everyone you serve. A share, a score or an average worked out from fewer than 30 answers swings on a single answer, so a question with so few answers shows its counts only.",
    "A cohort is a group of responses that a rule picks out, such as everyone who gave a score of 0 to 6. A response joins every cohort whose rule it meets once its answers are in, so it can be in more than one. Narrow the results to a cohort to read that group on its own, and have a cohort alert the team to each new response that joins it.",
  ],
  areas: [
    { name: "Surveys", description: "The link at the top goes back to the **Surveys** list." },
    { name: "Edit survey", description: "The button beside the survey's name opens the survey's editor, where its questions are written and published." },
    { name: "Period", description: "The days the results cover: **All time**, **Today**, **Last 7 days**, **Last 30 days**, **Last 90 days**, **This month**, **Last month** or **This year**. Days are counted in the business's time zone. The calendar button before the list, **Choose the days**, takes a first and a last day of your own, up to today, and the list then shows those days." },
    { name: "Channel, Receptionist, QR sign and Language", description: "Each list narrows the results to one channel, one receptionist, one QR sign or one language. A list shows only when the period's responses differ in it, so a survey that one receptionist asks has no **Receptionist** list. Under **QR sign**, **No sign** stands for the responses that no sign brought. Under **Language**, **Not known** stands for the responses that have no language." },
    { name: "Cohort", description: "A list of the survey's cohorts, which shows once the survey has one. Choose a cohort to narrow the results to the responses in it, or **All cohorts** to count every response again." },
    { name: "Count test conversations", description: "A switch that shows when the period holds calls made with the **Test Call** button, and says how many, such as **Count 2 test conversations**. Turn it on to count them with the other responses." },
    { name: "Count repeat responses", description: "A switch that shows when the period holds repeats, and says how many, such as **Count 3 repeat responses**. A repeat is another response from a person who already counts, given within the days the survey counts a person once. Turn it on to count the repeats with the other responses." },
    { name: "Clear filters", description: "Shows once a period or a list is chosen. It goes back to all time and every response, and leaves the two switches as they are." },
    { name: "Export CSV", description: "Saves the responses in view as a file for a spreadsheet, with one row for each response and one column for each question. The button is off while the page loads a view you just chose." },
    { name: "Responses, Took part, Finished and Declined", description: "Four numbers for the responses in view. **Responses** counts them all, with how many were spoken and how many typed. **Took part** counts the ones that answered at least one question, **Finished** the ones that reached the end of the survey, and **Declined** the ones that answered no question. Once 30 responses are over, **Took part** shows its share of them, and once 30 took part, **Finished** shows its share of those. A line under the numbers says how many responses are still under way or haven't been read yet." },
    { name: "Responses over time", description: "A chart of the responses in view, with spoken and typed responses in two colors. It counts by day for a period of up to 92 days, by week for up to two years and by month beyond that. A week runs from Sunday. Point at a bar to read its numbers." },
    { name: "Where responses came from", description: "How the responses in view split by **Channel**, **QR sign**, **Receptionist** and **Language**, each as a list of counts. A list shows only when the responses differ in it, and the card is left out when they differ in nothing." },
    { name: "Cohorts", description: "The survey's cohorts, in the order they were added. Each shows its name, its rule in words, its description, and a bar and a number for how many of the responses in view are in it. Select a cohort's name to narrow the results to its responses, and select it again to show all responses. **Sorting earlier responses** shows beside a cohort while a new or changed rule is still being applied to the responses the survey already has. **Rule needs a look** shows when a question the rule names was changed or removed. **Alerts the team** shows on a cohort that sends the team an alert for each new response that joins. Owners and admins also see **Add cohort**, and a menu on each cohort with **Edit** and **Remove**. Until the survey has a cohort, only they see this card." },
    { name: "Answers by question", description: "One card for each question, in the survey's order, then the questions the survey no longer asks, marked **No longer asked**. A card shows the question's short name, its type of answer and its wording, then how many responses answered it, gave an unclear answer or skipped it. Under that come the figures for its type of answer, which this page lists further down." },
    { name: "Responses", description: "The responses in view, the newest first, with the times at the business. Each row shows when the response started, its channel, its status and how many questions it answered. The status is **Finished**, **Stopped part-way**, **Declined** or **Under way**, with **Test** beside it on a test conversation and **Repeat** on a repeat. **QR sign** shows once a sign has brought a response, **Receptionist** when more than one receptionist has responses, and **Cohorts**, which names the cohorts a response is in, once the survey has a cohort. Select a row's time to open the response. **Show more** brings the next 50." },
    { name: "Response", description: "The panel that opens beside the list. It shows when the response started, its status, its channel, receptionist, QR sign, language and the version of the survey it was asked. A repeat says so first, with the time at which the response that counts in its place started. Under **Cohorts** it names each cohort the response is in, with the conditions of the cohort's rule that the response met. Then comes each question of that version with its answer. Under an answer it says whether it was **Said aloud**, **Pressed on the keypad** or **Typed in the chat**, and it quotes the respondent's own words when they say more than the answer does. A question with no answer reads **Not asked**, **Unclear answer** or **Skipped**. **Open the call** opens a call's own screen for as long as the call is kept." },
  ],
  fields: [
    {
      title: "Score from 0 to 10",
      description: "The card of a question that takes a score from 0 to 10. Under the three groups, a column for each number from 0 to 10 shows how many gave it.",
      fields: [
        { name: "Recommend score", description: "The share of promoters minus the share of detractors, a number from minus 100 to plus 100. It shows from 30 answers on. The line under it, such as \"Give or take 26 points.\", says how far chance alone could move the score, and it shrinks as more people answer." },
        { name: "Promoters (9 and 10)", description: "How many answered 9 or 10, with their share from 30 answers on." },
        { name: "Passives (7 and 8)", description: "How many answered 7 or 8, with their share from 30 answers on." },
        { name: "Detractors (0 to 6)", description: "How many answered 0 to 6, with their share from 30 answers on." },
        { name: "Spoken and Typed", description: "The score of the spoken answers and of the typed ones, each on its own. They show when the question has both and at least one of the two has 30 answers. A side with fewer says how many answers it has and that they are too few to compute from. People tend to rate more kindly aloud than in writing, so compare spoken answers with spoken ones." },
      ],
    },
    {
      title: "Rating from 1 to 5",
      description: "The card of a question that takes a rating from 1 to 5. A column for each number from 1 to 5 shows how many gave it.",
      fields: [
        { name: "Average out of 5", description: "The average rating, to one decimal, from 30 answers on. The line under it says how far chance alone could move the average." },
        { name: "Spoken and Typed", description: "The average of the spoken answers and of the typed ones, each on its own, shown as for a score from 0 to 10." },
      ],
    },
    {
      title: "Number",
      description: "The card of a question that takes a number. Its four figures show from 30 answers on.",
      fields: [
        { name: "Average", description: "The sum of the answers divided by how many there are." },
        { name: "Middle", description: "The answer in the middle when the answers are put in order. A few very large or very small answers barely move it." },
        { name: "Lowest", description: "The smallest answer given." },
        { name: "Highest", description: "The largest answer given." },
      ],
    },
    {
      title: "Yes or no, One choice and Several choices",
      description: "The cards of questions with fixed answers. Each answer has a bar, how many gave it and, from 30 answers on, its share of the people who answered the question.",
      fields: [
        { name: "Yes and No", description: "How many said yes and how many said no." },
        { name: "Choices", description: "How many picked each choice. On **Several choices** a person can pick more than one, so the shares add up to more than 100%. A choice the survey no longer offers stays on the card, marked as no longer offered." },
      ],
    },
    {
      title: "Date and Open answer",
      fields: [
        { name: "Date", description: "How many answers fall in each month." },
        { name: "Open answer", description: "The five latest answers in the respondents' own words, each with the time its response started. Every answer is in the responses below the cards and in the export." },
      ],
    },
    {
      title: "New cohort and Edit cohort",
      description: "The window that **Add cohort** opens, and that **Edit** in a cohort's menu opens. Saving a new cohort, or a cohort whose rule you changed, also sorts the responses the survey already has, which can take a moment.",
      fields: [
        { name: "Name", description: "What your team calls the cohort, such as Detractors, in up to 60 characters. Two cohorts of one survey can't have the same name." },
        { name: "Description", description: "Optional. A line on what the cohort is for, in up to 200 characters. It shows under the cohort's rule." },
        { name: "Rule", description: "One to five conditions on the survey's answers. **Add condition** adds one, and the button at the end of a condition removes it. With two or more, the list above them says whether a response is in the cohort when it meets **all of the conditions** or **any of the conditions**." },
        { name: "Question", description: "The question a condition is about, by its short name." },
        { name: "Comparison", description: "How the answer is compared. A score, a rating and a number take **is**, **is not**, **is at least** and **is at most**. Yes or no and one choice take **is** and **is not**. Several choices take **includes** and **doesn't include**. A date takes **is on or after**, **is on or before** and **is within the next (days)**, which counts from the day the response started. Every question also takes **was answered** and **wasn't answered**, and an open answer takes only those two." },
        { name: "Answer and Days", description: "What the answer is compared with: a number, yes or no, one of the question's choices, a date, or a number of days." },
        { name: "Alert the team", description: "A switch that starts off. While it is on, each new response that joins the cohort sends an email or a text message to everyone on the team who takes this alert. The alert names the survey and the cohort and holds none of the answers. An alert by email has a button that opens the response on this page. The responses already in the cohort send nothing." },
      ],
    },
    {
      title: "Export CSV",
      description: "The columns of the file, in order. The headings and the file's own words are in the language you use the dashboard in.",
      fields: [
        { name: "Response", description: "A code that names the response and is the same in every export." },
        { name: "Started", description: "When the response started, in two columns: by the clock at the business, and as a universal time that a spreadsheet can sort." },
        { name: "Status, Channel, Language, Version, Receptionist and QR sign", description: "What the response's panel shows under the same names." },
        { name: "Test", description: "Yes for a test conversation and no for every other response." },
        { name: "Repeat", description: "Yes for a repeat and no for every other response. The file holds repeats only while the switch that counts them is on." },
        { name: "Cohorts", description: "The names of the cohorts the response is in, with a semicolon between them. The file has this column only when the survey has a cohort." },
        { name: "May follow up", description: "Yes or no when the respondent answered the survey's follow-up question, and empty otherwise." },
        { name: "Contact name, Contact phone and Contact email", description: "Filled in only for a respondent who agreed to a follow-up." },
        { name: "Questions", description: "One column for each question, headed with its short name and holding the answer. A column is empty when the question wasn't asked, was skipped or got an unclear answer." },
      ],
    },
  ],
  tasks: [
    {
      title: "See how a survey did last month",
      steps: [
        "Open **Surveys** in the sidebar and select **Results** under the survey's name.",
        "Under **Period**, choose **Last month**.",
        "Read the four numbers at the top, then each question's card under **Answers by question**.",
      ],
    },
    {
      title: "Look at the answers from one channel",
      steps: [
        "Open **Channel** and choose a channel, such as **Phone call**.",
        "Every number, both charts and the list now count that channel's responses only.",
        "Select **Clear filters** to see every response again.",
      ],
    },
    {
      title: "Follow the people who gave a low score",
      steps: [
        "Under **Cohorts**, select **Add cohort** and type a **Name**, such as Detractors.",
        "Under **Rule**, choose the question that takes the score, then **is at most**, then 6.",
        "Select **Add cohort**. The survey's earlier responses are sorted, and the cohort's number fills in by itself.",
        "Select the cohort's name to read the results of its responses only, and select it again to show all responses.",
      ],
    },
    {
      title: "Change or remove a cohort",
      steps: [
        "Under **Cohorts**, open the menu at the end of the cohort's row.",
        "Select **Edit**, change the name, the description or the rule, and select **Save**. A changed rule sorts the survey's responses again.",
        "To take the cohort away, select **Remove** in the same menu, then **Remove cohort**. The responses themselves stay.",
      ],
    },
    {
      title: "Get an alert when a response joins a cohort",
      steps: [
        "Under **Cohorts**, open the menu at the end of the cohort's row and select **Edit**.",
        "Turn on **Alert the team** and select **Save**. **Alerts the team** now shows beside the cohort.",
        "Each person on the team chooses whether they get the alert. Open **Settings**, select the **Notifications** tab and find **Survey response joined a cohort**, which starts ticked for email.",
        "To try it, choose the receptionist that runs the survey in the dropdown beside **Test Call**, make a test call and give answers that meet the cohort's rule. The alert comes shortly after the call ends and says that it is a test.",
        "Select the button in the alert's email to read the response. It opens beside the survey's results, which show the cohort's responses.",
      ],
    },
    {
      title: "Read one person's answers",
      steps: [
        "Scroll to **Responses** and select the time of the response.",
        "Read the answers in the panel. On a call, **Open the call** opens its screen, with the recording and the transcript for as long as they are kept.",
        "If the person agreed to a follow-up, their name and how to reach them show under **Agreed to a follow-up**, with **Open the contact**.",
      ],
    },
    {
      title: "Save the responses for a spreadsheet",
      steps: [
        "Choose the period, and anything else that narrows the results to the responses you want.",
        "Select **Export CSV**. The button counts the responses as it reads them, then your browser saves the file.",
        "Open the file in your spreadsheet.",
      ],
    },
    {
      title: "Count the team's own test calls",
      steps: [
        "Find the switch in the top row that names test conversations, such as **Count 2 test conversations**.",
        "Turn it on. The test calls now count in every number and show in the list with **Test**.",
        "Turn it off again before you read the results for real.",
      ],
    },
    {
      title: "Count the repeats of people who answered more than once",
      steps: [
        "Find the switch in the top row that names repeat responses, such as **Count 3 repeat responses**.",
        "Turn it on. The repeats now count in every number and show in the list with **Repeat**.",
        "Select a repeat's time to read it. Its panel says when the response that counts in its place started.",
        "Turn it off again to count each person once.",
      ],
    },
  ],
  notes: [
    "Only a survey that was published has results. **Results** shows under its name on the **Surveys** screen and at the top of its editor.",
    "An archived survey keeps its results. Find it under **Archived** on the **Surveys** screen.",
    "A response is kept for 13 months from the day it started, then deleted with its answers, and the results stop counting it. To keep responses for longer, save them with **Export CSV** before then.",
    "A person is a phone number or a browser. Within the days set under **Days before the same person counts again** in the survey's editor, a person counts by the first response in which they answered a question, and every other response they give in those days is a repeat. Once those days have passed, their next response counts again.",
    "Someone who only declined hasn't counted yet, so the response in which they first answer a question counts. A test conversation is never a repeat.",
    "A repeat is kept, read and sorted into cohorts like any response. A cohort's alert for a repeat says that it is one.",
    "When a response is deleted after its 13 months, the earliest repeat of it that answered a question counts in its place.",
    "People who call from one shared phone number count as one person. Someone who answers from another phone or another browser counts as a new person.",
    "A change to the days in the survey's editor applies to the responses that come after it. The earlier ones stay as they were.",
    "A question you rename keeps its answers. A question whose type of answer you change counts only the answers given since, and its card says how many earlier responses it leaves out.",
    "Days and times are the business's own, whatever time zone your computer is in.",
    "A response joins its cohorts once it is over. A response that is still **Under way** is in none.",
    "A cohort's number counts the responses in view, so it changes with the period and the lists in the top row. A survey can have up to 20 cohorts.",
    "A condition counts only for responses that were asked its question with the type of answer it had when the rule was saved. A new name or description leaves a cohort's responses as they are.",
    "A cohort's alert is sent once for a response, when the response joins the cohort after its conversation is over. Sorting earlier responses by a new or changed rule sends no alert, and neither does turning **Alert the team** on.",
    "Every response that joins a cohort with **Alert the team** on sends an alert, so the switch suits a cohort that few responses join.",
    "A response can also go to your own systems when it ends, and again for each cohort it joins, whether or not the cohort alerts the team. An owner or admin sets that up on the **Webhooks** screen.",
    "The button in an alert's email opens its response even when the results leave it out, as they do a test conversation or a repeat. When the survey no longer has the response, the page says so in its place.",
    "A QR sign is named only on a chat or a browser call that started on the page the sign opened. A phone call never names a sign.",
    "When one QR sign brings 10 responses within an hour, everyone on the team who takes the alert **Many survey responses from one QR sign** gets it, at most once a day for each sign. Test conversations and repeats are not counted. The button in its email opens this screen with the sign selected under **QR sign**.",
    "A browser that keeps nothing between visits counts as a new person each time, and so does everyone a sign's address was passed on to. That alert is how you learn of it, since the results can't tell such responses from any others.",
    "Only a call whose answers were read has a language. A website chat's response has none, so chats count under **Not known**.",
    "An export holds the newest 20,000 responses in view at most. For more, export one period at a time.",
    "In the file, a text that starts with a plus, minus, equals or at sign gets an apostrophe in front, so a spreadsheet shows it as text and never runs it as a formula. A phone number is such a text. Such a sign gets an apostrophe too when it comes right after a semicolon, a tab or a line break inside a text, because some spreadsheets start a new cell there.",
  ],
  troubleshooting: [
    {
      question: "Why does a question show only counts, with no score and no shares?",
      answer: "Fewer than 30 answers to it are in view, and the card says so. A score or a share of so few would swing on a single answer. Choose a longer period, or select **Clear filters**, to bring more answers into view.",
    },
    {
      question: "A call was made, but its answers aren't in the results. Why?",
      answer: "A call's answers are read shortly after the call ends. Until then its response shows as **Under way** with no answers. If it stays that way long after the call, the answers couldn't be read. Open the response and select **Open the call** to read the transcript.",
    },
    {
      question: "My own test call isn't in the results. Where is it?",
      answer: "Calls from the **Test Call** button are left out until you turn on the switch in the top row that names test conversations. The switch shows only when the period holds a test conversation, so check **Period** too.",
    },
    {
      question: "Someone answered twice, but the results count one response. Why?",
      answer: "Their second response came within the days the survey counts a person once, so it is a repeat. Turn on the switch in the top row that names repeat responses to count it too. To count every response from now on, open the survey's editor and set **Days before the same person counts again** to 0.",
    },
    {
      question: "Why is there no switch for repeat responses in the top row?",
      answer: "The switch shows only when the period holds a repeat, so check **Period**. A survey with 0 under **Days before the same person counts again** has no repeats, and neither does one that nobody answered twice.",
    },
    {
      question: "Why don't I see a respondent's name or number?",
      answer: "Contact details show only when the survey has a question that asks whether you may follow up and the respondent said yes. When they said no, the response's panel says so. Add such a question in the survey's editor to ask people from now on.",
    },
    {
      question: "A new cohort shows 0 responses. Why?",
      answer: "While **Sorting earlier responses** shows beside the cohort, the survey's earlier responses are still being sorted, and the number fills in by itself when that is done. If it stays at 0, no response in view meets the rule. Select **Clear filters** to count every response, or select **Edit** in the cohort's menu to check the rule.",
    },
    {
      question: "What does Rule needs a look mean?",
      answer: "A question the rule names was removed from the survey, or its type of answer was changed. The cohort keeps the responses it has, but no new response can meet that condition. Select **Edit** in the cohort's menu, set the condition again and select **Save**.",
    },
    {
      question: "Why can't I add a cohort?",
      answer: "Only owners and admins see **Add cohort** and the cohorts' menus. For them, **Add cohort** is off once the survey has 20 cohorts. Remove a cohort to add another.",
    },
    {
      question: "A cohort has Alert the team on, but I get no alert. Why?",
      answer: "Each person chooses their own alerts. Open **Settings**, select the **Notifications** tab, and check that **Email** or **SMS** is on under **Channels** and that **Survey response joined a cohort** is ticked in that column. An alert is sent only for a response that joins the cohort after the switch was turned on, once its conversation is over. A call's answers are read shortly after the call ends, so its alert comes then.",
    },
    {
      question: "One QR sign brought many responses in a short time. Can I trust them?",
      answer: "Select the sign under **QR sign** in the top row and read its responses in the list. At an event or on a busy day they are what you would expect. Responses that look alike or came seconds apart may be one person answering again and again, which the results can't rule out. To get an alert when a sign brings 10 responses within an hour, open **Settings**, select the **Notifications** tab and tick **Many survey responses from one QR sign**.",
    },
    {
      question: "Why is a list such as QR sign missing from the top row?",
      answer: "A list shows only when the period's responses differ in it. When no sign has brought a response in the period, there is nothing to choose between, so **QR sign** is left out.",
    },
    {
      question: "Why do the results for an old period count fewer responses than they did?",
      answer: "A response is deleted 13 months after it started, with its answers, so a period that reaches further back counts only the responses that are left. Save the responses you want to keep with **Export CSV** before they reach that age.",
    },
    {
      question: "The export says the file holds only the newest 20,000 responses. What do I do?",
      answer: "Choose a shorter period under **Period** and export again, one period at a time, until you have them all.",
    },
    {
      question: "The screen says the results couldn't be loaded. What now?",
      answer: "Select **Try again**. If you had narrowed the results, **Clear filters** shows them all again.",
    },
  ],
  related: ["surveys", "survey-editor", "call-details", "contact-details", "qr-code", "notifications", "webhooks"],
  keywords: ["survey answers", "survey report", "survey responses", "NPS", "net promoter score", "recommend score", "export responses", "CSV export", "survey charts", "cohorts", "segments", "groups of responses", "detractors", "cohort alert", "alert the team", "low score alert", "repeat responses", "duplicate responses", "answered twice", "same person", "many responses from one sign", "QR sign alert"],
};

export default article;
