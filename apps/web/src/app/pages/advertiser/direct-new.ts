import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { costMinor, type CampaignType, type Currency } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { DirectApi, takeDraft, type FairFee } from '../../core/direct';
import { AmountPipe, CompactPipe, formatAmount, MARKET_LABEL, MoneyPipe, NumberPipe, parseAmount, PercentPipe, PLATFORM_LABEL, TYPE_LABEL } from '../../core/format';
import type { Creator } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { Brio } from '../../ui/brio';

const ANSWER_WINDOWS: { seconds: number; label: string }[] = [
  { seconds: 3 * 86_400, label: '3 days' },
  { seconds: 7 * 86_400, label: '7 days' },
  { seconds: 14 * 86_400, label: '14 days' },
  { seconds: 120, label: '2 minutes (demo)' },
];

/** The form for an offer to one creator, with what a fair fee would be next to it. */
@Component({
  selector: 'app-direct-new',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, Brio, MoneyPipe, AmountPipe, NumberPipe, CompactPipe, PercentPipe],
  template: `
    <div class="page">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a [routerLink]="['/advertiser', advertiserId(), 'direct']">Direct offers</a>
        <span aria-hidden="true">/</span>
        <span>New offer</span>
      </nav>

      @if (loadError(); as message) {
        <div class="card empty">
          <h1 class="visually-hidden">New offer</h1>
          <h2 class="as-h3">{{ gone() ? 'This creator could not be found' : 'This page could not be loaded' }}</h2>
          <p>{{ message }}</p>
          <a class="btn" style="margin-top: 16px" [routerLink]="['/advertiser', advertiserId(), 'creators']">Browse creators</a>
        </div>
      } @else if (creator(); as c) {
        <header class="page-head">
          <div class="to">
            <ui-avatar [name]="c.displayName" [src]="c.avatarUrl" size="large" />
            <div>
              <h1>An offer for {{ c.displayName }}</h1>
              <p class="lede">Only {{ first() }} sees it. They can accept, decline, or come back once with another fee.</p>
            </div>
          </div>
        </header>

        <div class="layout">
          <form class="card card-pad form" (submit)="send($event)" novalidate>
            @if (fromBrio()) {
              <p class="notice notice-plain drafted">
                <ui-brio state="done" [size]="32" />
                <span>Brio wrote this draft. Read it and change what does not sound like you before you send it.</span>
              </p>
            }

            <label class="field">
              <span class="label">Title</span>
              <input class="input" name="title" maxlength="120" autocomplete="off" [value]="title()" (input)="title.set($any($event.target).value)" />
              <span class="hint">What {{ first() }} reads first. Name the product or the idea.</span>
            </label>

            <label class="field">
              <span class="label">Brief</span>
              <textarea class="textarea brief" name="brief" maxlength="2000" [value]="brief()" (input)="brief.set($any($event.target).value)"></textarea>
              <span class="hint">What should be in the video, and why you are asking them in particular.</span>
            </label>

            <fieldset class="field plain">
              <legend class="label">Type</legend>
              <div class="choice-row">
                @for (t of types; track t) {
                  <label class="choice"><input type="radio" name="type" [checked]="type() === t" (change)="type.set(t)" />{{ typeLabel[t] }}</label>
                }
              </div>
            </fieldset>

            <div class="form-grid">
              <label class="field">
                <span class="label">Fee for {{ first() }}</span>
                <span class="input-affix">
                  <input class="input num fee" name="fee" inputmode="decimal" autocomplete="off" [value]="feeText()" (input)="feeText.set($any($event.target).value)" [attr.aria-invalid]="feeMinor() === null" />
                  <span class="affix">{{ currency() }}</span>
                </span>
                <span class="hint" [class.error]="feeMinor() === null">
                  @if (feeMinor() === null) {
                    Enter an amount, for example 600 or 600.50
                  } @else {
                    You pay {{ total() | money: currency() : 'always' }} with the {{ feeBps() / 10000 | percent }} platform fee.
                  }
                </span>
              </label>
              <fieldset class="field plain">
                <legend class="label">Currency</legend>
                <div class="choice-row">
                  @for (cur of currencies; track cur) {
                    <label class="choice"><input type="radio" name="currency" [checked]="currency() === cur" (change)="setCurrency(cur)" />{{ cur }}</label>
                  }
                </div>
              </fieldset>
            </div>

            <fieldset class="field plain">
              <legend class="label">{{ first() }} can answer for</legend>
              <div class="choice-row">
                @for (w of windows; track w.seconds) {
                  <label class="choice"><input type="radio" name="window" [checked]="answerIn() === w.seconds" (change)="answerIn.set(w.seconds)" />{{ w.label }}</label>
                }
              </div>
              <span class="hint">After that the offer expires and nothing is charged.</span>
            </fieldset>

            <div class="before">
              <h2 class="as-h3">Before you send</h2>
              <p class="small secondary">
                If {{ first() }} accepts, the deal is made at once: {{ total() | money: currency() : 'always' }} is reserved, they upload the video for your
                review, and they post it once you approve. In this demo the amount is reserved without a payment page; on a real marketplace
                accepting would start a payment that has to succeed first.
              </p>
            </div>

            @if (error(); as message) {
              <p class="notice notice-error" role="alert">{{ message }}</p>
            }

            @if (missing(); as what) {
              <p class="small muted" role="status">{{ what }}</p>
            }

            <div class="actions">
              <a class="btn btn-quiet" [routerLink]="['/advertiser', advertiserId(), 'creators', c.id]">Cancel</a>
              <button class="btn" type="submit" [disabled]="busy() || !valid()">{{ busy() ? 'Sending' : 'Send offer' }}</button>
            </div>
          </form>

          <aside>
            <section class="card card-pad" aria-labelledby="fair-title">
              <h2 id="fair-title">What a fair fee would be</h2>
              @if (fair(); as f) {
                @if (f.suggestedMinor < 100) {
                  <p class="small secondary">There are too few views on record to suggest a fee. Agree one that suits the work.</p>
                } @else {
                <p class="fair num">{{ f.rangeLowMinor | amount }} to {{ f.rangeHighMinor | amount }} <span class="unit">{{ f.currency }}</span></p>
                <p class="small secondary">Around {{ fairRounded() | money: f.currency }} is what a campaign at the usual price would suggest to {{ first() }}.</p>
                <button class="link" type="button" (click)="useFair()">Use {{ fairRounded() | money: f.currency }}</button>

                <dl class="kv working">
                  <dt>Typical views in {{ marketLabel[f.market] }}</dt>
                  <dd class="num">{{ f.expectedViews | num }}</dd>
                  <dt>Engagement factor</dt>
                  <dd class="num">× {{ f.qualityFactor.toFixed(2) }}</dd>
                  <dt>Usual price per 1,000 views</dt>
                  <dd class="num">{{ f.benchmarkCpmMinor | money: f.currency : 'always' }}</dd>
                  <dt>Platform fee, on top</dt>
                  <dd class="num">{{ f.feeBps / 10000 | percent }}</dd>
                </dl>
                <p class="small muted">
                  The usual price is the marketplace's benchmark for {{ platformLabel[f.platform] }} and {{ marketLabel[f.market] }}. The engagement factor
                  compares {{ first() }} with accounts of the same size ({{ f.tierMedianEngagement | percent }} median). A direct offer has no budget
                  and no competition, so this is a yardstick, not a limit.
                </p>
                @if (verdict(); as v) {
                  <p class="notice" [class.notice-plain]="v.tone === 'plain'">{{ v.text }}</p>
                }
                }
              } @else {
                <div class="skeleton" style="height: 180px"></div>
              }
            </section>

            <section class="card card-pad who" aria-label="The creator">
              <dl class="trio">
                <div><dd class="num">{{ c.followers | compact }}</dd><dt>followers</dt></div>
                <div><dd class="num">{{ c.avgViews | compact }}</dd><dt>typical views</dt></div>
                <div><dd class="num">{{ c.engagementRate | percent }}</dd><dt>engagement</dt></div>
              </dl>
              <p class="small muted">One {{ platformLabel[c.platform] }} video, for an audience mainly in {{ marketLabel[c.audienceCountry] }}.</p>
              <a class="link" [routerLink]="['/advertiser', advertiserId(), 'brio']" [queryParams]="{ q: 'Draft a direct offer to ' + c.displayName + ' about ' }">Ask Brio for a draft</a>
            </section>
          </aside>
        </div>
      } @else {
        <div class="skeleton" style="height: 480px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .to {
      display: flex;
      align-items: center;
      gap: 16px;
      min-width: 0;
    }
    h1 {
      font-size: clamp(26px, 3vw, 34px);
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1.6fr) minmax(300px, 1fr);
      gap: 24px;
      align-items: start;
    }
    .form {
      display: grid;
      gap: 18px;
      min-width: 0;
    }
    .drafted {
      align-items: center;
    }
    .plain {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .plain legend {
      padding: 0;
      margin-bottom: 8px;
      font-size: 13px;
      color: var(--ink-2);
    }
    .brief {
      min-height: 180px;
    }
    .fee {
      font-size: 20px;
      font-weight: 600;
    }
    .before {
      padding: 14px 16px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    .before h3 {
      margin-bottom: 4px;
      font-size: 15px;
    }
    .actions {
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    aside {
      display: grid;
      gap: 16px;
      min-width: 0;
    }
    aside section {
      display: grid;
      gap: 10px;
    }
    .fair {
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .working {
      margin-top: 6px;
      padding-top: 12px;
      border-top: 1px solid var(--line);
      font-size: 13px;
    }
    .trio {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin: 0;
    }
    .trio > div {
      padding-left: 12px;
      border-left: 1px solid var(--line);
    }
    .trio > div:first-child {
      padding-left: 0;
      border-left: 0;
    }
    .trio dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 18px;
      font-weight: 700;
    }
    .trio dt {
      font-size: 12px;
      color: var(--ink-3);
    }
    @media (max-width: 1000px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 560px) {
      .to ui-avatar {
        display: none;
      }
    }
  `,
})
export class DirectNewPage {
  private readonly api = inject(Api);
  private readonly direct = inject(DirectApi);
  private readonly session = inject(Session);
  private readonly router = inject(Router);

