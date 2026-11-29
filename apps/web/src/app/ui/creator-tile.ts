import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Genre, Market, Platform, Trend } from '@bidbrief/domain';
import { DIRECTION_LABEL, formatChange, type SeriesPoint } from '../core/direct';
import { CompactPipe, genreLabel, MARKET_LABEL, MoneyPipe, PercentPipe, PLATFORM_LABEL } from '../core/format';
import type { Currency } from '@bidbrief/domain';
import { Avatar } from './avatar';
import { FollowButton } from './follow-button';
import { Sparkline } from './sparkline';

export interface TileCreator {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  platform: Platform;
  genres: Genre[];
  audienceCountry: Market;
  followers: number;
  avgViews: number;
  engagementRate: number;
  trend: Trend;
  series?: SeriesPoint[];
  fairFee?: { currency: Currency; suggestedMinor: number };
}

/**
 * A creator as a brand weighs them: who they are, their reach, which way they are moving, and the
 * two things a brand does next, follow or make an offer. Used on the watchlist, in reports and in
 * Brio's results, so a creator looks the same wherever they turn up.
 */
@Component({
  selector: 'ui-creator-tile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, FollowButton, Sparkline, CompactPipe, PercentPipe, MoneyPipe],
  template: `
    <article class="card tile">
      <header>
        <a class="who" [routerLink]="['/advertiser', advertiserId(), 'creators', creator().id]">
          <ui-avatar [name]="creator().displayName" [src]="creator().avatarUrl" size="large" />
          <span class="names">
            <strong>{{ creator().displayName }}</strong>
            <span class="small muted">{{ '@' + creator().handle }}</span>
            <span class="small muted">{{ platformLabel[creator().platform] }} · {{ marketLabel[creator().audienceCountry] }}</span>
          </span>
        </a>
        <ui-follow-button [advertiserId]="advertiserId()" [creatorId]="creator().id" [name]="creator().displayName" />
      </header>

      <div class="chips">
        <span class="chip" [class.chip-good]="creator().trend.direction === 'rising'" [class.chip-bad]="creator().trend.direction === 'down'">
          {{ directionLabel[creator().trend.direction] }}
        </span>
        @for (g of creator().genres.slice(0, 3); track g; let first = $first) {
          <span class="chip" [class.chip-info]="first">{{ genreLabel(g) }}</span>
        }
        @if (quality() !== null) {
          <span class="chip" [class.chip-bad]="quality()! < 50">Audience quality {{ quality() }}</span>
        }
        @if (note()) {
          <span class="chip chip-line">{{ note() }}</span>
        }
      </div>

      @if (misses().length > 0) {
        <ul class="misses" aria-label="Where this creator differs from your request">
          @for (miss of misses(); track miss) {
            <li>{{ miss }}</li>
          }
        </ul>
      }

      <dl class="figures">
        <div>
          <dt>Followers</dt>
          <dd class="num">{{ creator().followers | compact }}</dd>
          <span class="small num change" [class.up]="(creator().trend.followers4w ?? 0) > 0" [class.down]="(creator().trend.followers4w ?? 0) < 0">
            {{ change(creator().trend.followers4w) }} <span class="muted">4 wks</span>
          </span>
        </div>
        <div>
          <dt>Typical views</dt>
          <dd class="num">{{ creator().avgViews | compact }}</dd>
          <span class="small num change" [class.up]="(creator().trend.views4w ?? 0) > 0" [class.down]="(creator().trend.views4w ?? 0) < 0">
            {{ change(creator().trend.views4w) }} <span class="muted">4 wks</span>
          </span>
        </div>
        <div>
          <dt>Engagement</dt>
          <dd class="num">{{ creator().engagementRate | percent }}</dd>
          @if (creator().fairFee; as fee) {
            <span class="small num muted">fair fee {{ fee.suggestedMinor | money: fee.currency }}</span>
          }
        </div>
      </dl>

      @if (followerSeries().length > 1) {
        <div class="trend">
          <span class="small muted">Followers, 12 weeks</span>
          <ui-sparkline [points]="followerSeries()" label="Followers" />
        </div>
      }

      <footer>
        <a class="btn btn-small" [routerLink]="['/advertiser', advertiserId(), 'direct', 'new', creator().id]">Make an offer</a>
        <a class="btn btn-small btn-quiet" [routerLink]="['/advertiser', advertiserId(), 'creators', creator().id]">Profile</a>
      </footer>
    </article>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .tile {
      display: flex;
      flex-direction: column;
      gap: 14px;
      height: 100%;
      padding: 18px;
    }
    header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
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
    .names strong,
    .names span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .names strong {
      font-size: 16px;
      font-weight: 600;
    }
    .who:hover strong {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .figures {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin: 0;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }
    .figures > div {
      display: flex;
      flex-direction: column;
      min-width: 0;
      padding-left: 12px;
      border-left: 1px solid var(--line);
    }
    .figures > div:first-child {
      padding-left: 0;
      border-left: 0;
    }
    dt {
      font-size: 12px;
      color: var(--ink-3);
    }
    dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    /* The sign and the words carry the direction; the weight only helps the eye find it. */
    .change.up,
    .change.down {
      font-weight: 600;
    }
    .trend {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .misses {
      display: grid;
      gap: 3px;
      margin: 0;
      padding: 8px 12px;
      border-left: 3px solid var(--apricot);
      background: var(--apricot-soft);
      color: var(--apricot-ink);
      font-size: 13px;
      list-style: none;
    }
    footer {
      display: flex;
      gap: 8px;
      margin-top: auto;
    }
  `,
})
export class CreatorTile {
  readonly advertiserId = input.required<string>();
  readonly creator = input.required<TileCreator>();
  /** A short extra label, for example what is open between the brand and this creator. */
  readonly note = input<string | null>(null);

  protected readonly misses = computed(() => (this.creator() as { misses?: string[] }).misses ?? []);
  protected readonly quality = computed(() => (this.creator() as { qualityScore?: number | null }).qualityScore ?? null);
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly directionLabel = DIRECTION_LABEL;
  protected readonly genreLabel = genreLabel;
  protected readonly change = formatChange;

  protected readonly followerSeries = computed(() => (this.creator().series ?? []).map((point) => ({ date: point.date, value: point.followers })));
}
