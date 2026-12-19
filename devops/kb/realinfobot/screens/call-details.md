# The Call details screen in the RealInfoBot app

Open one call to read the transcript, play or download the recording, follow the steps the call went through and close the follow-ups your AI receptionist took.

- Where to find it: Sidebar > General > Calls > Select a call
- Who can use it: Everyone on the team can open a call, read its transcript and play or download its recording. Owners, admins and schedulers can mark follow-ups done, select **Translate** and send info packages, and only owners and admins can archive, restore and delete calls and block or unblock the caller's number.
- Address: `/calls/{callId}`

Also known as: call page, transcript, call recording, download recording, follow-up, mark done, archive call, restore call, delete call, remove call, delete recording, delete transcript, block number, block caller, unblock number, spam caller, call events, callback, call ID, copy phone number, keypad, translation, translate call.

## What the Call details screen is for

A call's page shows one call: who called, when and for how long, which receptionist answered when the business has several AI agents, what was said, the recording, and any message or request the receptionist took for your team that is still open.

You reach it by selecting a call on the **Calls** screen, the title of a callback or cancellation request that came from a call in **Action required** on **Home**, or a call on a contact's **Activity** tab. The email your team can get after a call the caller spoke on links to it too.

Use it to check how the receptionist handled a caller, to follow up on a message, to block a number you don't want calls from, to keep the **Calls** list tidy by archiving calls you don't need there, such as your own test calls, and to delete a call you don't want to keep at all.

## What you see on the Call details screen

- **Calls**: The link at the top goes back to the **Calls** list.
- **Caller**: The caller's name as the page title. Without a saved name, it shows their number or email address, or **Phone caller** or **Web caller** when the caller left no details. **Blocked** shows, with the date, while the caller's number is blocked, or **Blocked by your receptionist on** and the date when your receptionist blocked it after an abusive call. A call that was declined because its number was blocked shows **Blocked call**, even after the number is unblocked. **Archived** shows, with the date, when the call has been archived.
- **Block number and Unblock number**: Owners and admins see **Block number** beside the caller's name on a phone call from a number the page shows, or **Unblock number** while that number is blocked. A call from a browser or from a hidden number has no number to block, so it has no button.
- **Archive, Restore and Delete**: Owners and admins see **Archive** beside the caller's name, or **Restore** on an archived call, and **Delete**, which removes the call for good.
- **Send a package**: Beside the caller's name, for everyone but viewers where the app offers info packages: opens a form to email the caller a package that is on, to an address you checked with them.

## What you see on the Call details screen (continued)

- **Call events**: The steps the call went through, from left to right, each with its time when known: **Received**, **Connected**, **Transferred** when the receptionist tried to transfer the call, then **Completed** or **Failed**. **Failed** marks a call that was missed, busy, cancelled or couldn't start because of a technical problem, and **Transferred** has a red cross when the transfer didn't go through. A call from a blocked contact goes from **Received** straight to **Blocked**. A green check marks a step the call reached, a red cross a step that failed, and a grey circle a step not reached yet, such as **Completed** while the call is still going.
- **Info packages from this call**: Under the call events, when the call asked for info packages: each package, the address it went to and its status, such as **Sent** or **Delivered**. A package the caller asked for and didn't get, most often because the address wasn't clear, shows **Waiting for the team**, with **Send** for everyone but viewers. **Open the Sent tab** opens every package email. Calls that asked for none, and apps without info packages, don't show it.

## What you see on the Call details screen (continued)

- **Transcript**: The tab that opens first. It shows the conversation turn by turn: the caller's words on the left, marked **Caller**, and the receptionist's on the right, marked **Assistant**. Keys pressed on a phone keypad show in square brackets, such as `[pressed 1]`. When the business takes keypad PINs, the keys are hidden and show as `[pressed a key]` or `[typed a PIN]`. A key pressed in the first moment of a phone call can show as `[pressed a key]` too. What a caller typed in the website chat's window during a call from it shows after `[typed]`, in quotes. When the call was in another language than the one your team reads, each turn has a translation by the AI under it, marked **AI translation**, and a line above the conversation says which language it was translated from and into, beside **Show translations**.
- **Recording**: A player for the call's audio: **Play** and **Pause**, a bar to move through the call, the time left, and **Download audio** to save the file. Until the recording is ready, or when there is none, the tab says **No recording is available for this call**.
- **Details**: The call's open follow-ups, each with **Mark done**, and **Call information**: the call's technical references, which support may ask for, and its **Duration**.

## Below the caller's name, on the Call details screen

A row of facts about the call.

