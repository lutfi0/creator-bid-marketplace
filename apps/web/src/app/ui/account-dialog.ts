import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { CompactPipe, genreLabel, MARKET_LABEL, PLATFORM_LABEL } from '../core/format';
import { Session, type Role } from '../core/session';
import { Avatar } from './avatar';
import { Icon } from './icon';

/** Every creator and brand, to pick who to act as. */
@Component({
  selector: 'ui-account-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, Icon, CompactPipe],
  template: `
    <dialog #dialog class="dialog" aria-labelledby="account-title" (close)="session.choosing.set(null)" (click)="backdrop($event)">
      @if (session.choosing(); as side) {
        <header class="pattern">
          <div>
            <h2 id="account-title">Choose who to act as</h2>
            <p class="small secondary">
              {{ session.actor()?.guest ? 'As a guest you can look at any account and change nothing.' : 'Any creator or brand, with no password.' }}
            </p>
          </div>
          <button class="x" type="button" aria-label="Close" (click)="close()"><ui-icon name="close" [size]="18" /></button>
        </header>

        <p class="visually-hidden" role="status">{{ side === 'advertiser' ? advertisers().length : creators().length }} accounts listed</p>
        <div class="controls">
          <div class="tabs" role="tablist" aria-label="Kind of account">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'creator'" (click)="pick('creator')">
              Creators <span class="count num">{{ session.identities()?.creators?.length ?? 0 }}</span>
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'advertiser'" (click)="pick('advertiser')">
              Brands <span class="count num">{{ session.identities()?.advertisers?.length ?? 0 }}</span>
            </button>
          </div>
          <label class="search-field">
            <ui-icon name="search" [size]="18" />
            <span class="visually-hidden">Search accounts</span>
            <input
              #search
              class="input"
              type="search"
              autocomplete="off"
              [placeholder]="tab() === 'creator' ? 'Search by name, handle or genre' : 'Search brands'"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
            />
          </label>
        </div>

        <ul class="accounts" tabindex="-1">
          @if (tab() === 'creator') {
            @for (creator of creators(); track creator.id) {
              <li>
                <button type="button" [class.current]="isCurrent('creator', creator.id)" (click)="enter('creator', creator.id)">
                  <ui-avatar [name]="creator.displayName" [src]="creator.avatarUrl" />
                  <span class="who">
                    <strong>{{ creator.displayName }}</strong>
                    <span class="small muted">{{ '@' + creator.handle }} · {{ genreLabel(creator.genres[0]!) }}</span>
                  </span>
                  <span class="facts small muted num">
                    <span>{{ platformLabel[creator.platform] }} · {{ creator.followers | compact }}</span>
                    <span>{{ marketLabel[creator.audienceCountry] }}</span>
                  </span>
                  @if (isCurrent('creator', creator.id)) {
                    <span class="chip chip-good here">Current</span>
                  }
                </button>
              </li>
            }
          } @else {
            @for (advertiser of advertisers(); track advertiser.id) {
              <li>
                <button type="button" [class.current]="isCurrent('advertiser', advertiser.id)" (click)="enter('advertiser', advertiser.id)">
                  <ui-avatar [name]="advertiser.name" [src]="advertiser.logoUrl" kind="brand" />
                  <span class="who">
                    <strong>{{ advertiser.name }}</strong>
                    <span class="small muted">{{ advertiser.about || marketLabel[advertiser.country] }}</span>
                  </span>
                  <span class="facts small muted"><span>{{ marketLabel[advertiser.country] }}</span></span>
                  @if (isCurrent('advertiser', advertiser.id)) {
                    <span class="chip chip-good here">Current</span>
                  }
                </button>
              </li>
            }
          }
          @if (empty()) {
            <li class="none small muted">
              @if (session.identities()) {
                Nobody matches “{{ query() }}”.
              } @else {
                Loading accounts
              }
            </li>
          }
        </ul>

        <footer>
          <a class="btn btn-quiet" [routerLink]="tab() === 'creator' ? '/join/creator' : '/join/brand'" (click)="close()">
              {{ tab() === 'creator' ? 'New creator profile' : 'New brand' }}
            </a>
          <button class="link" type="button" (click)="close()">Cancel</button>
        </footer>
      }
    </dialog>
  `,
  styles: `
    /*
      The dialog is a column with a fixed head and foot. Only the list in the middle scrolls, so
      there is one scrollbar, and the dialog keeps its height when the list is filtered.
    */
    .dialog {
      width: min(600px, calc(100vw - 24px));
      height: min(720px, calc(100dvh - 32px));
      max-width: none;
      max-height: none;
      padding: 0;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background: var(--surface);
      color: var(--ink);
      box-shadow: 0 24px 64px rgb(16 32 26 / 18%);
    }
    .dialog[open] {
      display: flex;
      flex-direction: column;
    }
    .dialog::backdrop {
      background: rgb(16 32 26 / 36%);
    }
    header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex: none;
      padding: 22px 16px 18px 24px;
      border-bottom: 1px solid var(--line);
      background-color: var(--paper);
    }
    header p {
      margin-top: 4px;
    }
    .x {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      color: var(--ink-2);
      cursor: pointer;
    }
    .x:hover {
      background: rgb(16 32 26 / 7%);
      color: var(--ink);
    }
    .controls {
      display: grid;
      gap: 10px;
      flex: none;
      padding: 16px 24px 10px;
    }
    .tabs {
      display: flex;
      gap: 4px;
      padding: 4px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    .tabs button {
      flex: 1;
      min-height: 36px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      color: var(--ink-2);
      cursor: pointer;
    }
    .tabs button[aria-selected='true'] {
      background: var(--surface);
      color: var(--ink);
      font-weight: 600;
      box-shadow: var(--shadow);
    }
    .count {
      margin-left: 4px;
      color: var(--ink-3);
      font-weight: 400;
    }
    .accounts {
      flex: 1;
      min-height: 0;
      margin: 0;
      padding: 0 12px 8px;
      overflow-y: auto;
      overscroll-behavior: contain;
      list-style: none;
      outline: none;
    }
    .accounts button {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      padding: 9px 12px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .accounts button:hover,
    .accounts button.current {
      background: var(--paper);
    }
    .who {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .who strong,
    .who span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .who strong {
      font-weight: 600;
    }
    .facts {
      display: flex;
      flex-direction: column;
      flex: none;
      text-align: right;
      white-space: nowrap;
    }
    .here {
      flex: none;
    }
    .none {
      padding: 28px 12px;
      text-align: center;
    }
    footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex: none;
      padding: 14px 24px 18px;
      border-top: 1px solid var(--line);
    }
    /* On a short screen (a phone sideways, or a zoomed page) the list keeps most of the height. */
    @media (max-height: 560px) {
      .dialog {
        height: calc(100dvh - 12px);
      }
      header {
        padding-top: 10px;
        padding-bottom: 8px;
      }
      header p,
      footer .btn {
        display: none;
      }
      .controls {
        grid-template-columns: 1fr 1fr;
        padding-top: 8px;
        padding-bottom: 6px;
      }
      footer {
        justify-content: flex-end;
        padding-top: 8px;
        padding-bottom: 8px;
      }
    }
    @media (max-width: 520px) {
      .dialog {
        width: 100vw;
        height: 100dvh;
        border: 0;
        border-radius: 0;
      }
      header {
        padding-left: 16px;
      }
      .controls {
        padding: 14px 16px 8px;
      }
      .accounts {
        padding: 0 4px 8px;
      }
      .facts {
        display: none;
      }
      footer {
        padding: 12px 16px 16px;
      }
    }
  `,
})
export class AccountDialog {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly genreLabel = genreLabel;

