import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { describeAdvertiserActivity, describeCreatorActivity, type ActivityItem } from '../core/activity';
import { Api } from '../core/api';
import { formatAgo } from '../core/format';
import { Live, onEvent } from '../core/live';
import { Session, type Role } from '../core/session';
import { Avatar } from '../ui/avatar';
import { Brio } from '../ui/brio';
import { Icon, type IconName } from '../ui/icon';
import { Logo } from '../ui/logo';
import { Watermark } from '../ui/mark';
import { ThemeToggle } from '../ui/theme-toggle';
import { Search } from './search';
import { StatusStrip } from './status-strip';

interface NavItem {
  label: string;
  icon: IconName;
  path: string;
  exact?: boolean;
}

const CREATOR_NAV: NavItem[] = [
  { label: 'Home', icon: 'home', path: 'home' },
  { label: 'Discover', icon: 'discover', path: 'discover' },
  { label: 'My offers', icon: 'offers', path: 'offers' },
  { label: 'Earnings', icon: 'earnings', path: 'earnings' },
  { label: 'Profile', icon: 'profile', path: 'profile' },
];

const ADVERTISER_NAV: NavItem[] = [
  { label: 'Home', icon: 'home', path: 'home' },
  { label: 'Campaigns', icon: 'campaigns', path: 'campaigns' },
  { label: 'Creators', icon: 'users', path: 'creators' },
  { label: 'Direct offers', icon: 'send', path: 'direct' },
  { label: 'Watchlist', icon: 'star', path: 'watchlist' },
  { label: 'Brio', icon: 'spark', path: 'brio' },
  { label: 'New campaign', icon: 'plus', path: 'new-campaign' },
];

/** A phone's bottom bar holds five things. With more pages than that, the last place is "More". */
const TAB_LIMIT = 5;

