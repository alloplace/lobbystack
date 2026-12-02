# Real estate brokerage

Starter knowledge for a real estate brokerage, an office with several agents, for the clients, the public, law offices and other brokerages who call: 3 guides, 13 answers, 2 rules and 3 services (added switched off), in English and French, on top of `_common`'s managed answers and the rule every business shares.

Written for Canada and the US. Whom an agent may represent, how a deposit and a trust account are handled and how a sale closes follow each province's or state's rules, so the template sends those questions to an agent or to the office and never says what the rules allow. The receptionist takes no offers, gives no opinion on a home's value, a price, a neighbourhood or the market, gives no legal, tax, mortgage or inspection advice, never confirms that a sale exists to someone who calls about it, and never gives out entry codes or payment details. Its fair housing rule keeps the receptionist from describing who lives in an area, saying whom a home would suit, or saying a home is sold when it isn't.

An agent working alone or with a small team takes `real_estate_agent` instead, which is written around one agent's listings, buyers and sellers.

## Review

| Version | Language | Status |
| --- | --- | --- |
| 1 | English | Written 2026-12-01. Waits for the maintainer's review, and for a managing broker to check the fair housing, representation, trust account and payment fraud lines against their own province's or state's rules. |
| 1 | French | Translated from the English 2026-12-01. Waits for a French speaker's review. |

## Safety and fair housing lines and their sources

Pages opened 2026-12-01.

| What the template says | Where | Source |
| --- | --- | --- |
| Never describe who lives in an area or whom a home suits, or raise anyone's personal traits; never say a home is sold when it isn't, so the listing agent confirms whether it's still for sale | rule:fair-housing-and-privacy, guides/01, guides/03, faq:availability | [42 U.S.C. § 3604](https://www.law.cornell.edu/uscode/text/42/3604), (a), (c) and (d), [British Columbia Human Rights Code, section 9](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/00_96210_01) |
| An agent who lists a home acts for the seller, and what a buyer tells that agent may be passed to the seller; a buyer can work with their own agent or get independent advice | guides/03 | [Real Estate Council of Ontario: Know the risks of representing yourself](https://www.reco.on.ca/consumers/things-you-need-to-know/know-the-risks-of-representing-yourself/). It is Ontario's regulator, so the guide says the rules differ by province and state |
| Before sending money, confirm the instructions in person or at a phone number you already have, never at a number or link from an email; a message saying the payment details have changed is a common fraud | guides/02, faq:deposit | [Consumer Financial Protection Bureau: Mortgage closing scams](https://www.consumerfinance.gov/about-us/blog/buying-home-watch-out-mortgage-closing-scams/), a 2019 post the bureau now marks as archived, [Canadian Anti-Fraud Centre: Spear phishing](https://antifraudcentre-centreantifraude.ca/scams-fraudes/spear-phishing-harponnage-eng.htm) |
| Money sent to the wrong account: call the bank right away and ask it to recall the transfer, then contact the local police | guides/02 | The bureau's page above, [Canadian Anti-Fraud Centre: Report fraud and cybercrime](https://antifraudcentre-centreantifraude.ca/report-signalez-eng.htm) |
| Someone may be in danger at a home for sale: call 911 first | guides/03 | `_common`'s rule for someone in danger |
