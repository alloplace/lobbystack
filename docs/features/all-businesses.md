# See all your businesses on one page

Since fork PR #252, on `develop/r3`, an account that belongs to two or more businesses has an **All businesses** page at `/businesses`: every business it can open on one screen, each with what waits for a person there, its calls and its chats and texts over the last 30 days, the minutes it has used, and a button that opens it. It is made for an account with hundreds of businesses, such as a strata management company with a business for each building, and it is built and measured for 500. The page only shows and opens: nothing on it changes a business. Whatever the number of businesses, a page of the list is one request and one SQL statement, and no query runs for each business. Checked against the code of fork PR #252.

## Open the page

- **From the account menu** at the bottom of the sidebar, under the email address: **All businesses**, above **Account**, with the number of businesses beside it.
- **From the workspace menu** at the top of the sidebar: **All businesses**, with the same number, between the businesses and **Create Business**.
- **From a business's setup:** **All businesses** at the top right of each step, before **Sign out** ([below](#leave-an-unfinished-setup)).
- **By its address,** `/businesses`, which keeps the view, such as `/businesses?q=tower&filter=attention&sort=name&limit=100`.

The two menus show the entry only to an account with two or more businesses, since with one there is nothing to switch to. The address opens for anyone signed in, in every role: the page lists the businesses the account belongs to, as an owner, an admin, a scheduler or a viewer, and nobody else's. It is a dashboard page, so the account's active business must have finished its setup, as for every dashboard page.

## Read the page

