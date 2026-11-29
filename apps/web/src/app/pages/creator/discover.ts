import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CampaignType } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { formatAmount, formatClosing, TYPE_LABEL } from '../../core/format';
import { Live, onEvent } from '../../core/live';
import type { MatchedCampaign } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { CampaignCard } from '../../ui/campaign-card';
import { Icon } from '../../ui/icon';
import { Watermark } from '../../ui/mark';

type Show = 'all' | 'new' | 'offered';
type Sort = 'match' | 'closing' | 'rate' | 'newest';

/** Filters per creator, kept while the app is open, so Back returns to the same list. */
const remembered = new Map<string, { query: string; show: Show; type: CampaignType | null; sort: Sort }>();

/**
 * Every open campaign the creator qualifies for: three picks on top, then the whole list with
 * search, filters and sorting.
 */
@Component({
  selector: 'app-discover',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CampaignCard, Avatar, Icon, Watermark],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Discover</h1>
          @if (campaigns(); as list) {
            <p class="lede">
              @if (list.length === 0) {
                No open campaign fits your profile right now
              } @else {
                {{ list.length }} open campaign{{ list.length === 1 ? '' : 's' }} fit{{ list.length === 1 ? 's' : '' }} your profile, {{ counts().new }} without an offer from you
              }
            </p>
          }
        </div>
      </header>

      @if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else if (campaigns(); as list) {
        @if (list.length === 0) {
          <div class="card empty">
            <h3>Nothing to offer on yet</h3>
            <p>
              Campaigns appear here when your platform, audience country, genres, followers and engagement meet what a brand asked for.
              <a [routerLink]="['/creator', creatorId(), 'profile']">Check your profile</a>, or come back when new campaigns open.
            </p>
          </div>
        } @else {
          @if (picks().length > 0 && !filtered()) {
            <section class="picks" aria-label="Picked for you">
              @for (pick of picks(); track pick.label) {
                <a class="pick" [class.first]="$first" [routerLink]="['/creator', creatorId(), 'discover', pick.campaign.id]">
                  @if ($first) {
                    <ui-watermark [size]="74" />
                  }
                  <span class="eyebrow">{{ pick.label }}</span>
                  <span class="pick-main">
                    <ui-avatar [name]="pick.campaign.advertiserName" [src]="session.brandLogo(pick.campaign.advertiserId)" kind="brand" size="small" />
                    <span class="pick-title">{{ pick.campaign.title }}</span>
                  </span>
                  <span class="pick-fact num">{{ pick.fact }}</span>
                </a>
              }
            </section>
          }

          <div class="toolbar card">
            <label class="search-field find">
              <ui-icon name="search" [size]="18" />
              <span class="visually-hidden">Search campaigns</span>
              <input class="input" type="search" autocomplete="off" placeholder="Search by brand, title or words in the brief" [value]="query()" (input)="query.set($any($event.target).value)" />
            </label>
            <label class="sort small">
              <span class="muted">Sort by</span>
              <select class="select" (change)="sort.set($any($event.target).value)">
                <option value="match" [selected]="sort() === 'match'">Best match</option>
                <option value="closing" [selected]="sort() === 'closing'">Closing first</option>
                <option value="rate" [selected]="sort() === 'rate'">Highest suggested rate</option>
                <option value="newest" [selected]="sort() === 'newest'">Newest</option>
              </select>
            </label>
            <div class="filters">
              <div class="choice-row" role="group" aria-label="Show">
                @for (option of shows; track option.id) {
                  <label class="choice">
                    <input type="radio" name="show" [checked]="show() === option.id" (change)="show.set(option.id)" />{{ option.label }}
                    <span class="n num">{{ counts()[option.id] }}</span>
                  </label>
                }
              </div>
              <span class="rule" aria-hidden="true"></span>
              <div class="choice-row" role="group" aria-label="Type">
                <label class="choice"><input type="radio" name="type" [checked]="type() === null" (change)="type.set(null)" />Every type</label>
                @for (t of types(); track t.id) {
                  <label class="choice">
                    <input type="radio" name="type" [checked]="type() === t.id" (change)="type.set(t.id)" />{{ typeLabel[t.id] }}
                    <span class="n num">{{ t.count }}</span>
                  </label>
                }
              </div>
            </div>
          </div>

          @if (visible().length > 0) {
            <p class="small muted count" aria-live="polite">
              {{ visible().length === list.length ? 'Showing all ' + list.length : 'Showing ' + visible().length + ' of ' + list.length }}
              @if (filtered()) {
                · <button class="link" type="button" (click)="reset()">Clear filters</button>
              }
            </p>
            <ul class="grid">
              @for (campaign of visible(); track campaign.id) {
                <li><ui-campaign-card [campaign]="campaign" [creatorId]="creatorId()" /></li>
              }
            </ul>
          } @else {
            <div class="card empty">
              <h3>No campaign matches these filters</h3>
              <p>Try fewer words, or another type.</p>
              <button class="btn btn-quiet" type="button" style="margin-top: 16px" (click)="reset()">Show everything</button>
            </div>
          }

          <p class="notice notice-plain why">
            <ui-icon name="help" [size]="18" />
            <span>
              You only see campaigns you qualify for: same platform, your main audience in the brand’s market, a shared genre, and enough
              followers and engagement. Campaigns far too small for an account of your size are left out too, because you could only take
              part by offering under your value. <a [routerLink]="['/creator', creatorId(), 'profile']">Review your profile</a>
            </span>
          </p>
        }
      } @else {
        <div class="grid" aria-busy="true">
          <div class="skeleton" style="height: 260px"></div>
          <div class="skeleton" style="height: 260px"></div>
          <div class="skeleton" style="height: 260px"></div>
        </div>
      }
    </div>
  `,
  styles: `
    .picks {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .pick {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px 18px;
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background-color: var(--surface);
      text-decoration: none;
      transition: border-color 0.15s;
    }
    .pick:hover {
      border-color: var(--line-strong);
    }
    .pick.first {
      position: relative;
      overflow: hidden;
    }
    .pick > :not(ui-watermark) {
      position: relative;
      z-index: 1;
    }
    .pick ui-watermark {
      right: -14px;
      bottom: -18px;
      opacity: 0.450;
    }
    .pick.first {
      border-color: var(--night);
      background-color: var(--night);
      color: var(--on-night);
    }
    .pick.first .eyebrow {
      color: var(--lime);
    }
    .pick-main {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .pick-title {
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pick-fact {
      font-size: 13px;
      color: var(--ink-2);
    }
    .pick.first .pick-fact {
      color: rgb(255 255 255 / 78%);
    }
    .toolbar {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 12px 16px;
      align-items: center;
      margin-bottom: 14px;
      padding: 14px;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 14px;
      grid-column: 1 / -1;
    }
    .rule {
      width: 1px;
      height: 22px;
      background: var(--line);
    }
    .n {
      margin-left: 6px;
      opacity: 0.75;
    }
    .sort {
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .sort .select {
      width: auto;
      font-size: 14px;
    }
    .count {
      margin-bottom: 10px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .why {
      margin-top: 20px;
    }
    .why ui-icon {
      margin-top: 1px;
    }
    @media (max-width: 900px) {
      .picks {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 640px) {
      .toolbar {
        grid-template-columns: minmax(0, 1fr);
      }
      .sort .select {
        flex: 1;
      }
      .rule {
        display: none;
      }
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class DiscoverPage {
  private readonly api = inject(Api);
  private readonly live = inject(Live);
  protected readonly session = inject(Session);

  readonly creatorId = input.required<string>();
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly shows: { id: Show; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'new', label: 'No offer yet' },
    { id: 'offered', label: 'Offered' },
  ];

  protected readonly campaigns = signal<MatchedCampaign[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly show = signal<Show>('all');
  protected readonly type = signal<CampaignType | null>(null);
  protected readonly sort = signal<Sort>('match');

  protected readonly filtered = computed(() => this.query().trim() !== '' || this.show() !== 'all' || this.type() !== null);

  protected readonly counts = computed(() => {
    const list = this.campaigns() ?? [];
    const offered = list.filter((campaign) => campaign.ownBid).length;
    return { all: list.length, offered, new: list.length - offered };
  });

  protected readonly types = computed(() => {
    const list = this.campaigns() ?? [];
    return [...new Set(list.map((campaign) => campaign.type))].sort().map((id) => ({ id, count: list.filter((c) => c.type === id).length }));
  });

  /** Three ways in for someone who does not want to read the whole list. */
  protected readonly picks = computed(() => {
    const open = (this.campaigns() ?? []).filter((campaign) => !campaign.ownBid);
    if (open.length < 3) return [];
    const now = this.live.now();
    const best = open[0]!;
    const soonest = [...open].sort((x, y) => x.biddingDeadline.localeCompare(y.biddingDeadline))[0]!;
    const richest = open.filter((c) => c !== best && c !== soonest).sort((x, y) => y.quote.suggestedMinor - x.quote.suggestedMinor)[0];
    const closing = (c: MatchedCampaign) => formatClosing(c.biddingDeadline, now).text;
    return [
      { label: best === soonest ? 'Best match, and closes first' : 'Best match', campaign: best, fact: `${best.match.score} of 100 match · ${closing(best)}` },
      ...(best === soonest ? [] : [{ label: 'Closing soonest', campaign: soonest, fact: closing(soonest) }]),
      ...(richest ? [{ label: 'Highest suggested rate', campaign: richest, fact: `Up to ${formatAmount(richest.quote.rangeHighMinor)} ${richest.currency}` }] : []),
    ];
  });

  protected readonly visible = computed(() => {
    const words = this.query().toLowerCase().split(/\s+/).filter(Boolean);
    const list = (this.campaigns() ?? []).filter((campaign) => {
      if (this.show() !== 'all' && (this.show() === 'offered') !== !!campaign.ownBid) return false;
      if (this.type() !== null && campaign.type !== this.type()) return false;
      const text = `${campaign.title} ${campaign.advertiserName} ${campaign.brief} ${campaign.genres.join(' ')} ${campaign.type}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    if (this.sort() === 'closing') return [...list].sort((a, b) => a.biddingDeadline.localeCompare(b.biddingDeadline));
    if (this.sort() === 'rate') return [...list].sort((a, b) => b.quote.suggestedMinor - a.quote.suggestedMinor);
    if (this.sort() === 'newest') return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list;
  });

  constructor() {
    effect(() => {
      this.creatorId();
      const id = this.creatorId();
      untracked(() => {
        this.campaigns.set(this.api.matchedCampaigns.peek(id));
        const kept = remembered.get(id);
        this.query.set(kept?.query ?? '');
        this.show.set(kept?.show ?? 'all');
        this.type.set(kept?.type ?? null);
        this.sort.set(kept?.sort ?? 'match');
        void this.load();
      });
    });
    effect(() => {
      const filters = { query: this.query(), show: this.show(), type: this.type(), sort: this.sort() };
      untracked(() => remembered.set(this.creatorId(), filters));
    });
    onEvent((event) => {
      if (event.type === 'campaign.created' || event.type === 'campaign.closed' || event.type === 'job.finished') void this.load();
    });
  }

  protected reset(): void {
    this.query.set('');
    this.show.set('all');
    this.type.set(null);
  }

  private async load(): Promise<void> {
    const id = this.creatorId();
    try {
      const campaigns = await this.api.matchedCampaigns(id);
      if (id !== this.creatorId()) return;
      this.campaigns.set(campaigns);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
