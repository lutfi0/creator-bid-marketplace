#!/usr/bin/env node
// One entry point for running and changing BidBrief on Windows, macOS and Linux.
// It uses nothing but Node and Docker, so it works before `npm install`.
//
//   npm run doctor   check that this computer has what is needed
//   npm start        build and start everything, wait until it answers
//   npm run dev      database and services in Docker, the code on your computer with reload
//   npm run status   what is running and whether it answers
//   npm run logs     follow the logs (add -- server, worker, web, ...)
//   npm run check    types and every automated test
//   npm stop         stop the containers, keep the data
//   npm run reset    delete the data and start again (asks for --yes)

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';

/** Settings from a local .env file. Docker Compose reads it itself; `dev` and `check` need it too. */
function dotenv() {
  const file = join(root, '.env');
  if (!existsSync(file)) return {};
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && match[2] !== '') values[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return values;
}

const settings = { ...dotenv(), ...process.env };
const port = (name, fallback) => Number(settings[name] || fallback);
const ports = {
  WEB_PORT: port('WEB_PORT', 8080),
  SERVER_PORT: port('SERVER_PORT', 3000),
  POSTGRES_PORT: port('POSTGRES_PORT', 5432),
  LEDGER_PORT: port('LEDGER_PORT', 3068),
  PAYSIM_PORT: port('PAYSIM_PORT', 4242),
};

