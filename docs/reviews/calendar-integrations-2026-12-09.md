# Review the calendar integrations' code, 2026-12-09

On 2026-12-09 the Outlook, Cal.com and Calendly integrations were reviewed on `develop/calendars` at `314f9527`. The review read everything the branch adds to `develop/r3` (at `d9402b7a`, where the branch started): 141 files with about 7,000 added lines, 24 of the files tests. The maintainer asked for a full review of the calendar changes before testing the branch. This page keeps each finding and what happened to it. For how the integrations work now, read [calendar integrations](../features/calendar-integrations.md).

## Know how it was done

Automated reviewers read the diff alone, with none of the notes or reasoning of the work that wrote the integrations, so that an intention couldn't pass for a fact. Each finding was then read against the code a second time by the work that maintains the branch, and each one held up. Every fix has a test, and four of those tests (findings 1, 2, 11 and 16) were checked to fail with their fix taken out.

## Know the answer

The review found 16 defects, and none of them shows one business's data to another or lets anyone in who shouldn't be. All 16 are fixed in `25e3b6ec` on the branch, with ten new database tests, five new unit tests in the domain and the worker, and new tests for the Outlook, Cal.com and Calendly providers. The structure needed no change: no migration, no new variable and no new screen. The help article for **Integrations** gained one step, on cancelling a booking whose scheduler was disconnected.

These are the ones a business would have met first:

- **An Outlook calendar shared with the account never got its events changed or deleted** (3), and a change whose event was gone retried without end.
- **A booking call that timed out could leave a booking in Cal.com or Calendly that LobbyStack didn't know about** (8), while the caller heard that the scheduler couldn't take bookings.
- **A Google or Outlook connection still waiting for its calendar pick took every new appointment** (2), which then went into no calendar.
- **A cancellation of a copy whose scheduler was disconnected went nowhere, without a word** (7).
- **A caller's misheard email read as the scheduler being down** (14).

## Know what happened to each finding

| Finding | What the review found | Since |
| --- | --- | --- |
| 1 | A service linked to an event type kept booking in the scheduler after it was turned off or deleted, since the route didn't look at the service | Fixed: a linked service that is off or deleted books nowhere, as any service turned off |
| 2 | The worker gave each appointment to the oldest connection, with or without a calendar picked. An Outlook connection added beside Google and still waiting for its pick took the appointments, which were then written nowhere | Fixed: only a connection with a calendar picked takes an appointment |
| 3 | Outlook changed and deleted events at `/me/events/{id}`, which reaches only the account's own calendars, so a shared calendar answered 404. The fallback then found the same event by its tag and tried it again, without end | Fixed: writes and deletes go through the picked calendar, and a write whose event is gone looks for another tagged event once, then writes it again |
| 4 | An API request with an `Idempotency-Key` renewed a scheduler's token inside its own transaction. A request that failed afterwards rolled the new token back, while the scheduler had already replaced the old refresh token, so the connection stopped working | Fixed: the request gets the worker's pool as `workerDb`, so the renewal commits on its own. The token's row lock leaves out the share lock a copy's row takes, so a request can't wait on itself |
| 5 | A failed read of open times was shared by the callers waiting on it, but only the first heard "can't take bookings right now": the others got the scheduler's raw error | Fixed: every caller sharing the read hears it, and the next caller asks again |
| 6 | Connecting the same account again took the old webhook away first, and when the new one failed the connection still named the old one, so the six-hourly repair never subscribed again | Fixed: the connection forgets the old webhook as soon as it is gone |
| 7 | A copy whose scheduler was disconnected or replaced still counted as the scheduler's: cancelling it sent no text, and the worker skipped the cancellation, which the scheduler never heard about either | Fixed: such a copy is LobbyStack's to tell the person about, and its cancellation shows **Failed** in the **Calendar** column, so the team cancels it in the scheduler |
| 8 | A booking call that got no answer was taken as failed, though the scheduler may have booked | Fixed: LobbyStack looks for the booking it asked for, by event type, time and the person's name or email, and keeps it unless another copy holds it |
| 9 | A move asked Cal.com for open times without naming the booking, so a new time that overlapped the booking's own looked taken | Fixed: Cal.com is asked with `bookingUidToReschedule` |
| 10 | Open times stayed in memory for 45 seconds after LobbyStack booked, moved or cancelled there, so a caller could be offered a time just taken | Fixed: a connection's times are forgotten after each of those, and after a refusal |
| 11 | The inactive staff entry that copies carry could be given a service, which closed that service to everyone else, and would have taken LobbyStack's own bookings had anything marked it active | Fixed: it never takes a service or a LobbyStack booking |
| 12 | Two moves of one copy at once, such as a model's parallel tool calls, both passed the caller's verification and both moved the booking | Fixed: moves of one copy run one after the other in a process, so one verification moves it once |
| 13 | Connecting another account took the old one's webhook away with its stored token, which had often expired, so the old webhook stayed | Fixed: the old webhook goes first, with a renewed token, and a refusal then raises no alert |
| 14 | An email the receptionist misheard, such as "ana at example dot com", went to the scheduler, whose refusal read as the scheduler being down | Fixed: an address that can't be one is asked for again where the scheduler needs it, and left out where it doesn't |
| 15 | Outlook took Microsoft's `invalid_client`, an expired or wrong client secret, as the owner's grant gone, and asked every owner to connect again, which can't help | Fixed for Outlook. Google Calendar does the same on `develop/r3`, outside this branch ([what is left](#know-what-is-left)) |
| 16 | A calendar connected later caught up on earlier appointments, copies of scheduler bookings among them, and queued a read of the scheduler for each | Fixed: copies are left out |

## Know what is left

- **Google Calendar and `invalid_client`.** `packages/providers/src/google/calendar.ts` still takes an expired or wrong client secret as the owner's grant gone. It predates this branch, so it is in the [open items](../project/open-items.md) rather than fixed here.
- **Moves in two processes.** Finding 12's fix holds within one process. A verification belongs to one call, which one worker holds, so two processes moving one copy with one verification shouldn't happen.
- **Other processes' open times** stay in their memory until their 45 seconds run out.
- **A booking found after a timeout** is matched by its start, event type and the person's name for Cal.com or email for Calendly. One the scheduler booked under another name isn't found, and stays there without a copy.
- **Real accounts.** Only tests have checked the three integrations, and `pnpm voice:eval` is owed for the receptionist's changed instructions ([open items](../project/open-items.md)).
