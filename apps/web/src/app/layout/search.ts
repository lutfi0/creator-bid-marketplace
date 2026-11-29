import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Api } from '../core/api';
import { formatCompact, genreLabel, MARKET_LABEL, PLATFORM_LABEL, TYPE_LABEL } from '../core/format';
import { Session, type Role } from '../core/session';
import { Avatar } from '../ui/avatar';
import { Icon, type IconName } from '../ui/icon';
import { Brio } from '../ui/brio';

interface Result {
  group: 'Pages' | 'Campaigns' | 'Brands' | 'Creators' | 'Brio';
  title: string;
  detail: string;
  link: unknown[];
  /** Carried in the address, for example the request handed to Brio. */
  query?: Record<string, string>;
  /** Text the query is matched against, lower case. */
  text: string;
  icon?: IconName;
  picture?: { name: string; src: string | null; kind: 'brand' | 'person' };
}

const GROUP_ORDER: Result['group'][] = ['Campaigns', 'Brands', 'Creators', 'Pages', 'Brio'];

/**
 * Search in the top bar: campaigns, the people on the other side, and the pages of the app.
 * It searches what the account may already see, in the browser, so it answers as you type.
 */
@Component({
  selector: 'app-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, Icon, Brio],
  host: { '(document:keydown)': 'shortcut($event)', '(document:click)': 'outside($event)', '(focusout)': 'left($event)' },
  template: `
    <div class="box" [class.open]="open()">
      <label class="search-field">
        <ui-icon name="search" [size]="18" />
        <span class="visually-hidden">Search</span>
        <input
          #field
          class="input"
          type="search"
          autocomplete="off"
          spellcheck="false"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="search-results"
          [attr.aria-expanded]="open()"
          [attr.aria-activedescendant]="open() && active() ? 'search-option-' + flat().indexOf(active()!) : null"
          [placeholder]="role() === 'creator' ? 'Search campaigns, brands, pages' : 'Search campaigns, creators, pages'"
          [value]="query()"
          (focus)="focus()"
          (input)="type($any($event.target).value)"
          (keydown)="key($event)"
        />
        <kbd aria-hidden="true">/</kbd>
      </label>

      @if (open()) {
        <div id="search-results" class="results card" role="listbox">
          @for (group of grouped(); track group.name) {
            <p class="eyebrow group">{{ group.name }}</p>
            @for (item of group.items; track item.link.join('/')) {
              <button type="button" role="option" tabindex="-1" [id]="'search-option-' + flat().indexOf(item)" class="result" [class.active]="item === active()" [attr.aria-selected]="item === active()" (mouseenter)="index.set(flat().indexOf(item))" (click)="go(item)">
                @if (item.picture; as p) {
                  <ui-avatar [name]="p.name" [src]="p.src" [kind]="p.kind" size="small" />
                } @else {
                  @if (item.icon === 'spark') {
                    <!-- Brio's own entries carry its face. -->
                    <ui-brio class="glyph-brio" [size]="32" />
                  } @else {
                    <span class="glyph"><ui-icon [name]="item.icon ?? 'arrow-right'" [size]="16" /></span>
                  }
                }
                <span class="text">
                  <strong>{{ item.title }}</strong>
                  <span class="small muted">{{ item.detail }}</span>
                </span>
              </button>
            }
          } @empty {
            <p class="none small muted">Nothing matches “{{ query() }}”. Try a brand, a campaign title or a genre.</p>
          }
          <p class="visually-hidden" role="status">{{ flat().length }} result{{ flat().length === 1 ? '' : 's' }}</p>
          <p class="hint small muted" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> to move <kbd>Enter</kbd> to open <kbd>Esc</kbd> to close</p>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      flex: 1;
      max-width: 440px;
    }
    .box {
      position: relative;
    }
    .input {
      min-height: 40px;
      padding-top: 8px;
      padding-bottom: 8px;
      padding-right: 40px;
      border-color: var(--line);
      font-size: 14px;
    }
    .input::-webkit-search-cancel-button {
      display: none;
    }
    kbd {
      display: inline-grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-control);
      background: var(--paper);
      color: var(--ink-3);
      font: inherit;
      font-size: 11px;
    }
    .search-field > kbd {
      position: absolute;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      pointer-events: none;
    }
    .box.open .search-field > kbd {
      display: none;
    }
    .results {
      position: absolute;
      left: 0;
      top: calc(100% + 8px);
      z-index: 30;
      width: max(100%, 420px);
      max-width: calc(100vw - 24px);
      max-height: min(70vh, 520px);
      padding: 8px;
      overflow-y: auto;
      overscroll-behavior: contain;
      box-shadow: var(--shadow-pop);
    }
    .group {
      padding: 10px 10px 4px;
    }
    .result {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 8px 10px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .result.active {
      background: var(--fill);
    }
    .glyph {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: var(--radius-control);
      background: var(--fill);
      color: var(--ink-2);
    }
    .result.active .glyph {
      background: var(--surface);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .text strong,
    .text span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .text strong {
      font-size: 14px;
      font-weight: 600;
    }
    .none {
      padding: 18px 10px;
      overflow-wrap: anywhere;
    }
    .hint {
      display: flex;
      align-items: center;
      gap: 5px;
      margin-top: 6px;
      padding: 10px 10px 4px;
      border-top: 1px solid var(--line);
    }
    .hint kbd:not(:first-child) {
      margin-left: 8px;
    }
    .hint kbd:nth-child(2) {
      margin-left: 0;
    }
    @media (max-width: 900px) {
      :host {
        max-width: none;
      }
      .search-field > kbd,
      .hint {
        display: none;
      }
      .results {
        position: fixed;
        left: 12px;
        right: 12px;
        top: 62px;
        width: auto;
      }
    }
  `,
})
export class Search {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  readonly role = input.required<Role>();
  readonly accountId = input.required<string>();

  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly index = signal(0);
  /** Campaigns of this account, fetched the first time the field is used. */
  private readonly campaigns = signal<Result[]>([]);

