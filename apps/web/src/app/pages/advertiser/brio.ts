import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../../core/api';
import { DirectApi, formatChange, handOverDraft, type AssistantBlock, type AssistantPage, type AssistantRequest, type AssistantStep, type CreatorCard, type OfferDraft } from '../../core/direct';
import { CompactPipe, DatePipe, formatAgo, genreLabel, MARKET_LABEL, MoneyPipe, PercentPipe, PLATFORM_LABEL, TYPE_LABEL } from '../../core/format';
import { Live } from '../../core/live';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { Brio, type BrioState } from '../../ui/brio';
import { CreatorTile } from '../../ui/creator-tile';
import { FollowButton } from '../../ui/follow-button';
import { Icon } from '../../ui/icon';
import { Sparkline } from '../../ui/sparkline';
import { MarkLoader } from '../../ui/mark';

/**
 * Brio's workspace. A request goes in at the top; below it comes a short answer, the list of what
 * Brio looked at, and the results as the same cards, tables and forms the rest of the product
 * uses. Brio reads and drafts. Following, offering and paying stay buttons a person presses.
 */
@Component({
  selector: 'app-brio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, Brio, CreatorTile, FollowButton, Icon, Sparkline, MoneyPipe, CompactPipe, PercentPipe, DatePipe, MarkLoader],
  template: `
    <div class="page">
      <header class="intro">
        <ui-brio [state]="mascot()" [size]="96" />
        <div>
          <h1>Brio <span class="ai">AI</span></h1>
          <p class="lede">Finds, compares and researches creators for you, and drafts offers and briefs. It never sends or spends anything: that stays with you.</p>
        </div>
      </header>

      <form class="card ask" (submit)="submit($event)">
        <label class="visually-hidden" for="brio-prompt">Ask Brio</label>
        <textarea
          id="brio-prompt"
          class="prompt"
          rows="2"
          maxlength="2000"
          placeholder="For example: beauty creators in Germany under 100K with strong engagement"
          [value]="prompt()"
          (input)="prompt.set($any($event.target).value)"
          (keydown.enter)="enter($event)"
          [disabled]="working()"
        ></textarea>
        <div class="ask-foot">
          <span class="small muted">
            @if (page(); as p) {
              {{ p.usage.remaining }} of {{ p.usage.allowance }} requests left this month, included in your plan.
            }
          </span>
          <button class="btn" type="submit" [disabled]="working() || !prompt().trim() || (page()?.usage?.remaining ?? 1) <= 0">{{ working() ? 'Working' : 'Ask Brio' }}</button>
        </div>
      </form>

      @if (page(); as p) {
        @if (p.mode === 'basic') {
          <p class="small muted mode">Brio is running without its language model in this demo, so it understands straightforward requests only. The searches and figures are the real ones.</p>
        }
        @if (!current() && !working()) {
          <div class="ideas" role="group" aria-label="Things to try">
            @for (idea of p.suggestions; track idea) {
              <button type="button" class="idea" (click)="run(idea)">{{ idea }}</button>
            }
          </div>
        }
      }

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      }

      <div class="layout">
        <section class="result" aria-live="polite">
          @if (current(); as r) {
            <article class="card card-pad answer">
              <p class="eyebrow">You asked</p>
              <p class="asked">{{ r.prompt }}</p>
              @if (r.answer) {
                <p class="text" [class.failed]="r.status === 'failed'">{{ r.answer }}</p>
              } @else if (working()) {
                <p class="text muted"><ui-mark-loader label="Looking" /></p>
              }
              @if (r.steps.length > 0) {
                <details class="steps" [attr.open]="working() ? '' : null">
                  <summary class="small">What Brio looked at ({{ r.steps.length }})</summary>
                  <ol>
                    @for (step of r.steps; track $index) {
                      <li class="small secondary"><ui-icon name="check" [size]="14" /> {{ step.label }}</li>
                    }
                  </ol>
                </details>
              }
            </article>

            @for (block of r.blocks; track $index) {
              @switch (block.type) {
                @case ('creators') {
                  @if (block.note) {
                    <p class="notice told" role="status">{{ block.note }}</p>
                  }
                  <div class="section-title">
                    <h2>{{ block.title }}</h2>
                    <span class="small muted num">{{ block.creators.length }} of {{ block.total }}</span>
                  </div>
                  <div class="grid">
                    @for (creator of block.creators; track creator.id) {
                      <ui-creator-tile [advertiserId]="advertiserId()" [creator]="creator" />
                    }
                  </div>
                }
                @case ('watchlist') {
                  <div class="section-title"><h2>Your watchlist</h2></div>
                  <div class="grid">
                    @for (creator of block.creators; track creator.id) {
                      <ui-creator-tile [advertiserId]="advertiserId()" [creator]="creator" />
                    }
                  </div>
                }
                @case ('profile') {
                  @if (block.note) {
                    <p class="notice told" role="status">{{ block.note }}</p>
                  }
                  <div class="section-title"><h2>{{ block.creator.displayName }}</h2></div>
                  <div class="card card-pad profile">
                    <div class="profile-head">
                      <ui-avatar [name]="block.creator.displayName" [src]="block.creator.avatarUrl" size="xl" />
                      <div class="profile-text">
                        <strong>{{ block.creator.displayName }}</strong>
                        <span class="small muted">{{ '@' + block.creator.handle }} · {{ platformLabel[block.creator.platform] }} · {{ percentOf(block.creator.audienceShare) }} in {{ marketLabel[block.creator.audienceCountry] }}</span>
                        @if (block.creator.bio) {
                          <p class="small secondary">{{ block.creator.bio }}</p>
                        }
                        <div class="row-actions">
                          <ui-follow-button [advertiserId]="advertiserId()" [creatorId]="block.creator.id" [name]="block.creator.displayName" [labelled]="true" />
                          <a class="btn btn-small" [routerLink]="['/advertiser', advertiserId(), 'direct', 'new', block.creator.id]">Make an offer</a>
                          <a class="btn btn-small btn-quiet" [routerLink]="['/advertiser', advertiserId(), 'creators', block.creator.id]">Full profile</a>
                        </div>
                      </div>
                    </div>
                    <dl class="facts">
                      <div>
                        <dt>Followers</dt>
                        <dd class="num">{{ block.creator.followers | compact }}</dd>
                        <span class="small num muted">{{ change(block.creator.trend.followers4w) }} in 4 wks · {{ change(block.creator.trend.followers12w) }} in 12</span>
                        <ui-sparkline [points]="series(block, 'followers')" label="Followers" />
                      </div>
                      <div>
                        <dt>Typical views</dt>
                        <dd class="num">{{ block.creator.avgViews | compact }}</dd>
                        <span class="small num muted">{{ change(block.creator.trend.views4w) }} in 4 wks · {{ change(block.creator.trend.views12w) }} in 12</span>
                        <ui-sparkline [points]="series(block, 'avgViews')" label="Typical views" />
                      </div>
                      <div>
                        <dt>Engagement</dt>
                        <dd class="num">{{ block.creator.engagementRate | percent }}</dd>
                        <span class="small num muted">{{ block.creator.engagementVsTier.toFixed(2) }}× the median for {{ block.creator.tier }} followers</span>
                      </div>
                      <div>
                        <dt>Fair fee, one video</dt>
                        <dd class="num">{{ block.creator.fairFee.suggestedMinor | money: block.creator.fairFee.currency }}</dd>
                        <span class="small num muted">{{ block.creator.fairFee.costMinor | money: block.creator.fairFee.currency }} with the platform fee</span>
                      </div>
                    </dl>
                    <h3>Your history together</h3>
                    @if (block.history.length > 0) {
                      <ul class="rows">
                        @for (entry of block.history; track $index) {
                          <li class="row">
                            <span class="row-text">
                              <strong>{{ entry.title }}</strong>
                              <span class="small muted num">{{ entry.kind === 'direct' ? 'Direct offer' : 'Campaign' }} · {{ entry.at | date }} · {{ entry.amountMinor | money: entry.currency }}</span>
                            </span>
                            <span class="chip" [class.chip-good]="entry.status === 'accepted'">{{ entry.status }}</span>
                          </li>
                        }
                      </ul>
                    } @else {
                      <p class="small muted">Nothing yet: no offer on your campaigns and no direct offer.</p>
                    }
                  </div>
                }
                @case ('comparison') {
                  @if (block.note) {
                    <p class="notice told" role="status">{{ block.note }}</p>
                  }
                  <div class="section-title"><h2>Side by side</h2></div>
                  <div class="card card-pad table-wrap">
                    <table class="table compare">
                      <thead>
                        <tr>
                          <th></th>
                          @for (creator of block.creators; track creator.id) {
                            <th>
                              <a class="col-head" [routerLink]="['/advertiser', advertiserId(), 'creators', creator.id]">
                                <ui-avatar [name]="creator.displayName" [src]="creator.avatarUrl" size="small" />
                                <span>{{ creator.displayName }}</span>
                              </a>
                            </th>
                          }
                        </tr>
                      </thead>
                      <tbody>
                        @for (row of compareRows; track row.label) {
                          <tr>
                            <td class="muted">{{ row.label }}</td>
                            @for (creator of block.creators; track creator.id) {
                              <td class="num" [class.best]="isBest(block.creators, creator, row)">{{ row.text(creator) }}</td>
                            }
                          </tr>
                        }
                        <tr>
                          <td></td>
                          @for (creator of block.creators; track creator.id) {
                            <td>
                              <div class="row-actions">
                                <ui-follow-button [advertiserId]="advertiserId()" [creatorId]="creator.id" [name]="creator.displayName" />
                                <a class="btn btn-small" [routerLink]="['/advertiser', advertiserId(), 'direct', 'new', creator.id]">Offer</a>
                              </div>
                            </td>
                          }
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p class="small muted note">The strongest figure in each row is in bold. "Cost per 1,000 views" is what the fair fee comes to, platform fee included.</p>
                }
                @case ('offer_draft') {
                  <div class="section-title"><h2>Draft offer for {{ block.draft.creatorName }}</h2></div>
                  <div class="card card-pad draft">
                    <p class="eyebrow">Draft. Not sent.</p>
                    <h3>{{ block.draft.title }}</h3>
                    <p class="secondary body">{{ block.draft.brief }}</p>
                    <dl class="kv">
                      <dt>Fee</dt>
                      <dd class="num">{{ block.draft.feeMinor | money: block.draft.currency }}</dd>
                      <dt>Their fair range</dt>
                      <dd class="num">{{ block.creator.fairFee.rangeLowMinor | money: block.draft.currency }} to {{ block.creator.fairFee.rangeHighMinor | money: block.draft.currency }}</dd>
                      <dt>Answer within</dt>
                      <dd>{{ block.draft.answerInDays }} days</dd>
                    </dl>
                    <div class="row-actions">
                      <button class="btn" type="button" (click)="openDraft(block.draft)">Review and send</button>
                      <span class="small muted">Opens the offer form with this filled in. You send it from there.</span>
                    </div>
                  </div>
                }
                @case ('brief_draft') {
                  <div class="section-title"><h2>Draft brief</h2></div>
                  <div class="card card-pad draft">
                    <p class="eyebrow">Draft. Not published.</p>
                    <h3>{{ block.draft.title }}</h3>
                    <p class="secondary body">{{ block.draft.brief }}</p>
                    <dl class="kv">
                      <dt>Type</dt>
                      <dd>{{ typeLabel[block.draft.type] }}</dd>
                      <dt>Platform and country</dt>
                      <dd>{{ platformLabel[block.draft.platform] }}, {{ marketLabel[block.draft.market] }}</dd>
                      <dt>Genres</dt>
                      <dd>{{ genres(block.draft.genres) }}</dd>
                      <dt>Target per 1,000 views</dt>
                      <dd class="num">{{ block.draft.targetCpmMinor | money: block.draft.currency : 'always' }}</dd>
                      <dt>Creators who would match</dt>
                      <dd class="num">{{ block.draft.matchingCreators }}</dd>
                    </dl>
                    <div class="row-actions">
                      <button class="btn btn-quiet" type="button" (click)="copy(block.draft.title + '\\n\\n' + block.draft.brief)">{{ copied() ? 'Copied' : 'Copy title and brief' }}</button>
                      <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'new-campaign']">Open the campaign form</a>
                    </div>
                  </div>
                }
              }
            }
          }
        </section>

        @if (page(); as p) {
          @if (p.history.length > 0) {
            <aside class="history">
              <h2>Earlier requests</h2>
              <ul>
                @for (item of p.history; track item.id) {
                  <li>
                    <button type="button" [class.active]="item.id === current()?.id" [disabled]="working()" (click)="reopen(item.id)">
                      <span class="q">{{ item.prompt }}</span>
                      <span class="small muted">{{ ago(item.createdAt) }}{{ item.status === 'failed' ? ' · not finished' : '' }}</span>
                    </button>
                  </li>
                }
              </ul>
            </aside>
          }
        }
      </div>
    </div>
  `,
  styles: `
    .told {
      margin: 20px 0 0;
    }
    .ai {
      display: inline-block;
      padding: 1px 8px;
      border-radius: 4px;
      background: var(--lime);
      color: var(--on-lime);
      font-size: 15px;
      letter-spacing: 0;
      vertical-align: 8px;
    }
    .intro {
      display: flex;
      align-items: center;
      gap: 18px;
      margin-bottom: 20px;
    }
    .ask {
      padding: 14px;
    }
    .prompt {
      display: block;
      width: 100%;
      min-height: 56px;
      padding: 6px 6px 10px;
      border: 0;
      background: none;
      font-size: 17px;
      line-height: 1.45;
      resize: vertical;
    }
    .prompt:focus-visible {
      outline: none;
    }
    .ask:focus-within {
      border-color: var(--ink);
    }
    .ask-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding-top: 10px;
      border-top: 1px solid var(--line);
    }
    .mode {
      margin-top: 10px;
    }
    .ideas {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 16px;
    }
    .idea {
      min-height: 38px;
      padding: 0 14px;
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-pill);
      background: var(--surface);
      font-size: 14px;
      text-align: left;
      cursor: pointer;
    }
    .idea:hover {
      border-color: var(--ink-3);
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 260px;
      gap: 28px;
      align-items: start;
      margin-top: 24px;
    }
    .layout:not(:has(.history)) {
      grid-template-columns: minmax(0, 1fr);
    }
    .result {
      min-width: 0;
    }
    .answer {
      display: grid;
      gap: 8px;
    }
    .asked {
      font-weight: 600;
    }
    .text {
      max-width: 760px;
      font-size: 16px;
      white-space: pre-wrap;
    }
    .text.failed {
      color: var(--danger);
    }
    .steps summary {
      color: var(--ink-3);
      cursor: pointer;
    }
    .steps ol {
      display: grid;
      gap: 4px;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
    .steps li {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .steps ui-icon {
      margin-top: 3px;
      color: var(--ink-3);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 12px;
    }
    .profile {
      display: grid;
      gap: 18px;
    }
    .profile-head {
      display: flex;
      gap: 20px;
    }
    .profile-text {
      display: grid;
      gap: 4px;
      min-width: 0;
    }
    .profile-text strong {
      font-size: 20px;
      font-weight: 600;
    }
    .row-actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 8px;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 18px;
      margin: 0;
      padding: 18px 0;
      border-top: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
    }
    .facts > div {
      display: flex;
      flex-direction: column;
      gap: 2px;
      align-items: flex-start;
    }
    .facts dt {
      font-size: 12px;
      color: var(--ink-3);
    }
    .facts dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .facts ui-sparkline {
      margin-top: 8px;
    }
    .compare th {
      padding-bottom: 12px;
    }
    .col-head {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--ink);
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    .compare td.best {
      font-weight: 600;
    }
    .note {
      margin-top: 10px;
    }
    .draft {
      display: grid;
      gap: 12px;
      max-width: 820px;
    }
    .draft .body {
      white-space: pre-wrap;
    }
    .draft .kv {
      padding-top: 12px;
      border-top: 1px solid var(--line);
    }
    .history h2 {
      margin-bottom: 10px;
      font-size: 15px;
    }
    .history ul {
      display: grid;
      gap: 2px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .history button {
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      padding: 9px 10px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .history button:hover,
    .history button.active {
      background: var(--fill);
    }
    .q {
      display: -webkit-box;
      overflow: hidden;
      font-size: 14px;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    @media (max-width: 1000px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 640px) {
      .intro ui-brio {
        display: none;
      }
      .profile-head {
        flex-direction: column;
        gap: 12px;
      }
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class BrioPage {
  private readonly api = inject(DirectApi);
  private readonly live = inject(Live);
  private readonly router = inject(Router);
  protected readonly session = inject(Session);

  readonly advertiserId = input.required<string>();
  /** A request carried over from somewhere else, for example the search field: `?q=`. */
  readonly q = input<string>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly change = formatChange;

  protected readonly page = signal<AssistantPage | null>(null);
  protected readonly prompt = signal('');
  protected readonly working = signal(false);
  protected readonly current = signal<AssistantRequest | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly mascot = computed<BrioState>(() => {
    if (this.working()) return (this.current()?.steps.length ?? 0) > 0 ? 'search' : 'thinking';
    return this.current()?.status === 'done' ? 'done' : 'idle';
  });

  /** The rows of a comparison: what is shown and which way is better. */
  protected readonly compareRows: { label: string; text: (c: CreatorCard) => string; value: (c: CreatorCard) => number; best: 'high' | 'low' | null }[] = [
    { label: 'Platform', text: (c) => PLATFORM_LABEL[c.platform], value: () => 0, best: null },
    { label: 'Audience', text: (c) => `${Math.round(c.audienceShare * 100)}% in ${MARKET_LABEL[c.audienceCountry]}`, value: (c) => c.audienceShare, best: null },
    { label: 'Followers', text: (c) => new CompactPipe().transform(c.followers), value: (c) => c.followers, best: 'high' },
    { label: 'Views per video in their country', text: (c) => new CompactPipe().transform(Math.round(c.avgViews * c.audienceShare)), value: (c) => c.avgViews * c.audienceShare, best: 'high' },
    { label: 'Engagement', text: (c) => new PercentPipe().transform(c.engagementRate), value: (c) => c.engagementRate, best: null },
    { label: 'Engagement for their size', text: (c) => `${c.engagementVsTier.toFixed(2)}× median`, value: (c) => c.engagementVsTier, best: 'high' },
    { label: 'Followers, 4 weeks', text: (c) => formatChange(c.trend.followers4w), value: (c) => c.trend.followers4w ?? -Infinity, best: 'high' },
    { label: 'Views, 4 weeks', text: (c) => formatChange(c.trend.views4w), value: (c) => c.trend.views4w ?? -Infinity, best: 'high' },
    { label: 'Fair fee, one video', text: (c) => new MoneyPipe().transform(c.fairFee.suggestedMinor, c.fairFee.currency), value: (c) => c.fairFee.suggestedMinor, best: null },
    {
      label: 'Cost per 1,000 views',
      text: (c) => (c.avgViews * c.audienceShare > 0 ? new MoneyPipe().transform(Math.round((c.fairFee.costMinor * 1000) / (c.avgViews * c.audienceShare)), c.fairFee.currency, 'always') : '–'),
      value: (c) => (c.avgViews * c.audienceShare > 0 ? (c.fairFee.costMinor * 1000) / (c.avgViews * c.audienceShare) : Infinity),
      best: 'low',
    },
  ];

  constructor() {
    effect(() => {
      const id = this.advertiserId();
      untracked(() => {
        this.page.set(null);
        this.current.set(null);
        void this.loadPage(id);
      });
    });
    // A request handed over in the address is put in the field, not run: the person presses the button.
    effect(() => {
      const carried = this.q();
      if (carried) untracked(() => this.prompt.set(carried));
    });
  }

  protected ago(at: string): string {
    return formatAgo(at, this.live.now());
  }

  protected percentOf(fraction: number): string {
    return `${Math.round(fraction * 100)}%`;
  }

  protected genres(list: readonly string[]): string {
    return list.length ? list.map((g) => genreLabel(g as Parameters<typeof genreLabel>[0])).join(', ') : 'Any';
  }

  protected series(block: Extract<AssistantBlock, { type: 'profile' }>, key: 'followers' | 'avgViews'): { date: string; value: number }[] {
    return block.series.map((point) => ({ date: point.date, value: point[key] }));
  }

  protected isBest(creators: CreatorCard[], creator: CreatorCard, row: (typeof this.compareRows)[number]): boolean {
    if (!row.best || creators.length < 2) return false;
    const values = creators.map(row.value);
    const target = row.best === 'high' ? Math.max(...values) : Math.min(...values);
    return Number.isFinite(target) && row.value(creator) === target && values.filter((v) => v === target).length === 1;
  }

  protected enter(event: Event): void {
    // Enter sends, Shift+Enter makes a new line.
    if ((event as KeyboardEvent).shiftKey) return;
    event.preventDefault();
    void this.run(this.prompt());
  }

  protected submit(event: Event): void {
    event.preventDefault();
    void this.run(this.prompt());
  }

  protected async run(text: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt || this.working()) return;
    this.prompt.set(prompt);
    this.working.set(true);
    this.error.set(null);
    const steps: AssistantStep[] = [];
    const blocks: AssistantBlock[] = [];
    let answer = '';
    const show = (): void =>
      this.current.set({ id: '', prompt, status: 'running', answer, steps: [...steps], blocks: [...blocks], createdAt: new Date().toISOString(), finishedAt: null });
    show();
    try {
      await this.api.ask(this.advertiserId(), prompt, (event) => {
        switch (event.type) {
          case 'step':
            steps.push(event.step);
            break;
          case 'block':
            blocks.push(event.block);
            break;
          case 'text':
            answer += event.delta;
            break;
          case 'reset':
            answer = '';
            break;
          case 'error':
            answer = event.message;
            break;
          case 'done':
            this.current.set(event.request);
            return;
        }
        show();
      });
      this.prompt.set('');
    } catch (error) {
      this.error.set((error as ApiError).message);
      this.current.set(null);
    } finally {
      this.working.set(false);
      void this.loadPage(this.advertiserId());
    }
  }

  protected async reopen(requestId: string): Promise<void> {
    this.error.set(null);
    try {
      this.current.set(await this.api.assistantRequest(this.advertiserId(), requestId));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }

  protected openDraft(draft: OfferDraft): void {
    handOverDraft(draft);
    void this.router.navigate(['/advertiser', this.advertiserId(), 'direct', 'new', draft.creatorId]);
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.error.set('The text could not be copied. Select it and copy it by hand.');
    }
  }

  private async loadPage(id: string): Promise<void> {
    try {
      const page = await this.api.assistant(id);
      if (id === this.advertiserId()) this.page.set(page);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
