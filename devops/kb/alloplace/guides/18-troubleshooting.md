# AlloPlace troubleshooting

Common problems with AlloPlace and what to check, in order. Each screen's own help page, under the question mark at the top of the screen, has more answers.

## The receptionist doesn't answer my phone number, or callers hear a busy signal

1. **Minutes:** on **Settings** > **Usage**, **Voice minutes** saying **Limit reached** or **No minutes left** means calls get a busy signal. On Free or a prepaid plan, buy a top-up or a pack, or move to Starter or Pro on **Settings** > **Plan**.
2. **Spending cap:** on Starter and Pro, a reached **Monthly spending cap** pauses calls once the included minutes are used. Raise or remove it on **Settings** > **Plan**.
3. **Plan:** on a plan without a number, the number stops answering. **Settings** > **Phone Number** shows a release notice with the date.
4. **Forwarding:** if you forward another number to AlloPlace, call your AlloPlace number directly. If that works, the forwarding needs fixing with your phone company.
5. **Blocked caller:** calls from a blocked contact are hung up.

Note the time of a failed call for support.

Also asked as: number not working, no answer, busy signal, calls not going through, phone dead.

## The receptionist gave a wrong answer, or said it didn't know

It answers only from your knowledge and settings. Open the conversation on **Calls** or **Messages** to see what was said, then:

- Add or correct the fact on the **Knowledge** screen, or answer the question on the **Questions** screen.
- Check the document's status is **Ready**, not **Error**, **Queued**, **Indexing** or **Disabled**.
- With several receptionists, check the entry is available to the one that answered.
- Delete an old document that still holds the old fact.
- Write a rule on the **Rules** screen if the problem was how it acted rather than what it said.

A call already in progress keeps what it started with, so test with a new call or chat.

Also asked as: incorrect answer, bot made a mistake, wrong price, outdated information, it didn't know.

## The receptionist takes messages instead of booking

On the **AI settings** screen, check that **Appointments** is set to **Books appointments** for the receptionist that answers, that your opening hours are set, and that at least one service is turned on and bookable on the **Services** screen. If Google Calendar shows **Reconnect Google** on the **Integrations** screen, the receptionist can't confirm times: reconnect it. **Takes requests** never books: it sends the preferred time to your team to confirm.

Also asked as: not booking, can't schedule, appointments not working, booking off, keeps taking messages, won't book appointments.

## Calls aren't being put through to my phone

Check that **Default transfer number** is saved on the **AI settings** screen, with + and the country code, for the receptionist that answers. A number written in a rule isn't used for the transfer. Transfers happen only on phone calls, never in a browser call, a test call or a chat. On Free and prepaid plans, when transfer attempts run out, the receptionist takes a message instead. Check the call's page: a red cross on **Transferred** means the transfer was tried but nobody answered.

Also asked as: transfer not working, forward calls to me, live transfer, call me directly, transfers not going through, transfer fails, calls not transferred to my phone.

## The test call doesn't connect

Only owners and admins make test calls, from a computer or tablet: **Test Call** isn't shown on a phone's small screen. Allow your browser to use the microphone: in Chrome or Edge, select the icon left of the address and allow **Microphone**; in Safari on a Mac, use **Safari** > **Settings** > **Websites** > **Microphone**. Check that your computer lets the browser use it too, under **Privacy & Security** > **Microphone** in a Mac's **System Settings**, or **Privacy & security** > **Microphone** in Windows **Settings**. Close other apps using the microphone, or try another browser. If it says your receptionist is unavailable, the business may have used its voice minutes, which **Settings** > **Usage** shows. If it says too many calls have been started, wait a little and try again.

Also asked as: test call not working, microphone blocked, can't hear it, no sound.

## The chat doesn't show on my website

Check that the snippet is on the page and that your website builder published the change, then reload the live page, not a preview. If the chat says **This website is not authorized to load this widget**, add the site's exact address to **Allowed origins** on the **Website widget** screen: with and without www are different, and so are http and https. **This widget is not available** means the widget is paused or revoked. Colour and position changes take about two minutes to show.

Also asked as: widget not showing, chat button missing, not authorized, embed not working.

## I pasted the snippet, but the chat still doesn't appear