  protected readonly query = signal('');
  protected readonly tab = computed<Role>(() => (this.session.choosing() === 'advertiser' ? 'advertiser' : 'creator'));

  protected readonly creators = computed(() => {
    const words = this.words();
    return (this.session.identities()?.creators ?? []).filter((creator) =>
      matches(words, [creator.displayName, creator.handle, ...creator.genres, PLATFORM_LABEL[creator.platform], MARKET_LABEL[creator.audienceCountry]]),
    );
  });

  protected readonly advertisers = computed(() => {
    const words = this.words();
    return (this.session.identities()?.advertisers ?? []).filter((advertiser) =>
      matches(words, [advertiser.name, advertiser.about ?? '', MARKET_LABEL[advertiser.country]]),
    );
  });

  protected readonly empty = computed(() => (this.tab() === 'creator' ? this.creators().length : this.advertisers().length) === 0);
  private readonly words = computed(() => this.query().toLowerCase().split(/\s+/).filter(Boolean));

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart && this.session.choosing()) this.close();
    });
    effect(() => {
      const element = this.dialog().nativeElement;
      if (this.session.choosing() && !element.open) {
        this.query.set('');
        element.showModal();
      } else if (!this.session.choosing() && element.open) {
        element.close();
      }
    });
  }

  protected isCurrent(role: Role, id: string): boolean {
    const actor = this.session.actor();
    return !!actor && actor.role === role && actor.id === id && /^\/(creator|advertiser)\//.test(this.router.url);
  }

  protected pick(role: Role): void {
    this.query.set('');
    this.session.choosing.set(role);
    this.search()?.nativeElement.focus();
  }

  protected enter(role: Role, id: string): void {
    const account = { role, id };
    this.session.actAs(account);
    this.close();
    void this.router.navigate(this.session.homeOf(account));
  }

  protected close(): void {
    this.session.choosing.set(null);
  }

  /** A click on the dimmed area around the dialog closes it. */
  protected backdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}

function matches(words: string[], fields: string[]): boolean {
  const text = fields.join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}
