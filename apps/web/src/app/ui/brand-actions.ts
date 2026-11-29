import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DIRECTION_LABEL, DirectApi, formatChange, type TrendCreator } from '../core/direct';
import { CompactPipe } from '../core/format';
import { Brio } from './brio';
import { FollowButton } from './follow-button';
import { Sparkline } from './sparkline';

/**
 * What a brand can do from a creator's profile, and which way that creator is moving: follow,
 * make a direct offer, have Brio research them, and twelve weeks of followers and views.
 */
@Component({
  selector: 'ui-brand-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FollowButton, Sparkline, Brio, CompactPipe],
  template: `
    <section class="card card-pad" aria-label="Follow, offer and trend">
      <div class="actions">
        <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'direct', 'new', creatorId()]">Make an offer</a>
        <ui-follow-button [advertiserId]="advertiserId()" [creatorId]="creatorId()" [name]="name()" [labelled]="true" />
        <a class="btn btn-quiet research" [routerLink]="['/advertiser', advertiserId(), 'brio']" [queryParams]="{ q: 'Research ' + name() }">
          <ui-brio [size]="24" /> Research this creator
        </a>
      </div>

      @if (trend(); as t) {
        <div class="trend">
          <div class="measure">
            <span class="small muted">Followers, 12 weeks</span>
            <strong class="num">{{ t.followers | compact }}</strong>
            <span class="small num secondary">{{ change(t.trend.followers4w) }} in 4 weeks · {{ change(t.trend.followers12w) }} in 12</span>
            <ui-sparkline [points]="followers()" label="Followers" />
          </div>
          <div class="measure">
            <span class="small muted">Typical views, 12 weeks</span>
            <strong class="num">{{ t.avgViews | compact }}</strong>
            <span class="small num secondary">{{ change(t.trend.views4w) }} in 4 weeks · {{ change(t.trend.views12w) }} in 12</span>
            <ui-sparkline [points]="views()" label="Typical views" />
          </div>
          <div class="verdict">
            <span class="chip" [class.chip-good]="t.trend.direction === 'rising'" [class.chip-bad]="t.trend.direction === 'down'">{{ directionLabel[t.trend.direction] }}</span>
            <p class="small muted">
              @if (t.trend.rising) {
                Followers and views both grew over four weeks, past the {{ percent(t.trend.risingThreshold) }} an account of this size needs to count as rising.
              } @else if (t.trend.points < 5) {
                Not enough history yet to say which way this account is moving.
              } @else {
                Rising would need {{ percent(t.trend.risingThreshold) }} more followers in four weeks, with views growing too.
              }
            </p>
          </div>
        </div>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: 16px;
    }
    .actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .research {
      gap: 8px;
    }
    .trend {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 20px;
      margin-top: 18px;
      padding-top: 18px;
      border-top: 1px solid var(--line);
    }
    .measure {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
    }
    .measure strong {
      font-family: var(--font-display);
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .measure ui-sparkline {
      margin-top: 8px;
    }
    .verdict {
      display: grid;
      gap: 8px;
      align-content: start;
      justify-items: start;
    }
  `,
})
export class BrandActions {
  private readonly api = inject(DirectApi);

  readonly advertiserId = input.required<string>();
  readonly creatorId = input.required<string>();
  readonly name = input.required<string>();

  protected readonly directionLabel = DIRECTION_LABEL;
  protected readonly change = formatChange;
  protected readonly trend = signal<TrendCreator | null>(null);
  protected readonly followers = computed(() => (this.trend()?.series ?? []).map((point) => ({ date: point.date, value: point.followers })));
  protected readonly views = computed(() => (this.trend()?.series ?? []).map((point) => ({ date: point.date, value: point.avgViews })));

  constructor() {
    effect(() => {
      const advertiserId = this.advertiserId();
      const creatorId = this.creatorId();
      untracked(async () => {
        this.trend.set(null);
        try {
          const trend = await this.api.trend(advertiserId, creatorId);
          if (creatorId === this.creatorId()) this.trend.set(trend);
        } catch {
          // The profile is complete without the trend.
        }
      });
    });
  }

  protected percent(fraction: number): string {
    return `${Math.round(fraction * 100)}%`;
  }
}
