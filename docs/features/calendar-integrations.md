# Connect Outlook, Cal.com and Calendly

Besides Google Calendar ([timezone and calendar](timezone-and-calendar.md)), a business can connect three more booking tools on **Integrations**. Outlook works as Google Calendar does: the receptionist books from the business's own opening hours, services and staff, avoids the calendar's busy times and writes each booking into it. Cal.com and Calendly work the other way round: each service an owner links to one of their event types books there, with that event type's hosts, rules and emails, and the business keeps a copy of the booking. Every other service books as before.

Each of the three is offered only where the deployment has its variables, so a deployment without them shows no card for it. Why it works this way: [ADR 0012](../adr/0012-book-in-the-business-scheduler.md). Built on `develop/calendars` and checked against it at `dc193626`. On 2026-12-12 it was merged into `develop/autoresponder`, so a deployment of that branch has these integrations beside the [info packages](info-packages.md), each hidden without its own variables, and on 2026-12-15 `develop/autoresponder` merged into `develop/r3` by fork PR #312, on the maintainer's word, so `develop/r3` has them too. `develop/calendars`' own pull request, fork PR #300, isn't merged. A review on 2026-12-09 found 16 defects, all fixed on the branch ([review](../reviews/calendar-integrations-2026-12-09.md)). A review of `develop/autoresponder` on 2026-12-13 found five more, fixed there by fork PR #305 and not yet on `develop/calendars`, and this page describes them as fixed ([review](../reviews/autoresponder-merges-2026-12-13.md)).

## Choose between a mirrored calendar and a scheduler

| | Google Calendar and Outlook | Cal.com and Calendly |
| --- | --- | --- |
| Which services | All of them | Only the ones linked to an event type. The others book in LobbyStack |
| Who decides the open times | LobbyStack: opening hours, staff and services, less the calendar's busy events | The scheduler: the event type's availability, hosts, buffers and limits |
| What a booking does | LobbyStack books it, then the worker writes an event into the chosen calendar | The scheduler books it, then LobbyStack records a copy |
| Confirmations and reminders | LobbyStack's texts | The scheduler's emails. LobbyStack texts nothing about these bookings |
| Changes made in the other tool | Busy times read again about every 15 minutes, for 90 days ahead | A webhook for each connection, and a check every six hours |

## Offer each one only where it is set up