const say = (text = '') => console.log(text);
const fail = (text) => {
  console.error(`\n${text}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs a Docker command and shows its output. Stops the script when it fails. */
function docker(args, env = {}) {
  const result = spawnSync('docker', args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.status !== 0) fail(`"docker ${args.join(' ')}" did not succeed. Run "npm run doctor" to check the setup.`);
}

/** The output of a command, or null when it cannot be run. */
function ask(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** Runs an npm command line (npm is a .cmd file on Windows, so it goes through the shell). */
function npm(line, env = {}) {
  say(`\n> npm ${line}`);
  const result = spawnSync(`npm ${line}`, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (result.status !== 0) fail(`"npm ${line}" failed.`);
}

function needDependencies() {
  // npm writes this file when an install has finished, so one that was interrupted is done again.
  if (!existsSync(join(root, 'node_modules', '.package-lock.json'))) npm('ci');
}

const freeOn = (number, host) =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(number, host);
  });

/** Both are asked: on some systems a port taken on this computer's own address still looks free to all. */
const portFree = async (number) => (await freeOn(number, '0.0.0.0')) && (await freeOn(number, '127.0.0.1'));

async function answers(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

async function doctor() {
  let good = true;
  const line = (ok, text, help) => {
    say(`${ok ? '  ok  ' : '  --  '}${text}${ok || !help ? '' : `\n        ${help}`}`);
    good &&= ok;
  };
  say('Checking this computer\n');
  const major = Number(process.versions.node.split('.')[0]);
  line(major >= 22, `Node ${process.versions.node}`, 'Node 22 or newer is needed: https://nodejs.org');
  const client = ask('docker', ['--version']);
  line(client !== null, client ?? 'Docker is not installed', 'Install Docker Desktop (or Docker Engine): https://docs.docker.com/get-docker/');
  if (client) {
    line(ask('docker', ['info', '--format', '{{.ServerVersion}}']) !== null, 'Docker is running', 'Start Docker Desktop and try again.');
    line(ask('docker', ['compose', 'version']) !== null, 'Docker Compose', 'Update Docker: "docker compose" (version 2) is needed.');
  }
  const ours = ask('docker', ['compose', 'ps', '--format', '{{.Ports}}']) ?? '';
  for (const [name, number] of Object.entries(ports)) {
    const free = (await portFree(number)) || ours.includes(`:${number}->`);
    line(free, `port ${number} (${name})`, `Something else is using it. Create a file called .env with the line ${name}=${number + 10}.`);
  }
  say(
    settings.ASSISTANT_API_KEY
      ? '\n  Brio (the assistant) has a key and will use its language model.'
      : '\n  No ASSISTANT_API_KEY: everything works; Brio answers with its built-in rules. See .env.example.',
  );
  say(good ? '\nReady. Start with: npm start' : '\nFix the lines marked "--" first.');
  process.exitCode = good ? 0 : 1;
}

async function up() {
  docker(['compose', 'up', '--build', '-d']);
  const base = `http://localhost:${ports.WEB_PORT}`;
  process.stdout.write('\nWaiting for the app to answer ');
  for (let i = 0; i < 90; i += 1) {
    if (await answers(`${base}/api/health`)) {
      say(`\n\nBidBrief is running: ${base}`);
      say('Pick a creator, a brand or the guest on the first page. There is no sign-in.');
      say('A five-minute tour is in the README. Stop with "npm stop".');
      return;
    }
    process.stdout.write('.');
    await sleep(2000);
  }
  fail('The app did not answer in three minutes. Look at "npm run logs".');
}

async function status() {
  docker(['compose', 'ps', '-a']);
  say();
  for (const [what, url] of [
    ['web', `http://localhost:${ports.WEB_PORT}/`],
    ['application server', `http://localhost:${ports.SERVER_PORT}/api/health`],
  ])
    say(`${(await answers(url)) ? 'answers   ' : 'no answer '} ${what}  ${url}`);
}

/** Database, ledger and payment provider in Docker; server, worker and web from the source. */
function dev() {
  needDependencies();
  // The packaged server, worker and web would compete with the ones started from source.
  docker(['compose', 'stop', 'server', 'worker', 'web']);
  docker(['compose', 'up', '-d', '--wait', 'postgres', 'ledger', 'paysim'], {
    PAYSIM_WEBHOOK_URL: `http://host.docker.internal:${ports.SERVER_PORT}/api/webhooks/payments`,
  });
  const env = {
    LEDGER_NAME: 'bidbrief',
    PAYSIM_API_KEY: 'sk_test_bidbrief',
    PAYMENT_WEBHOOK_SECRET: 'whsec_local_only',
    DEMO_ACCESS: 'true',
    ...settings,
    // The addresses are those of the services just started, whatever else is written down: a
    // leftover address would send the demo data into another database.
    DATABASE_URL: `postgresql://bidbrief:bidbrief@localhost:${ports.POSTGRES_PORT}/bidbrief`,
    LEDGER_URL: `http://localhost:${ports.LEDGER_PORT}`,
    PAYSIM_URL: `http://localhost:${ports.PAYSIM_PORT}`,
    // The server and the web dev server's proxy use the same port settings as Docker.
    SERVER_PORT: String(ports.SERVER_PORT),
    PAYSIM_PORT: String(ports.PAYSIM_PORT),
  };
  npm('run seed', env);

  say('\nStarting from source. The app is at http://localhost:4200 once the web build is done. Ctrl+C stops it.\n');
  const children = ['dev:server', 'dev:worker', 'dev:web'].map((script) => {
    // PORT is the application server's alone: the web dev server would take it for its own.
    const own = { ...process.env, ...env, PORT: String(ports.SERVER_PORT) };
    if (script !== 'dev:server') delete own.PORT;
    const child = spawn(`npm run ${script}`, { cwd: root, shell: true, env: own, detached: !windows });
    const label = `[${script.slice(4)}]`.padEnd(9);
    for (const stream of [child.stdout, child.stderr]) {
      let rest = '';
      stream.on('data', (chunk) => {
        const lines = (rest + chunk).split(/\r?\n/);
        rest = lines.pop() ?? '';
        for (const text of lines) say(label + text);
      });
    }
    return child;
  });
  let stopping = false;
  const stop = (code) => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      if (child.exitCode !== null) continue;
      if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
      else process.kill(-child.pid, 'SIGTERM');
    }
    process.exit(code);
  };
  process.on('SIGINT', () => stop(0));
  process.on('SIGTERM', () => stop(0));
  for (const child of children) child.on('exit', (code) => stop(code ?? 1));
}

function check() {
  needDependencies();
  docker(['compose', 'up', '-d', '--wait', 'postgres']);
  // With a changed database port, an address written for the usual one would point elsewhere.
  const own = `postgresql://bidbrief:bidbrief@localhost:${ports.POSTGRES_PORT}/bidbrief_test`;
  const env = { TEST_DATABASE_URL: ports.POSTGRES_PORT === 5432 ? (settings.TEST_DATABASE_URL ?? own) : own };
  for (const line of ['run typecheck', 'run test:unit', 'run test:integration', 'run test -w @bidbrief/paysim', 'run test -w @bidbrief/web']) npm(line, env);
  say('\nEverything passed.');
}

async function reset() {
  if (!process.argv.includes('--yes')) {
    fail('This deletes the database, the uploaded videos and the payment history of this copy.\nTo go ahead: npm run reset -- --yes');
  }
  docker(['compose', 'down', '-v']);
  await up();
}

const commands = {
  doctor,
  up,
  status,
  dev,
  check,
  reset,
  stop: () => docker(['compose', 'stop']),
  logs: () => docker(['compose', 'logs', '-f', '--tail', '100', ...process.argv.slice(3)]),
};

const command = commands[process.argv[2]];
if (!command) fail(`Usage: node scripts/bidbrief.mjs <${Object.keys(commands).join('|')}>`);
await command();
