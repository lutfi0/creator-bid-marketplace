import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { creatorValue, followerTier, GENRES, type Currency, type Genre, type Market, type Platform } from '@bidbrief/domain';
import { formatNumber, formatPercent, genreLabel, MARKET_LABEL, PLATFORM_LABEL, parseCount, parsePercent } from '../core/format';
import type { Creator, CreatorInput } from '../core/models';
import { Session } from '../core/session';

/** Create or edit a creator profile. Used on the home page and on the profile page. */
@Component({
  selector: 'ui-creator-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="form-grid" (submit)="submit($event)" (input)="clearProblem()" (change)="clearProblem()" novalidate>
      <label class="field">
        <span class="label">Name</span>
        <input class="input" name="displayName" autocomplete="off" [value]="displayName()" (input)="displayName.set(text($event))" required maxlength="80" />
      </label>
      <label class="field">
        <span class="label">Handle</span>
        <input class="input" name="handle" autocomplete="off" spellcheck="false" [value]="handle()" (input)="handle.set(text($event).toLowerCase())" required />
        <span class="hint" [class.error]="fieldErrors()['handle']">{{ fieldErrors()['handle'] ?? 'Lowercase letters, digits, dots or underscores.' }}</span>
      </label>

      <fieldset class="field wide plain">
        <legend class="label">Platform</legend>
        <div class="choice-row">
          @for (p of platforms; track p) {
            <label class="choice"><input type="radio" name="platform" [checked]="platform() === p" (change)="platform.set(p)" />{{ platformLabel[p] }}</label>
          }
        </div>
      </fieldset>

      <fieldset class="field wide plain">
        <legend class="label">Genres, up to three. The first one you pick is your main genre.</legend>
        <div class="choice-row">
          @for (g of allGenres; track g) {
            <label class="choice">
              <input type="checkbox" [checked]="genres().includes(g)" [disabled]="!genres().includes(g) && genres().length >= 3" (change)="toggleGenre(g)" />
              {{ genreLabel(g) }}@if (genres()[0] === g) { <span class="main">&nbsp;· main</span> }
            </label>
          }
        </div>
      </fieldset>

      <label class="field">
        <span class="label">Followers</span>
        <input class="input num" inputmode="numeric" [value]="followers()" (input)="followers.set(text($event))" required />
      </label>
      <label class="field">
        <span class="label">Average views per post</span>
        <input class="input num" inputmode="numeric" [value]="avgViews()" (input)="avgViews.set(text($event))" [readOnly]="measured()" required />
        @if (measured()) {
          <span class="hint">Measured from your last {{ creator()?.figuresPostCount }} posts. <a href="#posts">See posts</a></span>
        }
      </label>
      <label class="field">
        <span class="label">Engagement rate</span>
        <span class="input-affix">
          <input class="input num" inputmode="decimal" [value]="engagement()" (input)="engagement.set(text($event))" [readOnly]="measured()" required />
          <span class="affix">%</span>
        </span>
        <span class="hint">{{ measured() ? 'Measured: interactions divided by views.' : 'Engagements divided by reach.' }}</span>
      </label>
      <label class="field">
        <span class="label">Show amounts in</span>
        <select class="select" [value]="displayCurrency()" (change)="displayCurrency.set($any(text($event)))">
          @for (c of currencies; track c) {
            <option [value]="c" [selected]="displayCurrency() === c">{{ c }}</option>
          }
        </select>
      </label>
      <label class="field">
        <span class="label">Where most of your audience lives</span>
        <select class="select" [value]="audienceCountry()" (change)="audienceCountry.set($any(text($event)))">
          @for (m of markets; track m) {
            <option [value]="m" [selected]="audienceCountry() === m">{{ marketLabel[m] }}</option>
          }
        </select>
      </label>
      <label class="field">
        <span class="label">Share of your audience there</span>
        <span class="input-affix">
          <input class="input num" inputmode="decimal" [value]="share()" (input)="share.set(text($event))" required />
          <span class="affix">%</span>
        </span>
      </label>

      @if (preview(); as p) {
        <p class="notice notice-plain wide">
          Campaigns in {{ marketLabel[audienceCountry()] }} would count {{ p.views }} views per post for you. Your engagement is
          {{ p.relation }} the {{ p.median }} median for {{ platformLabel[platform()] }} creators with {{ p.tier }} followers.
        </p>
      }

      @if (problem(); as message) {
        <p class="notice notice-error wide" role="alert">{{ message }}</p>
      }

      <div class="wide actions">
        <button class="btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving' : submitLabel() }}</button>
        <ng-content />
      </div>
    </form>
  `,
  styles: `
    .plain {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .plain legend {
      padding: 0;
      margin-bottom: 8px;
      font-size: 13px;
      color: var(--ink-2);
    }
    .main {
      opacity: 0.75;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 16px;
    }
  `,
})
export class CreatorForm {
  private readonly session = inject(Session);

  readonly creator = input<Creator | null>(null);
  readonly submitLabel = input('Save profile');
  readonly busy = input(false);
  /** Field errors from the server, keyed by field. */
  readonly fieldErrors = input<Record<string, string>>({});
  readonly error = input<string | null>(null);
  readonly saved = output<CreatorInput>();

  protected readonly platforms: Platform[] = ['tiktok', 'instagram'];
  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly currencies: Currency[] = ['EUR', 'USD'];
  protected readonly allGenres = GENRES;
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly genreLabel = genreLabel;

  protected readonly displayName = signal('');
  protected readonly handle = signal('');
  protected readonly platform = signal<Platform>('tiktok');
  protected readonly genres = signal<Genre[]>([]);
  protected readonly followers = signal('');
  /** True when views and engagement come from the creator's posts and are not theirs to type. */
  protected readonly measured = computed(() => this.creator()?.figuresSource === 'measured');
  protected readonly avgViews = signal('');
  protected readonly engagement = signal('');
  protected readonly audienceCountry = signal<Market>('DE');
  protected readonly share = signal('');
  protected readonly displayCurrency = signal<Currency>('EUR');
  private readonly localError = signal<string | null>(null);

  protected readonly problem = computed(() => this.localError() ?? this.error());

  /** The figures the fields were last filled from, so a save elsewhere does not undo typing. */
  private filledFrom = '';

  constructor() {
    effect(() => {
      const creator = this.creator();
      if (!creator) return;
      const figures = JSON.stringify([
        creator.id,
        creator.displayName,
        creator.handle,
        creator.platform,
        creator.genres,
        creator.followers,
        creator.avgViews,
        creator.engagementRate,
        creator.audienceCountry,
        creator.audienceShare,
        creator.displayCurrency,
      ]);
      if (figures === this.filledFrom) return;
      this.filledFrom = figures;
      this.displayName.set(creator.displayName);
      this.handle.set(creator.handle);
      this.platform.set(creator.platform);
      this.genres.set([...creator.genres]);
      this.followers.set(String(creator.followers));
      this.avgViews.set(String(creator.avgViews));
      this.engagement.set(String(Math.round(creator.engagementRate * 1000) / 10));
      this.audienceCountry.set(creator.audienceCountry);
      this.share.set(String(Math.round(creator.audienceShare * 100)));
      this.displayCurrency.set(creator.displayCurrency);
    });
  }

  /** What the numbers typed so far mean, in the same terms the marketplace uses. */
  protected readonly preview = computed(() => {
    const parsed = this.parse();
    if (!parsed || !this.session.meta()) return null;
    const value = creatorValue(parsed);
    const ratio = parsed.engagementRate / value.tierMedianEngagement;
    return {
      views: formatNumber(value.expectedViews),
      median: formatPercent(value.tierMedianEngagement),
      tier: followerTier(parsed.followers).label,
      relation: ratio > 1.02 ? 'above' : ratio < 0.98 ? 'below' : 'at',
    };
  });

  protected clearProblem(): void {
    this.localError.set(null);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected toggleGenre(genre: Genre): void {
    this.genres.update((list) => (list.includes(genre) ? list.filter((g) => g !== genre) : [...list, genre]));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const parsed = this.parse();
    if (!this.displayName().trim() || !/^[a-z0-9._]{2,30}$/.test(this.handle().trim())) {
      this.localError.set('Enter a name and a handle of 2 to 30 lowercase letters, digits, dots or underscores.');
      return;
    }
    if (!parsed) {
      this.localError.set(this.whatIsWrong());
      return;
    }
    this.localError.set(null);
    this.saved.emit({ ...parsed, handle: this.handle().trim(), displayName: this.displayName().trim(), displayCurrency: this.displayCurrency() });
  }

  /** Names the first thing that cannot be read, with an example of what would be. */
  private whatIsWrong(): string {
    if (this.genres().length === 0) return 'Pick at least one genre.';
    if (parseCount(this.followers()) === null) return 'Followers: enter a number, for example 54000 or 54k.';
    if (parseCount(this.avgViews()) === null) return 'Average views: enter a number, for example 23000 or 23k.';
    if (parsePercent(this.engagement()) === null) return 'Engagement rate: enter a percentage between 0 and 100, for example 8.4.';
    const share = parsePercent(this.share());
    if (share === null || share <= 0) return 'Audience share: enter a percentage above 0 and up to 100, for example 80.';
    return 'Check the figures above.';
  }

  private parse(): Omit<CreatorInput, 'handle' | 'displayName' | 'displayCurrency'> | null {
    const followers = parseCount(this.followers());
    const avgViews = parseCount(this.avgViews());
    const engagement = parsePercent(this.engagement());
    const share = parsePercent(this.share());
    if (followers === null || avgViews === null || engagement === null || share === null) return null;
    if (engagement > 100 || share <= 0 || share > 100 || this.genres().length === 0) return null;
    return {
      platform: this.platform(),
      genres: this.genres(),
      followers,
      avgViews,
      engagementRate: Math.round(engagement * 100) / 10_000,
      audienceCountry: this.audienceCountry(),
      audienceShare: Math.round(share * 10) / 1000,
    };
  }
}
