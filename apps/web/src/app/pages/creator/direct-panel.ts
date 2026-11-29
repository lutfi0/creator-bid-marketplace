import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError } from '../../core/api';
import { DirectApi, type CreatorDirectOffer } from '../../core/direct';
import { AmountPipe, DatePipe, formatAmount, formatClosing, MARKET_LABEL, MoneyPipe, parseAmount, PLATFORM_LABEL } from '../../core/format';
import { Live, onEvent } from '../../core/live';
import { Avatar } from '../../ui/avatar';

/**
 * Offers a brand made to this creator alone: read the brief, then accept, decline, or come back
 * once with another fee. Shown as the "Direct" tab of My offers.
 */
@Component({
  selector: 'app-direct-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, MoneyPipe, AmountPipe, DatePipe],
  template: `
    @if (error(); as message) {
      <p class="notice notice-error" role="alert">{{ message }}</p>
    }
    @if (notice(); as message) {
      <p class="notice notice-plain banner" role="status">{{ message }}</p>
    }

    @if (offers(); as all) {
      @if (all.length === 0) {
        <div class="card empty">
          <h3>No direct offers yet</h3>
          <p>When a brand wants to work with you in particular, its offer arrives here: one brief and one fee, without bidding. You can accept, decline, or name another fee once.</p>
        </div>
      } @else {
        <ul class="list">
          @for (offer of all; track offer.id) {
            <li class="card offer" [class.needs]="offer.status === 'sent'">
              <div class="head">
                <a class="who" [routerLink]="['/creator', creatorId(), 'brands', offer.advertiser.id]">
                  <ui-avatar [name]="offer.advertiser.name" [src]="offer.advertiser.logoUrl" kind="brand" />
                  <span class="names">
                    <strong>{{ offer.advertiser.name }}</strong>
                    <span class="small muted">asked you directly · {{ offer.createdAt | date }}</span>
                  </span>
                </a>
                <span class="chip" [class.chip-info]="offer.status === 'sent'" [class.chip-good]="offer.status === 'accepted'">{{ status(offer) }}</span>
              </div>

              <h3>{{ offer.title }}</h3>
              <p class="brief secondary">{{ offer.brief }}</p>
              <p class="small muted">One {{ platformLabel[offer.platform] }} video on your own account, for your audience in {{ marketLabel[offer.market] }}.</p>

              <dl class="money">
                <div>
                  <dt>{{ offer.status === 'accepted' ? 'You earn' : 'They offer you' }}</dt>
                  <dd class="num" [class.struck]="offer.status !== 'accepted' && offer.counterMinor !== null">
                    {{ (offer.status === 'accepted' ? offer.agreedMinor : offer.feeMinor) | money: offer.currency }}
                  </dd>
                  <span class="small muted">net, excluding tax. The platform fee is on the brand's side.</span>
                </div>
                @if (offer.counterMinor !== null && offer.status !== 'accepted') {
                  <div>
                    <dt>Your counter</dt>
                    <dd class="num">{{ offer.counterMinor | money: offer.currency }}</dd>
                    @if (offer.counterNote) {
                      <span class="small muted">“{{ offer.counterNote }}”</span>
                    }
                  </div>
                }
                @if (offer.guide; as g) {
                  <div>
                    <dt>What a campaign would suggest</dt>
                    <dd class="num guide">{{ g.rangeLowMinor | amount }} to {{ g.rangeHighMinor | amount }} <span class="unit">{{ offer.currency }}</span></dd>
                    <span class="small muted">your usual range at the going price, as a yardstick</span>
                  </div>
                }
              </dl>

              @switch (offer.status) {
                @case ('sent') {
                  <p class="small secondary">{{ answerBy(offer) }}. After that the offer expires.</p>
                  @if (countering() === offer.id) {
                    <form class="counter" (submit)="sendCounter($event, offer)" novalidate>
                      <label class="field">
                        <span class="label">Your fee</span>
                        <span class="input-affix">
                          <input class="input num" name="amount" inputmode="decimal" autocomplete="off" [value]="counterText()" (input)="counterText.set($any($event.target).value)" />
                          <span class="affix">{{ offer.currency }}</span>
                        </span>
                      </label>
                      <label class="field grow">
                        <span class="label">A line for {{ offer.advertiser.name }} (optional)</span>
                        <input class="input" name="note" maxlength="500" autocomplete="off" placeholder="Why this fee makes it work for you" [value]="counterNote()" (input)="counterNote.set($any($event.target).value)" />
                      </label>
                      <div class="counter-actions">
                        <button class="btn btn-small" type="submit" [disabled]="busy() === offer.id || !counterValid(offer)">Send counter</button>
                        <button class="link" type="button" (click)="countering.set(null)">Cancel</button>
                      </div>
                      @if (counterPreview(offer); as preview) {
                        <p class="small wide" [class.error-text]="!counterValid(offer)">{{ preview }}</p>
                      }
                      <p class="small muted wide">You can counter once. {{ offer.advertiser.name }} then accepts or declines your fee.</p>
                    </form>
                  } @else if (declining() === offer.id) {
                    <form class="counter" (submit)="sendDecline($event, offer)" novalidate>
                      <label class="field grow">
                        <span class="label">Reason (optional)</span>
                        <input class="input" name="reason" maxlength="500" autocomplete="off" placeholder="For example: booked until January" [value]="declineReason()" (input)="declineReason.set($any($event.target).value)" />
                      </label>
                      <div class="counter-actions">
                        <button class="btn btn-small" type="submit" [disabled]="busy() === offer.id">Decline offer</button>
                        <button class="link" type="button" (click)="declining.set(null)">Cancel</button>
                      </div>
                    </form>
                  } @else {
                    <div class="actions">
                      <button class="btn" type="button" [disabled]="busy() === offer.id" (click)="accept(offer)">Accept {{ offer.feeMinor | money: offer.currency }}</button>
                      <button class="btn btn-quiet" type="button" [disabled]="busy() === offer.id" (click)="startCounter(offer)">Counter</button>
                      <button class="btn btn-quiet" type="button" [disabled]="busy() === offer.id" (click)="declining.set(offer.id)">Decline</button>
                    </div>
                  }
                }
                @case ('countered') {
                  <p class="small secondary">Your counter is with {{ offer.advertiser.name }}. {{ answerBy(offer) }}.</p>
                }
                @case ('accepted') {
                  <div class="actions">
                    <a class="btn" [routerLink]="['/creator', creatorId(), 'discover', offer.campaignId]">Open the deal</a>
                    <span class="small muted">Upload your video there. It continues like every accepted offer.</span>
                  </div>
                }
                @case ('declined') {
                  <p class="small secondary">
                    {{ offer.declinedBy === 'brand' ? offer.advertiser.name + ' declined your counter' : 'You declined' }}{{ offer.declineReason ? ': “' + offer.declineReason + '”' : '.' }}
                  </p>
                }
                @case ('expired') {
                  <p class="small secondary">It was not answered by {{ offer.answerBy | date }} and has expired.</p>
                }
              }
            </li>
          }
        </ul>
      }
    } @else {
      <div class="skeleton" style="height: 280px" aria-busy="true"></div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .list {
      display: grid;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .offer {
      display: grid;
      gap: 10px;
      padding: 20px;
    }
    .offer.needs {
      border-color: var(--apricot);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
      text-decoration: none;
    }
    .names {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .brief {
      max-width: 760px;
      white-space: pre-wrap;
    }
    .money {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 32px;
      margin: 4px 0 0;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }
    .money > div {
      display: flex;
      flex-direction: column;
      max-width: 280px;
    }
    dt {
      font-size: 12px;
      color: var(--ink-3);
    }
    dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    dd.struck {
      color: var(--ink-3);
      text-decoration: line-through;
    }
    dd.guide {
      font-size: 17px;
    }
    .actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .counter {
      display: flex;
      align-items: flex-end;
      flex-wrap: wrap;
      gap: 12px;
      padding: 14px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    .counter .field {
      width: 180px;
    }
    .counter .grow {
      flex: 1 1 260px;
      width: auto;
    }
    .counter-actions {
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 44px;
    }
    .wide {
      flex-basis: 100%;
    }
    .banner {
      margin-bottom: 12px;
    }
  `,
})
export class DirectPanel {
  private readonly api = inject(DirectApi);
  private readonly live = inject(Live);

