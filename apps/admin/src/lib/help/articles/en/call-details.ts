import type { HelpArticle } from "../../types";

const article: HelpArticle = {
  slug: "call-details",
  title: "Call details",
  section: "general",
  summary: "Open one call to read the transcript, play or download the recording, follow the steps the call went through and close the follow-ups your AI receptionist took.",
  screenPaths: ["/calls/{callId}"],
  location: ["Sidebar", "General", "Calls", "Select a call"],
  access: "Everyone on the team can open a call, read its transcript and play or download its recording. Owners, admins and schedulers can mark follow-ups done, select **Translate** and send info packages, and only owners and admins can archive, restore and delete calls and block or unblock the caller's number.",
  purpose: [
    "A call's page shows one call: who called, when and for how long, which receptionist answered when the business has several AI agents, what was said, the recording, and any message or request the receptionist took for your team that is still open.",
    "You reach it by selecting a call on the **Calls** screen, the title of a callback or cancellation request that came from a call in **Action required** on **Home**, or a call on a contact's **Activity** tab. The email your team can get after a call the caller spoke on links to it too.",
    "Use it to check how the receptionist handled a caller, to follow up on a message, to block a number you don't want calls from, to keep the **Calls** list tidy by archiving calls you don't need there, such as your own test calls, and to delete a call you don't want to keep at all.",
  ],
  areas: [
    { name: "Calls", description: "The link at the top goes back to the **Calls** list." },
    { name: "Caller", description: "The caller's name as the page title. Without a saved name, it shows their number or email address, or **Phone caller** or **Web caller** when the caller left no details. **Blocked** shows, with the date, while the caller's number is blocked, or **Blocked by your receptionist on** and the date when your receptionist blocked it after an abusive call. A call that was declined because its number was blocked shows **Blocked call**, even after the number is unblocked. **Archived** shows, with the date, when the call has been archived." },
    { name: "Block number and Unblock number", description: "Owners and admins see **Block number** beside the caller's name on a phone call from a number the page shows, or **Unblock number** while that number is blocked. A call from a browser or from a hidden number has no number to block, so it has no button." },
    { name: "Archive, Restore and Delete", description: "Owners and admins see **Archive** beside the caller's name, or **Restore** on an archived call, and **Delete**, which removes the call for good." },
    { name: "Send a package", description: "Beside the caller's name, for everyone but viewers where the app offers info packages: opens a form to email the caller a package that is on, to an address you checked with them." },
    { name: "Call events", description: "The steps the call went through, from left to right, each with its time when known: **Received**, **Connected**, **Transferred** when the receptionist tried to transfer the call, then **Completed** or **Failed**. **Failed** marks a call that was missed, busy, cancelled or couldn't start because of a technical problem, and **Transferred** has a red cross when the transfer didn't go through. A call from a blocked contact goes from **Received** straight to **Blocked**. A green check marks a step the call reached, a red cross a step that failed, and a grey circle a step not reached yet, such as **Completed** while the call is still going." },
    { name: "Info packages from this call", description: "Under the call events, when the call asked for info packages: each package, the address it went to and its status, such as **Sent** or **Delivered**. A package the caller asked for and didn't get, most often because the address wasn't clear, shows **Waiting for the team**, with **Send** for everyone but viewers. **Open the Sent tab** opens every package email. Calls that asked for none, and apps without info packages, don't show it." },
    { name: "Transcript", description: "The tab that opens first. It shows the conversation turn by turn: the caller's words on the left, marked **Caller**, and the receptionist's on the right, marked **Assistant**. Keys pressed on a phone keypad show in square brackets, such as `[pressed 1]`. When the business takes keypad PINs, the keys are hidden and show as `[pressed a key]` or `[typed a PIN]`. A key pressed in the first moment of a phone call can show as `[pressed a key]` too. What a caller typed in the website chat's window during a call from it shows after `[typed]`, in quotes. When the call was in another language than the one your team reads, each turn has a translation by the AI under it, marked **AI translation**, and a line above the conversation says which language it was translated from and into, beside **Show translations**." },
    { name: "Recording", description: "A player for the call's audio: **Play** and **Pause**, a bar to move through the call, the time left, and **Download audio** to save the file. Until the recording is ready, or when there is none, the tab says **No recording is available for this call**." },
    { name: "Details", description: "The call's open follow-ups, each with **Mark done**, and **Call information**: the call's technical references, which support may ask for, and its **Duration**." },
  ],
  fields: [
    {
      title: "Below the caller's name",
      description: "A row of facts about the call.",
      fields: [
        { name: "From", description: "The caller's phone number, with a button to copy it. A browser call from a caller without a saved number shows **Web call** instead, and a phone call with no number to show, such as one from a hidden number, shows **No number**. These have no copy button." },
        { name: "Receptionist", description: "The receptionist that answered the call. It only shows when the business has several AI agents." },
        { name: "Duration", description: "How long the call lasted, in minutes and seconds. A dash shows while the call is in progress or when no length was recorded." },
        { name: "Started", description: "The date and time the call started." },
        { name: "ID", description: "The call's reference, shortened to fit, with a button that copies it in full. Give it to support when you ask about a call." },
      ],
    },
    {
      title: "Details",
      description: "The third tab of the page.",
      fields: [
        { name: "Follow-up task", description: "Each open message or request the receptionist took on this call, such as a message to call the customer back or book a time, or a request to cancel an appointment. The heading reads **Follow-up tasks** when there are several. Each starts with who it is from, such as **Voice message from** and the caller's name. Below come, when the caller gave them, the number to call back, how urgent it is and when they would like the call, then what they said. A request to cancel says **Cancellation request**, followed by the appointment the caller described. When the call left nothing open, the tab says **No follow-up task for this call**." },
        { name: "Call information", description: "References for the call from the phone and voice services, such as **Gateway session** or **Provider call ID**, and the call's **Duration**. You only need them when support looks into a call." },
      ],
    },
  ],
  tasks: [
    {
      title: "Read what was said on a call",
      steps: [
        "Open **Calls** in the sidebar and select the call.",
        "Read the conversation on the **Transcript** tab, which opens first.",
      ],
    },
    {
      title: "Read a call in another language",
      steps: [
        "Open the call. On the **Transcript** tab, each turn's translation shows under it, marked **AI translation**.",
        "To read the conversation without them, turn off **Show translations**. The choice is kept in this browser, for calls and messages alike.",
      ],
    },
    {
      title: "Translate an older call",
      steps: [
        "Open a call from before translations started, or one whose translation didn't finish. Above its transcript, owners, admins and schedulers see **Translate**.",
        "Select **Translate**. It reads **Translating…** until the translation arrives, usually within seconds, and the transcript fills in by itself.",
      ],
    },
    {
      title: "Listen to or download the recording",
      steps: [
        "Select the **Recording** tab.",
        "Select **Play**. Drag the bar to jump to another part of the call.",
        "To keep a copy, select **Download audio**.",
      ],
    },
    {
      title: "Mark a follow-up done",
      steps: [
        "Select the **Details** tab.",
        "Read the follow-up and deal with it, for example by calling the customer back.",
        "Select **Mark done**. The follow-up closes and leaves **Action required** on **Home**.",
      ],
    },
    {
      title: "Block a caller's number",
      steps: [
        "Open a call from the number and select **Block number** beside the caller's name. Only owners and admins see it.",
        "**Block this number?** names the number and says what blocking does. Select **Block number**, or **Cancel** to keep taking its calls.",
        "**Number blocked.** shows, the page shows **Blocked** with the date, and the button becomes **Unblock number**. From the number's next call, its calls are declined before your receptionist answers, and its texts get no replies or alerts.",
      ],
    },
    {
      title: "Unblock a caller's number",
      steps: [
        "Open a call from the number and select **Unblock number**.",
        "In **Unblock this number?**, select **Unblock number**. **Number unblocked.** shows, and the number's calls reach your receptionist again.",
      ],
    },
    {
      title: "Archive a call",
      steps: [
        "Select **Archive** beside the caller's name. Only owners and admins see it.",
        "In **Archive this call?**, select **Archive call**, or **Cancel** to keep it.",
        "**Call archived.** shows, and you return to the **Calls** list, which no longer shows the call.",
      ],
    },
    {
      title: "Restore an archived call",
      steps: [
        "Open the caller on the **Contacts** screen and select the call on their **Activity** tab, where it is marked **Archived**.",
        "Select **Restore**. **Call restored.** shows, the call goes back to the **Calls** list, and you stay on its page.",
      ],
    },
    {
      title: "Delete a call for good",
      steps: [
        "Select **Delete** beside the caller's name. Only owners and admins see it.",
        "**Delete this call?** says what goes with the call. Select **Delete call**, or **Cancel** to keep it. To only hide the call from the **Calls** list, archive it instead.",
        "**Call deleted.** shows, and you return to the **Calls** list, which no longer shows the call. Its page no longer opens.",
      ],
    },
    {
      title: "Copy the caller's number or the call's reference",
      steps: [
        "Select the copy button beside **From** or **ID**.",
        "A check mark shows for a moment once it is copied.",
      ],
    },
  ],
  notes: [
    "Archiving hides a call from the **Calls** list, its search and **Recent Calls** on **Home**. Nothing is deleted: the transcript, recording and follow-ups stay, the call still counts on **Home**, on the **Analytics** screen and in your usage, and its page still opens.",
    "There is no list of archived calls. Reach one from the caller's **Activity** tab on the **Contacts** screen, which lists their 25 latest calls, or from a link to it, such as a follow-up on **Home** or the email after the call.",
    "Deleting a call removes it for good, with its transcript, recording, summary, follow-ups and the messages your receptionist took during it. It can't be undone. The call no longer counts on **Home** or on the **Analytics** screen, but your usage and bill stay the same.",
    "Where the app offers info packages, the call's package emails leave the Sent log and their links stop working, but they still count toward your plan's package emails.",
    "When the caller left no number or email, such as a **Web caller**, their contact goes with the call once it has no other call, conversation or appointment. A caller with a number or email keeps their contact and the rest of their history.",
    "Copies made before a call is deleted stay where they are, such as the email your team got after the call or a recording you downloaded.",
    "Blocking a number works for this business only, and blocks the contact behind it, the same as **Block contact** on the **Contacts** screen. A call that's still going when you block its number isn't cut off: the block applies from the number's next call. A blocked number's calls use none of your minutes.",
    "The **Contacts** screen lists every blocked number under **Show**, **Blocked**, where you can unblock them too.",
    "Marking the call's message done closes every message from that call. Each request to cancel an appointment is marked done on its own.",
    "**Mark done** on a request to cancel closes the request without cancelling the appointment, so cancel the appointment first. **Approve cancellation** on **Home**, or **Cancel** on the **Appointments** screen, cancels it and also closes a request that names the appointment.",
    "The page updates by itself while it is open. As the call ends, its steps, its length, the caller's name and the recording fill in.",
    "A recording is saved a short while after the call ends, usually within a few minutes, and the **Recording** tab shows it as soon as it is ready, without reloading the page.",
    "Transcripts, recordings and follow-ups are kept for a limited time that depends on your plan. After that, the call's page stays without them, and a follow-up still open shows as **Expired voice message**, without what the caller said.",
    "Every call tells the caller, right after the greeting, that they're speaking with an AI and that the call is recorded and transcribed, unless **Tell callers about AI and recording** is turned off on the **AI settings** screen.",
    "Times show in your device's time zone, in the **Time format** chosen on the **Preferences** screen.",
    "A call is translated right after it ends, with its summary, so its translation shows when the summary does. The language your team reads is set in **Translate conversations into** on the **AI settings** screen. A turn already in that language, or one that is only a name or a number, gets no translation.",
  ],
  troubleshooting: [
    {
      question: "The page says Call not found. Why?",
      answer: "The call doesn't exist, or it belongs to another business. If you belong to several businesses, choose the one the call belongs to at the top of the sidebar, then open the link again. The page also says this when it couldn't load the call, so if the call should be there, reload the page.",
    },
    {
      question: "Why is there no transcript?",
      answer: "The tab says **No transcript segments are available for this call yet** when nothing was said, for example on a call that never connected or came from a blocked contact. A transcript is also removed once it is older than your plan keeps it.",
    },
    {
      question: "Why is there no translation under a turn?",
      answer: "The turn is already in the language your team reads, or it is too short to tell its language, such as a name or a number. A call from before translations started, or one whose translation didn't finish, shows **Translate** above the transcript to owners, admins and schedulers. When **Translate conversations into** is **Off** on the **AI settings** screen, new calls aren't translated, and when **Show translations** is off, translations are hidden.",
    },
    {
      question: "Why is there no recording?",
      answer: "Right after a call ends, the recording takes a few minutes to be saved, and the tab shows it by itself once it is ready. If the tab still says **No recording is available for this call** well after the call, the call wasn't recorded, for example because it never connected, or its recording is older than your plan keeps it.",
    },
    {
      question: "The recording won't play or download. What can I do?",
      answer: "Reload the page and try again. The link to a recording only works for a few minutes after the page loads, so a page left open for a while needs a fresh one.",
    },
    {
      question: "I selected Mark done and got Something went wrong. Please try again. Why?",
      answer: "Viewers can see follow-ups but can't mark them done. Ask an owner, admin or scheduler to do it, or ask an owner or admin to change your role on the **Team** screen. If you are an owner, admin or scheduler, check your connection and try again.",
    },
    {
      question: "Why can't I see the Archive or Delete button?",
      answer: "Only owners and admins can archive or delete calls, because it changes what the whole team sees. Ask an owner or admin to do it, or to change your role on the **Team** screen.",
    },
    {
      question: "Why can't I see Block number?",
      answer: "Only owners and admins can block a number. A call from a browser, such as a test call or a call from your website, and a call from a hidden number have no number to block, so they have no button.",
    },
    {
      question: "Blocking shows This is one of your business's own numbers, so it can't be blocked.",
      answer: "The call came from your business's phone number, or from a number your receptionist transfers calls to, such as a team member's. Blocking it would stop your own calls, so it isn't allowed, and nothing changed.",
    },
    {
      question: "Blocking or unblocking shows Couldn't update the block.",
      answer: "Nothing changed, and the dialog stays open. Check your connection and try again. If your role was changed meanwhile, only owners and admins can block or unblock a number.",
    },
    {
      question: "Archiving shows Couldn't archive the call, or restoring shows Couldn't restore the call.",
      answer: "Nothing changed, and the call stays where it was. Check your connection and try again. If your role was changed meanwhile, only owners and admins can archive or restore a call.",
    },
    {
      question: "Deleting shows This call is still going on. You can delete it once it ends.",
      answer: "A call can't be deleted while it's going on, because its minutes are still being counted. Nothing changed. Wait for the call to end, then try again.",
    },
    {
      question: "Deleting shows Couldn't delete the call.",
      answer: "Nothing was deleted, and the dialog stays open. Check your connection and try again. If your role was changed meanwhile, only owners and admins can delete a call.",
    },
  ],
  related: ["calls", "home", "contact-details", "contacts", "messages", "appointments", "ai-settings", "notifications", "team", "info-packages"],
  keywords: ["call page", "transcript", "call recording", "download recording", "follow-up", "mark done", "archive call", "restore call", "delete call", "remove call", "delete recording", "delete transcript", "block number", "block caller", "unblock number", "spam caller", "call events", "callback", "call ID", "copy phone number", "keypad", "translation", "translate call"],
};

export default article;
