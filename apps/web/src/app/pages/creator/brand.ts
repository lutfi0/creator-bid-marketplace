import { pageTitle } from '../../core/page-title';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api';
import { DatePipe, MARKET_LABEL, MoneyPipe } from '../../core/format';
import type { BrandProfile, CreatorBidEntry, MatchedCampaign } from '../../core/models';
import { Avatar } from '../../ui/avatar';
import { CampaignCard } from '../../ui/campaign-card';

/** A brand as a creator sees it: who they are, how active they are, and what they have open for you. */
@Component({
  selector: 'app-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, CampaignCard, MoneyPipe, DatePipe],
  template: `
    <div class="page">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a [routerLink]="['/creator', creatorId(), 'discover']">Discover</a>
        <span aria-hidden="true">/</span>
        <span>{{ brand()?.name ?? 'Brand' }}</span>
      </nav>

      @if (error(); as message) {
        <div class="card empty">
          <h1 class="visually-hidden">Brand</h1>
          <h3>{{ missing() ? 'This brand could not be found' : 'This page could not be loaded' }}</h3>
          <p>{{ message }}</p>
          <a class="btn" style="margin-top: 16px" [routerLink]="['/creator', creatorId(), 'discover']">Back to Discover</a>
        </div>
      } @else if (brand(); as b) {
        <header class="card hero">
          <div class="band pattern-accent"></div>
          <div class="hero-body">
            <ui-avatar [name]="b.name" [src]="b.logoUrl" kind="brand" size="xl" />
            <div class="hero-text">
              <h1>{{ b.name }}</h1>
              <p class="secondary">{{ b.about || 'This brand has not written a description yet.' }}</p>
              <p class="small muted">{{ marketLabel[b.country] }} · on BidBrief since {{ b.createdAt | date }}</p>
            </div>
          </div>
          <dl class="facts">
            <div><dd class="num">{{ b.campaignsRun }}</dd><dt>campaign{{ b.campaignsRun === 1 ? '' : 's' }} run</dt></div>
            <div><dd class="num">{{ b.campaignsOpen }}</dd><dt>open now</dt></div>
            <div><dd class="num">{{ b.creatorsPaid }}</dd><dt>offers accepted</dt></div>
            <div><dd class="num">{{ b.videosDelivered }}</dd><dt>videos delivered</dt></div>
          </dl>
        </header>

        <div class="section-title"><h2>Open for you</h2></div>
        @if (open().length > 0) {
          <div class="grid">
            @for (campaign of open(); track campaign.id) {
              <ui-campaign-card [campaign]="campaign" [creatorId]="creatorId()" />
            }
          </div>
        } @else {
          <div class="card card-pad">
            <h3>Nothing from {{ b.name }} fits your profile right now</h3>
            <p class="small muted">
              @if (b.campaignsOpen > 0) {
                They have {{ b.campaignsOpen }} open campaign{{ b.campaignsOpen === 1 ? '' : 's' }}, for another platform, market, genre or size of account.
              } @else {
                They have no open campaign at the moment.
              }
            </p>
          </div>
        }

        @if (history().length > 0) {
          <div class="section-title"><h2>Your history with {{ b.name }}</h2></div>
          <div class="card card-pad"><ul class="rows">
            @for (entry of history(); track entry.bid.id) {
              <li class="row">
                <a class="row-text" [routerLink]="['/creator', creatorId(), 'discover', entry.campaign.id]">
                  <strong>{{ entry.campaign.title }}</strong>
                  <span class="small muted num">Your offer {{ entry.bid.amountMinor | money: entry.campaign.currency }} · {{ (entry.bid.decidedAt ?? entry.bid.placedAt) | date }}</span>
                </a>
                @switch (entry.bid.status) {
                  @case ('won') {
                    <span class="chip chip-good num">+{{ entry.bid.amountMinor | money: entry.campaign.currency }}</span>
                  }
                  @case ('lost') {
                    <span class="chip">Not selected</span>
                  }
                  @default {
                    <span class="chip chip-info">Waiting</span>
                  }
                }
              </li>
            }
          </ul></div>
        }
      } @else {
        <div class="skeleton" style="height: 320px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .hero {
      overflow: hidden;
    }
    .band {
      height: 96px;
      background-color: var(--paper);
    }
    .hero-body {
      display: flex;
      align-items: flex-end;
      gap: 20px;
      padding: 0 24px;
    }
    .hero-body ui-avatar {
      margin-top: -36px;
      box-shadow: 0 0 0 5px var(--surface);
    }
    .hero-text {
      display: grid;
      gap: 4px;
      min-width: 0;
      padding-top: 16px;
    }
    h1 {
      font-size: clamp(26px, 3vw, 32px);
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      margin: 20px 24px 0;
      padding: 18px 0 20px;
      border-top: 1px solid var(--line);
    }
    .facts > div {
      padding-left: 16px;
      border-left: 1px solid var(--line);
    }
    .facts > div:first-child {
      padding-left: 0;
      border-left: 0;
    }
    .facts dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .facts dt {
      font-size: 13px;
      color: var(--ink-3);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 12px;
    }
    .row a {
      text-decoration: none;
    }
    .row a:hover strong {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    @media (max-width: 640px) {
      .hero-body {
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
        padding: 0 16px;
      }
      .facts {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: 14px;
        margin: 16px 16px 0;
      }
      .facts > div:nth-child(odd) {
        padding-left: 0;
        border-left: 0;
      }
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class BrandPage {
  private readonly api = inject(Api);

  readonly creatorId = input.required<string>();
  readonly brandId = input.required<string>();
  protected readonly marketLabel = MARKET_LABEL;

  protected readonly brand = signal<BrandProfile | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly missing = signal(false);
  private readonly campaigns = signal<MatchedCampaign[]>([]);
  private readonly bids = signal<CreatorBidEntry[]>([]);

  protected readonly open = computed(() => this.campaigns().filter((campaign) => campaign.advertiserId === this.brandId()));
  protected readonly history = computed(() => this.bids().filter((entry) => entry.campaign.advertiserId === this.brandId()));

  constructor() {
    pageTitle(() => this.brand()?.name);
    effect(() => {
      const creatorId = this.creatorId();
      const brandId = this.brandId();
      untracked(() => {
        this.brand.set(this.api.brand.peek(brandId));
        this.campaigns.set(this.api.matchedCampaigns.peek(creatorId) ?? []);
        this.bids.set(this.api.creatorBids.peek(creatorId) ?? []);
        void this.load(creatorId, brandId);
      });
    });
  }

  private async load(creatorId: string, brandId: string): Promise<void> {
    try {
      const [brand, campaigns, bids] = await Promise.all([this.api.brand(brandId), this.api.matchedCampaigns(creatorId), this.api.creatorBids(creatorId)]);
      if (brandId !== this.brandId() || creatorId !== this.creatorId()) return;
      this.brand.set(brand);
      this.campaigns.set(campaigns);
      this.bids.set(bids);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
      this.missing.set((error as ApiError).status === 404);
    }
  }
}
