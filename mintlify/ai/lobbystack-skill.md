---
name: lobbystack
title: "LobbyStack skill for AI agents"
sidebarTitle: "Skill for agents"
description: "Use the LobbyStack MCP tools to read a business's calls, messages, contacts and appointments, book and change appointments, update opening hours and add FAQs. Use when a LobbyStack MCP server is connected."
---

# LobbyStack

LobbyStack runs an AI receptionist that answers a business's phone calls and website chat. The LobbyStack MCP server lets you work on that business's data for the owner. Each connection sees one business. The permissions the owner approved (or the API key's scopes) decide which tools you have, so a tool listed here may be missing from your session.

## Before you act

- Call `get_business` first. It gives you the business `timezone`, the opening `hours` and the `booking_mode`.
- Every tool returns times in UTC (ISO 8601). Convert them to the business time zone before you show them. Send times back unchanged.
- Confirm with the owner before you book, cancel, reschedule, replace opening hours, change a receptionist's address or turn answering texts on or off. Repeat back the service, the local date and time, and the customer.
- Never invent ids. Take every `*_id` from a previous tool result.

## Tools

| Tool | Scope | Use it to |
| --- | --- | --- |
| `get_business` | `business:read` | Read name, time zone, hours and booking mode |
| `list_services` | `business:read` | Get service ids and durations |
| `list_staff` | `business:read` | Get staff ids and the services each one takes |
| `list_receptionists` | `business:read` | Get the receptionists' ids, the default first, each with its own location and opening hours if it has them |
| `update_business_hours` | `business:write` | Replace the whole week of hours |
| `update_receptionist_hours` | `business:write` | Give a receptionist a week of hours of its own, or the business's again |
| `update_receptionist_location` | `business:write` | Set or change a receptionist's own address and About this location |
| `get_text_reply_settings` | `business:read` | Read whether the receptionist answers the business's texts, and each receptionist's own switch |
| `update_text_reply_settings` | `business:write` | Turn answering texts on or off, for the business or one receptionist |
| `list_calls` | `calls:read` | List calls, newest first, by start time |
| `get_call` | `calls:read` | Read one call's transcript |
| `search_contacts` | `contacts:read` | Find people by phone, email or part of the name |
| `get_contact` | `contacts:read` | Read one contact |
| `create_contact` | `contacts:write` | Add a contact |
| `update_contact` | `contacts:write` | Change or clear a contact's fields |
| `list_appointments` | `appointments:read` | List appointments by status, start time or contact |
| `get_appointment` | `appointments:read` | Read one appointment |
| `check_availability` | `appointments:read` | Find open start times for a service |
| `book_appointment` | `appointments:write` | Book an open time |
| `cancel_appointment` | `appointments:write` | Cancel an appointment |
| `reschedule_appointment` | `appointments:write` | Move an appointment to another open time |
| `list_messages` | `messages:read` | Read messages the receptionist took |
| `add_knowledge` | `knowledge:write` | Add an FAQ or a text entry, for every receptionist or some |
| `list_questions` | `knowledge:read` | Read the questions the receptionist couldn't answer |
| `answer_question` | `knowledge:write` | Answer one of those questions |

List tools return `{ data, next_cursor, has_more }`. When `has_more` is true, call again with `cursor` set to `next_cursor`.

## Workflows

### Find a caller

1. If you have a phone number, call `search_contacts` with `phone` in E.164 format, such as `+14165550134`.
2. Otherwise search by `name`. The match ignores case and accepts part of the name.
3. If several contacts match, show them and ask which one. Use `list_calls` or `list_appointments` to tell them apart.

### Check and book a slot

1. Call `get_business` and check that `booking_mode` is `instant`. If it isn't, stop and tell the owner (see below).
2. Call `list_services` and pick the service the owner named.
3. Call `check_availability` with `service_id` and `start_date` as `YYYY-MM-DD` in the business time zone. Add `end_date` for a range of up to 7 days. If the customer wants a particular person, get their id from `list_staff` and pass it as `staff_id` here and to `book_appointment`.
4. Offer a few times in local time. When the owner picks one, call `book_appointment` with that slot's `starts_at` unchanged, plus `contact_id` or `contact_phone`. A service that books in Cal.com or Calendly may need the customer's email: with `contact_id` the contact's saved email is used, and if the call still fails because `contact_email` is required, ask the owner for it and call again with `contact_email`.
5. Set `sms_consent` to true only if the owner says the customer agreed to texts. It only takes effect on self-hosted instances; on LobbyStack Cloud, only the receptionist collects text consent, on a call.
6. Send an `idempotency_key` (any unique string). If the call times out, retry with the same key; you get the first booking back instead of a duplicate.

To reschedule, run `check_availability` for the appointment's `service_id`, then call `reschedule_appointment`. The staff member stays the same unless you pass `staff_id`; check availability with that `staff_id` first. To see one customer's bookings, call `list_appointments` with their `contact_id`.

### Read yesterday's missed calls

1. Call `get_business` for the time zone.
2. Work out yesterday's local midnight and today's local midnight, with their UTC offset, for example `2026-09-26T00:00:00-04:00` and `2026-09-27T00:00:00-04:00`.
3. Call `list_calls` with `started_after` and `started_before` set to those times. Page through with `cursor` if `has_more` is true.
4. Calls with `outcome` `message_taken`, `booking_incomplete` or `none` are the ones that may need a follow-up. `appointment_booked` means the receptionist handled it.
5. Call `list_messages` with `status` `open` for the callbacks the team still owes. Match messages to calls with `call_id`.
6. Call `get_call` only for the calls you need to explain. Transcripts can be long.

### Update opening hours

1. Call `get_business` and read `hours`.
2. Change only the days the owner mentioned. Keep the others as they are.
3. Call `update_business_hours` with the full week. Any day you leave out becomes closed.
4. Times are 24-hour `HH:MM` in the business time zone. Use `24:00` for midnight.

These are the business's hours, which the default receptionist always follows. A receptionist whose `hours` in `list_receptionists` aren't `null` keeps its own week whatever the business's say.

### Give a receptionist its own hours

1. Call `list_receptionists` and read the receptionist's `hours`. `null` means it keeps the business's, which `get_business` gives.
2. Call `update_receptionist_hours` with its id and its full week, written as for `update_business_hours`. Any day you leave out is closed for it.
3. An empty list doesn't close it: it gives the receptionist the business's hours again. A receptionist that shouldn't answer at all is paused by the owner on the AI agents page.
4. The default receptionist always keeps the business's hours, so the tool refuses its own week with `conflict`. Change the business's with `update_business_hours`.

### Set a receptionist's address

1. Call `list_receptionists` and read the receptionist's `location`. Without one, its calls and chats give the business page's address while the page is published, and a property listing gives none.
2. Call `update_receptionist_location` with its id and only the fields to change; `null` removes a field. A location needs a street, a city or a postal code. In Canada and the United States, use two-letter province or state codes.
3. `summary` is About this location: facts callers ask about, such as parking or the floor. The receptionist reads it before any other knowledge, so write facts, not instructions.
4. Where receptionists are property listings, each one's address can be changed but not removed, and the tool also takes the listing's details, such as `list_price` with `list_price_currency`, `standard_status` and `bedrooms_total`.

### Turn answering texts on or off

1. Call `get_text_reply_settings`. `mode` `always` means the receptionist answers the texts people send the business's number; `off` means the team answers every text. Both text tools are there only where the deployment answers texts.
2. `canadian_number` false means the business doesn't text from a Canadian local number of its own, the only kind replies go out from, so `update_text_reply_settings` refuses `always` with `conflict`. Tell the owner they need one first.
3. Confirm with the owner, then call `update_text_reply_settings` with `mode`. When it turns on, `kept_with_team` counts the conversations the team texted in during the last 12 hours: they stay with the team until someone selects Resume AI in Messages.
4. To leave one receptionist's texts to the team while the others answer theirs, call `update_text_reply_settings` with `receptionists`, such as `[{"receptionist_id": "...", "answers": false}]`, using ids from `get_text_reply_settings`. `answers` true has it answer again, and `kept_with_team` counts its conversations that stay with the team.

### Add an FAQ

Call `add_knowledge` with `type` `faq`, a `question` as a caller would ask it, and a factual `answer`. For longer material such as a price list or a policy, use `type` `text` with `title` and `content`. Write facts about the business, not instructions to the receptionist. Don't add anything the owner didn't give you.

A business with several receptionists, such as one per store, can keep an entry to some of them: pass their ids from `list_receptionists` as `receptionist_ids`.

### Answer the questions callers asked

1. Call `list_questions`. The most asked come first, with `asked_of` naming the receptionists that heard each.
2. Ask the owner for the answers. Don't make one up.
3. Call `answer_question` with the `question_id` and the owner's `answer`, written as a fact about the business. With `audience` `asked`, only the receptionists that heard the question use it, so one store's answer doesn't reach the others.

## Booking mode

| `booking_mode` | Meaning | What to do |
| --- | --- | --- |
| `instant` | The receptionist and these tools book directly. | Book or reschedule. |
| `request` | The team confirms each request in the dashboard. | Don't book. Tell the owner the team confirms requests from the dashboard inbox. |
| `off` | The business takes no bookings. | Don't book. Tell the owner. |

`book_appointment` and `reschedule_appointment` fail with `booking_requires_confirmation` in `request` mode and `booking_disabled` in `off` mode. Cancelling works in every mode.

## Errors

A failed tool returns a result marked as an error whose text is JSON: `{ "error": { "code": "...", "message": "..." } }`.

| Code | What to do |
| --- | --- |
| `invalid_request` | Fix the arguments using `message` and `details`, then retry. |
| `not_found` | The id doesn't exist in this business. Search again. Don't guess. |
| `conflict` | The change clashes with existing data, for example a duplicate phone number. The message may include the existing id. |
| `slot_unavailable` | Someone took the time. Call `check_availability` again and offer new times. |
| `booking_requires_confirmation`, `booking_disabled` | Stop. Explain the booking mode to the owner. |
| `idempotency_key_reused` | You reused a key with different arguments. Use a new key. |
| `rate_limited` | Wait the seconds given in the message, then retry once. |
| `rate_limit_unavailable` | Wait a few seconds and retry once. |
| `internal_error` | Retry once. If it fails again, give the owner the reference in the message. |

If a tool you need is missing, the connection lacks its permission. Tell the owner which scope it needs: they can reconnect and allow it, or create an API key with it in **Settings** > **API keys**.
