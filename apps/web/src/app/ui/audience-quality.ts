import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { AudienceInsights, CommentCategory, QualityLine } from '@bidbrief/domain';
import { formatCompact, formatDate, formatNumber, formatPercent } from '../core/format';
import { Icon } from './icon';
import { MatchRing } from './match-ring';

const LINE_LABEL: Record<QualityLine['part'], string> = {
  reach: 'Reach for the size of the account',
  consistency: 'Steady from post to post',
  conversation: 'What people say in the comments',
  authenticity: 'No sign of inflated engagement',
  sponsored: 'Sponsored posts hold up',
};

const CATEGORY_LABEL: Record<CommentCategory, string> = {
  substantive: 'Say something of substance',
  short: 'Short reactions',
  emoji: 'Emoji only',
  generic: 'Stock phrases',
  spam: 'Self-promotion and tag chains',
  repeat: 'Repeated text',
};

const KIND_LABEL: Record<string, string> = { review: 'Reviews', tutorial: 'Tutorials', lifestyle: 'Everyday', comedy: 'Comedy', music: 'Music', other: 'Other' };

/** Plot area of the views chart, in SVG units. */
const W = 560;
const H = 150;
const TOP = 18;

/**
 * What a creator's recent posts say about their audience: a score with the lines it is made of,
 * typical views with the posts behind them, what the comments are like, and anything that looks
 * inflated. The same view for a brand and for the creator, who also gets advice.
 *
 * It describes posts, not a person, and it says what it is based on.
 */