/** The frame around every account page: navigation on the left, alerts and the account on the right. */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Avatar, Brio, Icon, Logo, Search, StatusStrip, ThemeToggle, Watermark],
  host: { '(document:click)': 'closeMenus($event)', '(document:keydown.escape)': 'escape()' },
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell {
  protected readonly session = inject(Session);
  protected readonly live = inject(Live);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly creatorId = input<string>();
  readonly advertiserId = input<string>();

  protected readonly role = computed<Role>(() => (this.creatorId() ? 'creator' : 'advertiser'));
  protected readonly accountId = computed(() => (this.creatorId() ?? this.advertiserId()) as string);
  protected readonly base = computed(() => [this.role() === 'creator' ? '/creator' : '/advertiser', this.accountId()]);
  protected readonly nav = computed(() => (this.role() === 'creator' ? CREATOR_NAV : ADVERTISER_NAV));
  /** What the bottom bar shows on a phone, and what sits behind its "More" entry. */
  protected readonly tabs = computed(() => (this.nav().length > TAB_LIMIT ? this.nav().slice(0, TAB_LIMIT - 1) : this.nav()));
  protected readonly overflow = computed(() => (this.nav().length > TAB_LIMIT ? this.nav().slice(TAB_LIMIT - 1) : []));

  protected readonly account = computed(() => {
    if (this.role() === 'creator') {
      const creator = this.session.creator(this.accountId());
      return creator ? { name: creator.displayName, detail: `@${creator.handle}`, label: 'Creator', picture: creator.avatarUrl, kind: 'person' as const } : null;
    }
    const advertiser = this.session.advertiser(this.accountId());
    return advertiser ? { name: advertiser.name, detail: 'Brand account', label: 'Brand', picture: advertiser.logoUrl, kind: 'brand' as const } : null;
  });
  /** True once identities are loaded and this account is not among them. */
  protected readonly unknown = computed(() => !!this.session.identities() && !this.account());

  protected readonly open = signal<'alerts' | 'account' | 'more' | null>(null);
  protected readonly activity = signal<ActivityItem[]>([]);
  private readonly seenAt = signal(0);

  protected readonly unread = computed(() => this.activity().filter((item) => new Date(item.at).getTime() > this.seenAt()).length);
  /** Things waiting for the creator, shown as a count next to "My offers". */
  protected readonly waiting = computed(() => this.activity().filter((item) => item.needsAction && item.key.startsWith('won:')).length);

  constructor() {
    effect(() => {
      const id = this.accountId();
      const role = this.role();
      untracked(() => {
        this.session.actAs({ role, id });
        this.seenAt.set(Number(readSeen(id)));
        this.activity.set([]);
        void this.loadActivity();
      });
    });
    onEvent(() => void this.loadActivity());
  }

  protected ago(at: string): string {
    return formatAgo(at, this.live.now());
  }

  protected isNew(at: string): boolean {
    return new Date(at).getTime() > this.seenAt();
  }

  protected picture(item: ActivityItem): string | null {
    return item.subject.kind === 'brand' ? this.session.brandLogo(item.subject.ref) : this.session.creatorPhoto(item.subject.ref);
  }

  protected toggle(menu: 'alerts' | 'account' | 'more'): void {
    this.open.set(this.open() === menu ? null : menu);
    if (this.open() === menu && menu !== 'more') {
      // Focus goes into the panel that opened: its first item, or the panel itself when empty.
      setTimeout(() => {
        const panel = this.host.nativeElement.querySelector<HTMLElement>(menu === 'alerts' ? '.alerts' : '[role="menu"]');
        const first = panel?.querySelector<HTMLElement>('a[href], button:not([disabled])');
        if (panel && !first) panel.setAttribute('tabindex', '-1');
        (first ?? panel)?.focus({ preventScroll: true });
      });
    }
    if (menu === 'alerts' && this.open() === 'alerts') {
      // Opening the list is reading it.
      const newest = this.activity().reduce((max, item) => Math.max(max, new Date(item.at).getTime()), Date.now());
      setTimeout(() => {
        this.seenAt.set(newest);
        writeSeen(this.accountId(), newest);
      }, 1500);
    }
  }

  protected skip(event: Event): void {
    event.preventDefault();
    this.host.nativeElement.querySelector<HTMLElement>('main')?.focus();
  }

  /** Escape closes an open panel and puts focus back on the button that opened it. */
  protected escape(): void {
    const open = this.open();
    if (!open) return;
    this.open.set(null);
    this.opener(open)?.focus();
  }

  /** Tabbing out of a panel closes it. */
  protected leftMenu(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !(event.currentTarget as HTMLElement).contains(next)) this.open.set(null);
  }

  /** Up and down move through a menu. */
  protected arrows(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.menu a, .menu [role="menuitem"]')];
    if (items.length === 0) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[at < 0 ? 0 : (at + step + items.length) % items.length]?.focus();
  }

  private opener(menu: 'alerts' | 'account' | 'more'): HTMLElement | null {
    const selector = menu === 'alerts' ? '.icon-button' : menu === 'account' ? 'button.who' : '[aria-expanded="true"]';
    return this.host.nativeElement.querySelector<HTMLElement>(selector);
  }

  protected switchAccount(): void {
    // The dialog returns focus to where it was: the account button, which stays.
    this.opener('account')?.focus();
    this.open.set(null);
    this.session.choosing.set(this.role());
  }

  /** Back to the page where one chooses who to act as. */
  protected leave(): void {
    this.open.set(null);
    void this.router.navigate(['/start']).then(() => this.session.leave());
  }

  protected closeMenus(event: Event): void {
    const target = event.target as Node;
    const inside = (selector: string): boolean => !!this.host.nativeElement.querySelector(selector)?.contains(target);
    if (this.open() && !inside('.actions') && !inside('.tabbar') && !inside('.more-sheet')) this.open.set(null);
  }

  private async loadActivity(): Promise<void> {
    const id = this.accountId();
    const now = this.live.now();
    try {
      const items =
        this.role() === 'creator'
          ? (await this.api.creatorActivity(id)).map((item) => describeCreatorActivity(item, id, now))
          : (await this.api.advertiserActivity(id)).map((item) => describeAdvertiserActivity(item, id, now, this.session.advertiser(id)?.name));
      if (id === this.accountId()) this.activity.set(items);
    } catch {
      // The bell keeps what it had.
    }
  }
}

function readSeen(accountId: string): string {
  try {
    return localStorage.getItem(`bidbrief.seen.${accountId}`) ?? '0';
  } catch {
    return '0';
  }
}

function writeSeen(accountId: string, at: number): void {
  try {
    localStorage.setItem(`bidbrief.seen.${accountId}`, String(at));
  } catch {
    // Private browsing: alerts simply stay marked as new.
  }
}
