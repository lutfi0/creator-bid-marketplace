import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Currency } from '@bidbrief/domain';
import { describeAdvertiserActivity, type ActivityItem } from '../../core/activity';
import { Api, ApiError } from '../../core/api';
import { AmountPipe, DatePipe, formatAgo, formatMoney, MARKET_LABEL, NumberPipe, PLATFORM_LABEL, TYPE_LABEL } from '../../core/format';
import { Live, onEvent } from '../../core/live';
import type { AdvertiserActivity, AdvertiserCampaignListItem } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { BrioAsk } from '../../ui/brio-ask';
import { Closes } from '../../ui/closes';
import { Guide, type GuideAnswer, type GuideStep } from '../../ui/guide';

/** Where a brand lands: what is running, what came in, what it has cost. */
@Component({
  selector: 'app-advertiser-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, BrioAsk, Closes, Guide, AmountPipe, NumberPipe, DatePipe],
  template: `
    <div class="page">
      <header class="page-head">
        <div class="hello">
          @if (advertiser(); as a) {
            <ui-avatar [name]="a.name" [src]="a.logoUrl" kind="brand" size="large" />
          }
          <div>
            <h1>{{ advertiser()?.name ?? 'Home' }}</h1>
            @if (campaigns(); as list) {
              <p class="lede">{{ summary() }}</p>
            }
          </div>
        </div>
        <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'new-campaign']">New campaign</a>
      </header>

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else if (campaigns(); as list) {
        <ui-brio-ask [advertiserId]="advertiserId()" title="Ask Brio, your creator scout" [asks]="asks()" />

        @if (list.length === 0) {
          <div class="layout">
            <div class="card empty">
              <h3>Post your first campaign</h3>
              <p>
                Say what you want made, who should make it and what a view is worth to you. Matching creators can make an offer as soon as
                you publish, and offers are accepted for you when bidding closes.
              </p>
              <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'new-campaign']">Create a campaign</a>
            </div>
            <aside><ui-guide heading="From brief to posted videos" [steps]="steps()" [answers]="answers" /></aside>
          </div>
        } @else {
          <div class="stats">
            <div class="card stat">
              <span class="label">Open campaigns</span>
              <span class="stat-value num">{{ open().length }}</span>
              <span class="small muted">{{ offersWaiting() }} offer{{ offersWaiting() === 1 ? '' : 's' }} waiting</span>
            </div>
            <div class="card stat">
              <span class="label">Spent</span>
              <span class="stat-value num">{{ spent() }}</span>
              <span class="small muted">across {{ closed().length }} closed campaign{{ closed().length === 1 ? '' : 's' }}</span>
            </div>
            <div class="card stat">
              <span class="label">Offers accepted</span>
              <span class="stat-value num">{{ creators() }}</span>
              <span class="small muted num">{{ views() | num }} expected views</span>
            </div>
          </div>

          <div class="layout">
            <div>
              @if (unpaid().length > 0) {
                <div class="notice unpaid" role="status">
                  <strong>Not paid yet</strong>
                  <ul>
                    @for (campaign of unpaid(); track campaign.id) {
                      <li>
                        <span>{{ campaign.title }}</span>
                        <a class="btn btn-small" [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaign.id, 'pay']">Pay now</a>
                      </li>
                    }
                  </ul>
                </div>
              }
              <div class="section-title">
                <h2>Open campaigns</h2>
                <a class="link" [routerLink]="['/advertiser', advertiserId(), 'campaigns']">All campaigns</a>
              </div>
              @if (open().length > 0) {
                <ul class="card list">
                  @for (campaign of open(); track campaign.id) {
                    <li>
                      <a class="entry" [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaign.id]">
                        <span class="row-text">
                          <strong>{{ campaign.title }}</strong>
                          <span class="small muted">
                            {{ typeLabel[campaign.type] }} · {{ platformLabel[campaign.platform] }} · {{ marketLabel[campaign.market] }}
                          </span>
                        </span>
                        <span class="figure">
                          <span class="label">Offers</span>
                          <span class="value num">{{ campaign.bids }}</span>
                        </span>
                        <span class="figure">
                          <span class="label">Budget</span>
                          <span class="value num">{{ campaign.budgetMinor | amount }} <span class="unit">{{ campaign.currency }}</span></span>
                        </span>
                        <span class="figure wide">
                          <span class="label">Bidding</span>
                          <span class="value"><ui-closes [deadline]="campaign.biddingDeadline" /></span>
                        </span>
                      </a>
                    </li>
                  }
                </ul>
              } @else {
                <div class="card card-pad">
                  <h3>Nothing is open</h3>
                  <p class="small muted">
                    {{ unpaid().length > 0 ? 'A campaign opens when it is paid.' : closed().length > 0 ? 'Every campaign has closed. Results are below.' : 'Publish a campaign to collect offers.' }}
                  </p>
                </div>
              }

              @if (latest().length > 0) {
                <div class="section-title"><h2>Latest results</h2></div>
                <ul class="card list">
                  @for (campaign of latest(); track campaign.id) {
                    <li>
                      <a class="entry" [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaign.id]">
                        <span class="row-text">
                          <strong>{{ campaign.title }}</strong>
                          <span class="small muted">Closed {{ campaign.closedAt | date }} · {{ campaign.bids }} offer{{ campaign.bids === 1 ? '' : 's' }}</span>
                        </span>
                        <span class="figure">
                          <span class="label">Accepted</span>
                          <span class="value num">{{ campaign.result?.winners ?? 0 }}</span>
                        </span>
                        <span class="figure">
                          <span class="label">Spent</span>
                          <span class="value num">{{ campaign.result?.spentMinor ?? 0 | amount }} <span class="unit">{{ campaign.currency }}</span></span>
                        </span>
                        <span class="figure wide">
                          <span class="label">Expected views</span>
                          <span class="value num">{{ campaign.result?.expectedViews ?? 0 | num }}</span>
                        </span>
                      </a>
                    </li>
                  }
                </ul>
              }
            </div>

            <aside>
              <ui-guide heading="From brief to posted videos" [steps]="steps()" [answers]="answers" />
              <div class="section-title"><h2>Recent activity</h2></div>
              <div class="card card-pad">
                @if (activity().length > 0) {
                  <ul class="rows">
                    @for (item of activity(); track item.key) {
                      <li class="row">
                        <ui-avatar [name]="item.name" [src]="picture(item)" [kind]="item.subject.kind" size="small" />
                        <a class="row-text" [routerLink]="item.link">
                          <strong>{{ item.title }}</strong>
                          <span class="small muted">{{ item.body }}</span>
                          <span class="small muted">{{ ago(item.at) }}</span>
                        </a>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="small muted">Offers, results and delivered videos will appear here.</p>
                }
              </div>
            </aside>
          </div>
        }
      } @else {
        <div aria-busy="true">
          <div class="skeleton" style="height: 96px; margin-bottom: 20px"></div>
          <div class="skeleton" style="height: 320px"></div>
        </div>
      }
    </div>
  `,
  styles: `
    .hello {
      display: flex;
      align-items: center;
      gap: 16px;
      min-width: 0;
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1.7fr) minmax(300px, 1fr);
      gap: 24px;
      align-items: start;
    }
    aside {
      min-width: 0;
    }
    .list {
      margin: 0;
      padding: 6px;
      list-style: none;
    }
    .unpaid {
      flex-direction: column;
      margin-bottom: 20px;
    }
    .unpaid ul {
      display: grid;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .unpaid li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .entry {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 70px 120px 150px;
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
    .row {
      align-items: flex-start;
    }
    .row a {
      text-decoration: none;
    }
    .row a:hover strong {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .row strong {
      font-size: 14px;
    }
    .empty .btn {
      margin-top: 16px;
    }
    @media (max-width: 1200px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 560px) {
      .hello ui-avatar {
        display: none;
      }
    }
    @media (max-width: 640px) {
      .entry {
        grid-template-columns: minmax(0, 1fr) 60px;
      }
      .entry .figure:nth-of-type(n + 2) {
        display: none;
      }
    }
  `,
})
export class AdvertiserHomePage {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly live = inject(Live);

