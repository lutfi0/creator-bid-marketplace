import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { genreLabel, MARKET_LABEL, PLATFORM_LABEL } from '../../core/format';
import { Session, type Account } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { BrandWave } from '../../ui/brand-wave';
import { Icon } from '../../ui/icon';
import { Logo } from '../../ui/logo';
import { BrandRule } from '../../ui/mark';
import { ThemeToggle } from '../../ui/theme-toggle';

/** The accounts the tour in the README starts from, shown first. */
const FIRST_CREATORS = ['milabrandt', 'jonasreyes', 'zoe.petrakis'];
const FIRST_BRANDS = ['Luma Beauty', 'Nova Records', 'Hafen Kaffee'];

/**
 * Who to act as. There is no sign-in: a visitor picks a creator or a brand and is in, or looks
 * around as a guest, who may open every page and change nothing.
 */
@Component({
  selector: 'app-choose',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, BrandWave, BrandRule, Icon, Logo, ThemeToggle],
  template: `
    <div class="frame">
      <main class="side">
        <header class="bar">
          <a routerLink="/" aria-label="BidBrief, start page"><ui-logo /></a>
          <ui-theme-toggle />
        </header>

        <div class="content">
          <ui-brand-rule class="open" />
          <h1>Who are you acting as?</h1>
          <p class="lede">There is no sign-in. Pick a creator or a brand, or look around as a guest.</p>

          @if (session.failed()) {
            <p class="notice notice-error" role="alert">
              The accounts could not be loaded.
              <button class="link" type="button" (click)="session.load()">Try again</button>
            </p>
          }

          <section aria-labelledby="as-creator">
            <h2 id="as-creator">A creator</h2>
            <ul class="people">
              @for (c of creators(); track c.id) {
                <li>
                  <button class="person" type="button" (click)="enter({ role: 'creator', id: c.id })">
                    <ui-avatar [name]="c.displayName" [src]="c.avatarUrl" />
                    <span class="who">
                      <strong>{{ c.displayName }}</strong>
                      <span class="small muted">{{ genreLabel(c.genres[0]!) }} · {{ platformLabel[c.platform] }} · {{ marketLabel[c.audienceCountry] }}</span>
                    </span>
                    <ui-icon name="arrow-right" [size]="18" />
                  </button>
                </li>
              }
            </ul>
            <p class="small secondary more">
              <button class="link" type="button" (click)="session.choosing.set('creator')">Choose from all {{ count('creator') }} creators</button>
              or <a routerLink="/join/creator">make a new creator profile</a>
            </p>
          </section>

          <section aria-labelledby="as-brand">
            <h2 id="as-brand">A brand</h2>
            <ul class="people">
              @for (a of brands(); track a.id) {
                <li>
                  <button class="person" type="button" (click)="enter({ role: 'advertiser', id: a.id })">
                    <ui-avatar [name]="a.name" [src]="a.logoUrl" kind="brand" />
                    <span class="who">
                      <strong>{{ a.name }}</strong>
                      <span class="small muted">{{ a.about || marketLabel[a.country] }}</span>
                    </span>
                    <ui-icon name="arrow-right" [size]="18" />
                  </button>
                </li>
              }
            </ul>
            <p class="small secondary more">
              <button class="link" type="button" (click)="session.choosing.set('advertiser')">Choose from all {{ count('advertiser') }} brands</button>
              or <a routerLink="/join/brand">make a new brand</a>
            </p>
          </section>

          <section aria-labelledby="as-guest">
            <h2 id="as-guest">A guest</h2>
            <ul class="people">
              <li>
                <button class="person" type="button" [disabled]="!guestStart()" (click)="look()">
                  <span class="glyph"><ui-icon name="compass" [size]="20" /></span>
                  <span class="who">
                    <strong>Look around</strong>
                    <span class="small muted">Open every page, creators’ and brands’. Nothing can be changed.</span>
                  </span>
                  <ui-icon name="arrow-right" [size]="18" />
                </button>
              </li>
            </ul>
          </section>
        </div>

        <footer class="small muted foot">A demo marketplace. Every brand, creator and figure is invented, and payments are simulated.</footer>
      </main>

      <aside class="art">
        <ui-brand-wave aria-hidden="true" />
        <button class="meet" type="button" [disabled]="!brands()[0]" (click)="meetBrio()">
          <span class="stage">
            <picture>
              <source media="(prefers-reduced-motion: reduce)" srcset="/img/brio/brio-hello.png" />
              <img src="/img/brio/brio-hello.webp" alt="" width="480" height="480" />
            </picture>
          </span>
          <span class="card-line"><strong>Hi, I’m Brio</strong><span>The AI scout for brands. Meet me <span aria-hidden="true">→</span></span></span>
        </button>
        <div class="words" aria-hidden="true">
          <p class="quote">The brief meets the offer.</p>
          <p class="small">Two bowls, one mark: the first is what a brand asks for, the second is what a creator answers.</p>
        </div>
      </aside>
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-height: 100dvh;
    }
    .frame {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      min-height: 100dvh;
    }
    .side {
      display: flex;
      flex-direction: column;
      min-width: 0;
      padding: 0 clamp(20px, 5vw, 72px);
    }
    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 72px;
    }
    .bar a {
      display: inline-flex;
      text-decoration: none;
    }
    .content {
      width: 100%;
      max-width: 480px;
      margin: auto;
      padding: 16px 0 32px;
    }
    h1 {
      font-size: clamp(30px, 3.4vw, 40px);
    }
    .open {
      max-width: 120px;
      margin-bottom: 18px;
    }
    section {
      margin-top: 26px;
    }
    h2 {
      margin-bottom: 8px;
      font-size: 15px;
      letter-spacing: 0;
    }
    .people {
      margin: 0;
      padding: 0;
      border-top: 1px solid var(--ink);
      list-style: none;
    }
    .people li {
      border-bottom: 1px solid var(--line-strong);
    }
    .person {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      min-height: 60px;
      padding: 10px 8px;
      border: 0;
      background: none;
      color: var(--ink);
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 0.150s;
    }
    .person:hover:not(:disabled) {
      background: var(--surface);
    }
    .person:disabled {
      opacity: 0.500;
      cursor: progress;
    }
    .who {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .who strong {
      font-weight: 600;
    }
    .glyph {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 40px;
      height: 40px;
      border-radius: var(--radius-control);
      background: var(--lime-soft);
      color: var(--lime-ink);
    }
    .more {
      margin-top: 10px;
    }
    .foot {
      padding: 16px 0 24px;
    }
    /* The panel stays in view while the list of accounts scrolls past it. */
    .art {
      position: sticky;
      top: 0;
      align-self: start;
      height: 100dvh;
      overflow: hidden;
      background: var(--night);
    }
    ui-brand-wave {
      position: absolute;
      inset: 0;
    }
    /* Brio on a round stage in front of the wave: the one thing on this side that can be pressed. */
    .meet {
      position: absolute;
      left: clamp(16px, 5vw, 88px);
      bottom: clamp(180px, 25vh, 250px);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 0;
      border: 0;
      background: none;
      color: #10201a;
      font: inherit;
      cursor: pointer;
    }
    .stage {
      display: block;
      width: min(24vw, 42vh, 360px);
      aspect-ratio: 1;
      border-radius: 50%;
      background: #f5f4ef;
      box-shadow: 0 0 0 8px rgb(201 242 107 / 28%);
      transition:
        box-shadow 0.2s ease,
        transform 0.2s ease;
    }
    .stage img {
      display: block;
      width: 100%;
      height: 100%;
      /* The figure fills more of the stage than of its own picture. */
      transform: scale(1.1);
    }
    .card-line {
      position: relative;
      display: flex;
      flex-direction: column;
      margin-top: -18px;
      padding: 10px 18px;
      border-radius: 4px;
      background: #c9f26b;
      text-align: center;
      font-size: 14px;
    }
    .card-line strong {
      font-size: 18px;
    }
    .meet:hover .stage,
    .meet:focus-visible .stage {
      box-shadow: 0 0 0 14px rgb(201 242 107 / 40%);
      transform: translateY(-4px) rotate(-3deg);
    }
    .meet:focus-visible {
      outline: 2px solid #c9f26b;
      outline-offset: 6px;
    }
    @media (prefers-reduced-motion: reduce) {
      .stage {
        transition: none;
      }
    }
    .words {
      position: absolute;
      left: clamp(24px, 4vw, 56px);
      bottom: clamp(24px, 5vh, 56px);
      max-width: 300px;
      color: rgb(255 255 255 / 78%);
    }
    .quote {
      margin-bottom: 6px;
      font-family: var(--font-display);
      font-size: clamp(26px, 2.6vw, 36px);
      line-height: 1.100;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--on-night);
    }
    @media (max-width: 900px) {
      .frame {
        grid-template-columns: minmax(0, 1fr);
      }
      /* On a narrow screen the wave becomes a short dark band above the choices. */
      .art {
        position: relative;
        order: -1;
        height: 170px;
      }
      .meet {
        right: 16px;
        left: 16px;
        bottom: 12px;
        flex-direction: row;
        gap: 12px;
      }
      .stage {
        width: 130px;
      }
      .card-line {
        margin-top: 0;
        text-align: left;
      }
      .words {
        display: none;
      }
      .content {
        margin-top: 20px;
      }
    }
  `,
})
export class ChoosePage {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);

  protected readonly genreLabel = genreLabel;
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;

  /** The tour's accounts first; with other data, whoever comes first. */
  protected readonly creators = computed(() => {
    const all = this.session.identities()?.creators ?? [];
    const first = FIRST_CREATORS.flatMap((handle) => all.filter((c) => c.handle === handle).slice(0, 1));
    return first.length > 0 ? first : all.slice(0, 3);
  });
  protected readonly brands = computed(() => {
    const all = this.session.identities()?.advertisers ?? [];
    const first = FIRST_BRANDS.flatMap((name) => all.filter((a) => a.name === name).slice(0, 1));
    return first.length > 0 ? first : all.slice(0, 3);
  });
  protected readonly guestStart = computed<Account | null>(() => {
    const creator = this.creators()[0];
    return creator ? { role: 'creator', id: creator.id } : null;
  });

  constructor() {
    void this.session.reload();
  }

  protected count(role: 'creator' | 'advertiser'): number {
    const identities = this.session.identities();
    return (role === 'creator' ? identities?.creators.length : identities?.advertisers.length) ?? 0;
  }

  protected enter(account: Account): void {
    this.session.actAs(account, false);
    void this.router.navigate(this.session.homeOf(account));
  }

  /** Brio works for brands: meeting it means acting as the first of them. */
  protected meetBrio(): void {
    const brand = this.brands()[0];
    if (!brand) return;
    const account: Account = { role: 'advertiser', id: brand.id };
    this.session.actAs(account, false);
    void this.router.navigate(['/advertiser', brand.id, 'brio']);
  }

  protected look(): void {
    const start = this.guestStart();
    if (!start) return;
    this.session.actAs(start, true);
    void this.router.navigate(this.session.homeOf(start));
  }
}
