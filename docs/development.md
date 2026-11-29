# Development

You need Node 22 or newer and Docker.

```bash
npm run dev
```

This installs the dependencies if they are missing, starts Postgres, the ledger and the simulated payment provider in Docker, applies the schema, adds the demo data to an empty database, and runs the server, the worker and the web frontend from your folder with reload. The app is at <http://localhost:4200>, the API at <http://localhost:3000> (or `SERVER_PORT`). Settings in `.env` apply. The parts can also be started one by one: `npm run seed`, `npm run dev:server`, `npm run dev:worker` and `npm run dev:web`, with the variables listed in `.env.example`.

## Tests

```bash
npm run test:unit          # the rules, no database
npm run test:integration   # the server and the closing job against Postgres
npm run test -w @bidbrief/paysim
npm run test -w @bidbrief/web
npm run typecheck
```

The integration tests create and use a database called `bidbrief_test` on the same Postgres (set `TEST_DATABASE_URL` for another one). They refuse to run against a database whose name does not contain "test". Postgres has to be the `pgvector/pgvector` image, as in `docker-compose.yml`.

| Suite | What it covers |
|---|---|
| `packages/domain` | Pricing, matching and closing, including a randomised check that a close never exceeds the budget, the max CPM or the limit per creator; the measurement of views and audience quality; tax treatment; the delivery state machine; the rising rule |
| `apps/worker` | Idempotency, concurrent workers, a bid racing the deadline, rollback on failure, ledger outage and recovery, automatic approval of a video nobody reviewed |
| `apps/server` | The API, bid validation, the deadline, and that no creator response contains the budget or what would work it out; that a guest can change nothing; payment success, decline, approval step, duplicate and forged webhooks; every allowed and refused step of a delivery; direct offers; that the assistant's tools never write; the demo data |
| `apps/paysim` | The simulated payment provider itself |
| `apps/web` | Formatting and parsing of amounts, counts and countdowns (`npm run test -w @bidbrief/web`) |

## The loop in a browser

`e2e/loop.mjs` drives a running stack in a headless Chrome through the whole thing: pick a brand, write a campaign, pay, pick creators, make offers, wait for the close, and check the result on both sides. It publishes a campaign, so use a copy you can reset.

```bash
cd e2e && npm install
node loop.mjs       # about three minutes; BASE=http://localhost:8090 for another address
```

It needs a local Chrome (set `CHROME_PATH` if it is not in the usual place) and leaves screenshots in `e2e/out/`.

CI does the same on every push, on a machine that has never seen the project: it clones, starts with `start.command` and runs this loop (the `fresh-start` job).

## Kubernetes locally

With [kind](https://kind.sigs.k8s.io):

```bash
docker compose build
kind create cluster --name bidbrief
kind load docker-image bidbrief-server bidbrief-worker bidbrief-web bidbrief-paysim --name bidbrief
helm install bidbrief deploy/helm/bidbrief
kubectl port-forward svc/bidbrief-web 8080:80
```
