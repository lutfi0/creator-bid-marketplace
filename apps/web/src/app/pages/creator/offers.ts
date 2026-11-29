import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { DeliveryStage } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { stageWords } from '../../core/delivery';
import { AmountPipe, DatePipe, LOSS_REASON, MARKET_LABEL, MoneyPipe, PLATFORM_LABEL, TYPE_LABEL } from '../../core/format';
import { onEvent } from '../../core/live';
import type { CreatorBidEntry } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { Closes } from '../../ui/closes';
import { DirectApi } from '../../core/direct';
import { DirectPanel } from './direct-panel';

type Tab = 'active' | 'won' | 'lost' | 'direct';

/** Every offer the creator has made: waiting, accepted, and not selected, each with its reason. */
@Component({
  selector: 'app-offers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, Closes, DirectPanel, MoneyPipe, AmountPipe, DatePipe],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>My offers</h1>
          <p class="lede">What you have offered on, and how each one turned out.</p>
        </div>
        <a class="btn btn-quiet" [routerLink]="['/creator', creatorId(), 'discover']">Find campaigns</a>
      </header>

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else if (entries(); as all) {
        <div class="tabs" role="tablist" aria-label="Offers">
          @for (option of tabs; track option.id) {
            <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === option.id" (click)="tab.set(option.id)">
              {{ option.label }}<span class="count num">{{ counts()[option.id] }}</span>
            </button>
          }
        </div>

        @if (tab() === 'direct') {
          <app-direct-panel [creatorId]="creatorId()" (total)="directCount.set($event)" (waiting)="directWaiting.set($event)" />
        } @else if (visible().length === 0) {
          <div class="card empty">
            @switch (tab()) {
              @case ('active') {
                <h3>No open offers</h3>
                <p>When you make an offer on a campaign, it waits here until bidding closes.</p>
                <a class="btn" [routerLink]="['/creator', creatorId(), 'discover']">Find campaigns</a>
              }
              @case ('won') {
                <h3>No accepted offers yet</h3>
                <p>When a brand accepts your offer, it appears here with what you earn and the next step.</p>
              }
              @default {
                <h3>Nothing here</h3>
                <p>Offers that were not selected appear here, with the reason.</p>
              }
            }
          </div>
        } @else {
          <ul class="card list">
            @for (entry of visible(); track entry.bid.id) {
              <li>
                <a class="entry" [routerLink]="['/creator', creatorId(), 'discover', entry.campaign.id]">
                  <ui-avatar [name]="entry.campaign.advertiserName" [src]="session.brandLogo(entry.campaign.advertiserId)" kind="brand" />
                  <span class="row-text">
                    <strong>{{ entry.campaign.title }}</strong>
                    <span class="small muted">
                      {{ entry.campaign.advertiserName }} · {{ typeLabel[entry.campaign.type] }} · {{ platformLabel[entry.campaign.platform] }} ·
                      {{ marketLabel[entry.campaign.market] }}
                    </span>
                  </span>

                  <span class="figure">
                    <span class="label">{{ entry.bid.status === 'won' ? 'You earn' : 'Your offer' }}</span>
                    <span class="value num">{{ entry.bid.amountMinor | money: entry.campaign.currency }}</span>
                  </span>
                  <span class="figure cpm">
                    <span class="label">Per 1,000 views</span>
                    <span class="value num">
                      {{ entry.bid.adjustedCpm | amount: 'always' }}
                      <span class="unit">of {{ entry.campaign.targetCpmMinor | amount: 'always' }} target</span>
                    </span>
                  </span>

                  <span class="state small">
                    @switch (entry.bid.status) {
                      @case ('won') {
                        @if (entry.bid.delivery) {
                          <span class="chip chip-good">Done</span>
                          <span class="muted">Posted {{ entry.bid.delivery.deliveredAt | date }}, payout released</span>
                        } @else if (entry.bid.deliveryStage; as stage) {
                          <span class="chip" [class.chip-info]="words(stage).yours">{{ words(stage).label }}</span>
                          <span class="muted">{{ words(stage).yours ? 'Finish by ' : 'Payout held · due ' }}{{ entry.bid.deliverBy | date }}</span>
                        }
                      }
                      @case ('lost') {
                        <span class="chip">Not selected</span>
                        <span class="muted">{{ entry.bid.lossReason ? lossReason[entry.bid.lossReason] : '' }}</span>
                      }
                      @default {
                        <span class="chip">Waiting</span>
                        <span class="muted"><ui-closes [deadline]="entry.campaign.biddingDeadline" /></span>
                      }
                    }
                  </span>
                </a>
              </li>
            }
          </ul>
          <p class="small muted note cpm-note">
            “Per 1,000 views” is what the brand pays for your views in its market, fee included and adjusted for engagement. Offers are
            accepted from the lowest figure upwards until the campaign’s budget is used.
          </p>
        }
      } @else {
        <div class="skeleton" style="height: 280px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .list {
      margin: 0;
      padding: 6px;
      list-style: none;
    }
    .entry {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) 120px 190px 200px;
      align-items: center;
      gap: 16px;
      padding: 14px;
      border-radius: var(--radius-control);
      text-decoration: none;
    }
    .entry:hover {
      background: var(--paper);
    }
    li + li .entry {
      border-top: 1px solid var(--line);
      border-top-left-radius: 0;
      border-top-right-radius: 0;
    }
    .figure {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .value {
      font-weight: 600;
      white-space: nowrap;
    }
    .value .unit {
      font-size: 12px;
    }
    .state {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
    }
    .note {
      max-width: 720px;
      margin-top: 14px;
    }
    .empty .btn {
      margin-top: 16px;
    }
    @media (max-width: 1100px) {
      .entry {
        grid-template-columns: auto minmax(0, 1fr) 110px;
        row-gap: 10px;
      }
      .entry .figure.cpm,
      .cpm-note {
        display: none;
      }
      .state {
        grid-column: 2 / -1;
        flex-direction: row;
        align-items: center;
        gap: 10px;
      }
    }
  `,
})
export class OffersPage {
  private readonly api = inject(Api);
  protected readonly session = inject(Session);
  readonly creatorId = input.required<string>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly lossReason = LOSS_REASON;
  protected readonly words = (stage: DeliveryStage) => stageWords(stage, 'creator');
  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'active', label: 'Waiting' },
    { id: 'won', label: 'Accepted' },
    { id: 'lost', label: 'Not selected' },
    { id: 'direct', label: 'Direct' },
  ];

  protected readonly entries = signal<CreatorBidEntry[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly tab = signal<Tab>('active');
  /** Set by the route for /offers/direct, where a notification about a direct offer leads. */
  readonly initialTab = input<Tab>();
  private readonly direct = inject(DirectApi);
  protected readonly directCount = signal(0);
  protected readonly directWaiting = signal(0);
  private chosen = false;

  protected readonly counts = computed(() => {
    const list = this.entries() ?? [];
    return {
      active: list.filter((e) => e.bid.status === 'pending').length,
      won: list.filter((e) => e.bid.status === 'won').length,
      lost: list.filter((e) => e.bid.status === 'lost').length,
      direct: this.directCount(),
    };
  });

  protected readonly visible = computed(() => {
    const status = this.tab() === 'active' ? 'pending' : this.tab();
    return (this.entries() ?? []).filter((entry) => entry.bid.status === status);
  });

  constructor() {
    effect(() => {
      this.creatorId();
      const id = this.creatorId();
      untracked(() => {
        this.entries.set(this.api.creatorBids.peek(id));
        this.chosen = false;
        void this.load();
      });
    });
    onEvent((event) => {
      if (event.type === 'campaign.closed' || event.type === 'job.finished' || event.type === 'delivery.submitted' || event.type === 'delivery.changed') void this.load();
    });
  }

  /** How many direct offers there are, for the tab's count before the tab is opened. */
  private async loadDirect(): Promise<void> {
    const id = this.creatorId();
    try {
      const offers = await this.direct.creatorOffers(id);
      if (id !== this.creatorId()) return;
      this.directCount.set(offers.length);
      this.directWaiting.set(offers.filter((offer) => offer.status === 'sent').length);
    } catch {
      // The tab still opens; its own panel reports what went wrong.
    }
  }

  private async load(): Promise<void> {
    const id = this.creatorId();
    void this.loadDirect();
    try {
      const entries = await this.api.creatorBids(id);
      if (id !== this.creatorId()) return;
      this.entries.set(entries);
      this.error.set(null);
      // Open on the tab that has something to do: an accepted offer waiting for its video comes first.
      if (!this.chosen) {
        this.chosen = true;
        const counts = this.counts();
        const waitingVideo = entries.some((e) => e.bid.status === 'won' && !!e.bid.deliveryStage && stageWords(e.bid.deliveryStage, 'creator').yours);
        if (this.initialTab() === 'direct') {
          this.tab.set('direct');
          return;
        }
        this.tab.set(waitingVideo ? 'won' : counts.active > 0 ? 'active' : counts.won > 0 ? 'won' : counts.lost > 0 ? 'lost' : 'active');
      }
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
