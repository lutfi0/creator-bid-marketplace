import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmountPipe, formatPercent, genreLabel, MARKET_LABEL, MoneyPipe, PLATFORM_LABEL, TYPE_LABEL } from '../core/format';
import type { MatchedCampaign } from '../core/models';
import { Session } from '../core/session';
import { Avatar } from './avatar';
import { Closes } from './closes';
import { MatchRing } from './match-ring';

/**
 * A campaign as a creator meets it: who is asking, what for, why it fits, what it could pay and
 * when it closes. `compact` is the one-line form used in short lists.
 */
@Component({
  selector: 'ui-campaign-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, Closes, MatchRing, MoneyPipe, AmountPipe],
  template: `
    <a class="card campaign" [class.compact]="compact()" [routerLink]="['/creator', creatorId(), 'discover', campaign().id]">
      <span class="top">
        <ui-avatar [name]="campaign().advertiserName" [src]="logo()" kind="brand" />
        <span class="heading">
          <span class="advertiser">{{ campaign().advertiserName }}</span>
          <span class="title">{{ campaign().title }}</span>
        </span>
        <ui-match-ring [score]="campaign().match.score" />
      </span>

      @if (!compact()) {
        <span class="brief secondary">{{ campaign().brief }}</span>
      }

      <span class="chips">
        <span class="chip chip-info">{{ typeLabel[campaign().type] }}</span>
        <span class="chip">{{ platformLabel[campaign().platform] }}</span>
        <span class="chip">{{ marketLabel[campaign().market] }}</span>
        @if (isNew()) {
          <span class="chip chip-line">New</span>
        }
      </span>

      @if (!compact()) {
        <span class="reason small muted">{{ reason() }}</span>
      }

      <span class="foot">
        <span class="figure">
          <span class="label">Suggested rate</span>
          <span class="value num">{{ campaign().quote.rangeLowMinor | amount }} to {{ campaign().quote.rangeHighMinor | amount }} <span class="unit">{{ campaign().currency }}</span></span>
        </span>
        <span class="figure right">
          @if (campaign().ownBid; as bid) {
            <span class="label">Your offer</span>
            <span class="value num offer">{{ bid.amountMinor | money: campaign().currency }}</span>
          } @else {
            <span class="label">Bidding</span>
            <span class="value"><ui-closes [deadline]="campaign().biddingDeadline" /></span>
          }
        </span>
      </span>
    </a>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .campaign {
      display: flex;
      flex-direction: column;
      gap: 12px;
      height: 100%;
      padding: 18px;
      text-decoration: none;
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    .campaign:hover {
      border-color: var(--line-strong);
    }
    .top {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .heading {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .advertiser {
      overflow: hidden;
      font-size: 13px;
      color: var(--ink-2);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .title {
      display: -webkit-box;
      overflow: hidden;
      font-size: 17px;
      line-height: 1.3;
      font-weight: 600;
      letter-spacing: -0.01em;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .brief {
      display: -webkit-box;
      overflow: hidden;
      font-size: 14px;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .reason {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .foot {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px;
      margin-top: auto;
      padding-top: 12px;
      border-top: 1px solid var(--line);
    }
    .figure {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .figure.right {
      align-items: flex-end;
      text-align: right;
    }
    .value {
      font-size: 14px;
      font-weight: 600;
      white-space: nowrap;
    }
    .value .unit {
      font-size: 12px;
    }
    .offer {
      padding: 1px 8px;
      border-radius: var(--radius-pill);
      background: var(--lime);
      color: var(--on-lime);
    }
    .compact {
      gap: 10px;
      padding: 16px;
    }
    @media (max-width: 420px) {
      .foot {
        flex-direction: column;
        align-items: flex-start;
      }
      .figure.right {
        align-items: flex-start;
        text-align: left;
      }
    }
  `,
})
export class CampaignCard {
  private readonly session = inject(Session);

  readonly campaign = input.required<MatchedCampaign>();
  readonly creatorId = input.required<string>();
  readonly compact = input(false);

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;

  protected readonly logo = computed(() => this.session.brandLogo(this.campaign().advertiserId ?? this.campaign().advertiserName));
  /** Posted within the last three days. */
  protected readonly isNew = computed(() => Date.now() - new Date(this.campaign().createdAt).getTime() < 3 * 86_400_000);

  /** One line that says why this campaign is on the creator's list. */
  protected readonly reason = computed(() => matchReason(this.campaign(), this.session.creator(this.creatorId())));
}

export function matchReason(
  campaign: MatchedCampaign,
  creator: { genres: readonly string[]; audienceShare: number } | undefined,
): string {
  const parts: string[] = [];
  const main = creator?.genres[0];
  if (campaign.match.genreFit === 'primary' && main) parts.push(`${genreLabel(main as Parameters<typeof genreLabel>[0])} is your main genre`);
  else if (campaign.match.genreFit === 'secondary') parts.push('Covers one of your genres');
  else parts.push('Open to every genre');
  if (creator) parts.push(`${formatPercent(creator.audienceShare, 0)} of your audience in ${MARKET_LABEL[campaign.market]}`);
  const q = campaign.quote.qualityFactor;
  parts.push(q > 1.02 ? 'engagement above your tier median' : q < 0.98 ? 'engagement below your tier median' : 'engagement at your tier median');
  return parts.join(' · ');
}
