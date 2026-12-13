# Review the latest merges into develop/autoresponder, 2026-12-13

On 2026-12-13 the maintainer asked how `develop/autoresponder` differs from `develop/r3`, and for a review of the code of the latest merges into it, so that they bring no new bugs into the system. This page keeps what that found and what changed. For how the features work now, read [info packages](../features/info-packages.md) and [calendar integrations](../features/calendar-integrations.md).

## Know how the branches differ

Checked at `develop/r3` `93a2b0a9` and `develop/autoresponder` `9a99c5e2`. Every commit of `develop/r3` is in `develop/autoresponder`, so merging `develop/autoresponder` into `develop/r3` would bring only what it adds: 397 files, with about 27,900 lines added and 1,600 removed, in three features, each hidden until its variables are set:

- **Info packages,** shown as **Autoresponders:** phases 1 and 2, the [review of 2026-12-07](info-packages-2026-12-07.md) and its fixes, red marks only after a click of **Save** (fork PRs #296 and #301) and the sidebar's name (#297), with migrations `0167` to `0171` ([info packages](../features/info-packages.md)).
- **Outlook, Cal.com and Calendly,** from `develop/calendars` by fork PR #302, with migration `0172` ([calendar integrations](../features/calendar-integrations.md)).
- **Download links in the website chat,** fork PR #304, with migration `0173` ([share a link in a chat](../features/info-packages.md#share-a-link-in-a-chat)).

`develop/r3`'s own latest change, the encryption report (fork PR #299, docs only), came in by fork PR #303.

## Know how it was done

One automated reviewer read the four latest merges into `develop/autoresponder`, fork PRs #301 to #304 (`7a8febf7..9a99c5e2`: 222 files, about 10,000 lines added and 1,000 removed), and listed seven findings. Each was then read against the code. Six held up. The seventh is behaviour the calendar page already describes, with an answer that says more than it should, and is [left to the maintainer](#know-what-is-left). Each of the six got a test that failed without its fix, then the fix, in fork PR #305, which goes into `develop/autoresponder` only.

None shows one business's data to another, and none changes a migration. Four leave a time held in Cal.com or Calendly, or something the team should do, without anyone hearing of it; they are rare, since each needs a failure at the wrong moment.

## Know what happened to each finding

| Area | What the review found | What changed | Test |
| --- | --- | --- | --- |
| Booking in a scheduler | A v1 API request with an `Idempotency-Key` books in Cal.com or Calendly inside its transaction, which commits only after the request's work. When the request failed after booking, or its commit did, the copy rolled back but the scheduler's booking stayed, holding the time, and a retry with the same key booked again. A deadlock, which runs the request again, did the same | The domain hands over how to undo what it does outside the database (`onRollback` in `context.ts`). `runIdempotent` runs it, last first, when its transaction doesn't commit, and before a deadlock runs the request again: the booking is cancelled | `idempotency.test.ts`, `schedulers.integration.test.ts` |
| Moving a Calendly booking | Calendly moves by booking the new time and then cancelling the old one. When the copy couldn't take the move, as when its transaction failed, the person was left with both bookings, the new one unknown to LobbyStack. An API request that moved it and then didn't commit did the same | The new booking is cancelled and the person keeps the old one, which the copy still holds. A Cal.com move, made in place, stays: the copy follows it from the webhook or the six-hourly check | `schedulers.integration.test.ts` |
| Disconnecting a scheduler | The job that cancels a Calendly move's old booking did nothing, and said nothing, when Calendly had been disconnected before it ran, so the old booking kept its time | The copy's **Calendar** column shows **Failed** and the team gets the calendar sync alert, as for a cancellation the scheduler can no longer get | `schedulers.integration.test.ts` |
| Links in a website chat | A link opened again in a chat got a new date but kept its keeping date, so the hourly privacy sweep could delete it, with its Sent log row, while it still worked | It is kept as long as a link asked for that day, a year on a paid plan | `chatLinks.integration.test.ts` |
| The worker's calendar job | The 15-minute job reads the schedulers' copies again first, and an error there stopped its read of Google and Outlook busy times | The busy times are read anyway, and the job fails after them, so it runs again | `calendarJobs.test.ts` |
| Moving a booking | A move the scheduler couldn't answer for was refused with "That appointment time is no longer available.", though its reason was `scheduler_unavailable`. Those words reach only the logs: the API and the receptionist answer from the reason | The words name the scheduler, such as "Cal.com can't move this booking now." | `schedulers.integration.test.ts` |

The checks run on the fixes: `pnpm typecheck`, `pnpm lint`, the scripts' tests, the whole domain suite against PostgreSQL 16 (2,217 tests), the worker (503) and agent core (604) suites, and the admin's API, MCP and scheduler tests (734).

## Know what is left

- **Moving a copy whose scheduler was disconnected.** After **Disconnect**, or when another account replaced the connection, a copy can't be moved, as the [calendar page](../features/calendar-integrations.md#link-services-to-event-types) says. The v1 API then answers 503 `scheduler_unavailable`, "Try again later", and the receptionist hears that the scheduler isn't answering and takes a request. Neither will change with time. A code of its own would tell an API client to stop retrying, but it changes the API, so it waits on the maintainer ([open items](../project/open-items.md#decide-these)).
- **`develop/calendars` lacks the five calendar fixes.** Fork PR #300, which would bring it into `develop/r3`, still has the code as it was. The fixes reach `develop/r3` with `develop/autoresponder`, or by a pull request of their own into `develop/calendars`.