  readonly advertiserId = input.required<string>();
  readonly creatorId = input.required<string>();

  protected readonly types: CampaignType[] = ['product', 'music', 'app'];
  protected readonly currencies: Currency[] = ['EUR', 'USD'];
  protected readonly windows = ANSWER_WINDOWS;
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;

  protected readonly creator = signal<Creator | null>(null);
  protected readonly fair = signal<FairFee | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly gone = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly fromBrio = signal(false);

  protected readonly title = signal('');
  protected readonly brief = signal('');
  protected readonly type = signal<CampaignType>('product');
  protected readonly currency = signal<Currency>('EUR');
  protected readonly feeText = signal('');
  protected readonly answerIn = signal(7 * 86_400);

  protected readonly first = computed(() => this.creator()?.displayName.split(' ')[0] ?? 'the creator');
  protected readonly feeMinor = computed(() => {
    const minor = parseAmount(this.feeText());
    return minor !== null && minor > 0 ? minor : null;
  });
  protected readonly feeBps = computed(() => this.fair()?.feeBps ?? this.session.meta()?.feeBps ?? 1500);
  protected readonly total = computed(() => costMinor(this.feeMinor() ?? 0, this.feeBps()));
  /** What keeps the offer from being sent, in words. Empty when it can go. */
  protected readonly missing = computed(() => {
    if (this.title().trim().length < 3) return 'Give the offer a title.';
    if (this.brief().trim().length < 10) return 'Write a short brief.';
    if (/\[[^\]]*\]/.test(`${this.title()} ${this.brief()}`)) return 'Fill in the gaps marked [like this] before sending.';
    if (this.feeMinor() === null || this.feeMinor()! < 100) return 'Enter a fee of at least 1.';
    return '';
  });
  protected readonly valid = computed(() => this.missing() === '');

  /** Where the typed fee sits against the fair range, in words. */
  protected readonly verdict = computed(() => {
    const fair = this.fair();
    const fee = this.feeMinor();
    if (!fair || fee === null) return null;
    if (fee < fair.rangeLowMinor) return { tone: 'warn', text: `Below the fair range. Expect ${this.first()} to counter, or to decline.` };
    if (fee > fair.rangeHighMinor) return { tone: 'warn', text: 'Above the fair range. That is yours to decide: you may be paying for more than reach.' };
    return { tone: 'plain', text: 'Inside the fair range.' };
  });

  constructor() {
    effect(() => {
      const advertiserId = this.advertiserId();
      const creatorId = this.creatorId();
      untracked(() => void this.load(advertiserId, creatorId));
    });
  }

  protected setCurrency(currency: Currency): void {
    this.currency.set(currency);
    void this.loadFair(true);
  }

  /** The suggested fee in whole currency units, as a person would type it. */
  protected readonly fairRounded = computed(() => {
    const suggested = this.fair()?.suggestedMinor ?? 0;
    // A very small account's fair fee is below 1: the smallest fee that can be sent is 1.
    return suggested > 0 ? Math.max(100, Math.floor(suggested / 100) * 100) : 0;
  });

  protected useFair(): void {
    if (this.fair()) this.feeText.set(formatAmount(this.fairRounded()).replaceAll(',', ''));
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const fee = this.feeMinor();
    if (!this.valid() || fee === null) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.direct.sendOffer(this.advertiserId(), {
        creatorId: this.creatorId(),
        title: this.title().trim(),
        brief: this.brief().trim(),
        type: this.type(),
        currency: this.currency(),
        feeMinor: fee,
        answerInSeconds: this.answerIn(),
      });
      await this.router.navigate(['/advertiser', this.advertiserId(), 'direct']);
    } catch (error) {
      this.error.set((error as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(advertiserId: string, creatorId: string): Promise<void> {
    // Opened by address or reload, the list of accounts may not be there yet; the currency needs it.
    await this.session.load();
    if (creatorId !== this.creatorId()) return;
    this.creator.set(this.session.creator(creatorId) ?? null);
    this.fair.set(null);
    this.loadError.set(null);
    const brand = this.session.advertiser(advertiserId);
    this.currency.set(brand?.country === 'US' ? 'USD' : 'EUR');

    const draft = takeDraft(creatorId);
    this.fromBrio.set(!!draft);
    this.title.set(draft?.title ?? '');
    this.brief.set(draft?.brief ?? '');
    this.type.set(draft?.type ?? 'product');
    if (draft) {
      this.currency.set(draft.currency);
      this.feeText.set(formatAmount(draft.feeMinor).replaceAll(',', ''));
      this.answerIn.set(draft.answerInDays * 86_400);
    } else {
      this.feeText.set('');
    }

    try {
      const creator = await this.api.creator(creatorId);
      if (creatorId !== this.creatorId()) return;
      this.creator.set(creator);
      await this.loadFair(!draft);
    } catch (error) {
      this.loadError.set((error as ApiError).message);
      this.gone.set((error as ApiError).status === 404);
    }
  }

  /** Fetches the fair fee in the chosen currency. `prefill` puts it in the fee field while that is still empty. */
  private async loadFair(prefill: boolean): Promise<void> {
    try {
      const fair = await this.direct.fairFee(this.advertiserId(), this.creatorId(), this.currency());
      this.fair.set(fair);
      if (prefill && !this.feeText().trim()) this.useFair();
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