@Component({
  selector: 'ui-audience-quality',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, MatchRing],
  template: `
    @if (insights(); as x) {
      @if (!x.enough) {
        <div class="not-enough">
          <span class="chip">Self-reported</span>
          <p class="secondary">
            {{ viewer() === 'creator' ? 'Your figures are your own for now.' : 'These figures are the creator’s own.' }}
            {{ x.postCount }} post{{ x.postCount === 1 ? '' : 's' }} in the last {{ x.windowDays }} days; {{ x.minPosts }} are needed to measure views,
            engagement and audience quality.
          </p>
          <p class="small muted">Until then the suggested rate does not include a bonus for engagement, because it cannot be checked.</p>
        </div>
      } @else {
        <div class="head">
          <ui-match-ring [score]="x.score" [size]="64" label="audience quality" />
          <div class="head-text">
            <strong class="score-title">Audience quality {{ x.score }} of 100</strong>
            <span class="small muted">
              Measured from {{ x.postCount }} posts and {{ x.comments.sampled }} sampled comments of the last {{ x.windowDays }} days.
              It describes these posts, not the person, and it does not change the price.
            </span>
          </div>
          <span class="chip" [class.chip-good]="x.confidence.level === 'high'" [class.chip-info]="x.confidence.level !== 'high'">{{ x.confidence.level }} confidence</span>
        </div>
        @if (x.scoreCap !== null) {
          <p class="notice notice-error cap">Two or more serious findings limit the score to {{ x.scoreCap }}, whatever the reach.</p>
        }

        <ul class="sentences">
          @for (sentence of viewer() === 'creator' ? x.advice : x.summary; track sentence) {
            <li>{{ sentence }}</li>
          }
        </ul>

        <ul class="lines">
          @for (line of x.lines; track line.part) {
            <li>
              <span class="line-top">
                <span>{{ lineLabel[line.part] }}</span>
                <span class="num muted">{{ line.points }} / {{ line.max }}</span>
              </span>
              <span class="meter" aria-hidden="true"><span [style.width.%]="(line.points / line.max) * 100"></span></span>
              <span class="small muted">{{ line.note }}</span>
            </li>
          }
        </ul>

        <section aria-labelledby="aq-views">
          <h3 id="aq-views">Views per post</h3>
          <div class="figures">
            <div><span class="big num">{{ compact(x.typicalViews) }}</span><span class="small muted">typical post</span></div>
            <div><span class="big num">{{ compact(x.viewRange.low) }} to {{ compact(x.viewRange.high) }}</span><span class="small muted">half of posts land here</span></div>
            <div><span class="big num">{{ percent(x.viewRate, 0) }}</span><span class="small muted">of followers, usual is {{ percent(x.tierViewRate, 0) }}</span></div>
            <div><span class="big num">{{ percent(x.engagementRate) }}</span><span class="small muted">engagement by views{{ x.engagement.likesEstimated ? ', partly estimated' : '' }}</span></div>
          </div>

          <figure class="chart">
            <svg [attr.viewBox]="'0 0 ' + width + ' ' + (height + 22)" role="img" [attr.aria-label]="chartLabel()" (mouseleave)="hover.set(null)">
              <rect class="band" x="0" [attr.y]="chart().bandY" [attr.width]="width" [attr.height]="chart().bandH" />
              <line class="typical" x1="0" [attr.x2]="width" [attr.y1]="chart().typicalY" [attr.y2]="chart().typicalY" />
              @for (bar of chart().bars; track bar.postId; let i = $index) {
                <g (mouseenter)="hover.set(i)" (focus)="hover.set(i)" (blur)="hover.set(null)" tabindex="0" [attr.aria-label]="bar.label">
                  <rect class="hit" [attr.x]="bar.x - chart().gap / 2" y="0" [attr.width]="bar.w + chart().gap" [attr.height]="height" />
                  <path class="bar" [class.viral]="bar.viral" [class.on]="hover() === i" [attr.d]="bar.path" />
                  @if (bar.viral) {
                    <text class="mark" [attr.x]="bar.x + bar.w / 2" [attr.y]="12" text-anchor="middle">{{ bar.multiple }}×</text>
                  }
                </g>
              }
              <line class="axis" x1="0" [attr.x2]="width" [attr.y1]="height" [attr.y2]="height" />
              <text class="tick" x="0" [attr.y]="height + 16">{{ chart().first }}</text>
              <text class="tick" [attr.x]="width" [attr.y]="height + 16" text-anchor="end">{{ chart().last }}</text>
              <text class="tick strong" [attr.x]="width" [attr.y]="chart().typicalY - 5" text-anchor="end">typical {{ compact(x.typicalViews) }}</text>
            </svg>
            @if (hovered(); as bar) {
              <div class="tip" role="status" [style.left.%]="bar.center">
                <strong class="num">{{ number(bar.views) }} views</strong>
                <span class="small">{{ bar.when }} · {{ kindLabel[bar.kind] }}{{ bar.isSponsored ? ' · sponsored' : '' }}</span>
              </div>
            }
            <figcaption class="small muted">
              One bar per post, oldest on the left. The band is where half of the posts land.
              @if (x.viral.length > 0) {
                {{ x.viral.length === 1 ? 'One post' : x.viral.length + ' posts' }} went viral and {{ x.viral.length === 1 ? 'is' : 'are' }} cut off at the top, marked with how
                many times the usual {{ x.viral.length === 1 ? 'it' : 'they' }} reached. Viral posts are upside: they are left out of what is typical and out of the price.
              }
            </figcaption>
          </figure>
          @for (note of x.engagement.missing; track note) {
            <p class="small muted note">{{ note }}</p>
          }
        </section>

        <section aria-labelledby="aq-comments">
          <h3 id="aq-comments">Comments</h3>
          @if (x.comments.sampled === 0) {
            <p class="small muted">No comments were sampled.</p>
          } @else {
            <ul class="breakdown">
              @for (row of categories(); track row.category) {
                <li>
                  <span class="line-top">
                    <span>{{ row.label }}</span>
                    <span class="num muted">{{ row.count }} of {{ x.comments.sampled }} · {{ percent(row.share, 0) }}</span>
                  </span>
                  <span class="meter" aria-hidden="true"><span [style.width.%]="row.share * 100"></span></span>
                  @if (row.examples.length > 0) {
                    <span class="examples">
                      @for (example of row.examples; track example.text) {
                        <q class="small">{{ example.text }}</q>
                      }
                    </span>
                  }
                </li>
              }
            </ul>
            <p class="small muted note">
              @for (entry of x.comments.byKind; track entry.kind; let last = $last) {
                {{ kindLabel[entry.kind] }}: {{ entry.per1000 }} comments per 1,000 views, {{ entry.per1000 >= entry.expected ? 'at or above' : 'under' }} the {{ entry.expected }} usual for this kind of post{{ last ? '.' : ';' }}
              }
              A funny clip or a song needs fewer comments than a review, and is judged that way.
            </p>
          }
        </section>

        @if (x.sponsored; as s) {
          <section aria-labelledby="aq-sponsored">
            <h3 id="aq-sponsored">Sponsored posts</h3>
            <p class="secondary">
              {{ s.posts }} sponsored posts get {{ percent(s.viewsRatio, 0) }} of the views and {{ percent(s.engagementRatio, 0) }} of the engagement of
              the creator’s other posts.
            </p>
          </section>
        }

        <section aria-labelledby="aq-flags">
          <h3 id="aq-flags">Checks for inflated engagement</h3>
          @if (x.flags.length === 0) {
            <p class="clean"><ui-icon name="check" [size]="18" /> Nothing found: likes fit the views, comments come from different people over time, and no text repeats.</p>
          } @else {
            <ul class="flags">
              @for (flag of x.flags; track flag.code) {
                <li [class.high]="flag.severity === 'high'">
                  <strong>{{ flag.title }}</strong>
                  <span class="small">{{ flag.evidence }}</span>
                </li>
              }
            </ul>
          }
        </section>

        <p class="small muted basis">
          @for (reason of x.confidence.reasons; track reason) {
            {{ reason }}
          }
        </p>
      }
    } @else if (failed()) {
      <p class="small muted">The measurement could not be loaded.</p>
    } @else {
      <div class="skeleton" style="height: 220px" aria-busy="true"></div>
    }
  `,
  styles: `
    /* The label over the bars carries its own background, so it reads wherever it falls. */
    svg text.tick.strong {
      paint-order: stroke;
      stroke: var(--surface);
      stroke-width: 4px;
      stroke-linejoin: round;
    }
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .head-text {
      display: flex;
      flex-direction: column;
      flex: 1 1 240px;
      min-width: 0;
    }
    .score-title {
      font-size: 17px;
      font-weight: 600;
    }
    .chip {
      text-transform: capitalize;
    }
    .cap {
      margin-top: 14px;
    }
    .not-enough {
      display: grid;
      gap: 8px;
      justify-items: start;
    }
    .sentences {
      display: grid;
      gap: 6px;
      margin: 16px 0 0;
      padding: 14px 16px 14px 32px;
      border-radius: var(--radius-control);
      background: var(--fill);
      font-size: 14px;
    }
    .lines,
    .breakdown,
    .flags {
      display: grid;
      gap: 14px;
      margin: 18px 0 0;
      padding: 0;
      list-style: none;
    }
    .lines li,
    .breakdown li {
      display: grid;
      gap: 5px;
    }
    .line-top {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 14px;
    }
    .meter {
      display: block;
      height: 6px;
      border-radius: var(--radius-pill);
      background: var(--fill);
      overflow: hidden;
    }
    .meter span {
      display: block;
      height: 100%;
      border-radius: var(--radius-pill);
      background: var(--ink);
    }
    section {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid var(--line);
    }
    h3 {
      margin-bottom: 12px;
    }
    .figures {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 14px;
    }
    .figures > div {
      display: flex;
      flex-direction: column;
    }
    .big {
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .chart {
      position: relative;
      margin: 18px 0 0;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .band {
      fill: var(--fill);
    }
    .typical {
      stroke: var(--ink);
      stroke-width: 1;
      stroke-dasharray: 3 3;
    }
    .axis {
      stroke: var(--line-strong);
      stroke-width: 1;
    }
    .hit {
      fill: transparent;
    }
    .bar {
      fill: var(--ink-3);
    }
    .bar.viral {
      fill: var(--apricot-ink);
    }
    .bar.on {
      fill: var(--ink);
    }
    g:focus {
      outline: none;
    }
    g:focus-visible .bar {
      stroke: var(--ink);
      stroke-width: 2;
    }
    .tick,
    .mark {
      fill: var(--ink-3);
      font-size: 11px;
      font-family: var(--font);
    }
    .tick.strong,
    .mark {
      fill: var(--ink);
      font-weight: 600;
    }
    .tip {
      position: absolute;
      top: -6px;
      display: flex;
      flex-direction: column;
      padding: 6px 10px;
      border-radius: var(--radius-small);
      background: var(--night);
      color: var(--on-night);
      white-space: nowrap;
      pointer-events: none;
      transform: translate(-50%, -100%);
      z-index: 2;
    }
    figcaption {
      margin-top: 8px;
    }
    .note {
      margin-top: 10px;
    }
    .examples {
      display: grid;
      gap: 3px;
      padding-left: 12px;
      border-left: 2px solid var(--line);
      color: var(--ink-2);
    }
    .clean {
      display: flex;
      gap: 8px;
      font-size: 14px;
      color: var(--ink-2);
    }
    .flags {
      margin-top: 0;
      gap: 10px;
    }
    .flags li {
      display: grid;
      gap: 2px;
      padding: 12px 14px;
      border-radius: var(--radius-control);
      background: var(--apricot-soft);
      color: var(--apricot-ink);
    }
    .flags li.high {
      background: var(--danger-soft);
      color: var(--danger);
    }
    .basis {
      margin-top: 18px;
    }
  `,
})
export class AudienceQuality {
  /** Null while loading. */
  readonly insights = input.required<AudienceInsights | null>();
  /** A brand reads what the figures mean; the creator reads what would raise them. */
  readonly viewer = input<'brand' | 'creator'>('brand');
  /** The figures were asked for and did not arrive. */
  readonly failed = input(false);