- Clear your website's cache and any caching plugin's cache, then check the live page in a private window.
- WP Rocket's **Delay JavaScript execution** holds scripts back until the visitor scrolls or moves: exclude the AlloPlace script from it.
- Cloudflare's **Rocket Loader** can break scripts: add `data-cfasync="false"` to the snippet's script tag, before `src`.
- A cookie consent tool can block the chat until visitors accept cookies.
- A Content Security Policy on your site can block it, and the browser's console then says it refused to load the script. Allow https://ca.alloplace.com for scripts and frames.
- Check that the snippet went in as code, not as text on the page.

Also asked as: chat not loading, caching plugin, Rocket Loader, WP Rocket, content security policy, cookie banner, pasted the code but the chat doesn't show up, code not working.

## The chat doesn't offer a call from the browser

The call button shows only when your business has a phone number, browser calls are available for your account, and you have voice minutes left. The free plan has no number, so its chats don't offer calls. Get a number with a paid or prepaid plan on **Settings** > **Phone Number**, and check minutes on **Settings** > **Usage**.

## My QR code or AlloPlace page doesn't open

- **Page not found:** your page isn't published. Select **Publish page** on **Settings** > **Public profile**. Codes you already printed start working at once.
- **No chat on the page:** choose an active website widget under **Chat** on **Public profile**.
- **Doesn't scan well:** print at actual size, not fit to page, on matte paper, big enough for how far away people stand.

## I'm not getting alerts

On **Settings** > **Notifications**, check that **Email** or **SMS** is on under **Channels** and that the alert is ticked in that column. A mobile number must be confirmed with a code first. Email alerts go to the address you sign in with, so check its spam folder. Choices apply only to the business you have open. On Free and prepaid plans, alert texts stop when their allowance runs out.

Also asked as: no notifications, no emails, no text alerts, missed call alert.

## My document isn't used, or won't upload

- Wait until its status is **Ready**; select it to see why when it shows **Error**.
- A scanned PDF is read with text recognition up to 25 pages; split a longer scan or upload a copy with its text.
- Files can be PDF, Word (DOCX), text or Markdown, up to 25 MB each, one at a time.
- **Knowledge storage limit reached** means the plan's storage is full: delete documents you don't need, or move to a bigger plan.

Also asked as: upload failed, PDF not working, document error, storage full.

## My website import failed or missed pages

Check that the address opens in a browser for anyone, without signing in, and starts with `https://` or `http://`. Then import the same address again, which retries it. An import reads up to 50 pages from the address you enter; to get a section it missed, import that section's address. Imported pages aren't read again when your site changes: delete the changed pages and import them again, or add the new facts as text entries.

## I paid, but my plan didn't change

Wait a minute and reload **Settings** > **Plan**: a plan or pack shows once the payment is confirmed, usually within moments. Check **Transaction history** on the same screen. Don't pay again. If you were charged and nothing shows after a few minutes, sign out and in again, then email support@alloplace.com with the date and amount if it still hasn't changed.

Also asked as: payment not showing, charged but no plan, upgrade didn't work, missing purchase, still says Free, still on the free plan after paying.

## A team member can't see a button or change a setting

Viewers can look but not change anything, and only owners and admins invite people, change settings and billing, add knowledge and make test calls. Only owners delete the business or cancel the account. Ask an owner or admin, or have them remove and re-invite the person as an admin.

Also asked as: greyed out, button missing, no access, permission denied, can't edit.

## Calls start in the wrong language

Check **Default customer language** on the **AI settings** screen, or with several receptionists, **Business language** and each receptionist's **Language**. Then rewrite the greeting in that language, because it plays exactly as written. The receptionist switches when a caller speaks another language, and stays in it for the rest of the call.

## A text I sent from Messages failed

The reason shows under the text. **This number can't get texts** means the customer's number can't receive texts, and **Your business's number isn't allowed to text this country** means your number can't text there. The reply box is off for a contact who is blocked, texted STOP, has no phone number, or hasn't texted you or agreed to texts. Someone who texted STOP gets texts again only after they text START.

## The app shows an Error ID

An **Error ID** means something failed on AlloPlace's side. Try again in a moment. If it keeps happening, email support@alloplace.com with the Error ID, the screen you were on and what you did, so support can find exactly what went wrong.

Also asked as: showed an Error ID, error message, something went wrong.
