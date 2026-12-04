# The Survey editor screen in the RealInfoBot app

Write one survey: what it is for, what the receptionist says around it, its questions and who asks it, then save your work and publish it.

- Where to find it: Sidebar > Agent > Surveys > Select a survey
- Who can use it: Everyone on the team can open a survey and read it. Only owners and admins can change, save and publish it, or pause, resume, archive, restore or delete it. An archived survey can't be changed until it is restored.
- Address: `/agent/surveys/{surveyId}`

Also known as: questionnaire, survey questions, question types, rating, score from 0 to 10, skip logic, conditional questions, publish a survey, first draft, AI draft, write with AI.

## What the Survey editor screen is for

A survey's page holds everything about one survey, in the order a conversation meets it: what the survey is for, what the receptionist says first, the questions, what it says last and which receptionists ask it.

You work on a draft. **Save** keeps the draft without changing what people are asked, and **Publish** makes it the version that new conversations get. Each publication gets a version number, and a published version never changes.

Three things are not part of the draft and apply as soon as you save: the survey's name, the receptionists under **Who asks**, and the days before the same person counts again.

A survey that was never published can start from a first draft that AI writes from your own words. You read it and change it like anything else in the draft.

## What you see on the Survey editor screen

- **Surveys**: The link at the top goes back to the **Surveys** list. With unsaved changes, it asks before it leaves.
- **Name and status**: The survey's name with what it is doing: **Draft**, **Running**, **No receptionist**, **Paused** or **Archived**. **Unpublished changes** shows beside it when the draft on the page differs from the published version. The line under the name gives the published version and the day it was published.
- **Results**: The button at the top of a survey that was published, for everyone on the team. It opens what people answered. With unsaved changes, it asks before it leaves.
- **Save and Publish**: For owners and admins. **Save** keeps your changes, and is greyed out when there is nothing to save or when the name or the days field can't be saved as typed. **Publish** saves first, then publishes the draft. On a survey that already has a published version it reads **Publish changes**, and is greyed out while the draft is the same as that version.
- **More options**: The menu beside **Publish**, for owners and admins: **Pause** on a published survey that isn't paused or **Resume** on a paused one, **Archive**, and **Delete** on a survey that was never published. **Archive** first saves what you changed on the page, so a restored survey has it. An archived survey shows **Restore** in place of the buttons.

## What you see on the Survey editor screen (continued)

- **The same buttons at the bottom**: The buttons at the top of the page stand again at the bottom, under **Who asks**. They do the same as the ones at the top, so you can save or publish a long survey from where you stopped typing, without scrolling back up.
- **Things to finish before publishing**: A list above the cards of what the draft still needs before it can be published, such as an opening or a question's short name. It shows up to 8 lines and counts the rest, and it goes away when nothing is left. A draft can be saved with things still to finish.
- **Start with a first draft**: The card above the others on a survey that was never published, for owners and admins. **Write a draft** opens a form where you say what you want to learn, and AI writes the survey's wording and questions into the page for you to change.
- **About the survey**: The card with the survey's name, what it is for, who reads the answers and how long it takes.
- **Opening and closing**: The card with what the receptionist says before the first question and after the last.
- **Questions**: One card for each question, numbered in the order asked. The arrows at the top of a card move the question up or down, and the button beside them removes it. Below the cards, choose a **Type of answer** and select **Add question** to add a question at the end. A survey can have up to 20 questions.

## What you see on the Survey editor screen (continued)

- **Closings by answer**: Closings for people who gave a certain answer, such as an apology after a low score. **Add closing** adds one, up to 5, once the survey has a question. When several fit a person's answers, the first one is used, and when none fits, the survey's usual closing is.
- **Who asks**: The receptionists that ask this survey, the days before the same person counts again, and **Add a receptionist**, which opens the **AI agents** screen with its form for a new receptionist.

## Write a first draft, on the Survey editor screen

