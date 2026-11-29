import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { creatorValue, followerTier } from '@bidbrief/domain';
import { CompactPipe, genreLabel, MARKET_LABEL, NumberPipe, PercentPipe, PLATFORM_LABEL } from '../core/format';
import type { Creator } from '../core/models';
import { Avatar } from './avatar';

/** A creator as a brand sees them: who they are, their reach, and how they compare with their peers. */
@Component({
  selector: 'ui-creator-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, CompactPipe, PercentPipe, NumberPipe],
  template: `
    <div class="who">
      <ui-avatar [name]="creator().displayName" [src]="creator().avatarUrl" size="large" />
      <div>
        <strong class="name">{{ creator().displayName }}</strong>
        <span class="small muted block">{{ '@' + creator().handle }} · {{ platformLabel[creator().platform] }}</span>
      </div>
    </div>

    @if (creator().bio; as bio) {
      <p class="bio secondary">{{ bio }}</p>
    }

    <div class="chips genres">
      @for (genre of creator().genres; track genre; let first = $first) {
        <span class="chip" [class.chip-info]="first">{{ genreLabel(genre) }}{{ first ? ' · main' : '' }}</span>
      }
    </div>

    <p class="small muted source">
      @if (creator().figuresSource === 'measured') {
        Views and engagement measured from {{ creator().figuresPostCount }} recent posts.
      } @else {
        Views and engagement are self-reported: too few recent posts to measure.
      }
    </p>

    <dl class="trio">
      <div><dd class="num">{{ creator().followers | compact }}</dd><dt>followers</dt></div>
      <div><dd class="num">{{ creator().engagementRate | percent }}</dd><dt>engagement</dt></div>
      <div><dd class="num">{{ creator().avgViews | compact }}</dd><dt>avg. views</dt></div>
    </dl>

    <dl class="kv">
      <dt>Main audience</dt>
      <dd>{{ marketLabel[creator().audienceCountry] }}, {{ creator().audienceShare | percent: 0 }}</dd>
      <dt>Views per post there</dt>
      <dd class="num">{{ value().expectedViews | num }}</dd>
      <dt>Median engagement, {{ tier() }} followers</dt>
      <dd class="num">{{ value().tierMedianEngagement | percent }}</dd>
      <dt>Engagement factor</dt>
      <dd class="num">× {{ value().qualityFactor.toFixed(2) }}</dd>
    </dl>
  `,
  styles: `
    :host {
      display: block;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .name {
      font-size: 17px;
      font-weight: 600;
    }
    .block {
      display: block;
    }
    .who > div {
      min-width: 0;
    }
    .name {
      display: block;
      overflow-wrap: anywhere;
    }
    .bio {
      margin-top: 14px;
      font-size: 14px;
    }
    .genres {
      margin-top: 14px;
    }
    .source {
      margin-top: 14px;
    }
    .trio {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin: 18px 0;
      padding: 16px 0;
      border-top: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
    }
    .trio > div {
      padding-left: 14px;
      border-left: 1px solid var(--line);
    }
    .trio > div:first-child {
      padding-left: 0;
      border-left: 0;
    }
    .trio dd {
      margin: 0;
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .trio dt {
      font-size: 13px;
      color: var(--ink-3);
    }
  `,
})
export class CreatorSummary {
  readonly creator = input.required<Creator>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly genreLabel = genreLabel;

  protected readonly value = computed(() => creatorValue(this.creator()));
  protected readonly tier = computed(() => followerTier(this.creator().followers).label);
}
