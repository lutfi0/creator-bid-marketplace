import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GENRES, type Genre, type Market, type Platform } from '@bidbrief/domain';
import { CompactPipe, genreLabel, MARKET_LABEL, PercentPipe, PLATFORM_LABEL } from '../../core/format';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { BrioAsk } from '../../ui/brio-ask';
import { FollowButton } from '../../ui/follow-button';
import { Icon } from '../../ui/icon';

type Sort = 'followers' | 'engagement' | 'views' | 'name';
const PAGE = 24;

/** Everyone a campaign could reach: the creators on the marketplace, to browse before writing a brief. */
@Component({
  selector: 'app-creators',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, BrioAsk, FollowButton, Icon, CompactPipe, PercentPipe],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Creators</h1>
          <p class="lede">
            @if (all(); as list) {
              {{ list.length }} creators are on the marketplace. A campaign reaches the ones who meet its requirements.
            }
          </p>
        </div>
        <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'new-campaign']">New campaign</a>
      </header>

      @if (all(); as list) {
        <ui-brio-ask [advertiserId]="advertiserId()" title="Describe who you need and Brio finds them" [asks]="['Beauty creators in Germany under 100K', 'Food creators with strong engagement', 'Who is rising in tech?']" />
        <div class="toolbar card">
          <label class="search-field find">
            <ui-icon name="search" [size]="18" />
            <span class="visually-hidden">Search creators</span>
            <input class="input" type="search" autocomplete="off" placeholder="Search by name, handle or genre" [value]="query()" (input)="query.set($any($event.target).value); shown.set(page)" />
          </label>
          <label class="pick small">
            <span class="muted">Platform</span>
            <select class="select" (change)="platform.set($any($event.target).value || null); shown.set(page)">
              <option value="" [selected]="platform() === null">Any</option>
              @for (p of platforms; track p) {
                <option [value]="p" [selected]="platform() === p">{{ platformLabel[p] }}</option>
              }
            </select>
          </label>
          <label class="pick small">
            <span class="muted">Audience in</span>
            <select class="select" (change)="market.set($any($event.target).value || null); shown.set(page)">
              <option value="" [selected]="market() === null">Anywhere</option>
              @for (m of markets; track m) {
                <option [value]="m" [selected]="market() === m">{{ marketLabel[m] }}</option>
              }
            </select>
          </label>
          <label class="pick small">
            <span class="muted">Sort by</span>
            <select class="select" (change)="sort.set($any($event.target).value)">
              <option value="followers" [selected]="sort() === 'followers'">Followers</option>
              <option value="views" [selected]="sort() === 'views'">Average views</option>
              <option value="engagement" [selected]="sort() === 'engagement'">Engagement</option>
              <option value="name" [selected]="sort() === 'name'">Name</option>
            </select>
          </label>
          <div class="choice-row genres" role="group" aria-label="Genre">
            <label class="choice"><input type="radio" name="genre" [checked]="genre() === null" (change)="genre.set(null); shown.set(page)" />Every genre</label>
            @for (g of genres; track g) {
              <label class="choice"><input type="radio" name="genre" [checked]="genre() === g" (change)="genre.set(g); shown.set(page)" />{{ genreLabel(g) }}</label>
            }
          </div>
        </div>

        @if (visible().length > 0) {
          <p class="small muted count" aria-live="polite">
            {{ visible().length === list.length ? 'Showing all ' + list.length : visible().length + ' of ' + list.length + ' match' }}
            @if (filtered()) {
              · <button class="link" type="button" (click)="reset()">Clear filters</button>
            }
          </p>
          <ul class="grid">
            @for (creator of visible().slice(0, shown()); track creator.id) {
              <li class="tile-host">
                <ui-follow-button class="star" [advertiserId]="advertiserId()" [creatorId]="creator.id" [name]="creator.displayName" />
                <a class="card person" [routerLink]="['/advertiser', advertiserId(), 'creators', creator.id]">
                  <span class="top">
                    <ui-avatar [name]="creator.displayName" [src]="creator.avatarUrl" size="large" />
                    <span class="who">
                      <strong>{{ creator.displayName }}</strong>
                      <span class="small muted">{{ '@' + creator.handle }}</span>
                      <span class="small muted">{{ platformLabel[creator.platform] }} · {{ marketLabel[creator.audienceCountry] }}</span>
                    </span>
                    @if (creator.qualityScore !== null) {
                      <span class="quality num" [title]="'Audience quality ' + creator.qualityScore + ' of 100, measured from ' + creator.figuresPostCount + ' posts'">
                        <strong>{{ creator.qualityScore }}</strong><span class="small muted">quality</span>
                      </span>
                    } @else {
                      <span class="quality" title="Too few recent posts to measure. Figures are the creator’s own.">
                        <span class="small muted">self-reported</span>
                      </span>
                    }
                  </span>
                  <span class="chips">
                    @for (g of creator.genres; track g; let first = $first) {
                      <span class="chip" [class.chip-info]="first">{{ genreLabel(g) }}</span>
                    }
                  </span>
                  <span class="trio">
                    <span><strong class="num">{{ creator.followers | compact }}</strong><span class="small muted">followers</span></span>
                    <span><strong class="num">{{ creator.avgViews | compact }}</strong><span class="small muted">avg. views</span></span>
                    <span><strong class="num">{{ creator.engagementRate | percent }}</strong><span class="small muted">engagement</span></span>
                  </span>
                </a>
              </li>
            }
          </ul>
          @if (visible().length > shown()) {
            <div class="more">
              <button class="btn btn-quiet" type="button" (click)="shown.set(shown() + page)">Show {{ min(page, visible().length - shown()) }} more</button>
            </div>
          }
        } @else {
          <div class="card empty">
            <h3>No creator matches these filters</h3>
            <p>Try another genre or a wider audience.</p>
            <button class="btn btn-quiet" type="button" style="margin-top: 16px" (click)="reset()">Show everyone</button>
          </div>
        }
      } @else {
        <div class="grid" aria-busy="true">
          <div class="skeleton" style="height: 200px"></div>
          <div class="skeleton" style="height: 200px"></div>
          <div class="skeleton" style="height: 200px"></div>
        </div>
      }
    </div>
  `,
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 16px;
      margin-bottom: 14px;
      padding: 14px;
    }
    .find {
      flex: 1 1 260px;
    }
    .pick {
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .pick .select {
      width: auto;
      font-size: 14px;
    }
    .genres {
      flex-basis: 100%;
    }
    .count {
      margin-bottom: 10px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .person {
      display: flex;
      flex-direction: column;
      gap: 14px;
      height: 100%;
      padding: 18px;
      text-decoration: none;
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    .person:hover {
      border-color: var(--line-strong);
    }
    .top {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    /* The star sits on the card, not inside its link. */
    .tile-host {
      position: relative;
    }
    .star {
      position: absolute;
      right: 14px;
      bottom: 78px;
      z-index: 1;
    }
    .who {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .who strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .who strong {
      font-size: 16px;
      font-weight: 600;
    }
    .who {
      flex: 1;
    }
    .quality {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      flex: none;
      align-self: flex-start;
    }
    .quality strong {
      font-family: var(--font-display);
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .trio {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }
    .trio > span {
      display: flex;
      flex-direction: column;
      padding-left: 12px;
      border-left: 1px solid var(--line);
    }
    .trio > span:first-child {
      padding-left: 0;
      border-left: 0;
    }
    .trio strong {
      font-family: var(--font-display);
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .more {
      display: flex;
      justify-content: center;
      margin-top: 20px;
    }
    @media (max-width: 640px) {
      .pick {
        flex: 1 1 100%;
      }
      .pick .select {
        flex: 1;
      }
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class CreatorsPage {
  private readonly session = inject(Session);
  readonly advertiserId = input.required<string>();

  protected readonly page = PAGE;
  protected readonly platforms: Platform[] = ['tiktok', 'instagram'];
  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly genres = GENRES;
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly genreLabel = genreLabel;
  protected readonly min = Math.min;

  protected readonly query = signal('');
  protected readonly platform = signal<Platform | null>(null);
  protected readonly market = signal<Market | null>(null);
  protected readonly genre = signal<Genre | null>(null);
  protected readonly sort = signal<Sort>('followers');
  protected readonly shown = signal(PAGE);

  protected readonly all = computed(() => this.session.identities()?.creators ?? null);
  protected readonly filtered = computed(() => this.query().trim() !== '' || !!this.platform() || !!this.market() || !!this.genre());

  protected readonly visible = computed(() => {
    const words = this.query().toLowerCase().split(/\s+/).filter(Boolean);
    const list = (this.all() ?? []).filter((creator) => {
      if (this.platform() && creator.platform !== this.platform()) return false;
      if (this.market() && creator.audienceCountry !== this.market()) return false;
      if (this.genre() && !creator.genres.includes(this.genre()!)) return false;
      const text = `${creator.displayName} ${creator.handle} ${creator.genres.join(' ')} ${creator.bio ?? ''}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const sort = this.sort();
    return [...list].sort((a, b) =>
      sort === 'name'
        ? a.displayName.localeCompare(b.displayName)
        : sort === 'engagement'
          ? b.engagementRate - a.engagementRate
          : sort === 'views'
            ? b.avgViews - a.avgViews
            : b.followers - a.followers,
    );
  });

  protected reset(): void {
    this.query.set('');
    this.platform.set(null);
    this.market.set(null);
    this.genre.set(null);
    this.shown.set(PAGE);
  }
}