The form that opens from **Write a draft**. What you type stays in the form while the page is open, so you can ask again in other words.

- **What should the survey ask about?** (Required): What you want to learn and who answers, or the questions you already ask, pasted as a list. Write in the language the survey should be in. From 10 to 6,000 characters.

## About the survey, on the Survey editor screen

A website chat also shows what the survey is for, who reads the answers and how long it takes on a card, before the visitor's first message. The card also says that the answers are kept for 13 months and then deleted.

- **Name** (Required): What your team calls the survey. The people who answer never hear it. Up to 80 characters. A change applies as soon as you save.
- **What the survey is for** (Sometimes required): One line the receptionist can say, such as "To hear how your visit went". Up to 200 characters. A draft saves without it, and publishing needs it.
- **Who reads the answers** (Sometimes required): Who sees what people say, such as "The clinic's manager". The receptionist tells people. Up to 120 characters. A draft saves without it, and publishing needs it.
- **How long it takes**: From 1 to 15 minutes, 3 to start with. The receptionist tells people, and keeps the survey to about this long.

## Opening and closing, on the Survey editor screen

- **Opening** (Sometimes required): What the receptionist says first. It then says that it is an AI and that the conversation is recorded, and asks whether to start, so don't end your words with a question. A website chat shows the opening as its first message, with the same question after it. Up to 400 characters. Publishing needs it.
- **Closing** (Sometimes required): What the receptionist says after the last question. Up to 300 characters. Publishing needs it.

## Questions, on the Survey editor screen

The fields on each question's card. Some show only for certain types of answer.

- **Question** (Sometimes required): The question as the receptionist asks it. A question with fixed answers is asked in these exact words. Up to 300 characters. Publishing needs it.
- **Short name** (Sometimes required): What results and exports call the question, such as "Recommend" or "Wait time". Up to 80 characters. Publishing needs it.
- **Type of answer**: What counts as an answer: **Open answer**, **Number**, **Yes or no**, **One choice**, **Several choices**, **Rating from 1 to 5**, **Score from 0 to 10** or **Date**. Every answer is checked against it. Changing the type clears what the new type doesn't use, such as the choices.
- **Choices** (Sometimes required): For **One choice** and **Several choices**: the answers people can give, from 2 to 10. Each choice has a name of up to 60 characters, which the receptionist reads, and up to 8 other words of up to 40 characters each, typed with commas between them, that count as the same choice. A word that is another choice's name, or one of its other words, can't be used. **Add choice** adds one, and the button at the end of a choice removes it.

## Questions, on the Survey editor screen (continued)

- **Read the choices in a different order each time**: For **One choice** and **Several choices**. Turn it on for choices with no natural order, because on the phone people favour the last one they hear. A choice that takes the keypad keeps its own key in every order, so a caller may hear the keys out of order, such as 3, then 1, then 2.
- **Lowest number and Highest number** (Optional): For **Number**: the lowest and the highest answer taken. Leave either one empty for no limit. The lowest can't be above the highest.
- **What 0 means and What 10 means** (Optional): For **Score from 0 to 10**: what the lowest and the highest number stand for, such as "Not at all likely" and "Extremely likely". On **Rating from 1 to 5** the two fields are **What 1 means** and **What 5 means**. Up to 60 characters each.
- **Ask again when the answer is unclear**: The receptionist asks once more, then moves on. Nobody is made to answer. A rating or a score starts with this turned on.

## Questions, on the Survey editor screen (continued)

- **Take the answer on the phone keypad**: A caller can press the answer instead of saying it, and the receptionist says which keys to use: the rating or the score itself, a number followed by the pound key, 1 for yes and 2 for no, or a choice's key, from 1 for the first choice on the card. It shows for **Number**, **Yes or no**, **Rating from 1 to 5**, **Score from 0 to 10** and **One choice** with up to 9 choices. Only phone calls take keys, and saying the answer always works too.
- **Don't read the answer back**: For an answer people may not want to hear repeated aloud.
- **This question asks whether you may follow up**: For **Yes or no** only, and for one question of the survey. Without a yes, the response counts in the totals only.
- **Only ask if**: Asks the question only of people who gave a certain answer to an earlier question. Turn it on, then choose the **Question**, the **Comparison**, such as **is at most**, and the **Answer**. The first question has no earlier answer to depend on.

