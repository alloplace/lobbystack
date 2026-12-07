# Find the reviews

Each review looked at part of the system on a given date and listed what it found. These pages keep the findings and what happened to each since, so they stay useful as the code moves on. For how things work now, follow the links to the feature pages; for what the reviews recommended and nobody has built yet, see the [roadmap](../roadmap/README.md).

| Date | Review | Found | Since |
| --- | --- | --- | --- |
| 2026-10-06 | [The phone call path](phone-calls-2026-10-06.md) | Twelve findings, from deploys hanging up calls to lost conversation starts, and a study of moving off OpenAI | Most fixed in the original before the reset or in the fork |
| 2026-10-15 | [The website widget](widget-2026-10-15.md) | Six bugs visitors could hit, settings to change, eleven improvements | Bugs fixed in fork PR #22; improvements 1 to 4 and 7 done |
| 2026-10-15 | [How far the widget scales](widget-scalability-2026-10-15.md) | One admin process serves about 400 people chatting at once; per-business limits bind first; abuse risks of a public key | Recommendations not started |
| 2026-10-18 | [The whole codebase](codebase-2026-10-18.md) | 32 issues | 25 fixed in fork PR #42 |
| 2026-10-18 | [What limits scale](scalability-2026-10-18.md) | Connections, the single admin process, per-business jobs and shared provider accounts break before the database | Analysis only, apart from billing fixes |
| 2026-10-23 | [The billing code](../billing/design-history.md#review-the-billing-code-2026-10-23) | 33 fixes and five decisions | Fork PRs #67 to #70 |
| 2026-10-23 | [Billing, a second pass](../billing/design-history.md#make-a-second-pass-2026-10-23) | Findings on Polar, calls, security, deployments and four instances | Five fixes, fork PRs #71 to #75 |
| 2026-11-13 | [Two or more copies](replicas-2026-11-13.md) | Most of the system was safe with copies; connections, the admin's drain and how the admin reached the worker weren't | The three blockers fixed in fork PR #168; the rehearsal and later fixes not started |
| 2026-11-14 | [The code's technical quality](technical-audit-2026-11-14.md) | 25 findings and none critical: one high, ten medium, twelve low and two informational | Each has its pull request, between fork PRs #169 and #209: six reached `releases/r2` by 2026-11-15, and the rest landed in `develop/r2` on 2026-11-16. Four leave a list to work down |
| 2026-12-02 | [The survey feature's code](surveys-2026-12-02.md) | 44 findings on `develop/survey`, 13 of them important: none shows one business's data to another, two kept a caller's answers from being saved, and one let a formula through the export | 25 defects fixed on the branch, 22 of them with a test that fails without the fix; three findings and two limits left, in the open items |
| 2026-12-07 | [The info packages code, after a merge](info-packages-2026-12-07.md) | Findings on `develop/autoresponder` after `develop/r3` was merged in: deleting a call gave a business its limits back, an email that went could be marked failed, the editor dropped edits, and a website call counted no visitor's limit | Fixed on the branch with a test each where a test can show it, and one behaviour change for the maintainer to confirm; five limits left, on the feature page |
