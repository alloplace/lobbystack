# Take several receptionists further

Since fork PR #129 a business can have several receptionists, each with its own name, greeting, language, knowledge, page, numbers, widgets and QR links ([receptionists](../features/receptionists.md)), and since fork PR #315, on `develop/locations`, its own location ([give each receptionist its location](../features/receptionists.md#give-each-receptionist-its-location)). The design of 2026-11-02 left these for later, each its own pull request, to build when businesses ask for them. The efforts are the design's estimates for one developer.

- **Status:** ready when needed, except more numbers per business, which waits on a decision about plans.
- **Effort:** 1 to 5 days each, and 5 or more for team members limited to some receptionists.

## Know what's left

| Feature | What it gives | Effort |
| --- | --- | --- |
| A chat handed to another receptionist | The receptionist moves a website chat to the one that helps with it, instead of giving its page's link; the chat keeps its history and the visitor stays on the page. Calls would still offer a message | 3 to 4 days |
| Alerts per receptionist | Each person chooses the receptionists whose calls, messages and follow-ups they're told about, so a store's manager hears only about their store | 2 to 3 days |
| More numbers per business | A number for each receptionist. Since 2026-10-23 a plan allows 0 or 1 business numbers, so this needs a plan that allows more first ([decisions](../project/decisions.md#choose-what-to-build)) | 3 to 5 days |
| Closures per receptionist | Since fork PR #317, on `develop/locations`, a receptionist can keep its own weekly hours ([own hours](../features/receptionists.md#give-a-receptionist-its-own-opening-hours)), but closures stay the business's: a store closed for a day while the others open would need closures of its own | 1 to 2 days |
| Team members limited to some receptionists | A member who sees and answers only the calls, messages and questions of the receptionists they're given, which chains will ask for | 5 days or more |

## Left from the locations design

Phases 1 to 3 of the locations design of 2026-12-16 are built on `develop/locations`: a location for each receptionist (fork PR #315), listings on RealInfoBot (fork PR #316), and listing details, a search for the other receptionists, opening hours per receptionist and a stored snapshot per receptionist (fork PR #317) ([receptionists](../features/receptionists.md#give-each-receptionist-its-location)). The maintainer left these for later on 2026-12-16, since each needs someone outside the code:

- **Coordinates and "which location is nearest",** 3 to 5 days, plus a map provider to turn addresses into coordinates, with its price and terms.
- **A number per receptionist,** in the table above, which needs a plan that allows more numbers first.
- **Listings from MoxiWorks,** 7 to 11 days, after MoxiWorks gives partner credentials and a brokerage grants access.

## Know the smaller items

- **A voice for each receptionist** comes with a voice picker ([custom voices](custom-voices.md)).
- **A number per Enterprise customer:** every custom plan gets the deployment's cap, `MAX_RECEPTIONISTS_PER_BUSINESS`. Giving one Enterprise customer 10 receptionists and another 30 needs a number on the custom plan, which migration `0134`'s check refuses, and a way to set it for one customer. The maintainer chose the one cap on 2026-11-04, until the first Enterprise customer needs its own ([decisions](../project/decisions.md#choose-what-to-build)).
- **A very large snapshot:** each text entry is stored once in the business's snapshot, and each receptionist keeps its best 50. If a business's snapshot ever passes 1 MB, text entries should move to the database search that files already use.
