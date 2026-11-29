# AlloPlace booking and Google Calendar

How the AI receptionist books appointments, what it needs, how Google Calendar fits in, what customers get by text, and how callers cancel or move a booking.

## Can AlloPlace book appointments?

Yes, on calls and in website chats. Choose how under **Appointments** on the **AI settings** screen, at https://ca.alloplace.com/agent/basic-settings:

- **Books appointments:** the receptionist checks your open times, offers real ones and books the time the customer picks.
- **Takes requests:** it notes the service and the customer's preferred time, and the request reaches your team as a **Callback** under **Action required** on **Home**, so you confirm the time yourself.
- **Doesn't book:** it takes a message instead.

The change saves as soon as you choose. The receptionist never tells a customer they're booked until the booking has actually gone through. Booking is included on every plan, with no limit on how many appointments it books.

Also asked as: scheduling, book appointments, online booking, take bookings, reservations, appointment setting.

## What does the receptionist need to book appointments?

- **Opening hours** on the **AI settings** screen. Without them, a notice says **Add opening hours to book appointments**. It books only within your hours.
- **Services** on the **Services** screen, each with a title as customers say it, how long it takes in minutes, and a description of what it includes. Only services marked bookable are offered.
- **Your time zone**, set on **AI settings**, so times are right for you and your customers.

Google Calendar is optional but recommended: connected, it keeps the receptionist from booking over your own events.

## How do I connect Google Calendar?

1. Open **Integrations** in the sidebar.
2. On the **Google Calendar** card, select **Connect** and sign in to Google.
3. Choose the calendar to use, and wait for **Synchronizing** to change to **Connected**.

The connection works both ways: the receptionist doesn't book over the busy events on that calendar, and every appointment booked, moved or cancelled is added to, changed on or removed from it. All your receptionists use the same calendar. AlloPlace uses your calendar only to find free times and manage the appointments it books, and your events' titles and descriptions are never sent to AI providers.

If the card shows **Reconnect Google**, the last sync failed: select it and sign in again.

Also asked as: Google Calendar sync, calendar integration, connect my calendar, calendar not syncing.

## Why did the receptionist offer a time when I'm busy?

AlloPlace checks only the Google calendar chosen on the **Integrations** screen, so events on your other calendars don't block times: choose the calendar you keep your work in, or add the events to it. On that calendar, events shown as **Free** don't block times either, and Google shows all-day events as **Free** unless you change them to **Busy**. Invitations you declined don't count.

The receptionist also offers times only within the opening hours on the **AI settings** screen, and books only when the calendar has synced in the last 20 minutes.

Also asked as: double booking, booked over my appointment, calendar conflict, offered a time I'm not free, booked on top of an existing appointment, booked over someone.

## My work Google account won't connect. What can I do?

If Google says access is blocked, or shows an error such as `admin_policy_enforced`, your organization's Google Workspace administrator controls which outside apps its accounts can use. Ask them to allow AlloPlace in the Google Admin console, under **Security** > **Access and data control** > **API controls**, then select **Reconnect Google** on the **Integrations** screen. Google says such changes can take up to 24 hours.

When you sign in to Google from AlloPlace, allow every permission it asks for: without calendar access, AlloPlace can't list your calendars.

## Does AlloPlace work with Outlook or my booking software?

Not directly. AlloPlace books into Google Calendar only. There's no direct connection to Outlook or Microsoft 365 calendars, or to job, shop, salon or practice software such as Jobber, Housecall Pro, Square Appointments or Vagaro.

What you can do:

- Turn on **Takes requests**, so your team books the time in your own system.
- Connect your tools with Zapier or Make, from the **Integrations** screen, or with webhooks and the API, which send each new appointment or message to your other software.
- If your software can subscribe to or sync with a Google calendar, connect that calendar to AlloPlace.

Also asked as: Outlook, Microsoft calendar, Jobber, Housecall Pro, Calendly, Square, Vagaro, my booking system, CRM booking.

## Do customers get a confirmation or reminder?

On phone calls, the receptionist asks the caller whether it may text the number they called from with the confirmation and a reminder. With their yes, they get a confirmation text right away and one reminder about 24 hours before the appointment. Without it, no texts are sent. Customers can reply STOP at any time.

Website chats and browser calls can't set up texts, so the receptionist doesn't offer them there. Appointment texts count toward your plan's alert text segments, and need a business phone number to send from.

## Can customers cancel or move an appointment?

Yes, on phone calls, once they prove the appointment is theirs. Choose how under **Appointment changes** on the **AI settings** screen:

- **Phone number and booking details,** the default: they call from the number the appointment was booked with and say its time or service.
- **Texted one-time code:** they also read back a code texted to that number.
- **Keypad PIN:** they also type the PIN saved on their contact on the phone keypad. Callers without a PIN are passed to your team.

**Allow AI rescheduling** lets a receptionist set to **Books appointments** move an appointment to another open time. When a caller can't be verified, the receptionist takes a cancellation request for your team instead, and never says it's cancelled.

Also asked as: reschedule, cancel appointment, change my booking, move my appointment, verification code.

## Where do I see appointments?

- **Home** shows the next few under **Upcoming**.
- The **Appointments** screen lists every appointment that hasn't ended, soonest first, and shows whether each reached your calendar. No menu links to it: add `/appointments` to the dashboard's address, such as https://ca.alloplace.com/appointments, and bookmark it.
- **Google Calendar** shows them once connected.
- A contact's page on the **Contacts** screen shows their appointments.

Owners and admins can cancel an appointment from the **Appointments** screen.

## Can the receptionist take deposits or payments?

No. AlloPlace doesn't take payments from your customers, and the receptionist must never collect card numbers on a call or in a chat. If you take deposits, add a rule telling callers how you collect them, such as by a link you send after booking.

Also asked as: deposit, take a deposit, card payment over the phone, collect payment.