- **From**: The caller's phone number, with a button to copy it. A browser call from a caller without a saved number shows **Web call** instead, and a phone call with no number to show, such as one from a hidden number, shows **No number**. These have no copy button.
- **Receptionist**: The receptionist that answered the call. It only shows when the business has several AI agents.
- **Duration**: How long the call lasted, in minutes and seconds. A dash shows while the call is in progress or when no length was recorded.
- **Started**: The date and time the call started.
- **ID**: The call's reference, shortened to fit, with a button that copies it in full. Give it to support when you ask about a call.

## Details, on the Call details screen

The third tab of the page.

- **Follow-up task**: Each open message or request the receptionist took on this call, such as a message to call the customer back or book a time, or a request to cancel an appointment. The heading reads **Follow-up tasks** when there are several. Each starts with who it is from, such as **Voice message from** and the caller's name. Below come, when the caller gave them, the number to call back, how urgent it is and when they would like the call, then what they said. A request to cancel says **Cancellation request**, followed by the appointment the caller described. When the call left nothing open, the tab says **No follow-up task for this call**.
- **Call information**: References for the call from the phone and voice services, such as **Gateway session** or **Provider call ID**, and the call's **Duration**. You only need them when support looks into a call.

## How to read what was said on a call, on the Call details screen

1. Open **Calls** in the sidebar and select the call.
2. Read the conversation on the **Transcript** tab, which opens first.

## How to read a call in another language, on the Call details screen

1. Open the call. On the **Transcript** tab, each turn's translation shows under it, marked **AI translation**.
2. To read the conversation without them, turn off **Show translations**. The choice is kept in this browser, for calls and messages alike.

## How to translate an older call, on the Call details screen

1. Open a call from before translations started, or one whose translation didn't finish. Above its transcript, owners, admins and schedulers see **Translate**.
2. Select **Translate**. It reads **Translating…** until the translation arrives, usually within seconds, and the transcript fills in by itself.

## How to listen to or download the recording, on the Call details screen

1. Select the **Recording** tab.
2. Select **Play**. Drag the bar to jump to another part of the call.
3. To keep a copy, select **Download audio**.

## How to mark a follow-up done, on the Call details screen

1. Select the **Details** tab.
2. Read the follow-up and deal with it, for example by calling the customer back.
3. Select **Mark done**. The follow-up closes and leaves **Action required** on **Home**.

## How to block a caller's number, on the Call details screen

1. Open a call from the number and select **Block number** beside the caller's name. Only owners and admins see it.
2. **Block this number?** names the number and says what blocking does. Select **Block number**, or **Cancel** to keep taking its calls.
3. **Number blocked.** shows, the page shows **Blocked** with the date, and the button becomes **Unblock number**. From the number's next call, its calls are declined before your receptionist answers, and its texts get no replies or alerts.

## How to unblock a caller's number, on the Call details screen

1. Open a call from the number and select **Unblock number**.
2. In **Unblock this number?**, select **Unblock number**. **Number unblocked.** shows, and the number's calls reach your receptionist again.

## How to archive a call, on the Call details screen

1. Select **Archive** beside the caller's name. Only owners and admins see it.
2. In **Archive this call?**, select **Archive call**, or **Cancel** to keep it.
3. **Call archived.** shows, and you return to the **Calls** list, which no longer shows the call.

## How to restore an archived call, on the Call details screen

1. Open the caller on the **Contacts** screen and select the call on their **Activity** tab, where it is marked **Archived**.
2. Select **Restore**. **Call restored.** shows, the call goes back to the **Calls** list, and you stay on its page.

## How to delete a call for good, on the Call details screen

1. Select **Delete** beside the caller's name. Only owners and admins see it.
2. **Delete this call?** says what goes with the call. Select **Delete call**, or **Cancel** to keep it. To only hide the call from the **Calls** list, archive it instead.
3. **Call deleted.** shows, and you return to the **Calls** list, which no longer shows the call. Its page no longer opens.

## How to copy the caller's number or the call's reference, on the Call details screen

1. Select the copy button beside **From** or **ID**.
2. A check mark shows for a moment once it is copied.

## Good to know about the Call details screen

- Archiving hides a call from the **Calls** list, its search and **Recent Calls** on **Home**. Nothing is deleted: the transcript, recording and follow-ups stay, the call still counts on **Home**, on the **Analytics** screen and in your usage, and its page still opens.
- There is no list of archived calls. Reach one from the caller's **Activity** tab on the **Contacts** screen, which lists their 25 latest calls, or from a link to it, such as a follow-up on **Home** or the email after the call.
- Deleting a call removes it for good, with its transcript, recording, summary, follow-ups and the messages your receptionist took during it. It can't be undone. The call no longer counts on **Home** or on the **Analytics** screen, but your usage and bill stay the same.
- Where the app offers info packages, the call's package emails leave the Sent log and their links stop working, but they still count toward your plan's package emails.
- When the caller left no number or email, such as a **Web caller**, their contact goes with the call once it has no other call, conversation or appointment. A caller with a number or email keeps their contact and the rest of their history.
- Copies made before a call is deleted stay where they are, such as the email your team got after the call or a recording you downloaded.