## Closings by answer, on the Survey editor screen

- **When**: The answer this closing is for: a **Question**, a **Comparison** and an **Answer**, as for **Only ask if**. A new closing starts on the survey's first rating or score, at a low answer, or on its first question when it has neither.
- **The receptionist says** (Sometimes required): What the receptionist says last to those people, in place of the usual closing. Up to 300 characters. Publishing needs it.

## Who asks, on the Survey editor screen

What you choose here applies as soon as you save, with nothing to publish.

- **Receptionists** (Optional): The receptionists whose every call and chat becomes the survey while it is running. Only receptionists that are free are offered: the default one never is, and one that already asks another survey is named under the field with that survey. A survey published with none chosen waits with the status **No receptionist**.
- **Days before the same person counts again** (Required): A phone or browser that answers again within this many days is the same person, and counts once. The survey's results leave their other responses out as repeats until you count them there. A whole number from 0 to 365, 30 to start with. 0 counts every response. A change applies to the responses that come after it.

## How to write a survey and publish it, on the Survey editor screen

1. On the **Surveys** screen, select **New survey**, enter a name and select **Add survey**.
2. In **About the survey**, say what the survey is for and who reads the answers, and choose how long it takes.
3. In **Opening and closing**, write what the receptionist says first and last.
4. Under **Questions**, choose a **Type of answer** and select **Add question**. Write the **Question** and its **Short name**, and repeat for each question.
5. Under **Who asks**, choose the receptionists that ask the survey.
6. Select **Publish**. If a list of things to finish shows above the cards, fix each line and select **Publish** again.

## How to start a survey from a first draft, on the Survey editor screen

1. Open a survey that was never published. On the **Start with a first draft** card, select **Write a draft**.
2. Under **What should the survey ask about?**, say what you want to learn and who answers, or paste the questions you already ask.
3. Select **Write draft** and wait. It can take up to a minute.
4. Read the draft on the page and change what doesn't fit. Check each question's **Type of answer** and its choices.
5. Select **Save**, or **Publish** when the survey is ready.

## How to ask a question only after a certain answer, on the Survey editor screen

1. Put the question below the one it depends on, with the arrows at the top of its card.
2. Turn on **Only ask if** on its card.
3. Choose the earlier **Question**, a **Comparison** and the **Answer**, such as a score that **is at most** 6.
4. Select **Save**, or **Publish** when the survey is ready.

## How to change a survey that is running, on the Survey editor screen

1. Open the survey and make your changes. People keep getting the published version meanwhile.
2. Select **Save** to keep the draft. **Unpublished changes** shows beside the survey's name.
3. Select **Publish changes** when the new version is ready. Conversations that start after that get it.

## How to say something else at the end after a certain answer, on the Survey editor screen

1. Under **Closings by answer**, select **Add closing**.
2. Under **When**, choose the question, the comparison and the answer the closing is for.
3. In **The receptionist says**, write the closing, such as an apology after a low score.
4. Select **Save**, or **Publish** when the survey is ready.

## How to give a survey to another receptionist, on the Survey editor screen

1. Under **Who asks**, open **Receptionists** and select the receptionist, or remove one with the cross beside its name.
2. Select **Save**. The change applies at once, with nothing to publish.

## Good to know about the Survey editor screen

