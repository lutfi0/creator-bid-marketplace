# BidBrief: setting it up, trying it and changing it

A two-sided creator marketplace: brands post campaigns with a budget, creators bid, a scheduled job picks the
winners. The README explains the product and the decisions. This file is the working guide, written so that a
coding assistant (or a person) can follow it from a fresh download.

## 1. Get it running

If the folder is not on this computer yet:
`git clone https://github.com/lutfi0/creator-bid-marketplace.git && cd creator-bid-marketplace`

1. `npm run doctor` checks Node 22+, Docker and the ports. Fix what it marks before going on. Without Node,
   run `docker compose up --build -d` (with `-d`, so the command returns), then `docker compose ps -a` and
   `docker compose logs server` in place of the `npm` commands below. A person can instead double-click
   `start.cmd` (Windows) or `start.command` (macOS); from a script, set `BIDBRIEF_NO_BROWSER=1`.
2. `npm start` builds and starts everything and waits until it answers (the first build takes a few minutes).
3. Confirm it works:
   - `http://localhost:8080/api/health` answers `{"ok":true}`
   - `npm run status` shows `server`, `worker`, `web`, `postgres`, `ledger` and `paysim` running
     (`setup` runs once and exits: that is correct)
4. Open `http://localhost:8080` and pick a creator, a brand or the guest. There is no sign-in.

| If | Then |
|---|---|
| A port is taken | Create `.env` holding only the changed line, such as `WEB_PORT=8090` (also `SERVER_PORT`, `POSTGRES_PORT`, `LEDGER_PORT`, `PAYSIM_PORT`), and use that port in the addresses here |
| A second copy on the same computer | Give it other ports and its own `COMPOSE_PROJECT_NAME` in `.env`, or it shares the first copy's containers and data |
| Something does not start | `npm run logs -- server` (or `setup`, `worker`, `web`, `ledger`) |
| The demo data is used up or odd | `npm run reset -- --yes`. It deletes this copy's data: ask the person first |
| Brio says it runs without its language model | Expected without a key. To use a model, the person adds their own `ASSISTANT_API_KEY` to `.env` (README, "Give Brio a language model") and runs `docker compose up -d`. Ask them to type the key into the file themselves; never print or commit it |

## 2. Try it

The README has a five-minute tour. The shortest full loop: pick a brand, create a campaign with
*2 minutes (demo)* as the deadline, pay with `4242 4242 4242 4242`, switch to matching creators from the menu
at the top right and make offers, then watch the campaign close on its own.

## 3. Change it

`npm run dev` runs the code from the folder with reload at `http://localhost:4200` (the services stay in Docker).
It keeps running until Ctrl+C: start it in its own terminal or in the background. To see a change in the packaged
app instead, run `npm start` again.

| To change | Start here |
|---|---|
| How a rate is suggested or capped | `packages/domain/src/pricing.ts`; market figures in `benchmarks.ts` |
| Who sees a campaign, and in what order | `packages/domain/src/matching.ts` |
| Who wins at closing | `packages/domain/src/closing.ts`; written by `packages/infra/src/close.ts`; run by `apps/worker/src/close.ts` |
| A campaign requirement or field | a new file in `db/migrations` → `packages/domain/src/types.ts` and `matching.ts` → `apps/server/src/schemas.ts`, `store/index.ts`, `views.ts` → `apps/web/src/app/pages/advertiser/new-campaign.*` |
| An API route | `apps/server/src/routes/`; there is no sign-in, so nothing checks who is calling; a guest's changes are refused in `guest.ts` |
| A page | `apps/web/src/app/pages/`, registered in `app.routes.ts`; shared pieces in `ui/` |
| Colours, type, spacing, both themes | the variables at the top of `apps/web/src/styles.css` |
| The demo data | `apps/server/src/seed/` (applied to an empty database only: reset to see it) |
| What the assistant can look up | `apps/server/src/assistant/tools.ts` |

## 4. Check it

- `npm run check` runs the type check and every automated test. It starts Postgres itself. Run it before
  calling a change finished.
- `cd e2e && npm install && node loop.mjs` walks the whole loop against the running app, on the port in
  `.env` or 8080 (`BASE=` overrides). It needs a local Chrome (`CHROME_PATH` if it is somewhere unusual) and
  publishes a campaign: use a copy you can reset.

## 5. Layout

| Path | What | May import |
|---|---|---|
| `packages/domain` | Pricing, matching, closing, tax, delivery steps, audience measurement. Pure functions, no I/O | nothing from this repository |
| `packages/infra` | Database, migrations, ledger client, outbox, events, payment provider interface | `domain` |
| `apps/server` | HTTP API and WebSocket. `routes/`, `services/`, `store/`, `seed/`, `assistant/` | `domain`, `infra` |
| `apps/worker` | The scheduled job: close, auto-approve, reports, ledger dispatch | `domain`, `infra` |
| `apps/web` | Angular frontend | `domain` |
| `apps/paysim` | Simulated payment provider | `infra` |
| `db/migrations` | Plain SQL, applied in order. Add a file; never edit one that has shipped | |
| `deploy/` | Dockerfiles, nginx config, Helm chart | |
| `e2e/` | Browser runs against a running stack | |

## 6. What must stay true

- A campaign becomes `closed` only through `recordClose`: by the worker at the deadline, and by the server when a direct offer is accepted.
- A bid is accepted only under a lock on its campaign, with the deadline checked by the database clock.
- A money movement is written to `ledger_outbox` in the same transaction as the decision it records.
- No response to a creator contains a campaign's budget.
- There is no sign-in. A guest's changes are refused in `apps/server/src/guest.ts`, by the matched route, never by the raw address.
- The assistant's tools only read.
- The assistant never answers a request for creators with nobody. Only creators who meet every condition are shown;
  if none does, the closest are shown and say what differs (`assistant/match.ts`).
- The brand-facing interface never names the assistant's model or provider.

## 7. Rules for whoever changes it

- Ask the person before `npm run reset` or `docker compose down -v`: both delete data.
- Never print or commit `.env`: it may hold a key.
- Add a migration file for a schema change; do not edit an existing one.
- Add or update a test with the change, then run `npm run check`.
