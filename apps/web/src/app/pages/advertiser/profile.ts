import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import type { Market } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { DatePipe, MARKET_LABEL } from '../../core/format';
import type { Advertiser } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { BillingForm } from '../../ui/billing-form';
import { PictureField } from '../../ui/picture-field';

/** The brand's own page: its name, logo and the line creators read under it. */
@Component({
  selector: 'app-brand-profile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, PictureField, DatePipe, BillingForm],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Brand profile</h1>
          <p class="lede">What creators see when one of your campaigns reaches them.</p>
        </div>
      </header>

      @if (advertiser(); as a) {
        <div class="layout">
          <div class="stack">
          <form class="card card-pad stack" (submit)="save($event)" novalidate>
            <ui-picture-field [name]="name() || a.name" [src]="a.logoUrl" kind="brand" [busy]="busy()" (changed)="saveLogo($event)" />
            <hr class="divider" />
            <div class="form-grid">
              <label class="field">
                <span class="label">Brand name</span>
                <input class="input" name="name" autocomplete="organization" maxlength="80" [value]="name()" (input)="name.set($any($event.target).value); saved.set(false)" />
              </label>
              <label class="field">
                <span class="label">Country</span>
                <select class="select" (change)="country.set($any($event.target).value); saved.set(false)">
                  @for (m of markets; track m) {
                    <option [value]="m" [selected]="country() === m">{{ marketLabel[m] }}</option>
                  }
                </select>
              </label>
              <label class="field wide">
                <span class="label">About the brand</span>
                <textarea class="textarea" maxlength="280" placeholder="What you make and who it is for, in a sentence or two." [value]="about()" (input)="about.set($any($event.target).value); saved.set(false)"></textarea>
                <span class="hint num">{{ about().length }} / 280</span>
              </label>
            </div>
            @if (error(); as message) {
              <p class="notice notice-error" role="alert">{{ message }}</p>
            }
            <div class="actions">
              <button class="btn" type="submit" [disabled]="busy() || !name().trim()">{{ busy() ? 'Saving' : 'Save profile' }}</button>
              @if (saved()) {
                <span class="small secondary" role="status">Saved.</span>
              }
            </div>
          </form>

          <ui-billing-form class="billing" [advertiserId]="a.id" />
          </div>

          <aside>
            <p class="label preview-label">How creators see you</p>
            <div class="card preview">
              <div class="band pattern-accent"></div>
              <div class="preview-body">
                <ui-avatar [name]="name() || a.name" [src]="a.logoUrl" kind="brand" size="large" />
                <strong class="preview-name">{{ name() || a.name }}</strong>
                <span class="small muted">{{ marketLabel[country()] }} · on BidBrief since {{ a.createdAt | date }}</span>
                <p class="small secondary">{{ about().trim() || 'No description yet.' }}</p>
              </div>
            </div>
            <p class="small muted note">Creators never see your budgets or what you spent. They see your brief, your target and their own suggested rate.</p>
          </aside>
        </div>
      } @else {
        <div class="skeleton" style="height: 420px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1.6fr) minmax(280px, 1fr);
      gap: 24px;
      align-items: start;
    }
    .stack {
      display: grid;
      gap: 16px;
      min-width: 0;
    }
    .stack .divider {
      margin: 4px 0;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .preview-label {
      margin-bottom: 8px;
      font-size: 13px;
    }
    .preview {
      overflow: hidden;
    }
    .band {
      height: 72px;
      background-color: var(--paper);
    }
    .preview-body {
      display: grid;
      gap: 4px;
      justify-items: start;
      padding: 0 20px 20px;
    }
    .preview-body ui-avatar {
      margin-top: -28px;
      margin-bottom: 8px;
      box-shadow: 0 0 0 4px var(--surface);
    }
    .preview-name {
      font-size: 17px;
      font-weight: 600;
    }
    .preview-body p {
      margin-top: 8px;
    }
    .note {
      margin-top: 12px;
    }
    @media (max-width: 1000px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class BrandProfilePage {
  private readonly api = inject(Api);
  private readonly session = inject(Session);

  readonly advertiserId = input.required<string>();
  protected readonly advertiser = computed(() => this.session.advertiser(this.advertiserId()));

  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly marketLabel = MARKET_LABEL;

  protected readonly name = signal('');
  protected readonly country = signal<Market>('DE');
  protected readonly about = signal('');
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    let shown: string | null = null;
    effect(() => {
      const advertiser = this.advertiser();
      if (advertiser && advertiser.id !== shown) {
        shown = advertiser.id;
        this.name.set(advertiser.name);
        this.country.set(advertiser.country);
        this.about.set(advertiser.about ?? '');
        this.saved.set(false);
        this.error.set(null);
      }
    });
  }

  protected save(event: Event): Promise<void> {
    event.preventDefault();
    return this.send({});
  }

  protected saveLogo(logoUrl: string | null): Promise<void> {
    return this.send({ logoUrl });
  }

  private async send(change: Partial<Pick<Advertiser, 'logoUrl'>>): Promise<void> {
    const current = this.advertiser();
    if (!current || !this.name().trim()) return;
    this.busy.set(true);
    this.saved.set(false);
    this.error.set(null);
    try {
      const updated = await this.api.updateAdvertiser(current.id, {
        name: this.name().trim(),
        country: this.country(),
        about: this.about().trim() || null,
        logoUrl: current.logoUrl,
        ...change,
      });
      this.session.updateAdvertiser(updated);
      this.saved.set(true);
    } catch (error) {
      this.error.set((error as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }
}
