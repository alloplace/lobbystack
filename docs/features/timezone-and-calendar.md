# Set the business timezone and connect Google Calendar

The receptionist books appointments in the business's own timezone and, once Google Calendar is connected, checks free times there and writes each booking into it. This page covers both settings and what each symptom means when they go wrong. Outlook, which works the same way, and Cal.com and Calendly, which take the bookings of the services linked to them, have [a page of their own](calendar-integrations.md). Checked against `main` at `da1f548`, and the Google Calendar parts against `develop/r3` at `3bf403f5` with fork PR #291.

## Set the business timezone

A business starts with the timezone of the browser that created it, and every booking copies the business's timezone at the time it's made. Owners and admins change it in **AI settings** (`/agent/basic-settings`), from a list of every zone grouped by region with its offset. Saving checks the zone and refreshes the receptionist's saved context snapshot, so calls use it at once.

The picker came from this fork and was merged into the original as its #295, which moved it from Settings > Preferences to AI settings.

If bookings look a few hours off in Google Calendar but right in the dashboard, Google Calendar is displaying them in another zone: the worker sends Google each booking's moment in UTC without a zone label. Set the time zone in Google Calendar's own settings (**Settings > General > Time zone**), and in any separate booking calendar's settings.

## Connect Google Calendar

1. In Google Cloud, in the project that will own the OAuth client:
   - enable the Google Calendar API;
   - in Google Auth Platform, fill in **Branding** with the dashboard's domain under **Authorized domains**, and set **Audience** to External;
   - create a **Web application** OAuth client whose redirect URI is the dashboard's address plus `/api/calendar/google/callback`, exactly;
   - publish the app. An External app left in Testing gets refresh tokens that expire after 7 days for calendar scopes.
2. On the admin, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` to the same values. The admin also uses `BETTER_AUTH_SECRET` to sign the OAuth state and `ENCRYPTION_KEY` to encrypt the tokens. Without all three the dashboard offers no Google Calendar ([below](#offer-google-calendar-only-where-it-is-set-up)).
3. On the worker, set the same three Google variables (Railway references to the admin service work) and the same `ENCRYPTION_KEY`. Without them the worker skips calendar sync and checks.
4. In the dashboard, open **Integrations**, choose **Connect** on the Google Calendar card, allow every permission Google asks for, then pick a calendar the account owns or can write to. The choice saves on its own.

An operator can also send an owner a connect link: `POST /api/v1/calendars/google/connect` returns a link that works for 7 days. The callback switches the owner's dashboard to the business it was made for. Connecting another Google account retires the business's earlier connection.

## Offer Google Calendar only where it is set up

Since fork PR #291 (on `develop/r3`), Google Calendar is offered only where the admin has all three of `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI`. A blank value counts as missing. Bootstrap sets none of them, and the Railway template fills in only `GOOGLE_REDIRECT_URI` unless the ID and secret are typed in, so a new deployment has Google Calendar off until someone adds the client. Without the three:

- As it starts, the admin logs `google_calendar.off` at `info`, with `missing`, the names it lacks, and what that turns off. The variables can't change while it runs, so every page and route has the same answer until the next deploy.
- **Integrations** shows no Google Calendar card, and so no **Connect**, for a business that never connected one, and no warning about it either.
- The routes that start a connection refuse: `GET /api/calendar/google/start` answers 403 `google_calendar_unavailable`, "Google Calendar isn't available on this deployment.", and a connect link (`/api/calendar/google/connect`) or a return from Google (`/api/calendar/google/callback`) goes to **Integrations** with "Google Calendar isn't set up for <app>, so it can't be connected.". `POST /api/v1/calendars/google/connect` answered 403 `forbidden` already, and still does.
- A business that connected a calendar before the variables went away, such as one on a deployment rebuilt without them, sees its card with **Unavailable** and "Google Calendar isn't set up for <app>, so this connection can't sync." instead of the red **Needs attention**. Its dialog has **Disconnect** only. Where a calendar was chosen, it also says that the receptionist can't check it and takes each caller's details and preferred time for the team to book, since the worker can't sync it either ([below](#know-what-the-symptoms-mean)); disconnecting lets the receptionist book from the opening hours again. Choosing a calendar (`PATCH /api/integrations` with `calendarId`) and **Refresh** (`POST`) answer 403 `google_calendar_unavailable`, while **Disconnect** and changing the team member work as before.
- Setting the three again, with the same client, and deploying brings everything back: the card and **Connect** show again, and a connection made before syncs again if Google still accepts its tokens. A new client cuts connections off, so they need **Reconnect Google**.

## Know what the symptoms mean

| Symptom | Meaning | Fix |
| --- | --- | --- |
| No Google Calendar card under **Integrations**, or **Unavailable** on it, and `google_calendar.off` in the admin's log | One of the three `GOOGLE_*` variables is empty on the admin ([above](#offer-google-calendar-only-where-it-is-set-up)). Before fork PR #291 the card showed anyway, and **Connect** failed with "Google Calendar OAuth is not configured." in the log. | Set all three on the admin and the worker, and deploy. |
| The card says "Needs attention" and the calendar list is empty | The admin couldn't list the account's calendars: the Calendar API isn't enabled, or calendar permissions were left unticked on Google's consent screen. The connection still shows as connected. | Enable the API, or connect again and allow every permission. |
| Connecting ends on "Unable to complete the Google Calendar connection." after about 15 seconds, or the calendar list stays empty | Google didn't answer in time. Since fork PR #189 every call to Google ends after 15 seconds, and the admin's log has `The operation was aborted due to timeout`. Before, the code exchange, the account lookup and the calendar list had no limit, so the page could wait for minutes. | Try again. |
| The card stays on "Synchronizing" | The worker isn't syncing, most likely because it lacks the `GOOGLE_*` variables. | Set them on the worker. |
| A booking isn't in Google | It was made before a calendar was picked. The Appointments page's Calendar column shows its state. | Pick a calendar; the next sync fills in future bookings. |
| The receptionist takes messages instead of booking | The calendar hasn't synced in 20 minutes (`calendar_not_synced`), or booking is off. | Check the calendar card, **Booking > Appointments** set to "Books appointments", opening hours, and at least one active service. |

A receptionist that never books is often a business with no active services. Add one and it starts offering times.
