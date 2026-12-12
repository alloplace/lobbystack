# ADR 0012: book chosen services in the business's own scheduler

A business that already books through Cal.com or Calendly can link chosen services to its event types there. Those services book in the scheduler, which decides the open times, picks the host and sends the emails, and LobbyStack keeps a copy of each booking. Outlook takes the other path: it joins Google Calendar as a second mirrored calendar.

## Status

Proposed, 2026-12-08 (the fork's). Built on `develop/calendars` with migration `0172`, and accepted once the maintainer merges it into `develop/r3`. [Calendar integrations](../features/calendar-integrations.md) describes what it does.

## What was there before

- **One booking engine.** LobbyStack books from each business's opening hours, staff, services and closures, and the receptionist, the dashboard and the v1 API only ever book there.
- **Google Calendar as a mirror.** The worker reads the chosen calendar's busy times about every 15 minutes for 90 days, and writes each booking back as an event ([timezone and calendar](../features/timezone-and-calendar.md)).
- **A business on Cal.com or Calendly had one way in.** Sharing one Google calendar between LobbyStack and the scheduler, so each avoided the other's bookings 15 minutes late, with neither seeing the other's rules.

## Decision

- **Outlook mirrors like Google.** The same connections, sync jobs and booking checks, behind one `CalendarProvider` interface, with a `microsoft` provider beside `google`. A business can have one of each: the receptionist avoids the busy times of both, and each booking is written into the one connected first.
- **A scheduler is linked per service, not per business.** Each service either books in LobbyStack or in one event type of a connected Cal.com or Calendly account. Services left alone book as before, so a business can move one service at a time and move it back.
- **The scheduler books first, then LobbyStack records a copy.** The booking call runs outside any database transaction; the copy is an appointment that carries an inactive staff entry named after the scheduler and the scheduler's ids in `scheduler_bookings`. A copy that can't be saved cancels the scheduler's booking.
- **The scheduler owns what it does well.** Its availability, hosts, buffers, limits, confirmation and reminder emails. LobbyStack texts nothing about a copy and never writes one into Google or Outlook.
- **Changes come back by fetching.** Each connection gets its own webhook and signing key, a delivery only makes the worker read the booking again from the scheduler, and every six hours the worker reads each connection's upcoming copies again.
- **OAuth, not pasted keys.** An owner connects with a button; the deployment holds one OAuth client per scheduler, set by its variables, and the card is hidden without them.

## Considered and not chosen

- **Mirroring the scheduler's calendar.** Reading its busy times keeps the 15-minute lag, and the scheduler's rules and emails never apply to LobbyStack's bookings.
- **A switch for the whole business.** One booking engine per business is simpler to explain, but every service would have to fit an event type the API can book, and a business couldn't try one service first.
- **Rescheduling in place everywhere.** Calendly's API has no move, so a move there books the new time and then cancels the old one, which always leaves the person a booking.

## Consequences

- **A booking can live in two places.** Code that lists, changes or reminds about appointments must leave copies to their scheduler: no texts, no calendar mirror, cancellations sent to the scheduler by the worker.
- **The scheduler's limits apply.** Calendly limits API bookings per day by plan, and Cal.com its requests per minute. A refusal that isn't a taken time makes the receptionist take a request instead of booking.
- **Copies follow, they don't lead.** A change made in the scheduler reaches LobbyStack within seconds by webhook, or within six hours without one.
- **Rollback.** A release before `0172` ignores the three new tables, so linked services book in LobbyStack again there and the copies stop following their scheduler.