  readonly creatorId = input.required<string>();
  /** How many offers wait for this creator's answer, for the tab's count. */
  readonly waiting = output<number>();
  readonly total = output<number>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;

  protected readonly offers = signal<CreatorDirectOffer[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly countering = signal<string | null>(null);
  protected readonly declining = signal<string | null>(null);
  protected readonly counterText = signal('');
  protected readonly counterNote = signal('');
  protected readonly declineReason = signal('');

  private readonly counterMinor = computed(() => parseAmount(this.counterText()));

  constructor() {
    effect(() => {
      this.creatorId();
      untracked(() => {
        this.offers.set(null);
        void this.load();
      });
    });
    onEvent(() => void this.load());
  }

  protected status(offer: CreatorDirectOffer): string {
    switch (offer.status) {
      case 'sent':
        return 'Needs your answer';
      case 'countered':
        return 'Waiting for the brand';
      case 'accepted':
        return 'Accepted';
      case 'declined':
        return 'Declined';
      case 'expired':
        return 'Expired';
      default:
        return 'Withdrawn';
    }
  }

  protected answerBy(offer: CreatorDirectOffer): string {
    return formatClosing(offer.answerBy, this.live.now()).text.replace('Closes in', 'Answer within').replace('Closes', 'Answer by').replace('Closing now', 'Answer due now');
  }

  /** The fee as it was understood, shown before the one counter is sent. */
  protected counterPreview(offer: CreatorDirectOffer): string {
    if (!this.counterText().trim()) return '';
    const minor = this.counterMinor();
    if (minor === null) return 'Enter an amount, for example 450 or 450.50.';
    if (minor === offer.feeMinor) return 'That is their own offer. Enter a different fee, or accept it.';
    if (minor < 100) return 'The smallest fee is 1.';
    return `You will ask for ${formatAmount(minor, 'always')} ${offer.currency}.`;
  }

  protected counterValid(offer: CreatorDirectOffer): boolean {
    const minor = this.counterMinor();
    return minor !== null && minor >= 100 && minor !== offer.feeMinor;
  }

  protected startCounter(offer: CreatorDirectOffer): void {
    // Start from what a campaign would suggest when that is more than the offer, else a step above the offer.
    const start = Math.max(offer.guide?.suggestedMinor ?? 0, Math.round(offer.feeMinor * 1.15));
    this.counterText.set(formatAmount(Math.floor(start / 100) * 100).replaceAll(',', ''));
    this.counterNote.set('');
    this.declining.set(null);
    this.countering.set(offer.id);
  }

  protected accept(offer: CreatorDirectOffer): Promise<void> {
    return this.act(offer, () => this.api.acceptOffer(this.creatorId(), offer.id), `Accepted. You earn ${new MoneyPipe().transform(offer.feeMinor, offer.currency)}. Open the deal to upload your video.`);
  }

  protected sendCounter(event: Event, offer: CreatorDirectOffer): Promise<void> {
    event.preventDefault();
    const minor = this.counterMinor();
    if (minor === null || !this.counterValid(offer)) return Promise.resolve();
    return this.act(offer, () => this.api.counterOffer(this.creatorId(), offer.id, minor, this.counterNote().trim() || undefined), `Your counter is with ${offer.advertiser.name}.`);
  }

  protected sendDecline(event: Event, offer: CreatorDirectOffer): Promise<void> {
    event.preventDefault();
    return this.act(offer, () => this.api.declineOffer(this.creatorId(), offer.id, this.declineReason().trim() || undefined), 'You declined the offer.');
  }

  private async act(offer: CreatorDirectOffer, work: () => Promise<unknown>, done: string): Promise<void> {
    this.busy.set(offer.id);
    this.notice.set(null);
    this.error.set(null);
    try {
      await work();
      this.countering.set(null);
      this.declining.set(null);
      this.declineReason.set('');
      this.notice.set(done);
    } catch (error) {
      this.error.set((error as ApiError).message);
    } finally {
      this.busy.set(null);
      await this.load();
    }
  }

  private async load(): Promise<void> {
    const id = this.creatorId();
    try {
      const offers = await this.api.creatorOffers(id);
      if (id !== this.creatorId()) return;
      // What needs an answer first, then the rest, newest first as the server sends them.
      this.offers.set([...offers].sort((a, b) => Number(b.status === 'sent') - Number(a.status === 'sent')));
      this.waiting.emit(offers.filter((offer) => offer.status === 'sent').length);
      this.total.emit(offers.length);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
