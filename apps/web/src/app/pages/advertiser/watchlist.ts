import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RISING_FOLLOWER_GROWTH, RISING_VIEWS_GROWTH } from '@bidbrief/domain';
import { ApiError } from '../../core/api';
import { DirectApi, type BrandReport, type TrendCreator, type Watchlist } from '../../core/direct';
import { DatePipe, genreLabel, MARKET_LABEL } from '../../core/format';
import { onEvent } from '../../core/live';
import { WatchState } from '../../core/watch';
import { Brio } from '../../ui/brio';
import { CreatorTile } from '../../ui/creator-tile';

type Tab = 'watchlist' | 'reports';

/** The creators a brand follows, who is rising near it, and the reports written about both. */
@Component({
  selector: 'app-watchlist',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CreatorTile, Brio, DatePipe],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Watchlist</h1>
          <p class="lede">Follow the creators you care about. We keep their figures week by week and tell you when someone moves.</p>
        </div>
        <a class="btn btn-quiet" [routerLink]="['/advertiser', advertiserId(), 'creators']">Find creators</a>
      </header>

      <div class="tabs" role="tablist" aria-label="Watchlist">
        <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === 'watchlist'" (click)="tab.set('watchlist')">
          Following<span class="count num">{{ followed().length }}</span>
        </button>
        <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === 'reports'" (click)="tab.set('reports')">
          Reports<span class="count num">{{ reports()?.length ?? 0 }}</span>
        </button>
      </div>

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      }

      @if (tab() === 'watchlist') {
        @if (list()) {
          @if (followed().length === 0) {
            <div class="card empty">
              <h3>You follow nobody yet</h3>
              <p>Press the star on a creator, in the directory or on their profile. They are not told. You get their trend here and in your reports.</p>
              <a class="btn" style="margin-top: 16px" [routerLink]="['/advertiser', advertiserId(), 'creators']">Browse creators</a>
            </div>
          } @else {
            <div class="grid">
              @for (creator of followed(); track creator.id) {
                <ui-creator-tile [advertiserId]="advertiserId()" [creator]="creator" />
              }
            </div>
            <p class="more">
              <a class="link ask" [routerLink]="['/advertiser', advertiserId(), 'brio']" [queryParams]="{ q: 'Find creators similar to ' + followed()[0]!.displayName }">
                <ui-brio [size]="24" /> Find creators similar to {{ followed()[0]!.displayName }}
              </a>
            </p>
          }

          <div class="section-title">
            <h2>Rising near you</h2>
            <span class="small muted">{{ focusText() }}</span>
          </div>
          @if (rising().length > 0) {
            <div class="grid">
              @for (creator of rising(); track creator.id) {
                <ui-creator-tile [advertiserId]="advertiserId()" [creator]="creator" />
              }
            </div>
          } @else {
            <div class="card card-pad">
              <h3>Nobody you do not follow is rising right now</h3>
              <p class="small muted">Checked against the rule below, in the genres and countries you usually work in.</p>
            </div>
          }
          <p class="notice notice-plain rule">
            <span>
              <strong>What "rising" means here.</strong> Over the last four weeks followers grew by at least {{ percent(thresholds.nano) }} for an
              account under 10K, {{ percent(thresholds.micro) }} under 50K, {{ percent(thresholds.mid) }} under 500K, {{ percent(thresholds.macro) }} under 1M
              and {{ percent(thresholds.mega) }} above, <em>and</em> typical views grew by at least {{ percent(viewsGrowth) }}. Followers that arrive without
              views do not count. Figures in this demo are invented.
            </span>
          </p>
        } @else if (!error()) {
          <div class="grid" aria-busy="true">
            <div class="skeleton" style="height: 300px"></div>
            <div class="skeleton" style="height: 300px"></div>
            <div class="skeleton" style="height: 300px"></div>
          </div>
        }
      } @else {
        <div class="report-bar">
          <p class="small secondary">A report is written for you every week. You can also have one written now, from today's figures.</p>
          <button class="btn btn-small" type="button" [disabled]="creating()" (click)="createReport()">{{ creating() ? 'Writing' : 'Create report now' }}</button>
        </div>

        @if (reports(); as all) {
          @if (all.length === 0) {
            <div class="card empty">
              <h3>No report yet</h3>
              <p>The first one is written once you follow someone. Or create one now.</p>
            </div>
          } @else {
            <div class="reports">
              <ol class="index" aria-label="Reports">
                @for (report of all; track report.id) {
                  <li>
                    <button type="button" [class.active]="report.id === shown()?.id" (click)="openId.set(report.id)">
                      <strong>{{ report.createdAt | date }}</strong>
                      <span class="small muted">{{ report.trigger === 'manual' ? 'On request' : 'Weekly' }} · {{ report.content.watchlist.length }} followed</span>
                    </button>
                  </li>
                }
              </ol>

              @if (shown(); as report) {
                <article class="report">
                  <header class="card card-pad summary">
                    <p class="eyebrow">{{ report.periodStart | date }} to {{ report.periodEnd | date }}</p>
                    <h2>{{ report.content.headline }}</h2>
                  </header>

                  <div class="section-title"><h2>Who you follow</h2></div>
                  @if (report.content.watchlist.length > 0) {
                    <div class="grid">
                      @for (creator of report.content.watchlist; track creator.id) {
                        <ui-creator-tile [advertiserId]="advertiserId()" [creator]="creator" [note]="creator.open ? (creator.open.kind === 'direct_offer' ? 'Direct offer open' : 'Offer on your campaign') : null" />
                      }
                    </div>
                  } @else {
                    <div class="card card-pad"><p class="small muted">You were not following anyone when this was written.</p></div>
                  }

                  <div class="section-title"><h2>Rising, and not on your list</h2></div>
                  @if (report.content.rising.length > 0) {
                    <div class="grid">
                      @for (creator of report.content.rising; track creator.id) {
                        <ui-creator-tile [advertiserId]="advertiserId()" [creator]="creator" />
                      }
                    </div>
                  } @else {
                    <div class="card card-pad"><p class="small muted">Nobody was rising in your usual genres that week.</p></div>
                  }
                  <p class="small muted note">
                    Figures are as they were on {{ report.createdAt | date }}. The stars and buttons act on today's accounts.
                  </p>
                </article>
              }
            </div>
          }
        } @else if (!error()) {
          <div class="skeleton" style="height: 320px" aria-busy="true"></div>
        }
      }
    </div>
  `,
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 12px;
    }
    .more {
      margin-top: 14px;
    }
    .ask {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
    }
    .rule {
      margin-top: 16px;
    }
    .report-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .reports {
      display: grid;
      grid-template-columns: 220px minmax(0, 1fr);
      gap: 24px;
      align-items: start;
    }
    .index {
      display: grid;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .index button {
      display: flex;
      flex-direction: column;
      width: 100%;
      padding: 10px 12px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .index button:hover,
    .index button.active {
      background: var(--fill);
    }
    .index strong {
      font-size: 14px;
      font-weight: 600;
    }
    .summary h2 {
      margin-top: 6px;
      font-size: 22px;
      text-wrap: balance;
    }
    .report .section-title:first-of-type {
      margin-top: 28px;
    }
    .note {
      margin-top: 14px;
    }
    @media (max-width: 900px) {
      .reports {
        grid-template-columns: minmax(0, 1fr);
      }
      .index {
        display: flex;
        overflow-x: auto;
        padding-bottom: 4px;
      }
      .index li {
        flex: none;
      }
    }
    @media (max-width: 640px) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class WatchlistPage {
  private readonly api = inject(DirectApi);
  private readonly watch = inject(WatchState);

  readonly advertiserId = input.required<string>();
  /** Set by the route for /watchlist/reports. */
  readonly initialTab = input<Tab | undefined>('watchlist');

  protected readonly thresholds = RISING_FOLLOWER_GROWTH;
  protected readonly viewsGrowth = RISING_VIEWS_GROWTH;

  protected readonly tab = signal<Tab>('watchlist');
  protected readonly list = signal<Watchlist | null>(null);
  protected readonly risingAll = signal<TrendCreator[]>([]);
  private readonly focus = signal<{ genres: string[]; markets: string[]; basedOn: string } | null>(null);
  protected readonly reports = signal<BrandReport[] | null>(null);
  protected readonly openId = signal<string | null>(null);
  protected readonly creating = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The list follows the stars: unfollowing on a tile removes the tile without a reload. */
  protected readonly followed = computed(() => (this.list()?.creators ?? []).filter((creator) => this.watch.ids().has(creator.id)));
  protected readonly rising = computed(() => this.risingAll().filter((creator) => !this.watch.ids().has(creator.id)).slice(0, 6));
  protected readonly shown = computed(() => {
    const all = this.reports() ?? [];
    return all.find((report) => report.id === this.openId()) ?? all[0] ?? null;
  });

  protected readonly focusText = computed(() => {
    const focus = this.focus();
    if (!focus || focus.basedOn === 'none') return 'Across the whole marketplace';
    const genres = focus.genres.map((g) => genreLabel(g as Parameters<typeof genreLabel>[0])).join(', ');
    const markets = focus.markets.map((m) => MARKET_LABEL[m as keyof typeof MARKET_LABEL]).join(', ');
    return `${genres} · ${markets} · from your ${focus.basedOn === 'campaigns' ? 'campaigns' : 'watchlist'}`;
  });

  constructor() {
    effect(() => {
      // The router sets this to undefined on the route that names no tab.
      this.tab.set(this.initialTab() ?? 'watchlist');
    });
    effect(() => {
      const id = this.advertiserId();
      untracked(() => {
        this.list.set(null);
        this.reports.set(null);
        void this.load(id);
      });
    });
    onEvent((event) => {
      if (event.type === 'job.finished') void this.load(this.advertiserId());
    });
  }

  protected percent(fraction: number): string {
    return `${Math.round(fraction * 100)}%`;
  }

  protected async createReport(): Promise<void> {
    this.creating.set(true);
    this.error.set(null);
    try {
      const report = await this.api.createReport(this.advertiserId());
      this.reports.set([report, ...(this.reports() ?? []).filter((other) => other.id !== report.id)]);
      this.openId.set(report.id);
    } catch (error) {
      this.error.set((error as ApiError).message);
    } finally {
      this.creating.set(false);
    }
  }

  private async load(id: string): Promise<void> {
    try {
      const [list, rising, reports] = await Promise.all([this.api.watchlist(id), this.api.rising(id), this.api.reports(id)]);
      if (id !== this.advertiserId()) return;
      await this.watch.ensure(id);
      this.list.set(list);
      this.risingAll.set(rising.creators);
      this.focus.set(rising.focus);
      this.reports.set(reports);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