  private readonly base = computed(() => [this.role() === 'creator' ? '/creator' : '/advertiser', this.accountId()]);

  private readonly pages = computed<Result[]>(() => {
    const page = (title: string, path: string, detail: string, icon: IconName, extra = ''): Result => ({
      group: 'Pages',
      title,
      detail,
      icon,
      link: [...this.base(), ...path.split('/')],
      text: `${title} ${detail} ${extra}`.toLowerCase(),
    });
    return this.role() === 'creator'
      ? [
          page('Home', 'home', 'What needs you and what fits you', 'home', 'start dashboard guide help'),
          page('Discover', 'discover', 'Open campaigns that fit your profile', 'discover', 'browse find campaigns briefs'),
          page('My offers', 'offers', 'Waiting, accepted and not selected', 'offers', 'bids rates'),
          page('Earnings', 'earnings', 'What you earned and videos still due', 'earnings', 'money payments payout paid'),
          page('Profile', 'profile', 'Your photo, figures and how brands see you', 'profile', 'settings account picture followers'),
        ]
      : [
          page('Home', 'home', 'What is running and what came in', 'home', 'start dashboard guide help'),
          page('Campaigns', 'campaigns', 'Everything you have posted', 'campaigns', 'briefs results'),
          page('New campaign', 'new-campaign', 'Brief, audience, budget and price', 'plus', 'create post brief'),
          page('Creators', 'creators', 'Everyone on the marketplace', 'users', 'browse directory people influencers'),
          page('Brand profile', 'profile', 'Your logo and what creators read about you', 'building', 'settings account logo'),
          page('Direct offers', 'direct', 'Offers you made to one creator', 'send', 'private deal counter'),
          page('Watchlist', 'watchlist', 'Creators you follow, who is rising, and your reports', 'star', 'following trend report growth'),
          page('Brio', 'brio', 'Find, compare and research creators, draft offers and briefs', 'spark', 'assistant help ask research'),
        ];
  });

  private readonly people = computed<Result[]>(() => {
    const identities = this.session.identities();
    if (!identities) return [];
    if (this.role() === 'creator') {
      return identities.advertisers.map((brand) => ({
        group: 'Brands' as const,
        title: brand.name,
        detail: brand.about || MARKET_LABEL[brand.country],
        link: [...this.base(), 'brands', brand.id],
        text: `${brand.name} ${brand.about ?? ''} ${MARKET_LABEL[brand.country]}`.toLowerCase(),
        picture: { name: brand.name, src: brand.logoUrl, kind: 'brand' as const },
      }));
    }
    return identities.creators.map((creator) => ({
      group: 'Creators' as const,
      title: creator.displayName,
      detail: `@${creator.handle} · ${PLATFORM_LABEL[creator.platform]} · ${formatCompact(creator.followers)} · ${genreLabel(creator.genres[0]!)}`,
      link: [...this.base(), 'creators', creator.id],
      text: `${creator.displayName} ${creator.handle} ${creator.genres.join(' ')} ${PLATFORM_LABEL[creator.platform]} ${MARKET_LABEL[creator.audienceCountry]}`.toLowerCase(),
      picture: { name: creator.displayName, src: creator.avatarUrl, kind: 'person' as const },
    }));
  });

  /** Everything that matches, a few per group. With no query: the pages, as a way around. */
  protected readonly flat = computed<Result[]>(() => {
    const words = this.query().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [...this.campaigns().slice(0, 4), ...this.pages()];
    const all = [...this.campaigns(), ...this.people(), ...this.pages()].filter((item) => words.every((word) => item.text.includes(word)));
    const found = GROUP_ORDER.flatMap((group) => all.filter((item) => item.group === group).slice(0, 6));
    if (this.role() !== 'advertiser') return found;
    // The last entry hands the words to Brio. It carries them over; Brio runs when the person asks it to.
    const asked = this.query().trim();
    return [
      ...found,
      { group: 'Brio', title: `Ask Brio: ${asked}`, detail: 'Opens Brio with this request', icon: 'spark', link: [...this.base(), 'brio'], query: { q: asked }, text: '' },
    ];
  });

