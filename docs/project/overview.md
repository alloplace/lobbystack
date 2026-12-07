# Understand the project

This repository, `github.com/devresponse/lobbystack`, is a fork of LobbyStack, the open-source AI receptionist. It answers phone calls, website chats and calls for small businesses, books appointments in Google Calendar, takes messages and hands callers to a person. The fork runs it as AlloPlace and adds the features, billing and fixes listed in the [changelog](changelog.md).

Checked against `main` at `da1f548` (fork PR #76), 2026-10-24.

## Know what the fork is

- The original project's repository was unavailable from 2026-10-18 and is back since 2026-10-27. The fork still develops on its own: pull requests go into the fork's `main`, and nothing is sent back to the original.
- The fork's `main` was reset to the original's history at its PR #301 (`380d9e0`, 2026-10-11). Everything after that commit is the fork's own work. [History](history.md) covers what came before.
- On 2026-10-27 the original was 25 commits past `380d9e0`, the fork had 285 commits the original lacks, and a trial merge conflicted in 326 files, so the weekly sync check stays paused. Fork PR #90 brought over the original's Node.js 26.12.1 images and its nodemailer 10.1.4 and zod 4.6.6 updates by hand, fork PR #91 its move to pnpm 12.15.0, and fork PR #93 the database fixes from its audit, as migrations `0120` to `0127`; whether to bring over the rest the same way, or merge, is [open](open-items.md#decide-these).
- The code still calls itself LobbyStack: the package names (`@lobbystack/*`), the `lobbystack` command, its `LOBBYSTACK_*` variables and the database roles. What a visitor sees comes from a brand: each deployment shows the name, logo, colour and outside links of a folder under `brands/` ([branding](../branding.md)). AlloPlace is the brand for alloplace.com and alloplace.ai, and RealInfoBot, an AI receptionist for real estate agents, for realinfobot.com (fork PR #112). An address no brand claims, such as `localhost`, shows the brand `BRAND_PRESET` names, which `.env.example` sets to AlloPlace, or LobbyStack without it.

## Know where it runs

| Deployment | What it is | Payments |
| --- | --- | --- |
| Demo, `demo.alloplace.com` | The maintainer's instance on Railway: an admin service and a worker service, with Railway's Postgres, Redis and a storage bucket. It deploys from the fork's branches (below), and gets the AlloPlace brand from its domain. | Polar sandbox: test cards, no real money. |
| Live payments | A separate deployment, not set up yet. The maintainer will provide it. | Polar's live organization. |
| Your own | Docker Compose on one server, or Railway built from this repository. The [deployment guide](../deployment/guide/README.md) covers both. | Only with `DEPLOYMENT_MODE=cloud`. |

`DEPLOYMENT_MODE` decides who pays:

- `cloud` bills each business through Polar, by the plans in its brand's `billing.json` ([billing](../billing/README.md)).
- `self_hosted_standard`, Docker Compose's default since fork PR #47, gives every business the self-hosted plan, with no billing.
- `development` is for local work.

To see which commit a deployment runs, read the line "version: &lt;commit&gt;" under the account menu at the bottom of the dashboard's sidebar (fork PR #57). It shows the first 7 characters of the deployed commit, from `RAILWAY_GIT_COMMIT_SHA` on Railway or `SERVICE_VERSION` elsewhere. If it doesn't match the commit you merged, the deploy didn't happen.

## Follow the branches

| Branch | Role |
| --- | --- |
| `main` | The default branch. Every pull request merges here. |
| `alloplace/r1` | Kept identical to `main`, fast-forward only. The demo deploys from one of the two, most likely this one, so both move together: push `alloplace/r1` first, then `main`. |
| `releases/r2` | The receptionists release ([receptionists](../features/receptionists.md#deploy-it)), named `feature/receptionists` until 2026-11-11. Fork PR #129, open on the old name, was closed unmerged on 2026-11-23, since all of it is in `releases/r2`, and the old name waits for the owner to delete it ([open items](open-items.md#do-these-on-github)). New deployments of the release and the RealInfoBot test deployments follow it, and `main` is merged in as it moves. It never merges into `main`. Pull requests for the release go into it and merge on the maintainer's word. Since fork PR #169 its pushes run the same checks as `main`'s, the replacement validation included, and CodeQL checks its pushes and the pull requests into it (the technical audit's AUDIT-001). Protecting it on GitHub, so that a pull request merges only once its checks have passed on top of the branch's latest commit, is the maintainer's setting ([open items](open-items.md#do-these-on-github)). |
| `develop/r2` | Where new work for the release lands since 2026-11-15, made from `releases/r2` that day. Pull requests go into it, and it moves into `releases/r2` by a pull request on the maintainer's word, as fork PR #184 did. A commit made on `releases/r2` itself, as RealInfoBot's logo files were on 2026-11-16, is merged back into `develop/r2` first, so that the two branches hold the same files after the move. The RealInfoBot DEV2 test deployment builds from it. Since fork PR #187 its pushes run the same checks as `main`'s, the replacement validation included, and CodeQL checks its pushes and the pull requests into it; before, a push ran nothing and a pull request into it ran CI without CodeQL (the technical audit's AUDIT-001, which fork PR #169 had fixed for `releases/r2` only). |
| `develop/r3` | The branch of the release after r2, made from `releases/r2` at `d256c7e` on 2026-11-28 for one feature, the [All businesses page](../features/all-businesses.md) (fork PR #252). Nothing else merges into it while that page is built: every other feature and fix keeps going into `develop/r2`. Six exceptions, on the maintainer's word, are AlloPlace's support and sales knowledge bases (fork PR #259, 2026-11-29), the [translations](../features/translations.md) of calls and chats (2026-11-30), [blocking a caller's number](../features/calls.md#block-a-callers-number) from the call's page (fork PR #262, 2026-11-30), [industry starter knowledge](../features/starter-knowledge.md) at the end of onboarding (fork PR #265, 2026-12-01) [deleting a call](../features/calls.md#delete-a-call) with a website caller's contact (fork PR #269, 2026-12-02) and [surveys through a receptionist](../features/surveys.md), off unless `SURVEY_ENABLED` is set (fork PR #273 from `develop/survey`, 2026-12-04), which `develop/r2` doesn't take unless the maintainer says so. Two more came on the maintainer's word since: RealInfoBot's sign-up without a free plan (fork PR #274, 2026-12-04) and the [Talk button](../features/website-widget.md#put-only-a-talk-button-on-a-page), a second snippet that puts only a call button on a website, with a public page that can show it instead of the chat (fork PR #279, 2026-12-05). It moves into a `releases/r3` branch later, on the maintainer's word. AlloPlace's dev3 test deployment builds it, from the AlloPlace repository's copy once that is synced. Its name fits the workflows' `develop/**` pattern, so its pushes and the pull requests into it run the same checks as `develop/r2`'s, CodeQL included. |
| `develop/survey` | Where [surveys through a receptionist](../features/surveys.md) are built since 2026-12-01, cut from `develop/r3` at `ef81f23` that day. On 2026-12-02 `develop/r3` was merged into it at `52584cb`, on the maintainer's word, so that the two don't grow apart. The work is committed straight onto it in small tested steps. On 2026-12-04 it merged into `develop/r3` by fork PR #273, on the maintainer's word, behind a switch that is off unless set ([switch surveys on](../features/surveys.md#switch-surveys-on)), and it merges into no other branch unless the maintainer says so. Its name fits the workflows' `develop/**` pattern, so each push runs the same checks as `develop/r3`'s, the replacement validation included. No deployment builds from it. |
| Feature branches | One per pull request, such as `claude/<topic>-<id>` or `alloplace/<topic>`. |

The old `production` branch was rewritten on 2026-10-09 and deleted on 2026-10-11, with every other branch but `main` ([history](history.md#the-forks-first-weeks)).

## Make a change

1. Branch from `main` and open a pull request into `main`. Use the template's Summary, Testing and Docs sections.
2. Update the docs in the same pull request: `docs/` is the project's source of truth ([how this folder works](../README.md#keep-this-folder-true)).
3. CI runs on every pull request and every push to `main`, to a release branch such as `releases/r2` or to a development branch such as `develop/r2`: checks, tests, database, end-to-end, integrations, images and the release gate (`replacement-validate`), side by side, about 8 minutes ([what each job checks](../development/README.md#know-what-ci-runs)). CodeQL runs beside it on pushes to those branches and on pull requests into them. A new push to a pull request or to a development branch cancels the run it replaces. Pushes to `alloplace/r1` run nothing.
4. Merge only when CI is green. The maintainer merges, or says when to. The merge is a merge commit, "Merge pull request #N from devresponse/&lt;branch&gt;", pushed to `alloplace/r1` and then `main`.
5. After the deploy, check the version line, then do any steps the pull request lists for after the deploy. The open ones are in [open items](open-items.md).

[Development](../development/README.md) has the checks to run before you push, and what trips them up.

Three CI checks fail a pull request on things it didn't change:

- Trivy fails it on any critical advisory in an image, even one published that day. Bump the package.
- CodeQL fails it on any new high alert. Keep backtracking regular expressions, such as `/\/+$/`, away from request values.
- Since fork PR #170, the checks job's dependency audit fails it on any High or Critical advisory in what the admin and the worker run, the workspace packages they use included (`pnpm audit --prod`). Raise the package's override in `pnpm-workspace.yaml` to the first fixed version, with a comment naming the advisory, and change only that package in `pnpm-lock.yaml` ([guide 7.22](../deployment/guide/part-7-operations.md#722-upgrade-pinned-versions)).

If GitHub never starts a pull request's CI because it never works out whether the pull request can merge, start CI by hand on the branch: `gh workflow run ci.yml --ref <branch>`, or **Run workflow** on the CI workflow's page once `main`'s copy of the file allows it. It runs every job a pull request runs, the release gate included, on the branch's head rather than on its merge with the target, in about 8 minutes, without staging secrets or image pushes. Merging on that run instead of the pull request's own CI needs the maintainer's word each time.

## Find your way around the code

| Path                                                           | What it holds                                                                                                                                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/admin/`                                                  | The Next.js dashboard, sign-in, the HTTP API (dashboard routes, `/api/v1`, MCP), webhooks, the website widget's API, its loader `/embed.js` and its iframe app `/embed/<key>`, and the public profile pages. |
| `apps/worker/`                                                 | Queued jobs, the transactional outbox, and every GPT-Live call: the admin hands it each call at `/internal/live/attach`.                                                                                     |
| `apps/landing/`                                                | The original project's marketing site, in Astro. The fork doesn't deploy it ([sites](../deployment/guide/appendix-f-sites.md)).                                                                              |
| `packages/db/`                                                 | Drizzle schema, the SQL migrations (`packages/db/migrations/`), database roles and row-level security.                                                                                                       |
| `packages/domain/`                                             | Business logic that the admin and the worker share.                                                                                                                                                          |
| `packages/agent-core/`                                         | The receptionist agent that website chat and calls share, its tools, and the GPT-Live call controller.                                                                                                       |
| `packages/providers/`                                          | Adapters for Twilio, OpenAI-compatible AI, embeddings, Google Calendar, email, storage, Polar and Firecrawl.                                                                                                 |
| `packages/shared/`                                             | Types, billing rules, brand resolution and the v1 API's operation registry (`packages/shared/src/publicApi/operations.ts`).                                                                                  |
| `packages/cli/`                                                | The `lobbystack` command, which works only through the v1 API.                                                                                                                                               |
| `packages/starter-knowledge/`                                  | The industries onboarding offers and their starter knowledge templates, which `pnpm starter:build` checks and builds ([README](../../packages/starter-knowledge/README.md)).                                 |
| `packages/embed/`, `packages/web-voice/`                       | The widget loader bundle, and the browser call hook and orb.                                                                                                                                                 |
| `packages/contracts/`, `packages/jobs/`, `packages/telemetry/` | Job and snapshot contracts, BullMQ queues, and telemetry with redaction.                                                                                                                                     |
| `brands/`                                                      | One folder per brand: `brand.json`, images and `billing.json`. Public, like the rest of the repository.                                                                                                      |
| `integrations/zapier/`                                         | The Zapier app.                                                                                                                                                                                              |
| `integrations/make/`                                           | The Make app, and each brand's record of what it deployed to Make.                                                                                                                                           |
| `scripts/`                                                     | Setup, `pnpm billing`, the `replacement:*` checks and operations scripts.                                                                                                                                    |
| `docker/`, `docker-compose.yml`, `Dockerfile.*`                | The Compose stack and the images Railway builds.                                                                                                                                                             |
| `mintlify/`                                                    | The original project's Help Center pages. Not maintained by the fork; this folder is the fork's documentation.                                                                                               |
| `research/`                                                    | The original project's marketing research.                                                                                                                                                                   |
| `.railway/`                                                    | The original project's Railway definition. The fork's deployments don't use it.                                                                                                                              |

[Architecture](../architecture/overview.md) explains how the parts talk to each other, and the [route catalog](../reference/routes.md) lists every page and HTTP route with the file that handles it.

## Keep public things public

The repository is public. Keys, tokens, webhook secrets, passwords, Polar product IDs, phone numbers and customer data stay in environment variables and the deployment's database, never in a commit. When you work in a checkout that has untracked files, such as local scripts or notes, add files by name: never `git add -A`.