  protected readonly lineLabel = LINE_LABEL;
  protected readonly kindLabel = KIND_LABEL;
  protected readonly width = W;
  protected readonly height = H;
  protected readonly compact = formatCompact;
  protected readonly percent = formatPercent;
  protected readonly number = formatNumber;
  protected readonly hover = signal<number | null>(null);

  /**
   * Bars for the posts. The scale ends a little above the highest ordinary post, so a viral post
   * does not flatten the others: it runs to the top with a break and its multiple written on it.
   */
  protected readonly chart = computed(() => {
    const x = this.insights();
    const series = x?.series ?? [];
    const ordinary = series.filter((point) => !point.viral).map((point) => point.views);
    const top = Math.max(1, ...ordinary, x?.viewRange.high ?? 1) * 1.12;
    const y = (views: number): number => H - (Math.min(views, top) / top) * (H - TOP);
    const gap = series.length > 20 ? 3 : 5;
    const w = series.length ? Math.max(4, (W - gap * (series.length - 1)) / series.length) : 0;
    const multiples = new Map((x?.viral ?? []).map((entry) => [entry.postId, entry.multiple]));
    const bars = series.map((point, index) => {
      const left = index * (w + gap);
      const height = point.viral ? H - TOP : Math.max(2, H - y(point.views));
      const r = Math.min(4, w / 2, height);
      const topY = H - height;
      return {
        ...point,
        x: left,
        w,
        // Rounded at the data end, square on the baseline.
        path: `M${left} ${H}V${topY + r}Q${left} ${topY} ${left + r} ${topY}H${left + w - r}Q${left + w} ${topY} ${left + w} ${topY + r}V${H}Z`,
        multiple: multiples.get(point.postId) ?? 0,
        center: ((left + w / 2) / W) * 100,
        when: formatDate(point.postedAt),
        label: `${formatDate(point.postedAt)}: ${formatNumber(point.views)} views${point.viral ? ', viral' : ''}`,
      };
    });
    return {
      bars,
      gap,
      typicalY: y(x?.typicalViews ?? 0),
      bandY: y(x?.viewRange.high ?? 0),
      bandH: Math.max(0, y(x?.viewRange.low ?? 0) - y(x?.viewRange.high ?? 0)),
      first: series[0] ? formatDate(series[0].postedAt) : '',
      last: series.length ? formatDate((series[series.length - 1] as { postedAt: string }).postedAt) : '',
    };
  });

  protected readonly hovered = computed(() => {
    const index = this.hover();
    return index === null ? null : (this.chart().bars[index] ?? null);
  });

  protected readonly chartLabel = computed(() => {
    const x = this.insights();
    return x ? `Views of the last ${x.series.length} posts. Typical: ${formatNumber(x.typicalViews)}. Range: ${formatNumber(x.viewRange.low)} to ${formatNumber(x.viewRange.high)}.` : '';
  });

  protected readonly categories = computed(() => {
    const x = this.insights();
    if (!x || x.comments.sampled === 0) return [];
    return (Object.keys(CATEGORY_LABEL) as CommentCategory[])
      .map((category) => ({
        category,
        label: CATEGORY_LABEL[category],
        count: x.comments.counts[category],
        share: x.comments.counts[category] / x.comments.sampled,
        examples: (x.comments.examples[category] ?? []).slice(0, category === 'substantive' ? 3 : 2),
      }))
      .filter((row) => row.count > 0);
  });
}