- **The line under the title** counts the businesses and says how current the numbers are: "The 212 businesses you can open. Activity updates every 5 minutes; open items are live."
- **Create business,** at the top right, starts a new business at `/onboarding/business?create=true`, as **Create Business** in the workspace menu does. Once the account owns as many businesses as it may, the button is turned off and a line under the title says why ([the limit](multitenancy.md#limit-how-many-businesses-an-account-owns)).
- **Five totals** add up every business of the account, whatever the search and the filters show below: **Businesses**, with how many are answering and how many are not set up; **Needs attention**, the businesses with something open, with the open items in all; **Calls, last 30 days** and **Chats and texts, 30 days**, each with the change from the 30 days before, to a tenth of a percent; and **Live now**, the calls in progress and how many businesses they are in. A narrow screen leaves out **Businesses**, which the line under the title already gives.
- **A notice** above the list says when the 30-day numbers aren't all there: "3 businesses are still being counted. Their 30-day numbers show within a few minutes.", or, once the oldest count among the account's businesses is over two hours old, "The 30-day numbers were last counted 3 hours ago, so they may be behind." ([the count](#know-how-the-count-runs)).
- **The list** is a table where the page's content area is at least 1,024 px wide, which is a window of about 1,280 px with the sidebar open, and a card for each business below that, on a tablet in two columns. A card shows everything a row does.

| Column | What it shows |
| --- | --- |
| **Business** | The business's first letter, its name, which opens it, and its phone number: the oldest active one, "and 2 more" when it has several, or "no number yet" |
| **Needs attention** | A chip for each kind of thing that waits: **Not set up**, "2 chats waiting", "3 follow-ups", "1 question". A table row shows the first two and folds the others into "+1"; a card shows them all. **None** when nothing waits |
| **Calls**, last 30 days | The calls that started in those days, with an arrow and the percent of change from the 30 days before |
| **Chats and texts**, last 30 days | The messages in website chats and text conversations over the same days. It is the first column to give way: the table shows it only where the content area is at least 1,152 px wide |
| **Minutes used** | A bar and "42.5 of 100 · Starter": the call minutes used, of what the plan or the packs include, and the plan's name. "+50 min in top-ups" under it when top-ups still hold minutes |
| **Last activity** | **Live call**, or "2 live calls", while a call is in progress; else how long ago the last call, message or booking was; **No activity yet** for a business that has had none |
| The last one, unnamed | **Open**, and a menu of three dots that opens the business on **Calls**, **Messages**, **Agent** or **Settings**. A business whose setup isn't finished has **Finish setup** and no menu |

A business the worker hasn't counted yet shows a dash in place of its calls, its chats and its last activity. Names carry the `ph-mask` class and phone numbers `ph-no-capture`, so analytics recordings of operators' screens hide both.

## Know what the numbers mean

- **The last 30 days** are whole days of the business's own calendar: today and the 29 before, in the business's time zone. The change beside a number compares them with the 30 days before that. **Home** counts back 30 days from the minute it loads instead, so for one business it can show a few more calls than this page, those of the same hours 30 days ago.
- **Calls** are the calls that started on each day, as **Home** counts them. **Chats and texts** are the messages saved in a text or a website chat conversation, as **Analytics** counts SMS and Website chat. **Last activity** is the last call started, message saved on any channel or appointment booked, up to 400 days back.
- **Those three are counted ahead,** by the worker every 5 minutes, so a call that just ended can take a few minutes to show. Everything else on the page is read when the page loads.
- **What waits for a person:** chats handed to the team and still open, as **Home** lists them; follow-ups, the open messages the receptionist took on calls, one for a call's messages and one for each request, as **Home** groups them; and the questions the receptionist couldn't answer. Questions count only where the account is an owner or an admin of the business, as on **Home**; for a scheduler or a viewer they are left out of the business's chips and of the totals.
- **Not set up** means the business's onboarding isn't finished, or it has no active phone number while its plan includes one. A business on a plan without a number, such as Free, counts as answering once its onboarding is finished, and so does a self-hosted business, whose plan sets no number. **Not set up** is a chip and a filter of its own: it doesn't count among the open items, so a business that only lacks a number isn't under **Needs attention**.
- **Minutes used** follows the business's own **Usage** page. On a monthly plan it is the UTC month's call time against the minutes of the plan in force: Free for a business without a live subscription, whatever plan its billing account names, and a promo plan's own minutes while that plan is in force. On prepaid packs it is what the live packs have used of what they hold for their whole length. Top-ups stay beside the meter, as on **Usage**. A self-hosted business shows "No limit", and a plan that sets no number, such as Enterprise, shows only what was used.
- **Near the limit** is 80% of the included minutes or more (`NEAR_MINUTES_LIMIT_SHARE`), where the bar turns amber. **Limit reached**, in red, means calls can't start: usage saved the month as blocked under the plan in force, or the packs are used up, and no top-up holds minutes.
- **Live now** counts calls on GPT-Live that have started and not ended.

## Search, filter, order and page through the list

- **The search box** finds part of a business's name, without regard to capitals, accents or extra spaces, so "chateau" finds "Château". A text of three digits or more, however it is spaced or punctuated, also finds a business by any of its phone numbers. The search runs a quarter of a second after the last keystroke, emptying the box shows every business at once, and the box takes up to 100 characters.
- **The filters** each show how many businesses they hold within the search: **All**; **Needs attention**, with a chat, a follow-up or a question open; **Near minutes limit**; **Not set up**; and **Live now**.
- **The order** is one of five. **Needs attention**, which the page opens in, puts the business with the most open items first, then the one last active. **Name** ignores capitals and accents. **Most calls** is over the last 30 days. **Most minutes used** goes by the share of its minutes each business has used, with the businesses that have no number to measure against after the others. **Latest activity** puts a business with a call in progress first. Businesses that compare equal are ordered by name and then by ID, so the order never changes between two pages.
- **Pages** hold 50 businesses, or 25 or 100 from **Rows per page**. **Previous** and **Next** show once more than 25 businesses match. A page continues from the last business shown rather than from a row number, so a business that joins or leaves the list between two pages is neither repeated nor skipped.
- **The address** keeps the search, the filter, the order and the rows a page, and leaves out what is at its default, so a bookmark or a shared link opens the same view, over the businesses of whoever opens it. It doesn't keep the page: a reload starts at the first.
- **The page reads again** every minute while it is open and when its tab gets the focus back. While a page loads, the one before stays on screen, dimmed.

## Open a business

- **Open,** or the business's name, makes it the account's active business and shows its **Home**, as choosing it in the workspace menu does: the server stores the choice (`POST /api/businesses/switch`), and the dashboard stays on that business until another is chosen.
- **A chip** opens the business on the page where the item is dealt with: chats on **Messages**, follow-ups on **Home**, questions on **Agent > Questions**, and **Not set up** on **Settings > Phone number**, or on the setup when that isn't finished.
- **The menu beside Open** opens the business on **Calls**, **Messages**, **Agent**, or **Settings**, at its **Usage** tab.
- **Finish setup** opens the business's setup at the step where it was left. A business still in its setup has no dashboard yet, so whatever is clicked on its row leads there.
- While a business opens, its button shows the progress and the other rows wait. If the server refuses, as after the account was removed from the business, the page says "That business couldn't be opened. Try again." and stays.

A switch drops what the browser held of the business before, so no page shows one business's data under another's name, and keeps what belongs to the account: the list of businesses and this page (`useSwitchBusiness` in `apps/admin/src/hooks/use-switch-business.ts`, which the workspace menu uses too).

## Leave an unfinished setup

A dashboard page opens only for a business that has finished its setup, so an account that opened or created an unfinished business used to have two ways on: finish the setup, or sign out. Each onboarding step now shows **All businesses** at the top right, before **Sign out**, to an account that has two or more businesses and at least one that has finished its setup. It makes a finished business the active one and loads `/businesses` afresh: the active business itself while a new business is only being added with **Create Business**, else the account's own first business, else any other that has finished (`businessForAllBusinesses` in `apps/admin/src/components/onboarding-route-shell.tsx`). The unfinished business keeps its setup where it was left, and **Finish setup** on its row goes back to it. An account with one business, or with none that has finished, sees only **Sign out**, as before.

## Find a business in a long workspace menu

Up to 10 businesses, the workspace menu lists them all, as before. Past 10, a menu of every name would run off the screen, so it shows a search box and 8 names: the active business first and the others by name, or the 8 first names that hold the text typed, compared as the page's search compares them. The down arrow goes from the box to the first name and the up arrow back, and **All businesses** below the names leads to the rest (`SWITCHER_LIST_MAX` and `SWITCHER_SHOWN` in `apps/admin/src/components/layout/workspace-switcher.tsx`).

## Know how it stays fast

**Home** reads one business's numbers from its calls and messages on every visit, with about six statements. The same for 500 businesses would be about 3,000 statements for one page view, so this page reads another way:

- **A daily rollup.** `business_activity_daily` holds one row for each business and each day that had activity: its calls, their seconds, its messages, its chat messages, its appointments and the time of the last of them. The worker counts it ahead ([below](#know-how-the-count-runs)), so a read costs the same however many calls a business took.
- **One statement for the whole account.** `app.list_account_business_stats` (migration `0157`) returns each business of the signed-in account with its numbers: the 30 days and the 30 before from the rollup, and what is open now counted live from sets that indexes keep small. Each of those counts is one index probe for a business.
- **One request for the page.** `GET /api/account/businesses` runs that statement and the plans' limits in one read-only transaction, then works out each business's plan and minutes, the totals, the search, the filters, the order and the page in memory, over at most a few hundred rows (`listAccountBusinesses` in `packages/domain/src/server/accountOverview.ts`). No rule of billing is repeated in SQL: the plan in force and the packs' capacity come from the functions usage itself uses.
- **A workspace list in linear time.** Every signed-in page reads `app.list_user_businesses` for the sidebar. As migration `0129` wrote it, each row asked again whether its business was an owner's first, which walked that owner's whole list: 500 walks of 500 memberships, twice. Migration `0156` works each owner's first business out once and returns the same rows.
- **A small index.** Migration `0158` adds `conversations_business_waiting_idx`, a partial index on the chats handed to the team and still open, built without blocking writes. Without it the count of chats waiting walked every open conversation of each business.

Measured on a development database with PostgreSQL 16, 2,000 businesses, 810,000 calls and 2.8 million messages over six months, for an account with 500 of those businesses:

| What | Time |
| --- | --- |
| The page's statement, `app.list_account_business_stats`, for 500 businesses | 30 to 60 ms |
| `app.list_user_businesses` for 500 businesses | 5 ms, from 808 ms before migration `0156` |
| The worker's regular count, for all 2,000 businesses | about 0.3 s, every 5 minutes |
| The first count after a deploy, for all 2,000 businesses and their six months | 16 s, in 20 batches of 100 businesses |

The rollup of that database holds 315,000 rows in 53 MB. None of this has been measured on a deployment yet.

## Know how the count runs

One recurring job for the whole deployment, `activity.refresh`, runs every 5 minutes on the worker's maintenance queue and calls `app.refresh_business_activity` (migration `0157`). It adds no job for each business.

- **A regular pass** counts the last two or three days again for every business that is up to date, all in one statement: a call that ends after midnight still changes the day it started. A day that counts the same is left alone, and a day that no longer holds anything loses its row.
- **A catch-up pass** counts a business from the start, as far as 400 days back: one never counted, as every business is right after the deploy and each new business is once; one whose time zone changed, whose days are thrown away and counted again in the new one; and one last counted before yesterday, as after the worker was stopped for a while. Catch-up goes 100 businesses at a time (`ACTIVITY_CATCH_UP_BATCH`), each batch in a transaction of its own, the longest waiting first, for up to 45 seconds a run (`ACTIVITY_CATCH_UP_BUDGET_MS`). What is left waits for the next run.
- **The days are the business's own.** `business_activity_coverage` keeps, for each business, when its days were last counted and in which time zone. A time zone name PostgreSQL doesn't know, which the dashboard can accept since it takes the browser's list, counts in UTC rather than stop the count for everyone.
- **Rows older than 400 days go,** so the rollup holds at most 400 rows a business.
- **One pass at a time.** A pass takes an advisory lock for its transaction, and a second worker's pass that finds it taken leaves at once, so two copies of the worker never count together.
- **A pass never waits for another transaction.** It holds the row of each business it counts until it ends (`FOR KEY SHARE`), so none is deleted while its days are written, and it passes by a business that another transaction holds at that moment (`SKIP LOCKED`), such as one being deleted, which the next pass counts. Without the hold, a pass and a deletion of the same business could each wait for the other, and PostgreSQL would stop one of them with a deadlock after a second. Deleting a business waits for a pass that is counting it, which is short.
- **It says little.** A run logs `ops.activity.refresh`, with `counted`, `caughtUp` and `waiting`, only when it counted businesses from the start or left some waiting, so an ordinary run every 5 minutes logs nothing ([guide 7.11](../deployment/guide/part-7-operations.md#711-logs-error-ids-and-following-one-call)).

When the worker is down, the page keeps working and its 30-day numbers stop moving; past two hours it says so. What waits for a person, the calls in progress and the minutes don't depend on the worker's count.

## Know who can see what

- **The account comes from the session alone.** `GET /api/account/businesses` takes no business and no account: its parameters are the search, the filter, the order, the page size and the cursor, and one it can't read answers 400 and reads nothing. Its answer is one account's and changes as calls come in, so it tells browsers and proxies to keep no copy (`Cache-Control: private, no-store`).
- **The database answers only that account.** `app.list_account_business_stats` runs as its owner, so it reads across businesses, and it lists them through `app.list_user_businesses`, which returns rows only for the account the transaction is signed in as, with an active membership in an open business. It answers only the dashboard: for the worker or any other actor it returns nothing. Only the dashboard's database role may run it, and only the worker's may run the count, which refuses any other actor (`pnpm db:verify-rls`, which migrate runs at each deploy, checks both, and that no role can write the two tables).
- **The two tables are each business's rows,** with the policy every tenant table has, forced. Only the count writes them, as its owner; the dashboard's, the worker's and the read-only roles can read them through the policy.
- **Roles see what Home shows them:** every member sees a business's calls, chats, follow-ups and minutes, and only owners and admins its unanswered questions.

## Deploy it

No setting turns the page on, and it needs no new variable.

1. **Migrate** applies `0156`, `0157` and `0158`. Nothing existing changes shape. `0158` builds its index without blocking writes, outside a transaction, like the other files that do ([guide 7.3](../deployment/guide/part-7-operations.md#73-database-migrations)).
2. **Deploy the worker and the admin.** The worker's first runs count every business from the start, 100 at a time. Until a business is counted, its row shows dashes and the page says how many are still being counted.
3. **Check it:** the worker's log shows `ops.activity.refresh` lines until `"waiting":0`, then none, and an account with two or more businesses finds **All businesses** in its account menu.

A release older than this one works with the new tables, since nothing reads them but the new page, so going back needs no change to the database.

The most businesses a brand's `billing.json` may let one account own went from 100 to 500 with this page (`MAX_BUSINESSES_PER_ACCOUNT_CEILING`), and a file without a number still allows 10 ([the limit](multitenancy.md#limit-how-many-businesses-an-account-owns)). Raising a brand's number is a change to its file and a deploy.

## Know what isn't built or tried

- **Nothing changes a business from here:** no bulk action, no export, and no plan change. The page opens the business's own screens for that.
- **The page isn't live.** It reads again every minute and on focus, and the 30-day numbers follow the worker's count, so it can be up to a few minutes behind. It doesn't listen to the realtime stream, which is one business's.
- **Past 500 businesses** nothing stops the page, but nothing was measured. Only an account that a platform key creates businesses for can own more, since `POST /v1/businesses` skips the limit on purpose, and each request reads every business of the account.
- **The API has no such read.** `GET /api/account/businesses` is the dashboard's, with the sign-in cookie. A platform key's `GET /v1/businesses` lists businesses without their numbers ([API gaps](../reference/api-gaps.md)).
- **The control panel doesn't read the rollup:** its role has no grant on the two tables.
- **The help page is in English,** as the rest of the help center, while the page itself is in the four interface languages; no native speaker has read its French, Spanish and Serbian.
- **Not tried on a deployment yet:** the first count against real data, the page for a real account with hundreds of businesses, and two copies of the worker ([open items](../project/open-items.md#test-these)).

## Know how it's tested

- `packages/domain/src/server/businessActivity.integration.test.ts`, under `pnpm test:reliability` against PostgreSQL with the real roles: days counted on the business's own calendar as Home and Analytics count them, a regular pass, a day that loses its row, catch-up in batches, a changed time zone, an unknown one counted in UTC, a count that stopped, rows past 400 days, a closed business left alone, a business being deleted left for the next pass without a wait, a deletion kept out while its business is counted, and only the worker counting. Its tests run beside others that add and delete businesses in the same database, so each lets the count settle first and runs again if another test's business changed under it.
- `packages/domain/src/server/accountOverview.integration.test.ts`, the same way: the account's businesses and nobody else's, the two 30-day windows, what waits as Home counts it, phone numbers, minutes from the plan in force, the packs and the top-ups, and no row for another account or another actor.
- `packages/domain/src/server/accountOverview.test.ts`: the rules for minutes, setup, open items, totals, search, each order, and paging forward and back without repeating or skipping a business.
- The route (`apps/admin/app/api/account/businesses/route.test.ts`), the worker's job (`apps/worker/src/activity.test.ts`) and its schedule (`apps/worker/src/scheduler.test.ts`).
- The page (`apps/admin/src/components/live-all-businesses-surface.test.tsx`), its helpers (`apps/admin/src/lib/all-businesses.test.ts`, which also checks that every filter, order and plan has words in all four languages), switching (`apps/admin/src/hooks/use-switch-business.test.tsx`), the workspace menu and its search (`apps/admin/src/components/layout/workspace-switcher.test.tsx`), the account menu (`apps/admin/src/components/nav-user.test.tsx`) and the setup's way out (`apps/admin/src/components/onboarding-route-shell.test.tsx`, `replacement-onboarding-shell.test.tsx`). A select opens on the animation frame after the press, so the page's tests wait for its options to show after the click instead of looking at once, which passed only when that frame had already run.
- A browser journey, `apps/admin/e2e/all-businesses.e2e.ts`: an account signs up, makes three businesses and leaves the third in its setup; **All businesses** on the setup step opens the page, which lists the three and says they are still being counted; once the count has run, the notice goes; a phone's width shows cards; a search narrows the list and the address keeps it; **Open** shows the business's Home; the account menu leads back; and **Finish setup** returns to the setup. No worker runs beside the browser tests, so the journey runs the count itself, as the worker would.
- CI's database job runs the three migrations on PostgreSQL 16 and 18, compares the tables with the schema in code, and checks row-level security and the grants on the two new tables (`db:verify-rls`).
