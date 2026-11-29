import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api';
import { AmountPipe, DatePipe, MARKET_LABEL, PLATFORM_LABEL, TYPE_LABEL } from '../../core/format';
import { onEvent } from '../../core/live';
import type { AdvertiserCampaignListItem } from '../../core/models';
import { Closes } from '../../ui/closes';
import { BrioAsk } from '../../ui/brio-ask';

type Tab = 'open' | 'closed' | 'unpaid';

@Component({
  selector: 'app-campaign-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BrioAsk, Closes, AmountPipe, DatePipe],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Campaigns</h1>
          <p class="lede">Everything you have posted, open and closed.</p>
        </div>
        <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'new-campaign']">New campaign</a>
      </header>

      <ui-brio-ask [advertiserId]="advertiserId()" title="Not sure what to post next?" [asks]="['Draft a campaign brief about our new product', 'Which creators are rising right now?']" />

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else if (campaigns(); as list) {
        @if (list.length === 0) {
          <div class="card empty">
            <h3>No campaigns yet</h3>
            <p>Set a budget, a target cost per 1,000 views and who you want to reach. Matching creators can make an offer as soon as you publish.</p>
            <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'new-campaign']">Create the first campaign</a>
          </div>
        } @else {
          <div class="tabs" role="tablist" aria-label="Campaigns">
            <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === 'open'" (click)="tab.set('open')">
              Open<span class="count num">{{ count('open') }}</span>
            </button>
            <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === 'closed'" (click)="tab.set('closed')">
              Closed<span class="count num">{{ count('closed') }}</span>
            </button>
            @if (count('unpaid') > 0) {
              <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === 'unpaid'" (click)="tab.set('unpaid')">
                Not paid yet<span class="count num">{{ count('unpaid') }}</span>
              </button>
            }
          </div>

          @if (visible().length === 0) {
            <div class="card empty">
              <h3>{{ tab() === 'open' ? 'No open campaigns' : tab() === 'closed' ? 'No closed campaigns yet' : 'Everything is paid' }}</h3>
              <p>{{ tab() === 'open' ? 'Every campaign has closed.' : tab() === 'closed' ? 'Results appear here when bidding closes.' : 'Campaigns waiting for payment appear here.' }}</p>
            </div>
          } @else {
            <ul class="items">
              @for (campaign of visible(); track campaign.id) {
                <li>
                  <a class="card item" [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaign.id].concat(campaign.status === 'unpaid' ? ['pay'] : [])">
                    <span class="main">
                      <span class="title">{{ campaign.title }}</span>
                      <span class="chips">
                        <span class="chip chip-info">{{ typeLabel[campaign.type] }}</span>
                        <span class="chip">{{ platformLabel[campaign.platform] }}</span>
                        <span class="chip">{{ marketLabel[campaign.market] }}</span>
                        @if (campaign.status === 'unpaid') {
                          <span class="chip chip-info">Pay to publish</span>
                        }
                      </span>
                    </span>

                    <span class="figures">
                      <span class="figure">
                        <span class="label">Budget</span>
                        <span class="value num">{{ campaign.budgetMinor | amount }} <span class="unit">{{ campaign.currency }}</span></span>
                      </span>
                      <span class="figure">
                        <span class="label">Offers</span>
                        <span class="value num">{{ campaign.bids }}</span>
                      </span>
                      @if (campaign.result; as result) {
                        <span class="figure">
                          <span class="label">Creators</span>
                          <span class="value num">{{ result.winners }}</span>
                        </span>
                        <span class="figure">
                          <span class="label">Spent</span>
                          <span class="value num">{{ result.spentMinor | amount }} <span class="unit">{{ campaign.currency }}</span></span>
                        </span>
                        <span class="figure">
                          <span class="label">Closed</span>
                          <span class="value">{{ campaign.closedAt | date }}</span>
                        </span>
                      } @else {
                        <span class="figure">
                          <span class="label">Target CPM</span>
                          <span class="value num">{{ campaign.targetCpmMinor | amount: 'always' }}</span>
                        </span>
                        <span class="figure span-2">
                          <span class="label">Bidding</span>
                          <span class="value"><ui-closes [deadline]="campaign.biddingDeadline" /></span>
                        </span>
                      }
                    </span>
                  </a>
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
    .items {
      display: grid;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      padding: 18px 20px;
      text-decoration: none;
      transition: border-color 0.15s;
    }
    .item:hover {
      border-color: var(--line-strong);
    }
    .main {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .title {
      font-size: 17px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .figures {
      display: grid;
      grid-template-columns: 116px 64px 84px 116px 110px;
      flex: none;
    }
    .figure {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding-left: 14px;
      border-left: 1px solid var(--line);
    }
    .figure:first-child {
      padding-left: 0;
      border-left: 0;
    }
    .span-2 {
      grid-column: span 2;
    }
    .value {
      font-size: 15px;
      font-weight: 600;
      white-space: nowrap;
    }
    .value .unit {
      font-size: 12px;
    }
    .empty .btn {
      margin-top: 16px;
    }
    @media (max-width: 1000px) {
      .item {
        flex-direction: column;
        align-items: stretch;
      }
      .figures {
        grid-template-columns: repeat(5, minmax(0, 1fr));
      }
    }
    @media (max-width: 640px) {
      .figures {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: 12px;
      }
      .figure {
        padding-left: 0;
        border-left: 0;
      }
    }
  `,
})
export class CampaignListPage {
  private readonly api = inject(Api);
  readonly advertiserId = input.required<string>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;

  protected readonly campaigns = signal<AdvertiserCampaignListItem[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly tab = signal<Tab>('open');
  private chosen = false;

  protected readonly visible = computed(() => (this.campaigns() ?? []).filter((campaign) => campaign.status === this.tab()));

  constructor() {
    effect(() => {
      this.advertiserId();
      const id = this.advertiserId();
      untracked(() => {
        this.campaigns.set(this.api.advertiserCampaigns.peek(id));
        this.chosen = false;
        void this.load();
      });
    });
    onEvent((event) => {
      if (event.type !== 'campaign.funded') void this.load();
    });
  }

  protected count(tab: Tab): number {
    return (this.campaigns() ?? []).filter((campaign) => campaign.status === tab).length;
  }

  private async load(): Promise<void> {
    const id = this.advertiserId();
    try {
      const campaigns = await this.api.advertiserCampaigns(id);
      if (id !== this.advertiserId()) return;
      this.campaigns.set(campaigns);
      this.error.set(null);
      if (!this.chosen) {
        this.chosen = true;
        const has = (status: Tab) => campaigns.some((campaign) => campaign.status === status);
        this.tab.set(has('open') || campaigns.length === 0 ? 'open' : has('unpaid') ? 'unpaid' : 'closed');
      }
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