  protected readonly grouped = computed(() =>
    GROUP_ORDER.map((name) => ({ name, items: this.flat().filter((item) => item.group === name) })).filter((group) => group.items.length > 0),
  );

  protected readonly active = computed(() => this.flat()[Math.min(this.index(), this.flat().length - 1)] ?? null);

  constructor() {
    effect(() => {
      this.accountId();
      untracked(() => {
        this.campaigns.set([]);
        this.query.set('');
        this.open.set(false);
      });
    });
  }

  protected focus(): void {
    this.open.set(true);
    void this.load();
  }

  protected type(value: string): void {
    this.query.set(value);
    this.index.set(0);
    this.open.set(true);
  }

  protected key(event: KeyboardEvent): void {
    const count = this.flat().length;
    if (event.key === 'ArrowDown' && count) {
      event.preventDefault();
      this.index.set((Math.min(this.index(), count - 1) + 1) % count);
    } else if (event.key === 'ArrowUp' && count) {
      event.preventDefault();
      this.index.set((Math.min(this.index(), count - 1) - 1 + count) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = this.active();
      if (item) this.go(item);
    } else if (event.key === 'Escape') {
      // The first Escape closes the results and stays in the field; the next one leaves it.
      // A search field would otherwise empty itself on Escape and open the results again.
      event.preventDefault();
      if (this.open()) this.open.set(false);
      else this.field().nativeElement.blur();
    }
  }

  protected go(item: Result): void {
    this.open.set(false);
    this.query.set('');
    this.field().nativeElement.blur();
    void this.router.navigate(item.link, item.query ? { queryParams: item.query } : undefined);
  }

  /** "/" or Ctrl+K from anywhere outside a text field puts the cursor in the search field. */
  protected shortcut(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    const combo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (combo || (event.key === '/' && !typing)) {
      event.preventDefault();
      this.field().nativeElement.focus();
    }
  }

  protected left(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next) {
      if (!this.host.nativeElement.contains(next)) this.open.set(false);
      return;
    }
    // Focus went nowhere yet: a click on a result arrives a moment later.
    setTimeout(() => {
      if (!this.host.nativeElement.contains(document.activeElement)) this.open.set(false);
    }, 150);
  }

  protected outside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }

  private async load(): Promise<void> {
    const id = this.accountId();
    try {
      let results: Result[];
      if (this.role() === 'creator') {
        const [matched, bids] = await Promise.all([this.api.matchedCampaigns(id), this.api.creatorBids(id)]);
        const seen = new Set<string>();
        const entries = [
          ...matched.map((c) => ({ id: c.id, title: c.title, brand: c.advertiserName, brandId: c.advertiserId, type: c.type, state: c.ownBid ? 'Offer sent' : 'Open' })),
          ...bids.map((e) => ({
            id: e.campaign.id,
            title: e.campaign.title,
            brand: e.campaign.advertiserName,
            brandId: e.campaign.advertiserId,
            type: e.campaign.type,
            state: e.bid.status === 'won' ? 'Accepted' : e.bid.status === 'lost' ? 'Not selected' : 'Offer sent',
          })),
        ].filter((entry) => !seen.has(entry.id) && seen.add(entry.id));
        results = entries.map((entry) => ({
          group: 'Campaigns',
          title: entry.title,
          detail: `${entry.brand} · ${TYPE_LABEL[entry.type]} · ${entry.state}`,
          link: [...this.base(), 'discover', entry.id],
          text: `${entry.title} ${entry.brand} ${entry.type} ${entry.state}`.toLowerCase(),
          picture: { name: entry.brand, src: this.session.brandLogo(entry.brandId ?? entry.brand), kind: 'brand' },
        }));
      } else {
        const campaigns = await this.api.advertiserCampaigns(id);
        results = campaigns.map((c) => ({
          group: 'Campaigns',
          title: c.title,
          detail: `${TYPE_LABEL[c.type]} · ${PLATFORM_LABEL[c.platform]} · ${c.status === 'open' ? `Open, ${c.bids} offer${c.bids === 1 ? '' : 's'}` : c.status === 'unpaid' ? 'Not paid yet' : 'Closed'}`,
          link: [...this.base(), 'campaigns', c.id],
          text: `${c.title} ${c.type} ${c.platform} ${c.status} ${c.brief}`.toLowerCase(),
          icon: 'campaigns',
        }));
      }
      if (id === this.accountId()) this.campaigns.set(results);
    } catch {
      // Pages and people can still be searched.
    }
  }
}
