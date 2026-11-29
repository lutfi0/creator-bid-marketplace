import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Currency } from '@bidbrief/domain';
import type { DeliveryStage } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { stageWords } from '../../core/delivery';
import { DatePipe, formatMoney, MoneyPipe } from '../../core/format';
import { onEvent } from '../../core/live';
import type { CreatorBidEntry } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { CreatorTax } from '../../ui/creator-tax';

/** What the creator has earned, and where each payment stands. */
@Component({
  selector: 'app-earnings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, MoneyPipe, DatePipe, CreatorTax],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Earnings</h1>
          <p class="lede">What your accepted offers pay, what is released and what is held until the video is posted.</p>
        </div>
      </header>

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else if (won(); as list) {
        <div class="stats">
          <div class="card stat">
            <span class="label">Earned in total</span>
            <span class="stat-value num">{{ total() }}</span>
            <span class="small muted">{{ list.length }} accepted offer{{ list.length === 1 ? '' : 's' }}, net, excl. tax</span>
          </div>
          <div class="card stat">
            <span class="label">Released</span>
            <span class="stat-value num">{{ settled() }}</span>
            <span class="small muted">{{ delivered() }} of {{ list.length }} videos posted</span>
          </div>
          <div class="card stat">
            <span class="label">Held</span>
            <span class="stat-value num">{{ pending() }}</span>
            <span class="small muted">{{ list.length - delivered() > 0 ? 'until ' + (list.length - delivered()) + ' video' + (list.length - delivered() === 1 ? ' is' : 's are') + ' approved and posted' : 'nothing held' }}</span>
          </div>
        </div>

        @if (list.length === 0) {
          <div class="card empty">
            <h3>No earnings yet</h3>
            <p>When a brand accepts your offer, what you earn appears here.</p>
            <a class="btn" [routerLink]="['/creator', creatorId(), 'discover']" style="margin-top: 16px">Find campaigns</a>
          </div>
        } @else {
          <div class="card card-pad table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th class="when">Accepted</th>
                  <th>Delivery</th>
                  <th class="right">Amount</th>
                </tr>
              </thead>
              <tbody>
                @for (entry of list; track entry.bid.id) {
                  <tr>
                    <td>
                      <span class="cell">
                        <ui-avatar [name]="entry.campaign.advertiserName" [src]="session.brandLogo(entry.campaign.advertiserId)" kind="brand" size="small" />
                        <span>
                          <a class="title" [routerLink]="['/creator', creatorId(), 'discover', entry.campaign.id]">{{ entry.campaign.title }}</a>
                          <span class="small muted block">{{ entry.campaign.advertiserName }}</span>
                        </span>
                      </span>
                    </td>
                    <td class="nowrap when">{{ entry.bid.decidedAt | date }}</td>
                    <td>
                      @if (entry.bid.delivery; as delivery) {
                        <a class="chip chip-good action" [routerLink]="['/creator', creatorId(), 'discover', entry.campaign.id, 'delivery']">Released {{ delivery.deliveredAt | date }}</a>
                      } @else if (entry.bid.deliveryStage; as stage) {
                        <a class="chip action" [class.chip-info]="words(stage).yours" [routerLink]="['/creator', creatorId(), 'discover', entry.campaign.id, 'delivery']">
                          {{ words(stage).label }}
                        </a>
                      }
                    </td>
                    <td class="right nowrap num amount">{{ entry.bid.amountMinor | money: entry.campaign.currency }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <ui-creator-tax class="tax" [creatorId]="creatorId()" [payouts]="payouts()" [readOnly]="true" />
          <p class="small muted note">
            Each amount is booked in the ledger as owed to you when the campaign closes and held there. It is released when the approved
            video is posted and its link is in. Payments are simulated in this demo: “released” is a ledger entry, no money moves.
          </p>
        }
      } @else {
        <div class="skeleton" style="height: 280px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .title {
      font-weight: 600;
      text-decoration: none;
    }
    .title:hover {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .block {
      display: block;
    }
    .cell {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 220px;
    }
    .amount {
      font-weight: 600;
    }
    .action {
      text-decoration: none;
    }
    .note {
      max-width: 720px;
      margin-top: 14px;
    }
    @media (max-width: 640px) {
      /* Each payout becomes a block: the campaign and its amount, with the state under them. */
      thead {
        display: none;
      }
      table,
      tbody {
        display: block;
      }
      tbody tr {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-areas:
          'campaign amount'
          'state state';
        gap: 6px 12px;
        padding: 14px 0;
        border-top: 1px solid var(--line);
      }
      tbody tr:first-child {
        border-top: 0;
        padding-top: 0;
      }
      tbody td {
        display: block;
        padding: 0;
        border: 0;
      }
      tbody td:nth-child(1) {
        grid-area: campaign;
      }
      tbody td:last-child {
        grid-area: amount;
      }
      tbody td:nth-child(n + 3):not(:last-child) {
        grid-area: state;
      }
      .when {
        display: none;
      }
      .cell {
        min-width: 0;
      }
      .cell ui-avatar {
        display: none;
      }
    }
  `,
})
export class EarningsPage {
  private readonly api = inject(Api);
  protected readonly session = inject(Session);
  readonly creatorId = input.required<string>();

  private readonly entries = signal<CreatorBidEntry[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly words = (stage: DeliveryStage) => stageWords(stage, 'creator');

  protected readonly won = computed(() => this.entries()?.filter((entry) => entry.bid.status === 'won') ?? null);
  protected readonly delivered = computed(() => (this.won() ?? []).filter((entry) => entry.bid.delivery).length);
  /** Each payout with its currency, for the tax note under the table. */
  protected readonly payouts = computed(() => (this.won() ?? []).map((entry) => ({ title: entry.campaign.title, amountMinor: entry.bid.amountMinor, currency: entry.campaign.currency })));
  protected readonly total = computed(() => this.sum(this.won() ?? []));
  /** Earned on campaigns whose video is in: nothing left to do for these. */
  protected readonly settled = computed(() => this.sum((this.won() ?? []).filter((entry) => entry.bid.delivery)));
  protected readonly pending = computed(() => this.sum((this.won() ?? []).filter((entry) => !entry.bid.delivery)));

  private sum(entries: CreatorBidEntry[]): string {
    const totals = new Map<Currency, number>();
    for (const entry of entries) totals.set(entry.campaign.currency, (totals.get(entry.campaign.currency) ?? 0) + entry.bid.amountMinor);
    if (totals.size === 0) return formatMoney(0, this.session.creator(this.creatorId())?.displayCurrency ?? 'EUR');
    return [...totals].map(([currency, minor]) => formatMoney(minor, currency)).join(' + ');
  }

  constructor() {
    effect(() => {
      this.creatorId();
      const id = this.creatorId();
      untracked(() => {
        this.entries.set(this.api.creatorBids.peek(id));
        void this.load();
      });
    });
    onEvent((event) => {
      if (event.type === 'campaign.closed' || event.type === 'job.finished' || event.type === 'delivery.submitted' || event.type === 'delivery.changed') void this.load();
    });
  }

  private async load(): Promise<void> {
    const id = this.creatorId();
    try {
      const entries = await this.api.creatorBids(id);
      if (id === this.creatorId()) this.entries.set(entries);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
