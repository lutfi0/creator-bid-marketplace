import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError } from '../../core/api';
import { DirectApi, type BrandDirectOffer, type DirectOfferStatus } from '../../core/direct';
import { CompactPipe, DatePipe, formatClosing, MARKET_LABEL, MoneyPipe, PLATFORM_LABEL } from '../../core/format';
import { Live, onEvent } from '../../core/live';
import { Avatar } from '../../ui/avatar';

type Tab = 'open' | 'accepted' | 'closed';

const STATUS_LABEL: Record<DirectOfferStatus, string> = {
  sent: 'Waiting for their answer',
  countered: 'They countered',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};

/** Every offer the brand made to one creator directly, and the answers it still owes. */
@Component({
  selector: 'app-direct-offers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, MoneyPipe, DatePipe, CompactPipe],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Direct offers</h1>
          <p class="lede">For when you already know who should make it. One creator, one brief, one fee: no bidding.</p>
        </div>
        <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'creators']">Choose a creator</a>
      </header>

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else if (offers(); as all) {
        @if (all.length === 0) {
          <div class="card empty">
            <h2 class="as-h3">No direct offers yet</h2>
            <p>
              Open a creator's profile and choose "Make an offer". They can accept, decline, or come back once with another fee. An accepted
              offer continues like any accepted offer: they upload the video, you review it, they post it.
            </p>
            <a class="btn" style="margin-top: 16px" [routerLink]="['/advertiser', advertiserId(), 'creators']">Browse creators</a>
          </div>
        } @else {
          <div class="tabs" role="tablist" aria-label="Direct offers">
            @for (option of tabs; track option.id) {
              <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === option.id" (click)="tab.set(option.id)">
                {{ option.label }}<span class="count num">{{ counts()[option.id] }}</span>
              </button>
            }
          </div>

          @if (notice(); as message) {
            <p class="notice notice-plain banner" role="status">{{ message }}</p>
          }

          @if (visible().length === 0) {
            <div class="card empty">
              <h2 class="as-h3">Nothing here</h2>
              <p>{{ tab() === 'open' ? 'No offer is waiting for an answer.' : tab() === 'accepted' ? 'No offer has been accepted yet.' : 'Declined, expired and withdrawn offers appear here.' }}</p>
            </div>
          } @else {
            <ul class="list">
              @for (offer of visible(); track offer.id) {
                <li class="card offer">
                  <div class="head">
                    <a class="who" [routerLink]="['/advertiser', advertiserId(), 'creators', offer.creator.id]">
                      <ui-avatar [name]="offer.creator.displayName" [src]="offer.creator.avatarUrl" />
                      <span class="names">
                        <strong>{{ offer.creator.displayName }}</strong>
                        <span class="small muted">{{ '@' + offer.creator.handle }} · {{ offer.creator.followers | compact }} followers</span>
                      </span>
                    </a>
                    <span class="chip" [class.chip-info]="offer.status === 'countered'" [class.chip-good]="offer.status === 'accepted'">{{ statusLabel[offer.status] }}</span>
                  </div>

                  <h2 class="as-h3">{{ offer.title }}</h2>
                  <p class="brief secondary">{{ offer.brief }}</p>
                  <p class="small muted">
                    One {{ platformLabel[offer.platform] }} video · audience in {{ marketLabel[offer.market] }} · sent {{ offer.createdAt | date }}
                    @if (offer.status === 'sent' || offer.status === 'countered') {
                      · {{ answerBy(offer) }}
                    }
                  </p>

                  <dl class="money">
                    <div>
                      <dt>Your offer</dt>
                      <dd class="num" [class.struck]="offer.counterMinor !== null">{{ offer.feeMinor | money: offer.currency }}</dd>
                      <span class="small muted num">{{ offer.costMinor | money: offer.currency : 'always' }} with fee</span>
                    </div>
                    @if (offer.counterMinor !== null) {
                      <div>
                        <dt>Their counter</dt>
                        <dd class="num">{{ offer.counterMinor | money: offer.currency }}</dd>
                        <span class="small muted num">{{ offer.counterCostMinor | money: offer.currency : 'always' }} with fee</span>
                      </div>
                    }
                    @if (offer.agreedMinor !== null) {
                      <div>
                        <dt>Agreed</dt>
                        <dd class="num">{{ offer.agreedMinor | money: offer.currency }}</dd>
                        <span class="small muted num">you pay {{ offer.agreedCostMinor | money: offer.currency : 'always' }}</span>
                      </div>
                    }
                  </dl>

                  @if (offer.counterNote) {
                    <blockquote class="note small">“{{ offer.counterNote }}” <span class="muted">{{ offer.creator.displayName }}</span></blockquote>
                  }
                  @if (offer.status === 'declined') {
                    <p class="small secondary">
                      {{ offer.declinedBy === 'creator' ? offer.creator.displayName + ' declined' : 'You declined their counter' }}{{ offer.declineReason ? ': “' + offer.declineReason + '”' : '.' }}
                    </p>
                  }
                  @if (offer.status === 'expired') {
                    <p class="small secondary">Nobody answered by {{ offer.answerBy | date }}. Nothing was charged.</p>
                  }

                  <div class="actions">
                    @switch (offer.status) {
                      @case ('countered') {
                        <button class="btn btn-small" type="button" [disabled]="busy() === offer.id" (click)="confirming.set(offer.id)">Accept {{ offer.counterMinor | money: offer.currency }}</button>
                        <button class="btn btn-small btn-quiet" type="button" [disabled]="busy() === offer.id" (click)="confirmFirst(offer, 'decline')">{{ askedOnce() === offer.id + ':decline' ? 'Yes, decline' : 'Decline' }}</button>
                      }
                      @case ('sent') {
                        <button class="btn btn-small btn-quiet" type="button" [disabled]="busy() === offer.id" (click)="confirmFirst(offer, 'withdraw')">{{ askedOnce() === offer.id + ':withdraw' ? 'Yes, withdraw offer' : 'Withdraw offer' }}</button>
                      }
                      @case ('accepted') {
                        <a class="btn btn-small" [routerLink]="['/advertiser', advertiserId(), 'campaigns', offer.campaignId]">Open the deal</a>
                      }
                      @default {
                        <a class="btn btn-small btn-quiet" [routerLink]="['/advertiser', advertiserId(), 'direct', 'new', offer.creator.id]">Make a new offer</a>
                      }
                    }
                  </div>

                  @if (confirming() === offer.id) {
                    <div class="confirm notice">
                      <div>
                        <strong>Accept and pay {{ offer.counterCostMinor | money: offer.currency : 'always' }}?</strong>
                        <p class="small">
                          That is {{ offer.counterMinor | money: offer.currency }} for {{ offer.creator.displayName }} plus the platform fee. In this demo
                          the amount is reserved at once, without a payment page. On a real marketplace you would confirm a payment here first.
                        </p>
                      </div>
                      <div class="confirm-actions">
                        <button class="btn btn-small" type="button" [disabled]="busy() === offer.id" (click)="act(offer, 'accept')">Accept the counter</button>
                        <button class="link" type="button" (click)="confirming.set(null)">Not now</button>
                      </div>
                    </div>
                  }
                </li>
              }
            </ul>
          }
        }
      } @else {
        <div class="skeleton" style="height: 320px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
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
      display: -webkit-box;
      overflow: hidden;
      max-width: 760px;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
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
    }
    dt {
      font-size: 12px;
      color: var(--ink-3);
    }
    dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    dd.struck {
      color: var(--ink-3);
      text-decoration: line-through;
    }
    .note {
      margin: 0;
      padding: 10px 14px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 4px;
    }
    .confirm {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .confirm-actions {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .banner {
      margin-bottom: 12px;
    }
  `,
})
export class DirectOffersPage {
  private readonly api = inject(DirectApi);
  private readonly live = inject(Live);

  readonly advertiserId = input.required<string>();
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'open', label: 'Open' },
    { id: 'accepted', label: 'Accepted' },
    { id: 'closed', label: 'Closed' },
  ];

  protected readonly offers = signal<BrandDirectOffer[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly tab = signal<Tab>('open');
  protected readonly busy = signal<string | null>(null);
  protected readonly confirming = signal<string | null>(null);
  private chosen = false;

  private readonly groups = computed(() => {
    const all = this.offers() ?? [];
    return {
      // A counter needs the brand, so it comes before the offers that only wait.
      open: all.filter((o) => o.status === 'sent' || o.status === 'countered').sort((a, b) => Number(b.status === 'countered') - Number(a.status === 'countered')),
      accepted: all.filter((o) => o.status === 'accepted'),
      closed: all.filter((o) => o.status === 'declined' || o.status === 'expired' || o.status === 'withdrawn'),
    };
  });
  protected readonly counts = computed(() => ({ open: this.groups().open.length, accepted: this.groups().accepted.length, closed: this.groups().closed.length }));
  protected readonly visible = computed(() => this.groups()[this.tab()]);

  constructor() {
    effect(() => {
      this.advertiserId();
      untracked(() => {
        this.offers.set(null);
        this.chosen = false;
        void this.load();
      });
    });
    onEvent(() => void this.load());
  }

  protected answerBy(offer: BrandDirectOffer): string {
    return formatClosing(offer.answerBy, this.live.now()).text.replace('Closes in', 'answer within').replace('Closes', 'answer by').replace('Closing now', 'answer due now');
  }

  /** Which irreversible button was pressed once and waits for the second press. */
  protected readonly askedOnce = signal<string | null>(null);

  protected confirmFirst(offer: Parameters<typeof this.act>[0], action: 'decline' | 'withdraw'): void {
    const key = `${offer.id}:${action}`;
    if (this.askedOnce() !== key) {
      this.askedOnce.set(key);
      return;
    }
    this.askedOnce.set(null);
    void this.act(offer, action);
  }

  protected async act(offer: BrandDirectOffer, what: 'accept' | 'decline' | 'withdraw'): Promise<void> {
    this.busy.set(offer.id);
    this.notice.set(null);
    try {
      if (what === 'accept') await this.api.acceptCounter(this.advertiserId(), offer.id);
      else if (what === 'decline') await this.api.declineCounter(this.advertiserId(), offer.id);
      else await this.api.withdrawOffer(this.advertiserId(), offer.id);
      this.confirming.set(null);
      this.notice.set(
        what === 'accept'
          ? `The deal with ${offer.creator.displayName} is on. It is under Accepted, and among your campaigns.`
          : what === 'decline'
            ? `You declined ${offer.creator.displayName}'s counter.`
            : 'The offer is withdrawn.',
      );
      await this.load();
      if (what === 'accept') this.tab.set('accepted');
    } catch (error) {
      this.notice.set((error as ApiError).message);
      await this.load();
    } finally {
      this.busy.set(null);
    }
  }

  private async load(): Promise<void> {
    const id = this.advertiserId();
    try {
      const offers = await this.api.brandOffers(id);
      if (id !== this.advertiserId()) return;
      this.offers.set(offers);
      this.error.set(null);
      if (!this.chosen) {
        this.chosen = true;
        const counts = this.counts();
        this.tab.set(counts.open > 0 ? 'open' : counts.accepted > 0 ? 'accepted' : 'open');
      }
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
