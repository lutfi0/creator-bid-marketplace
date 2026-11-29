# The product

The [README](../README.md) covers matching, pricing, closing and running the app. This page covers every page of it, the look and the other features.

## More to try

- **Deliver a video.** As *Mila Brandt*, open *My offers*, *Accepted*, and the one marked *Revision requested*. Upload a second version (any small MP4). Switch to the brand *Hafen Kaffee*, open that delivery and approve it; asking for a second revision is refused. Back as Mila, paste a TikTok link: that completes it and releases the payout. An Instagram link is refused, because the campaign is on TikTok.
- **Go straight to one creator.** As a brand, open *Creators*, pick someone, read *How real is the engagement?*, and *Make an offer*. The creator finds it under *My offers*, *Direct*, and can accept, decline or counter once.
- **Ask Brio.** As a brand, open *Brio* and ask for "rising beauty creators in Germany".

## Pages

A word on words: the interface says **offer** and **rate** where this document and the code say **bid**, and **accepted** where the code says **won**. They are the same thing. A creator names a price for one video, and "making an offer" describes that better to them than "bidding" does. When it goes their way they have not won a contest, they have earned a fee, so the interface says "You earn 581 EUR". See [Why the interface does not feel like an auction](#why-the-interface-does-not-feel-like-an-auction).

**For creators**

| Page | What it is for |
|---|---|
| Home | What needs you now (an accepted offer waiting for its video, an offer about to close, a new match), what fits you, your recent results, and a guide that ticks off the steps from profile to payout |
| Discover | Every open campaign you qualify for: three picks on top, then search, filters and four ways to sort |
| Brand | Who is behind a campaign: their description, how many campaigns they ran and videos they received, what they have open for you, and your history with them |
| Campaign | The brief, what happens next, why it fits you, and the offer panel. After the close: the result and, for an accepted offer, the way into the delivery |
| Delivery | Upload the cut, see the brand's answer, send a second version if asked, then post and send the link. A log on the right shows every step by both sides |
| My offers | Waiting, accepted and not selected, each with its reason, and direct offers from brands to accept, decline or counter once |
| Earnings | What you have earned, what is released and what is held until a video is approved and posted |
| Profile | Your photo, bio and figures, your posts (which the figures are measured from), your audience quality as a brand sees it, and your tax details |

**For brands**

| Page | What it is for |
|---|---|
| Home | Open campaigns, offers waiting, spend so far, recent activity, and a guide from brief to posted videos |
| New campaign | Three steps: what you want made, who should make it, budget and price. A live preview shows who matches and what stops the rest |
| Campaign | Offers ranked with the outcome of each and the audience quality beside the name, the delivery state per accepted creator, the brief and settings, and the money: payment, VAT, ledger lines |
| Checkout | Pay for a campaign before it opens: order, VAT with its reason, where you are billed and why |
| Delivery | Watch or download the creator's cut, approve it or ask once for a change, with the same log the creator sees |
| Creators | Everyone on the marketplace, to search and filter, and the profile of each with *How real is the engagement?*, twelve weeks of growth, and buttons to follow or make an offer |
| Direct offers | Private offers to one creator, and where each stands |
| Watchlist | The creators you follow, who is rising, and a report written for you every week |
| Brio | An assistant that finds, compares and researches creators and drafts offers and briefs. It never sends or spends anything |
| Brand profile | The logo, name and description creators see, and your billing details |

![Discover: every open campaign a creator qualifies for](creator-discover.png)

Both sides have a notification bell fed by the same events, a search field in the top bar, and every page updates on its own when something changes.

![The landing page](landing.png)

![The first page: who are you acting as](start.png)

### Why the interface does not feel like an auction

The mechanism is a sealed-bid auction with a deadline, and the interface deliberately does not present it as one. A creator reads a brief, decides whether it suits them, and names a rate. Because bids are sealed and can be changed until the end, there is nothing to race, and timing only matters in an exact tie. So there are no second-by-second countdowns, no verdicts on a creator's chances and no alerts to lower a rate before time runs out:

- "Offer" and "rate" in place of "bid".
- A date ("Closes Tue 1 Dec") until the last day, hours on the last day, minutes in the last hour. Never seconds.
- The campaign has its own page. The brief comes first and the rate comes last.
- The guidance stays (the suggested range, and where a rate sits against the brand's target) but it describes, it does not push.
- The page says plainly that there is no rush.

![A campaign as a creator sees it, with the offer panel](creator-campaign.png)

### The look, and the parts it is built from

The mark is two bowls side by side, the first leaning into the second: one is the brief, one is the offer that answers it. The same bowl, turned four ways, is the pattern used on empty states, profile headers and the guide, and it is the body of Brio, the assistant's mascot.

The rest of the language is deliberately plain, and deliberately not what a template produces. One type family (Fira Sans), bold and tight for headings, regular for text, with tabular numerals for figures. Corners are nearly square. Surfaces are flat sheets with a hairline, without shadows. Figures at the top of a page are one ruled strip, not a row of tiles. Steps are numbered rows under hairlines. The one thing a page wants seen first sits on a dark band. Two accent colours with one job each (lime for the user's own action and a good outcome, apricot for information about a campaign), paper, white and ink: that is the whole palette.

The interface is built from a small set of parts, in two layers:

- **Tokens and classes** in `apps/web/src/styles.css`: colours, radii, type, and the primitives that need no behaviour (`card`, `btn`, `chip`, `field`, `table`, `tabs`, `notice`, `empty`, `skeleton`, and the scrollbar, which is one slim bar in the product's colours wherever something scrolls).
- **Components** in `apps/web/src/app/ui` for everything with logic or structure of its own: `ui-avatar` (picture or initials), `ui-logo` and the other brand pieces, `ui-icon`, `ui-campaign-card`, `ui-match-ring`, `ui-range-bar`, `ui-closes`, `ui-guide`, `ui-picture-field`, `ui-creator-form`, `ui-creator-summary`, `ui-account-dialog`.

Pages compose these and add only their own layout.

There is a light and a dark theme, switched from the account menu or following the device. Both are the same set of colour roles with other values.

**The mark does the branding, in parts.** Everything is drawn from the logo's two paths (`apps/web/src/app/ui/mark.ts`), so a separator and the artwork on the first page are visibly the same thing:

| Piece | Where it is used |
|---|---|
| `ui-mark` (ink, two-accent, lime, outline) | The logo, section openers, the closing band of the landing page |
| `ui-brand-rule` (start, centre, strip) | Separators: above the first page's title, between blocks of the landing page |
| The rule with a mark on it (CSS) | Under every page title and above the app's status line |
| `ui-watermark` | Large outline cropped into dark cards: guide, best match, sidebar, closing band |
| `ui-mark-loader` | Waiting: Brio searching, a payment arriving, a video uploading |
| The stacked marks and the tiles (CSS) | Empty states, profile headers, the account list |
| `ui-brand-wave` | The panel beside the choice of who to act as, with Brio in front of it: the mark thrown from the top right, ringed by echoes of itself, running down the page a step smaller each time |

All motion is short, runs once or only while something is being waited for, and stops entirely for people who ask their device for reduced motion.

### Figures measured from posts

A flat average of views is the wrong number, and so is whatever a creator types. The price is built from the creator's recent posts:

- **Typical views** are the median of the last 90 days, weighted towards recent posts. A post far above the rest (more than three times the median) is shown separately as upside and does not set the price.
- **Engagement** is interactions over views. When likes are hidden it is estimated from the creator's visible posts, and the confidence shown drops.
- **Comments are read, not counted.** A sample per post is sorted by simple rules into substance, short reactions, emoji only, stock phrases, spam and repeats. What counts as enough talk depends on the kind of post: a comedy clip that went viral needs nobody to say anything, a product review should draw questions and opinions.
- **Signs of inflated engagement** are flagged with what was counted: likes out of line with views, the same few accounts under every post, bursts of comments within minutes, repeated text, commenters with no followers.
- **The brand sees all of it** on the creator's profile under *How real is the engagement?*: a score out of 100 with its five lines, the views of each recent post, example comments of each kind, and how much the result can be trusted. It describes posts, not a person, and it never changes a price. The creator sees the same, with what is pulling it down.

A creator with fewer than 8 posts keeps the figures they typed, marked *self-reported*, and gets no engagement bonus on their price until there is something to measure.

**What this does not protect against yet.** Here the posts stand in for a platform connection and a creator can add them by hand. Hand-added posts count as measured too, so eight invented ones are enough to earn the engagement bonus. The cap on self-reported figures only protects a brand once the posts come from the platform itself.

![What a brand sees about a creator's audience](audience-quality.png)

### Review before posting

An accepted offer is not finished by pasting a link. The creator uploads the cut first. The brand watches or downloads it and either approves it or asks once for a change, with a note; the creator sends a second version, which can only be approved. Then the creator posts it and sends the public link, and the payout is released. Both sides see the same log of who did what and when, with the notes set under each step. A brand that does not answer within five days has approved.

![A delivery: the video, the action that is yours, and the log](delivery.png)

### Tax

VAT is added on top of a campaign's budget at the checkout, never taken out of it. Which rate applies is decided from where the brand is billed: Germany 19%; another EU country with a VAT id, reverse charge; without one, the German rate; the UK and the US, outside the scope of German VAT. The billing country comes from the brand's profile and is checked against the country of the connection (read only from a header set by a trusted proxy, never from an outside lookup) and, as a weak signal, the device's time zone and language. If they disagree the brand has to confirm the country before paying, and the evidence is stored with the payment. Creators set a tax country and whether they are VAT registered the same way; their earnings show what that would mean on a payout.

### Two ways to work together

Bidding suits a brand that wants several creators and the best price. A brand that already knows who it wants should not have to ask everyone: it can send one creator a **direct offer** with a brief and a fee. The form shows what that creator's rate would be at the going price, with the working. The creator accepts, declines, or counters once. An agreed deal becomes a private campaign with one accepted offer, so delivery, review and payout work exactly as they do after a bidding round.

To find that creator, a brand can **follow** creators and gets a weekly report on who moved. *Rising* means followers up by a set share over four weeks (more for small accounts, less for large ones) and typical views up by at least 10%.

**Search by topic, not by word.** Each creator has a place in a small space of topics, built from their genres and the words in their bio, and a request gets one too. "A japanese chef knife" finds cooking creators whose bio never says "knife"; when nobody works in the exact field, the nearest fields are shown and labelled as such. The topics and their neighbours are a hand-written table in `packages/domain/src/concepts.ts`, compared in Postgres with pgvector. It is a deliberate small model of meaning, not an embedding from a language model.

**Brio** is the assistant on the brand's side. It is a page of its own and a few quiet entry points (the brand's home, campaigns, creators and the new-campaign form, search results, a creator's profile, the offer form), never a bubble in the corner. It searches, compares and researches creators and drafts offers and briefs, shows what it looked at, and leaves every action to a button the person presses.

![Brio comparing two creators](brio.png)

## Decisions behind these parts

- **Photos and logos are optional, and every case has a designed fallback.** A creator can upload a photo and a brand a logo; the browser cuts it square and scales it down before it is sent. Without one, or when the file fails to load, the account shows its initials on one of six tints chosen from its name, so a list of accounts without pictures is not a grey column. People are round, brands are rounded squares. About a third of the demo accounts have no picture on purpose. There are no video thumbnails. Two demo deliveries play a short generated video and the others a placeholder clip.
- **The assistant shows the best, never nothing, and never silently the second best.** Creators who meet every condition are shown and nobody is added to fill the list; one fit means one card. When nobody meets them all, the closest are shown and each card says what differs. An account with weak audience quality is left out while a sound one fits, and the page says so. A country, platform or size the brand typed holds even if the model's lookup drops it, and a model's sentences that name someone or state a figure no lookup returned are replaced by the figures. These rules are code in `apps/server/src/assistant` with their own tests, not instructions to a model.
- **The assistant reads and drafts, and nothing else.** Every tool it has is a query. Sending an offer or spending money is always a button a person presses, and a test fails if a tool writes.

## Limits of these parts

- **The fraud checks are rules with chosen thresholds.** Vendor articles agree on the signs of bought engagement and not on the numbers. Every threshold is named and commented in `packages/domain/src/insights.ts`. They flag and explain; they never lower a price on their own.
- **The tax module is a model, not advice.** It assumes BidBrief is a German company and every customer a business.
- **A direct offer skips the checkout.** Accepting one reserves the budget in the ledger at once.
- **Uploads live on one disk.** Two server replicas need a shared volume or object storage.
