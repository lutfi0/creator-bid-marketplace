# BidBrief

A two-sided creator marketplace. Brands post campaigns with a budget and a target cost per 1,000 views. Creators see the campaigns that match their profile, with a suggested rate, and place sealed bids. A scheduled job closes each campaign at its deadline, picks the winners within the budget and books the money in a ledger.

[![CI](https://github.com/lutfi0/creator-bid-marketplace/actions/workflows/ci.yml/badge.svg)](https://github.com/lutfi0/creator-bid-marketplace/actions/workflows/ci.yml)

![How it works, in four steps: a brand posts a brief, creators name their rate, the best value is picked at the deadline, the video is approved, posted and paid](docs/how-it-works.gif)

**Read:** [matching](#matching) · [pricing](#pricing) · [closing](#closing) · [production](#running-in-production) · [decisions and limits](#design-decisions-and-limits)

## Quick start

You need **Git** and **[Docker](https://docs.docker.com/get-docker/)** (Docker Desktop on Windows and macOS), running. Nothing else: no Node, no database, no key.

```bash
git clone https://github.com/lutfi0/creator-bid-marketplace.git
cd creator-bid-marketplace
```

Then start it, whichever you like:

| | |
|---|---|
| **Windows** | Double-click `start.cmd` |
| **macOS** | Double-click `start.command` |
| **Linux** | `./start.command` |
| **Any terminal** | `docker compose up --build` |

The two files build everything, wait until the app answers and open it in your browser at <http://localhost:8080>. Pick a creator, a brand or a guest: there is no sign-in. The first start downloads the images and takes a few minutes (keep about 3 GB of disk free); later starts take seconds. To stop and keep the data: `docker compose stop`.

Nothing depends on a particular computer: the images are published for Intel/AMD and Apple Silicon, and on every push CI clones the repository onto a clean Linux machine, starts it with `start.command` and walks the whole loop in a browser.

### Give Brio a language model (optional)

Everything works without a key; Brio, the brand's assistant, then answers straightforward requests with built-in rules and says so on its page. To use a language model, put **your own** key in a file called `.env` next to `docker-compose.yml`, and start again with `docker compose up -d`.

```bash
# the Claude API
ASSISTANT_API_KEY=your-key
```

```bash
# or any provider that speaks the OpenAI chat format, for example OpenRouter
ASSISTANT_API_KEY=your-key
ASSISTANT_BASE_URL=https://openrouter.ai/api/v1
ASSISTANT_MODEL=a-model-id-from-that-provider
```

The model has to support tool calling. `.env` is ignored by git: do not commit your key.

### Or hand it to your AI assistant

Paste this into a coding assistant that can run commands on your computer:

```text
Clone https://github.com/lutfi0/creator-bid-marketplace and read AGENTS.md.
Get BidBrief running on this computer, check that it answers, and tell me what to try first.
Ask me before you delete any data.
```

[`AGENTS.md`](AGENTS.md) tells it how to check the computer, start everything, confirm it works, make a change and prove the change with tests.

### Commands

With Node 22 or newer there are shorter commands, on Windows, macOS and Linux.

| Command | What it does |
|---|---|
| `npm run doctor` | Checks Node, Docker and the ports, and says how to fix what is missing |
| `npm start` / `npm stop` | Builds and starts everything and says when it is ready / stops it and keeps the data |
| `npm run dev` | The services in Docker, the code from your folder, reloading as you edit (<http://localhost:4200>) |
| `npm run check` | Type check and every automated test |
| `npm run status` / `npm run logs` | What is running and whether it answers / the logs |
| `npm run reset -- --yes` | Deletes the data of this copy and starts again |

### What starts

Postgres, the Formance ledger, the application server, the worker, a simulated payment provider and the web frontend. A setup step applies the database schema and adds demo data: 14 brands, 64 creators, 49 campaigns and 268 offers, 21 of the campaigns already closed, most of them with their videos delivered. All of it is invented, including the faces: the profile photos, the video on the first page and the videos on two deliveries are generated, and show people who do not exist. Brio, the mascot, and the films it appears in are rendered from code in [`motion/`](motion/README.md).

| Address | What | Port setting |
|---|---|---|
| <http://localhost:8080> | The app | `WEB_PORT` |
| <http://localhost:3000/api/health> | Application server | `SERVER_PORT` |
| <http://localhost:3068/_info> | Formance ledger | `LEDGER_PORT` |
| `localhost:5432` | Postgres (user and password `bidbrief`) | `POSTGRES_PORT` |
| <http://localhost:4242> | The simulated payment provider | `PAYSIM_PORT` |

If a port is taken, create a `.env` file holding only the changed line, such as `WEB_PORT=8090`; [`.env.example`](.env.example) lists every setting.

## A look around

| ![A creator's home: what needs them, what fits them, how they are doing](docs/creator-home.png) | ![A brand's home: open campaigns, results and a way into Brio](docs/brand-home.png) |
|:--|:--|
| **Creator: home.** What needs you now, what fits you, what you earned. | **Brand: home.** Open campaigns, results, and Brio one click away. |
| ![A campaign as a creator sees it, with the offer form](docs/creator-campaign.png) | ![Writing a campaign, with a live preview of who matches](docs/new-campaign.png) |
| **Creator: name your rate.** The brief, a suggested range and where your rate stands. | **Brand: write a campaign.** Who matches and how far the budget goes, as you type. |
| ![Paying for a campaign: order, VAT and test cards](docs/checkout.png) | ![Reviewing a creator's video](docs/delivery.png) |
| **Brand: pay.** Simulated provider, real flow: the campaign opens on its confirmation. | **Both: delivery.** Upload, review, one revision, post, payout. |
| ![Brio, the assistant, answering a request](docs/brio.png) | ![How real a creator's audience is, as a brand sees it](docs/audience-quality.png) |
| **Brio.** Finds, compares and drafts. Sending and spending stay with the person. | **Audience quality**, with what was counted. |
| ![The first page, with a switch between creator and brand](docs/landing.png) | ![Choosing who to act as](docs/start.png) |
| **The first page**, in a creator's or a brand's words. | **No sign-in.** Pick who you act as, or look around. |

<details>
<summary><strong>More:</strong> the two things a visitor can try, dark theme and phone</summary>

![A creator moves their rate and a brand moves its budget, judged by the real rules](docs/try-it.png)

![Discover in the dark theme](docs/dark.png)

![Three screens on a phone](docs/phone.png)

</details>

## A five-minute tour

The interface says **offer** where this document says **bid**, and **accepted** where it says **won**.

1. **Start as a creator.** Pick *Mila Brandt*. Her home shows what needs her: an accepted offer waiting for a video, a revision a brand asked for, an offer that closes in a few minutes, and new matches.
2. **Make an offer.** Open *Discover* and pick a campaign. Read the brief, then the suggested range and how it was worked out. Type a rate and watch where it lands against the brand's target. Try one above the maximum.
3. **See a close that already happened.** Switch to the brand *Nova Records* (menu at the top right) and open *Night Drive EP teaser*. The worker closed it on its first run. You see who was accepted, what each offer cost, the reason for any that was not, and the ledger lines.
4. **Watch a close happen.** Switch to *Luma Beauty* and open *Winter skin routine*. It closes four minutes after the first start. Until then the page shows a projection; at the deadline it changes to the result on its own, within 30 seconds.
5. **Run the whole loop yourself.** As a brand, create a campaign and choose *2 minutes (demo)*. Pay with the test card `4242 4242 4242 4242`. Switch to two or three matching creators, make offers, and wait on the brand's campaign page.

Also there: delivering and reviewing a video (*My offers* as Mila, *Revision requested*), direct offers to one creator, and Brio, an assistant for brands. They are described in [docs/product.md](docs/product.md).

![A brand's view: a closed campaign with the accepted offers, reasons and costs](docs/advertiser-campaign-result.png)

## Matching

Matching has two steps, because advertisers have two kinds of wishes.

**1. Requirements.** Hard rules the advertiser set. A creator who fails one does not see the campaign.

- same platform
- the creator's main audience country is the campaign's market
- at least one shared genre, unless the campaign accepts every genre
- at least the minimum followers and the minimum engagement rate
- not far too large for the campaign: a fair price of more than twice the limit per creator (see [the ceiling](#pricing))

**2. Score, 0 to 100.** Among those who qualify, the order.

| Part | Points | Question it answers |
|---|---|---|
| Audience in market | 35 | What share of the creator's audience is in the market? |
| Genre fit | 25 | Is the campaign's genre the creator's main genre (25) or a secondary one (15)? |
| Engagement | 25 | How does their engagement compare with creators of their size? |
| Size fits the campaign | 15 | Does their fair price fit under the campaign's limit per creator? |

Why this shape:

- **Explainable.** Every campaign card says in one line why it is there, and the offer panel lists the four parts with their points. Nothing is hidden in a model.
- **Audience first.** The advertiser pays for views in one country, so the share of the audience there carries the most weight.
- **The fourth part is about the campaign.** A creator much larger than the limit per creator could only take part by bidding under their value. The campaign is a poor fit for them, and the ranking says so.

Scores often tie, because a creator's audience share and engagement are the same for every campaign: what moves one creator's score is genre fit and size. Among equal scores the higher suggested rate comes first, then the nearer deadline. The advertiser sees the mirror image while writing a campaign: how many creators match, and which requirement stopped the rest.

## Pricing

The advertiser buys expected views in their market. Everything follows from that.

**A creator's value to a campaign**

```
expected views  = typical views per post × share of audience in the market
quality factor  = 1 + 0.5 × (engagement ÷ median engagement of their tier − 1), kept between 0.80 and 1.20
value           = expected views × quality factor
```

The tier is the creator's platform and follower band. Engagement falls as accounts grow, so a fixed threshold would favour small accounts for no reason. Typical views and engagement are [measured from recent posts](docs/product.md#figures-measured-from-posts) once there are eight; until then they are what the creator typed, and typed engagement never lifts the quality factor above 1.

**From the advertiser's goal to a suggested price**

```
cost at target  = target CPM × value ÷ 1,000
suggested price = cost at target ÷ (1 + platform fee)
suggested range = suggested price ± 20%, in whole currency units, never above the ceiling
```

The creator bids what they receive. The platform fee is added on top and paid by the advertiser, so the advertiser's cost is always what they actually pay.

**The ceiling**

A bid can never win above the lower of two limits, so the app does not accept it:

```
max CPM limit   = max CPM × value ÷ 1,000
creator limit   = budget ÷ minimum creators
```

Both CPMs are prices per 1,000 views **adjusted for engagement** (`value` above). Before that adjustment, a creator with a factor of 1.20 can be accepted up to 20% above the maximum, and one with 0.80 only up to 80% of it. The campaign form says so.

The second limit keeps one creator from taking the whole budget: several creators with different audiences reach more people and carry less risk than one video that may not land. It has a side effect that needed its own rule. A very large creator could only bid up to the limit, far under their value, and would then rank first as the cheapest views on offer. So a creator whose fair price at the target is more than twice the limit is not matched, and the advertiser is told how many were left out for this reason.

**How a bid is judged.** One number, shown to the creator while they type:

```
effective CPM = (bid + fee) × 1,000 ÷ value
```

**A worked example** from the demo data. Mila Brandt has 128,000 followers on TikTok, 52,000 views per post, 78% of her audience in Germany and 8.9% engagement. The campaign has a 12,000 EUR budget, a 15.00 EUR target, an 18.00 EUR maximum and wants at least 6 creators.

| Step | Result |
|---|---|
| Expected views | 52,000 × 0.78 = 40,560 |
| Quality factor | the median for her tier is 7.4%, so 1 + 0.5 × (8.9 ÷ 7.4 − 1) = 1.10 |
| Cost at target | 15.00 × 40,560 × 1.10 ÷ 1,000 = 669.24 EUR |
| Suggested price | 669.24 ÷ 1.15 = 581.95 EUR |
| Suggested range | 465 to 698 EUR |
| Ceiling | the max CPM gives 698.33 EUR; the creator limit (2,000 EUR cost) is higher and does not bind |
| A bid of 581 EUR | costs 668.15 EUR with the fee, effective CPM 14.98 EUR, at or below target |

**Why bidding and not a fixed price:** the creator knows things the platform does not, such as how well the product fits them and how busy they are. The suggested range tells them what the advertiser considers fair, and the bid lets them answer.

**Why the fee does not follow the views:** an accepted creator is paid what they bid, whether the video gets fewer views than expected or many more. The brand carries that risk: it buys a forecast. Paying per view would move the risk to the creator, who could not know what they will earn, and it needs view counts the platform can verify, which nothing here can without a platform connection. With verified views, the next thing to try is a base fee plus a capped bonus, the cap counted into the budget at the close.

**Currency.** A campaign has one currency, EUR or USD, and every decision about it is made in that currency, so no exchange rate can move a result. A creator who prefers the other one sees an indicative conversion, labelled as approximate.

## Closing

**The rule.** Sort the bids by effective CPM, lowest first. Go down the list and accept each bid whose cost still fits in the remaining budget; one that does not fit is skipped and the next is tried. Winners are paid what they bid, the rest of the budget goes back to the advertiser, and ties go to the earlier bid. This greedy rule is easy to explain to both sides: the best value per view wins until the money runs out.

**The job.** The worker runs on a schedule. Each run closes every campaign whose deadline has passed, one database transaction each, and sends pending money movements to the ledger.

| Situation | What happens |
|---|---|
| The job runs twice | The second run finds nothing: closed campaigns are no longer selected. |
| Two workers run at the same time | Each campaign row is locked (`FOR UPDATE SKIP LOCKED`). One worker closes it, the other skips it. Tested with four at once. |
| A bid arrives as the deadline passes | Placing a bid takes a shared lock on the campaign and checks the deadline by the database clock. The bid commits before the close reads the bids, or it waits, sees a closed campaign and is refused. Tested. |
| The worker crashes during a close | The transaction rolls back and the next run closes the campaign. Bids, totals and the ledger instruction are written together or not at all. Tested. |
| The job was down for an hour | It closes everything due when it comes back. Late bids were refused meanwhile, so the result is the same. |
| One campaign cannot be closed | It stays open, the others still close, and the run is recorded as failed. Tested. |
| The ledger is down | The close still happens. The money movement waits in the outbox for the next run. Tested. |
| A profile is edited after bidding | The bid keeps the figures it was placed with. |

**The ledger.** The marketplace database decides who gets what; the Formance ledger records the money as double-entry postings:

- when a campaign is paid for: `world → campaigns:{id}:budget` (the money itself is simulated)
- when it closes, in one atomic transaction: `budget → creators:{id}:payable` for each winner, `budget → platform:fees`, the rest `budget → advertisers:{id}:refunds`
- when a delivery is completed: `creators:{id}:payable → creators:{id}:paid`

Two systems cannot share one transaction. So each movement is written to the `ledger_outbox` table in the same transaction as the decision and sent afterwards with the row id as the idempotency key: sending it twice books it once. The ledger also refuses to move more out of a campaign than was put in.

**Live updates.** The worker sends a Postgres `NOTIFY` inside the closing transaction. Every server instance listens and tells its browsers over WebSocket.

## Running in production

**Where it runs.** Kubernetes, with the Helm chart in `deploy/helm/bidbrief`:

- `server`: a Deployment behind a Service. All it keeps locally is uploaded videos, so the chart runs one replica; with a shared volume claim (`uploads.existingClaim`) or object storage it can run more.
- `web`: nginx serving static files and forwarding `/api`, and `/psp` to the payment provider so card details never pass through the application server.
- `worker`: a **CronJob** that does one run and exits with a status code, with `concurrencyPolicy: Forbid`, a deadline per run and no retries. None of this is needed for correctness; it keeps things tidy.
- Postgres and the ledger are bundled for a quick start. In production both are external: a managed Postgres with the `vector` extension, and the ledger as its own service.
- `paysim` is not deployed in production; a real provider takes its place behind the same interface.

```bash
helm install bidbrief deploy/helm/bidbrief \
  --set image.server=<registry>/bidbrief-server --set image.worker=<registry>/bidbrief-worker \
  --set image.web=<registry>/bidbrief-web --set image.paysim=<registry>/bidbrief-paysim \
  --set image.tag=<version>
```

**Releases.** CI runs on pushes to `main` and on pull requests: types, tests against Postgres, the web build, image builds, a chart lint, and a fresh start from a clean clone walked through in a browser. CI builds the images and publishes nothing. For production, push them from there, tagged by version, and promote the same image from one environment to the next.

**Migrations** are plain SQL files, applied under a database lock by a setup step before each server pod starts. Changes stay compatible with the previous version of the code for one release: add first, remove later.

**Configuration.** Everything is an environment variable, listed in `.env.example`. The ones that matter first: `DATABASE_URL`, `LEDGER_URL`, `PLATFORM_FEE_BPS`, `DEMO_ACCESS` (set it to `false`), `PAYMENT_WEBHOOK_SECRET`, `ASSISTANT_API_KEY`, `TRUSTED_GEO_HEADER`. The passwords and secrets in `docker-compose.yml` and the chart's defaults are for local use only.

**Operating the job.** It can be paused (`--set worker.suspend=true`), run by hand (`kubectl create job --from=cronjob/...`) and rescheduled without touching the server. Each run writes a row to `job_runs`, and `GET /api/system` returns the last run, campaigns past their deadline and ledger rows waiting.

**Before real people use it.** There is no sign-in: add accounts and an ownership check on every request first, then put it on the internet with only the web port open.

**What to monitor:** time since the last successful run; campaigns past their deadline and still open; the age of rows waiting in `ledger_outbox`; unpaid campaigns whose payment webhook never arrived; the difference between the ledger and the database per campaign, checked by a reconciliation job; error rate and latency.

**First changes as it grows:** move the matching requirements into SQL once there are thousands of open campaigns (today they are scored in memory); send to the ledger from its own process, because today a database transaction stays open during that call; managed backups. More workers need no change: the row locks already allow it.

## Design decisions and limits

**The decisions that matter most**

- **One package holds every rule and does no I/O.** The server, the worker and the browser run the same functions, so a bid judged while it is typed, a projection and the final close cannot disagree.
- **Best value per view wins until the money runs out, and winners are paid what they bid.**
- **Creators are not told the budget.** A visible budget pulls bids up towards it. They see the target CPM, their suggested range and their maximum, and not the minimum number of creators, which together with a maximum set by it would give the budget away.
- **A campaign closes in one database transaction**, with the ledger instruction written alongside and sent afterwards.
- **Matching, pricing and closing stand on their own.** They import nothing from the features around them, and without a payment provider a campaign opens as soon as it is published.
- **One deliverable, one revision.** One short video per winner keeps every bid comparable. A brand may ask once for a change and then approves; saying nothing for five days approves.
- **Every campaign type uses bidding**, so campaigns stay comparable. For music campaigns, where the work per creator is small and uniform, a fixed fee would probably suit better.

**Not built yet**

| Area | Today | Before production |
|---|---|---|
| Sign-in and permissions | Not built: you pick who to act as. | Accounts, sessions and a check on every request that the account is yours. This comes first. |
| Payouts to creators | A ledger posting, held until the video is approved and posted. | A payout provider, identity checks, payout schedules. |
| Verified tax | Rates and treatment are worked out; VAT ids are checked for format only. | Online validation, compliant invoices, a tax adviser. |
| Disputes | One revision, then approval. | A path for a rejected second version and for a creator who never delivers. |
| Usage rights, exclusivity, formats | Not priced. | Multipliers on the price, as is usual in this market. |
| Editing or cancelling a campaign | Not possible. | Possible before the first bid; afterwards only with rules for the bidders. |

**Known limits**

- **Anyone can act as anyone.** Whoever reaches the app can act as any account and read what it reads, the budget included. Guest mode only prevents accidental changes. Do not put real data behind it.
- **A creator's own figures decide price and rank.** Nothing connects to a platform: a profile with invented view counts can be matched, priced and win. Posts added by hand count as measured too. The measuring and fraud checks only protect a brand once the posts come from the platform itself.
- **The limit per creator can be found out.** A creator whose maximum is set by it sees it, and one willing to keep changing their typed figures can narrow it down. That puts a floor under the budget; the number of creators it is divided by is never shown.
- **The numbers are assumptions.** See [below](#assumptions-and-sources); they sit in one file, `packages/domain/src/benchmarks.ts`.
- **Views are a forecast** from past posts, not delivered views. A fairer system would pay on delivery, or correct later quotes by how forecasts turned out.
- **Greedy does not always fill the budget best** (it is a knapsack problem), and **paying what was bid invites bidding a little high**. A threshold price would reward honest bids but is hard to explain and to budget for.
- **Creators just under the size cut-off are underpriced:** between one and two times the limit they can only bid up to it.
- **Match scores often tie**, and neither the competition for a campaign nor earlier work with the brand counts.
- **A brand cannot turn an offer down.** The rules pick the winners; the audience-quality score beside each offer informs and does not decide.
- **A minimum number of creators is a spread, not a promise.** If too few bid, fewer win and the advertiser is told.
- **Not checked:** audience overlap between creators, and whether the posted link shows the approved video.
- **Timing:** Compose closes within 30 seconds of the deadline, Kubernetes within a minute; no bids are accepted in between. Changing a bid resets its time, used only to break exact ties.

## What is simulated

| What | How it works here | In production |
|---|---|---|
| **Payment** | A campaign is *unpaid* and hidden from creators until the provider's signed webhook arrives. `apps/paysim` answers like a real provider and charges nothing. Test cards: `4242 4242 4242 4242` succeeds, `4000 0027 6000 3184` asks for approval, `4000 0000 0000 0002` is declined. *Skip payment (demo)* takes the same webhook path. | Another implementation of `PaymentProvider` in `packages/infra`. |
| **A creator's posts** | Rows a creator can add and edit on their profile; the demo data has 5 to 30 each. | The creator connects their account and the platform's API fills the same table (`packages/infra/src/posts.ts`). |
| **Brio's language model** | Without `ASSISTANT_API_KEY`, a rule-based engine reads the request, calls the same tools and says so on the page. | Set the key (Claude API, or any OpenAI-compatible provider through `ASSISTANT_BASE_URL`). |

Also simulated: uploads stay on the server's disk (no object storage, scan or transcoding), an accepted direct offer reserves its budget without a checkout, and demo access lets the checkout pretend to come from another country.

## What is in the repository

```
apps/
  web/        Angular frontend
  server/     Application server: HTTP API and live updates over WebSocket
  worker/     Scheduled job: closes campaigns, approves videos nobody reviewed, writes reports,
              sends money movements to the ledger
  paysim/     A stand-in payment provider that charges nothing
packages/
  domain/     The marketplace rules as pure functions: pricing, matching, closing, and the
              measurement of audience quality, tax treatment, delivery steps, trends, search topics
  infra/      Shared plumbing: database, migrations, ledger client, outbox, events, payments
db/           SQL migrations
deploy/       Dockerfiles, nginx config and the Helm chart
e2e/          The whole loop in a real browser
motion/       The mascot and the first page's films, rendered with Remotion
```

About 28,000 lines of TypeScript without the tests, a little over half of it the web frontend, and 306 tests.

```mermaid
flowchart LR
  B[Browser] -->|HTTP and WebSocket| W[web: nginx and Angular]
  W -->|/api| S[server]
  W -->|/psp, card details| Y[paysim]
  Y -.->|signed webhook| S
  S --> P[(Postgres)]
  K[worker, on a schedule] --> P
  S -.->|outbox| L[Formance ledger]
  K -.->|outbox| L
  P -.->|LISTEN / NOTIFY| S
```

**Where the logic lives**

- **`packages/domain` holds every rule and does no I/O.** `quote` turns a campaign and a creator into a price and a ceiling, `match` decides who sees a campaign and in what order, `selectWinners` closes it. It runs in the server (to accept a bid and project a result), the worker (to close) and the browser (to judge a bid while it is typed).
- **`apps/server` is HTTP, SQL and the flows that span several steps.** `views.ts` decides what each side may see: a creator's view is built field by field, has no budget in it, and a test fails if the word appears in any creator response.
- **`apps/worker` runs the scheduled close.** The writing itself (`recordClose`) lives in `packages/infra`; an accepted direct offer and the demo data's history go through the same function.
- **`packages/infra`** is what the server and the worker share so they cannot drift apart.

**Data.** `advertisers` and `creators`; `campaigns` (terms, deadline, status, the totals of the close); `bids` (one per creator and campaign, with the creator's value at that moment and the delivery state); `payments`; `ledger_outbox`; `job_runs`; and tables for posts, delivery steps and the features around the core. Money is stored as integers in minor units, deadlines are checked against the database clock, and a `CHECK` constraint refuses a close that spends more than the budget.

## Development

```bash
npm run dev      # services in Docker, code from your folder with reload: http://localhost:4200
npm run check    # type check and every automated test
```

Test suites, the browser run and a local Kubernetes cluster: [docs/development.md](docs/development.md). Every page of the app, the design and the other features: [docs/product.md](docs/product.md).

## Assumptions and sources

The figures below are chosen starting points, not facts about the market.

| Figure | Value | Based on |
|---|---|---|
| Default target CPM | 11 to 20 EUR by platform and market | Public 2026 guides put influencer CPMs at roughly 10 to 50 USD, with large differences between sources |
| Median engagement by tier | TikTok 7.4% to 8.1%, Instagram Reels 4.5% to 7.9% | The Influencer Marketing Factory, 2026 report, median engagement by reach |
| Suggested range | ± 20% | Rate calculators commonly quote a range of about 20% around the computed price |
| Quality factor | 0.80 to 1.20, half sensitivity | A design choice: engagement should move the price, but not double it |
| Platform fee | 15% | An assumption |
| EUR to USD | 1.08, fixed | For display only |

Sources: [Later, influencer pricing benchmarks 2026](https://later.com/blog/influencer-pricing-benchmarks-the-complete-2026-guide/) · [JoinBrands, influencer marketing pricing 2026](https://joinbrands.com/blog/influencer-marketing-pricing/) · [Modash, influencer marketing CPM](https://www.modash.io/blog/influencer-pricing) · [The Influencer Marketing Factory, TikTok and Instagram engagement rates 2026](https://theinfluencermarketingfactory.com/tiktok-instagram) · [Influencer Marketing Hub, how to calculate influencer costs](https://influencermarketinghub.com/how-to-calculate-influencer-costs/) · [Budget-feasible mechanisms](https://en.wikipedia.org/wiki/Budget-feasible_mechanism)

## License

Copyright (c) 2026 lutfi0. All rights reserved. This is not open source: you may read the code, and run and try it on your own computer to evaluate it. Any other use, copying or distribution needs written permission. See [LICENSE](LICENSE).