  readonly advertiserId = input.required<string>();
  protected readonly advertiser = computed(() => this.session.advertiser(this.advertiserId()));

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;

  protected readonly campaigns = signal<AdvertiserCampaignListItem[] | null>(null);
  private readonly rawActivity = signal<AdvertiserActivity[]>([]);
  protected readonly error = signal<string | null>(null);

  protected readonly open = computed(() =>
    (this.campaigns() ?? []).filter((c) => c.status === 'open').sort((a, b) => a.biddingDeadline.localeCompare(b.biddingDeadline)),
  );
  protected readonly closed = computed(() => (this.campaigns() ?? []).filter((c) => c.status === 'closed'));
  protected readonly unpaid = computed(() => (this.campaigns() ?? []).filter((c) => c.status === 'unpaid'));
  protected readonly latest = computed(() => [...this.closed()].sort((x, y) => (y.closedAt ?? '').localeCompare(x.closedAt ?? '')).slice(0, 5));
  protected readonly offersWaiting = computed(() => this.open().reduce((sum, c) => sum + c.bids, 0));
  protected readonly creators = computed(() => this.closed().reduce((sum, c) => sum + (c.result?.winners ?? 0), 0));
  protected readonly views = computed(() => this.closed().reduce((sum, c) => sum + (c.result?.expectedViews ?? 0), 0));

  protected readonly spent = computed(() => {
    const totals = new Map<Currency, number>();
    for (const c of this.closed()) totals.set(c.currency, (totals.get(c.currency) ?? 0) + (c.result?.spentMinor ?? 0));
    if (totals.size === 0) return formatMoney(0, this.advertiser()?.country === 'US' ? 'USD' : 'EUR');
    return [...totals].map(([currency, minor]) => formatMoney(minor, currency)).join(' + ');
  });