- **Save** never changes what people are asked. Only **Publish** does, and only for conversations that start after it.
- A first draft only fills the page. Nothing is saved until you select **Save**, and nobody is asked until you select **Publish**.
- A new first draft takes the place of the wording, the questions and the closings by answer on the page. The survey's name, its receptionists and its days stay. To go back to what was saved, reload the page without saving.
- A first draft has no closings by answer and no question that depends on an earlier answer. Add those yourself.
- What you write for a first draft is sent to the AI model that writes it, so leave out anything private. One person can ask for up to 10 drafts an hour, and a business for up to 60 a day.
- Once a question or a choice has been published, you can rename it and it stays the same question or choice. A question you add later is always a new one, even under a name that was used before.
- When you move or remove a question, or change its type, a later question or a closing that depended on its answer may no longer fit. The list above the cards names each one until you fix it.
- The browser asks before you reload or close the page with unsaved changes, and so do the **Surveys** link, **Results** and **Add a receptionist**. The sidebar doesn't ask, so save before you open another screen.

## Good to know about the Survey editor screen (continued)

- A paused receptionist can be chosen for a survey. The survey reaches people on its calls and chats once the receptionist resumes on the **AI agents** screen.
- On a call, the receptionist starts the questions once the caller agrees to start, and ends the call itself after the closing.
- A call doesn't tell the caller how long their answers are kept. To have callers hear it, write it into **Opening**, such as "We keep your answers for 13 months".
- When **Caller verification** on the **AI settings** screen is set to **Keypad PIN**, calls keep every key a caller presses private. A survey's answers are then spoken only, whatever its questions say about the keypad.
- Archiving a survey frees its receptionists. After **Restore**, choose them again.

## Why is Publish changes greyed out? (Survey editor screen)

The draft on the page is the same as the published version, so there is nothing to publish. A change to the name, the receptionists or the days before the same person counts again needs only **Save**.

## Publishing says to finish what the list at the top names. What do I do? (Survey editor screen)

Go to the top of the page. The list names each thing the draft still needs, with the question or closing it is about. After you select **Publish** once, each field that needs something says so too. Fix them and select **Publish** again.

## Publishing says the survey is too long for a call. What do I do? (Survey editor screen)

The receptionist is given the whole survey at the start of each call, and this one doesn't fit. Shorten its questions and choices, or remove some, then select **Publish** again. A survey written in Chinese, Japanese, Russian or a similar script reaches the limit sooner.

## A message says someone else saved this survey while I was editing it. What now? (Survey editor screen)

Two people changed the same survey. Copy anything you typed that you want to keep, then select **Reload** to see their version. What you typed since your last save is lost when you reload.

## Why isn't a receptionist offered under Who asks? (Survey editor screen)

The default receptionist never asks a survey, and an archived receptionist isn't offered. A receptionist that already asks another survey is named under the field: open that survey, remove the receptionist under **Who asks** and select **Save**, then choose it here.

## The survey is published, but nobody is asked. What can I check? (Survey editor screen)

Look at the status beside the survey's name. **No receptionist** means you still need to choose one under **Who asks** and select **Save**. **Paused** means the survey needs **Resume** from **More options**. If the status is **Running**, check on the **AI agents** screen that its receptionist isn't paused.

## Why is there no Start with a first draft card? (Survey editor screen)

The card shows only on a survey that was never published, and only to owners and admins. A published survey keeps its questions, so that the answers people already gave still count. To start from a new draft, add a new survey.

## A message says nothing to ask about was found. What do I do? (Survey editor screen)

Say more about what you want to learn, such as the visit, the service or the product you ask about, or list your questions one to a line. Then select **Write draft** again.

## A message says many drafts were asked for. What now? (Survey editor screen)

You asked for 10 drafts within an hour, or your business asked for 60 within a day. Try again later, or write the survey yourself.

## The first draft left out some of my questions. Why? (Survey editor screen)

A survey can have up to 20 questions. The message that follows the draft says how many more were proposed. Shorten your list, or put the rest into a second survey.

## Why can't I change anything on the page? (Survey editor screen)

Only owners and admins can change a survey, and the page says so under the survey's name for everyone else. An archived survey can't be changed by anyone until an owner or admin selects **Restore**.