## Good to know about the Call details screen (continued)

- Blocking a number works for this business only, and blocks the contact behind it, the same as **Block contact** on the **Contacts** screen. A call that's still going when you block its number isn't cut off: the block applies from the number's next call. A blocked number's calls use none of your minutes.
- The **Contacts** screen lists every blocked number under **Show**, **Blocked**, where you can unblock them too.
- Marking the call's message done closes every message from that call. Each request to cancel an appointment is marked done on its own.
- **Mark done** on a request to cancel closes the request without cancelling the appointment, so cancel the appointment first. **Approve cancellation** on **Home**, or **Cancel** on the **Appointments** screen, cancels it and also closes a request that names the appointment.
- The page updates by itself while it is open. As the call ends, its steps, its length, the caller's name and the recording fill in.
- A recording is saved a short while after the call ends, usually within a few minutes, and the **Recording** tab shows it as soon as it is ready, without reloading the page.
- Transcripts, recordings and follow-ups are kept for a limited time that depends on your plan. After that, the call's page stays without them, and a follow-up still open shows as **Expired voice message**, without what the caller said.

## Good to know about the Call details screen (continued)

- Every call tells the caller, right after the greeting, that they're speaking with an AI and that the call is recorded and transcribed, unless **Tell callers about AI and recording** is turned off on the **AI settings** screen.
- Times show in your device's time zone, in the **Time format** chosen on the **Preferences** screen.
- A call is translated right after it ends, with its summary, so its translation shows when the summary does. The language your team reads is set in **Translate conversations into** on the **AI settings** screen. A turn already in that language, or one that is only a name or a number, gets no translation.

## The page says Call not found. Why? (Call details screen)

The call doesn't exist, or it belongs to another business. If you belong to several businesses, choose the one the call belongs to at the top of the sidebar, then open the link again. The page also says this when it couldn't load the call, so if the call should be there, reload the page.

## Why is there no transcript? (Call details screen)

The tab says **No transcript segments are available for this call yet** when nothing was said, for example on a call that never connected or came from a blocked contact. A transcript is also removed once it is older than your plan keeps it.

## Why is there no translation under a turn? (Call details screen)

The turn is already in the language your team reads, or it is too short to tell its language, such as a name or a number. A call from before translations started, or one whose translation didn't finish, shows **Translate** above the transcript to owners, admins and schedulers. When **Translate conversations into** is **Off** on the **AI settings** screen, new calls aren't translated, and when **Show translations** is off, translations are hidden.

## Why is there no recording? (Call details screen)

Right after a call ends, the recording takes a few minutes to be saved, and the tab shows it by itself once it is ready. If the tab still says **No recording is available for this call** well after the call, the call wasn't recorded, for example because it never connected, or its recording is older than your plan keeps it.

## The recording won't play or download. What can I do? (Call details screen)

Reload the page and try again. The link to a recording only works for a few minutes after the page loads, so a page left open for a while needs a fresh one.

## I selected Mark done and got Something went wrong. Please try again. Why? (Call details screen)

Viewers can see follow-ups but can't mark them done. Ask an owner, admin or scheduler to do it, or ask an owner or admin to change your role on the **Team** screen. If you are an owner, admin or scheduler, check your connection and try again.

## Why can't I see the Archive or Delete button? (Call details screen)

Only owners and admins can archive or delete calls, because it changes what the whole team sees. Ask an owner or admin to do it, or to change your role on the **Team** screen.

## Why can't I see Block number? (Call details screen)

Only owners and admins can block a number. A call from a browser, such as a test call or a call from your website, and a call from a hidden number have no number to block, so they have no button.

## Blocking shows This is one of your business's own numbers, so it can't be blocked. (Call details screen)

The call came from your business's phone number, or from a number your receptionist transfers calls to, such as a team member's. Blocking it would stop your own calls, so it isn't allowed, and nothing changed.

## Blocking or unblocking shows Couldn't update the block. (Call details screen)

Nothing changed, and the dialog stays open. Check your connection and try again. If your role was changed meanwhile, only owners and admins can block or unblock a number.

## Archiving shows Couldn't archive the call, or restoring shows Couldn't restore the call. (Call details screen)

Nothing changed, and the call stays where it was. Check your connection and try again. If your role was changed meanwhile, only owners and admins can archive or restore a call.

## Deleting shows This call is still going on. You can delete it once it ends. (Call details screen)

A call can't be deleted while it's going on, because its minutes are still being counted. Nothing changed. Wait for the call to end, then try again.

## Deleting shows Couldn't delete the call. (Call details screen)

Nothing was deleted, and the dialog stays open. Check your connection and try again. If your role was changed meanwhile, only owners and admins can delete a call.
