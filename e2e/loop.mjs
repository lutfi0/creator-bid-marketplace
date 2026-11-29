// The whole loop in a real browser: pick a brand, write and pay a campaign, pick creators, make
// offers, wait for the scheduled close, and check what both sides see. It publishes a campaign,
// so run it against a copy you can reset.
import { api, checks, click, fill, go, open, overflow, shot, sleep, text } from './lib.mjs';

const p = checks('The loop');
const { browser, page, errors } = await open();
const title = `Loop check ${Date.now().toString(36)}`;
const flat = async (selector) => (await text(page, selector)).replace(/\s+/g, ' ');

// ---------- choose who to be ----------
await go(page, '/start', 1200);
p.check('the first page asks who to act as, with no sign-in', /Who are you acting as/.test(await text(page)) && !(await page.$('input[type="password"]')));
await shot(page, '01-start', true);
await click(page, 'Luma Beauty', 'button.person');
await sleep(1200);
const brand = page.url().match(/advertiser\/([0-9a-f-]+)/)?.[1];
p.check('picking a brand opens its home', !!brand && /\/home$/.test(page.url()), page.url());

// ---------- a campaign, written and paid ----------
await go(page, `/advertiser/${brand}/new-campaign`, 1500);
await fill(page, 'Campaign title', title);
await fill(page, 'Brief', 'Show how the serum fits your morning routine. Say what you honestly think.');
await click(page, 'Continue', 'button');
await click(page, 'Continue', 'button');
await fill(page, 'Total budget', '3000');
await fill(page, 'Minimum number of creators', '2');
await click(page, '2 minutes (demo)', 'label');
await shot(page, '02-campaign', true);
await click(page, 'Publish campaign', 'button');
await sleep(2000);
const campaign = page.url().match(/campaigns\/([0-9a-f-]+)\/pay/)?.[1];
p.check('publishing leads to the checkout', !!campaign, page.url());
await shot(page, '03-checkout', true);
await click(page, 'Skip payment (demo)', 'button');
let status = '';
for (let i = 0; i < 20 && status !== 'open'; i++) {
  await sleep(1000);
  status = (await api(page, 'GET', `/api/advertisers/${brand}/campaigns/${campaign}`)).json?.campaign?.status;
}
p.check('the campaign opens once the payment is reported', status === 'open', status);

// ---------- two creators who match make offers ----------
const everyone = (await api(page, 'GET', '/api/identities')).json.creators;
const matched = [];
for (const creator of everyone) {
  if (matched.length === 2) break;
  const seen = await api(page, 'GET', `/api/creators/${creator.id}/campaigns/${campaign}`);
  if (seen.status === 200 && seen.json.quote.suggestedMinor > 0) matched.push(creator);
}
p.check('creators match the campaign', matched.length === 2, `${matched.length} found`);

// the first is picked from the full list on the first page, the second by address
await go(page, '/start', 900);
await click(page, 'Choose from all', 'button');
await page.type('dialog input[type="search"]', matched[0].handle);
await sleep(500);
await click(page, matched[0].displayName, 'dialog button');
await sleep(1200);
p.check('a creator can be picked from the full list', page.url().includes(matched[0].id), page.url());

for (const creator of matched) {
  await go(page, `/creator/${creator.id}/discover/${campaign}`, 1500);
  const body = await flat('main');
  p.check(`${creator.displayName} sees the brief and a suggested rate, and no budget`, /Suggested for you/i.test(body) && !/3,000/.test(body), body.slice(0, 200));
  await click(page, 'Send offer', 'button');
  await sleep(1200);
  const own = (await api(page, 'GET', `/api/creators/${creator.id}/campaigns/${campaign}`)).json.ownBid;
  p.check(`${creator.displayName}'s offer is stored`, own?.amountMinor > 0, JSON.stringify(own));
}
await shot(page, '04-offer', true);

// ---------- a guest looks and changes nothing ----------
await go(page, '/start', 900);
await click(page, 'Look around', 'button.person');
await sleep(1200);
const refused = await api(page, 'DELETE', `/api/creators/${matched[0].id}/bids/${campaign}`);
p.check('a guest can change nothing', refused.status === 403, `${refused.status} ${refused.text}`);
p.check('a guest is told so', /looking around as a guest/i.test(await text(page)));
await go(page, '/start', 900);
await click(page, 'Luma Beauty', 'button.person');

// ---------- the offers, before the close ----------
await go(page, `/advertiser/${brand}/campaigns/${campaign}`, 1500);
p.check('the brand sees each audience beside the offer', /Audience quality \d+|Figures self-reported/.test(await flat('main')), (await flat('main')).slice(0, 300));
await shot(page, '05-offers', true);

// ---------- the scheduled close ----------
console.log('      waiting for the worker to close the campaign');
let detail = null;
for (let i = 0; i < 60; i++) {
  detail = (await api(page, 'GET', `/api/advertisers/${brand}/campaigns/${campaign}`)).json;
  if (detail?.campaign?.status === 'closed' && detail.moneyMovements.every((m) => m.status === 'posted')) break;
  await sleep(5000);
}
p.check('the worker closes the campaign on its own', detail?.campaign?.status === 'closed', detail?.campaign?.status);
p.check('offers are accepted within the budget', detail?.summary.winners >= 1 && detail.summary.spentMinor + detail.summary.refundMinor === 300_000, JSON.stringify(detail?.summary));
p.check('the ledger has booked it', detail?.moneyMovements.length >= 2 && detail.moneyMovements.every((m) => m.status === 'posted'), JSON.stringify(detail?.moneyMovements?.map((m) => m.status)));
await go(page, `/advertiser/${brand}/campaigns/${campaign}`, 1500);
await shot(page, '06-result', true);
await go(page, `/creator/${matched[0].id}/discover/${campaign}`, 1500);
p.check('the creator sees the result', /offer accepted|you earn|not selected/i.test(await flat('main')), (await flat('main')).slice(0, 300));
p.check('nothing scrolls sideways', (await overflow(page)) <= 0);

const unexpected = errors.filter((e) => !/status of 40[34]/.test(e));
p.check('no errors in the browser', unexpected.length === 0, unexpected.slice(0, 3).join(' | '));
await browser.close();
p.finish();