| Integration | Variables, on the admin and the worker | Off without them |
| --- | --- | --- |
| Outlook | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_REDIRECT_URI`, and optionally `MICROSOFT_TENANT_ID` | `outlook_calendar.off`, 403 `outlook_calendar_unavailable` |
| Cal.com | `CALCOM_CLIENT_ID`, `CALCOM_CLIENT_SECRET`, `CALCOM_REDIRECT_URI` | `calcom.off`, 403 `calcom_unavailable` |
| Calendly | `CALENDLY_CLIENT_ID`, `CALENDLY_CLIENT_SECRET`, `CALENDLY_REDIRECT_URI` | `calendly.off`, 403 `calendly_unavailable` |

All of them also need `ENCRYPTION_KEY`, which seals the tokens, and `BETTER_AUTH_SECRET`, which signs each sign-in's state. Cal.com and Calendly need `APP_BASE_URL` on both services for their webhooks: without it nothing subscribes to their changes, and only the six-hourly check keeps the copies in step. The Railway template refers the worker's values to the admin's. A blank value counts as missing, and the variables can't change while a service runs. Without all three of an integration's own:

- As it starts, the admin logs `outlook_calendar.off`, `calcom.off` or `calendly.off` at `info`, with `missing`, the names it lacks.
- **Integrations** shows no card for it, and so no **Connect**, to a business that never connected it.
- `GET /api/calendar/{microsoft,calcom,calendly}/start` answers 403 with the code above and "Outlook Calendar isn't available on this deployment." (or Cal.com's, or Calendly's). A return from the sign-in, or an Outlook connect link, goes to **Integrations**, which says "Outlook Calendar isn't set up for <app>, so it can't be connected.". `POST /api/v1/calendars/microsoft/connect` answers 403 `forbidden`.
- A business that connected it before sees its card with **Unavailable**, and a dialog with **Disconnect** only. An Outlook calendar can't sync, so the receptionist takes each caller's details and preferred time instead of booking while a calendar is chosen. A scheduler's linked services take requests instead of booking, and `POST /api/v1/appointments` for one answers 503 `scheduler_unavailable`. Disconnecting lets them book from the opening hours again.
- On the worker, an Outlook calendar never leaves **Synchronizing**, and a scheduler's jobs fail and are tried again until the variables are back.

## Set up Outlook

1. Sign in to the Microsoft Entra admin center with an account that can register apps, and open **Entra ID** > **App registrations** > **New registration**.
2. Name the app as owners should see it when Microsoft asks them to agree. Under **Supported account types**, choose accounts in any organizational directory and personal Microsoft accounts, which takes work, school and Outlook.com accounts. Under **Redirect URI**, choose **Web** and enter the dashboard's address plus `/api/calendar/microsoft/callback`, exactly. Select **Register**.
3. Copy the **Application (client) ID** into `MICROSOFT_CLIENT_ID`.
4. In **Certificates & secrets**, add a client secret and copy its **Value**, not its ID, into `MICROSOFT_CLIENT_SECRET`. Note when it expires: once it does, every Outlook connection stops syncing until a new secret is set and deployed. Microsoft then answers `invalid_client`, which the cards don't ask owners to fix by connecting again, since only a new secret helps.
5. In **API permissions**, add these delegated Microsoft Graph permissions: `Calendars.ReadWrite`, `User.Read`, `offline_access`, `openid` and `email`. None of them needs an administrator's consent.
6. Set `MICROSOFT_REDIRECT_URI` to the address from step 2, set all three on the admin and the worker, and deploy.
7. Leave `MICROSOFT_TENANT_ID` empty to take any Microsoft account. Set it to one organization's tenant ID or domain to take only that organization's accounts, with a single-tenant app in step 2, or to `organizations` for work and school accounts only.
8. Verify the publisher in **Branding & properties**, with a Microsoft AI Cloud Partner Program ID. Without it, Microsoft marks the app unverified, and many organizations don't let their people agree to such an app: their administrator has to agree for them. Personal accounts can agree either way.

An owner then selects **Connect** on the **Outlook Calendar** card, signs in at Microsoft, and picks the **Outlook calendar** that receives bookings, as with Google Calendar. An operator can send them a link instead: `POST /api/v1/calendars/microsoft/connect`, or `lobbystack calendar connect-outlook`, returns one that works for 7 days. A business can have a Google calendar and an Outlook calendar at once: the receptionist avoids the busy events of both, and the worker writes each booking into the one connected first among those with a calendar picked. Events are written and deleted through the picked calendar, so a calendar shared with the account works too. Connecting another Microsoft account replaces the business's Outlook connection.

## Set up Cal.com

1. Sign in to Cal.com with the account that will own the OAuth client, and create one under **Settings** > **Developer** > **OAuth**.
2. Give it the name, logo and website owners should see. Add the dashboard's address plus `/api/calendar/calcom/callback` as a redirect URI, exactly, and choose these scopes: `PROFILE_READ`, `EVENT_TYPE_READ`, `BOOKING_READ`, `BOOKING_WRITE`, `WEBHOOK_READ` and `WEBHOOK_WRITE`. The admin asks for exactly these, and Cal.com refuses a sign-in that asks for a scope the client lacks.
3. Wait for Cal.com's approval. A new client is pending until a Cal.com administrator accepts it, and Cal.com emails the answer. Until then, **Connect** ends on an error page at Cal.com. Changing the client's name, logo, website or redirect URI, or adding a scope, makes it pending again.
4. Copy the client ID and the secret, which Cal.com shows once, into `CALCOM_CLIENT_ID` and `CALCOM_CLIENT_SECRET`, set `CALCOM_REDIRECT_URI` to the address from step 2, set all three on the admin and the worker, and deploy.

Cal.com's access tokens last 30 minutes. The admin and the worker renew them when they need them, one at a time for each connection, since each renewal replaces the refresh token.

## Set up Calendly

1. Sign in to Calendly, open **Developer** from the profile menu, and on **OAuth apps** select **Create OAuth app**.
2. Name the app, enter the dashboard's address plus `/api/calendar/calendly/callback` as its one redirect URI, and choose **Sandbox** for a test deployment or **Production** for live businesses, which takes `https` addresses only. Make one app for each. Choose these scopes: `users:read`, `event_types:read`, `scheduled_events:write` and `webhooks:write`.
3. Copy the client ID, the client secret and the webhook signing key before you leave the page: Calendly never shows them again. LobbyStack doesn't use the app's signing key, since it gives each connection's webhook a key of its own.
4. Set `CALENDLY_CLIENT_ID`, `CALENDLY_CLIENT_SECRET` and `CALENDLY_REDIRECT_URI` on the admin and the worker, and deploy.

Calendly requires PKCE on every sign-in. The admin derives each sign-in's verifier from its signed state, so nothing more is stored or set. Calendly's plans limit how many bookings an account makes through its API each day; past the limit, Calendly refuses, and the receptionist takes a request instead.

## Link services to event types

1. On **Integrations**, an owner or admin selects **Connect** on the **Cal.com** or **Calendly** card, signs in there and agrees.
2. Back on **Integrations**, the scheduler's dialog opens with each of the business's services and a list beside it: **Books in <app>**, or one of the account's active event types with its length.
3. They pick an event type for each service that should book there and select **Save**, which sends only the choices that changed.

A linked service books for its event type's length, not its own. An event type LobbyStack can't book is listed, greyed out, with the reason:

| Reason | Cal.com | Calendly |
| --- | --- | --- |
| Takes a payment | A price above zero | |
| Several people share each time | Seats | A group event type |
| Books a series | Recurring | |
| The host confirms each booking | Requires confirmation | |
| Asks a required question | A required booking field other than name, email, phone number and location | A required question other than a phone number |
| The person picks the place | Their address, or a place they type | The same |
| A meeting poll | | A poll |

A service books in one scheduler at a time: one linked to the other scheduler shows **Books in Cal.com** (or Calendly) in this dialog. Connecting the same account again keeps its links. Connecting another account to the same scheduler replaces the connection, and the old account's links and webhook go with it. **Disconnect** takes the webhook away, forgets the tokens and unlinks the services, which book in LobbyStack again; the bookings already made stay in the scheduler, and their copies stop following it. From then on such a copy is LobbyStack's to tell the person about: cancelling it sends LobbyStack's cancellation text where the person agreed to texts, and its **Calendar** column shows **Failed**, since only someone in the scheduler can cancel the booking there. A caller can't move it. Replacing the account does the same to the old account's copies. A linked service that is turned off books nowhere, as any service turned off; deleting it removes its link.

## Know how a booking goes

- **Open times** come from the scheduler's availability for the event type: a local day at a time for the receptionist, a week at a time for `GET /api/v1/availability` and the public page's next opening, kept for 45 seconds and forgotten as soon as LobbyStack books, moves or cancels there or the scheduler refuses a time. A read that fails fails for every caller waiting on it, and the next caller asks again. LobbyStack's opening hours, staff and closures don't apply, so linked services stay bookable when the business has set no opening hours, and the receptionist is told that only they can be booked then.
- **Booking** happens in the scheduler first, outside any database transaction, with the person's name, number, time zone and, where given, email, and the place or phone number the event type asks for. LobbyStack then records its copy: an appointment that carries an inactive staff entry named after the scheduler, which picks the real host, and the scheduler's ids (`scheduler_bookings`). That staff entry never takes a service or one of LobbyStack's own bookings. If the copy can't be saved, the scheduler's booking is cancelled, so nobody holds a time LobbyStack doesn't know about. So is a booking a v1 API request with an `Idempotency-Key` made and then didn't keep, as when the request failed after booking: its copy is saved in the request's transaction, which commits only with the key ([database roles](#keep-the-database-roles-straight)). A booking call that gets no answer, such as one that times out, may still have booked: LobbyStack looks for the booking it asked for, by event type, time and the person's name or email, and keeps the one it finds unless another copy already holds it.
- **Email:** Calendly always needs the person's email address, and Cal.com when the event type's email field is required. The receptionist asks for it and spells it back; the v1 API takes `contact_email` on `POST /api/v1/appointments`, and since fork PR #327, on `develop/locations`, the MCP server's `book_appointment` takes it too, and a request that names a contact with `contact_id` and gives no email books with the contact's saved one. Zapier's **Book Appointment** and Make's **Book an appointment** have no email field yet, so they book a service linked to Calendly, or to a Cal.com event type that requires an email, only for a contact they choose that has a saved email ([API gaps](../reference/api-gaps.md#know-whats-still-missing)). An address that can't be one, such as a misheard "ana at example dot com", is asked for again where the scheduler needs it and left out where it doesn't.
- **No texts:** the copy queues no confirmation, reminder or cancellation text, since the scheduler emails them, and the receptionist doesn't ask about texts for these services. The calendar mirror never writes a copy into Google or Outlook, not even when a calendar connected later catches up on earlier appointments.
- **Refusals:** a time the scheduler no longer offers is taken. A scheduler that doesn't answer, refuses for another reason or is past its plan's limit doesn't make the time look taken: the receptionist takes a request instead, and the v1 API answers 503 `scheduler_unavailable`. `staff_id` is refused with 400 for a linked service, since the scheduler picks the host.

## Know how changes come back

- **Cancelled or moved in LobbyStack:** cancelling a copy, on **Appointments** or by a caller, has the worker cancel it in the scheduler once. A refusal is final, and the **Calendar** column shows **Failed**. A caller's move goes to the scheduler first: Cal.com moves the booking, and Calendly, which has no move, books the new time and then cancels the old one, so the person always has a booking. The copy moves with it. A copy that can't take the move, or an API request that moved it and then didn't commit, has Calendly's new booking cancelled, and the person keeps the old one; Cal.com's move stays, and the copy follows it from the webhook or the six-hourly check. When Calendly was disconnected or replaced before the old booking was cancelled, the copy's **Calendar** column shows **Failed**, so the team cancels that booking in Calendly. Cal.com is asked for the times with the booking named, so a time that overlaps the booking's own counts as open. Two moves of one copy in the same process, such as a model's two tool calls at once, run one after the other, so one verification moves the booking once.
- **Cancelled or moved in the scheduler:** each connection subscribes, as it connects, to its own webhook, `POST /api/webhooks/calcom/{businessId}/{connectionId}` or `.../calendly/...`, signed with a key only that connection has (Cal.com's cancelled, rescheduled and rejected bookings; Calendly's new and cancelled invitees). A delivery whose signature matches only has the worker read the booking again from the scheduler and follow it, through up to five moves, so a delivery can't say what changed. Anything else answers 401.
- **Every six hours** the worker reads up to 200 upcoming copies of each connection again, 3 seconds apart to stay inside the scheduler's limits, retries the cancellations it still owes, and subscribes to the webhook again where that failed. The connection's dialog says when it has no webhook. Connecting the same account again takes the old webhook away first, and the connection forgets it at once, so a new one that fails is left to this check. Connecting another account takes the old account's webhook away with a renewed token where the old one expired, and a refusal then raises no alert. The check runs in the worker's 15-minute calendar job, and one that fails doesn't hold up the job's read of Google and Outlook busy times: they are read, and the job fails after them, to run again.
- **Access refused:** when a scheduler refuses even a renewed token, the connection is marked for attention, its card shows **Reconnect Cal.com** (or Calendly) under a red banner, its linked services take requests, and everyone on the team with **Calendar sync issue** turned on in **Notifications** gets "Cal.com needs to be connected again" once.

## Keep the database roles straight

Migration `0015` ties each actor to a database role: `operator` and `system` work only as `lobbystack_app`, and `worker` only as `lobbystack_worker`. A scheduler's tokens and webhooks are handled as the worker, so the dashboard's scheduler routes use `createSchedulerDomainContext()`: it checks the operator on the app's role and lends the worker's database as `workerDb`, which `asSchedulerWorker` uses for token renewals and webhook setup. The webhook routes record as `system`, so they use `createDomainContext()`. The receptionist runs as the worker, in calls and chats. A v1 API request with an `Idempotency-Key` runs in one transaction with its key, and gets the worker's pool as `workerDb` too: a token renewed during the request commits on its own, since the scheduler has already replaced the old refresh token, and a rollback mustn't lose the new one. What such a request does in a scheduler can't roll back, so the domain hands over how to undo it (`onRollback` in `context.ts`): `runIdempotent` cancels a booking, or a Calendly move's new booking, when the transaction doesn't commit, and before a deadlock runs the request again. The token's row lock leaves out the share lock a new copy's row takes on its connection, so a request never waits on itself.

Migration `0172` adds `scheduler_connections`, whose tokens and webhook key are sealed with `ENCRYPTION_KEY`, `scheduler_service_links` and `scheduler_bookings`, all under forced row security.

## Know what the symptoms mean

| Symptom | Meaning | Fix |
| --- | --- | --- |
| No Outlook, Cal.com or Calendly card, and `outlook_calendar.off`, `calcom.off` or `calendly.off` in the admin's log | One of its three variables is empty on the admin | Set all three on the admin and the worker, and deploy |
| **Unavailable** on a card | The business connected it before the variables went away | Set them again, or **Disconnect** |
| **Connect** ends on an error page at Cal.com | The OAuth client is still pending, or its redirect URI isn't the dashboard's address plus `/api/calendar/calcom/callback` | Wait for Cal.com's approval, or fix the redirect URI, which makes it pending again |
| Microsoft says the redirect URI doesn't match (`AADSTS50011`) | The app's **Web** redirect URI isn't exactly `MICROSOFT_REDIRECT_URI` | Fix it in **Authentication** |
| Microsoft asks for an administrator's approval | The owner's organization lets people agree only to verified apps | Verify the publisher, or have that organization's administrator agree |
| The Outlook card stays on **Synchronizing** | The worker lacks the `MICROSOFT_*` variables | Set them on the worker |
| A linked service takes requests instead of booking | The scheduler didn't answer or is past its plan's limit, the connection needs **Reconnect**, or the card says **Unavailable** | Try again later, reconnect, or set the variables |
| An event type is greyed out | LobbyStack can't book it, for the reason shown | Change the event type in the scheduler, or link another |
| A booking cancelled or moved in the scheduler shows hours later | The connection has no webhook, so only the six-hourly check finds it | Check `APP_BASE_URL` on both services and that the scheduler can reach the address; the check subscribes again |
| The **Calendar** column says **Failed** for a cancelled copy | The scheduler refused to cancel it, or was disconnected or replaced before the cancellation could reach it | Cancel it in the scheduler |
| The **Calendar** column says **Failed** for a copy that isn't cancelled | Calendly was disconnected or replaced after a move, before the booking the copy moved from was cancelled | Cancel that earlier booking in Calendly |

## Test it before a release

Only tests have checked these integrations ([open items](../project/open-items.md)). The receptionist's instructions changed for services that book in a scheduler, so `pnpm voice:eval` is owed ([voice testing](../voice/testing.md)).