  protected readonly summary = computed(() => {
    const open = this.open().length;
    if ((this.campaigns() ?? []).length === 0) return 'No campaigns yet.';
    const waiting = this.unpaid().length;
    if (open === 0) return waiting ? `${waiting} campaign${waiting === 1 ? ' is' : 's are'} waiting for payment. Nothing is open yet.` : 'No campaign is open right now.';
    return `${open} campaign${open === 1 ? ' is' : 's are'} open, with ${this.offersWaiting()} offer${this.offersWaiting() === 1 ? '' : 's'} so far.`;
  });

  protected readonly activity = computed(() =>
    this.rawActivity()
      .map((item) => describeAdvertiserActivity(item, this.advertiserId(), this.live.now(), this.advertiser()?.name))
      .slice(0, 8),
  );

  protected readonly asks = computed(() => {
    const country = this.advertiser()?.country;
    return [`Rising creators in ${country ? MARKET_LABEL[country] : 'Germany'}`, 'Creators with strong engagement', 'Draft a campaign brief about our new product'];
  });

  protected readonly steps = computed<GuideStep[]>(() => {
    const base = ['/advertiser', this.advertiserId()];
    const list = this.campaigns() ?? [];
    const brand = this.advertiser();
    const delivered = this.rawActivity().some((item) => item.kind === 'video_delivered');
    return [
      {
        title: 'Introduce your brand',
        body: 'A logo and a line about what you make. Creators read it before they decide to make an offer.',
        done: !!brand && (!!brand.logoUrl || !!brand.about),
        link: [...base, 'profile'],
        action: 'Open brand profile',
      },
      {
        title: 'Post a campaign',
        body: 'Three steps: what you want made, who should make it, and your budget and target cost per 1,000 views. A preview shows who matches while you type.',
        done: list.length > 0,
        link: [...base, 'new-campaign'],
        action: 'New campaign',
      },
      {
        title: 'Collect offers',
        body: 'Matching creators name their rate until the deadline. You see a projection of who would be accepted if bidding closed now.',
        done: list.some((campaign) => campaign.bids > 0),
        link: [...base, 'campaigns'],
        action: 'See campaigns',
      },
      {
        title: 'Get your result',
        body: 'At the deadline offers are accepted from the lowest cost per 1,000 views until the budget is used. Unused budget comes back to you.',
        done: list.some((campaign) => (campaign.result?.winners ?? 0) > 0),
        link: [...base, 'campaigns'],
        action: 'See campaigns',
      },
      {
        title: 'Review the videos and see them posted',
        body: 'Each accepted creator uploads their cut for you. Approve it or ask once for a change, then they post it and send the link.',
        done: delivered,
        link: [...base, 'campaigns'],
        action: 'See campaigns',
      },
    ];
  });

  protected readonly answers: GuideAnswer[] = [
    {
      question: 'Which offers are accepted?',
      answer:
        'Offers are ranked by what you pay per 1,000 expected views in your market, with engagement taken into account. The lowest is accepted first, and so on until the budget is used.',
    },
    {
      question: 'What do I pay?',
      answer:
        'Each accepted creator is paid what they offered. The platform fee is added on top, and your cost per 1,000 views is always worked out on the total you pay. What is left of the budget is returned.',
    },
    {
      question: 'Why a minimum number of creators?',
      answer:
        'It spreads your budget: no single creator can be paid more than the budget divided by that number. Several audiences reach more people and carry less risk than one video.',
    },
    {
      question: 'Can creators see my budget?',
      answer: 'No. They see your brief, your target per 1,000 views and a suggested rate worked out for them. A visible budget would pull offers up towards it.',
    },
    {
      question: 'Do I have to pick anyone myself?',
      answer: 'No. A scheduled job closes the campaign at the deadline and applies the rules. Every offer shows whether it was accepted and why.',
    },
  ];

  constructor() {
    effect(() => {
      this.advertiserId();
      const id = this.advertiserId();
      untracked(() => {
        this.campaigns.set(this.api.advertiserCampaigns.peek(id));
        this.rawActivity.set(this.api.advertiserActivity.peek(id) ?? []);
        void this.load();
      });
    });
    onEvent(() => void this.load());
  }

  protected ago(at: string): string {
    return formatAgo(at, this.live.now());
  }

  protected picture(item: ActivityItem): string | null {
    return item.subject.kind === 'brand' ? this.session.brandLogo(item.subject.ref) : this.session.creatorPhoto(item.subject.ref);
  }

  private async load(): Promise<void> {
    const id = this.advertiserId();
    try {
      const [campaigns, activity] = await Promise.all([this.api.advertiserCampaigns(id), this.api.advertiserActivity(id)]);
      if (id !== this.advertiserId()) return;
      this.campaigns.set(campaigns);
      this.rawActivity.set(activity);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
