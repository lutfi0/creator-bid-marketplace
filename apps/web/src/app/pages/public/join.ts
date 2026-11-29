import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { Market } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { MARKET_LABEL } from '../../core/format';
import type { CreatorInput } from '../../core/models';
import { Session, type Account, type Role } from '../../core/session';
import { CreatorForm } from '../../ui/creator-form';
import { Logo } from '../../ui/logo';

/** Adding someone to act as: a profile for a creator, a name and a country for a brand. */
@Component({
  selector: 'app-join',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CreatorForm, Logo],
  template: `
    <header class="bar">
      <a class="brand" routerLink="/" aria-label="BidBrief, home"><ui-logo /></a>
      <a class="link" routerLink="/start">Choose an existing one</a>
    </header>

    <main class="page narrow">
      @if (role() === 'creator') {
        <h1>Set up your creator profile</h1>
        <p class="lede">These figures decide which campaigns you see and what rate is suggested to you.</p>
        <div class="card card-pad form">
          <ui-creator-form submitLabel="Create profile" [busy]="busy()" [error]="error()" [fieldErrors]="fieldErrors()" (saved)="createCreator($event)" />
        </div>
        <p class="small muted note">
          In this demo you type the figures yourself. On a real marketplace they would come from the platform, so they could not be inflated.
        </p>
      } @else {
        <h1>Set up your brand</h1>
        <p class="lede">You can post your first campaign right after this.</p>
        <form class="card card-pad form form-grid" (submit)="createBrand($event)" novalidate>
          <label class="field">
            <span class="label">Brand name</span>
            <input class="input" name="name" autocomplete="organization" maxlength="80" [value]="name()" (input)="name.set(value($event))" />
          </label>
          <label class="field">
            <span class="label">Country</span>
            <select class="select" (change)="country.set($any(value($event)))">
              @for (m of markets; track m) {
                <option [value]="m" [selected]="country() === m">{{ marketLabel[m] }}</option>
              }
            </select>
          </label>
          @if (error(); as message) {
            <p class="notice notice-error wide" role="alert">{{ message }}</p>
          }
          <div class="wide">
            <button class="btn" type="submit" [disabled]="busy()">{{ busy() ? 'Creating' : 'Create brand' }}</button>
          </div>
        </form>
      }
      <p class="small muted note">
        This is a demonstration: what you type is stored only in this installation. Use invented details, not real personal or tax data.
      </p>
    </main>
  `,
  styles: `
    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      max-width: 800px;
      height: 64px;
      margin: 0 auto;
      padding: 0 24px;
    }
    .brand {
      display: inline-flex;
      text-decoration: none;
    }
    .narrow {
      max-width: 800px;
    }
    .form {
      margin-top: 24px;
    }
    .note {
      margin-top: 14px;
    }
  `,
})
export class JoinPage {
  protected readonly session = inject(Session);
  private readonly api = inject(Api);
  private readonly router = inject(Router);

  /** Set by the route. */
  readonly role = input.required<Role>();

  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly marketLabel = MARKET_LABEL;

  protected readonly name = signal('');
  protected readonly country = signal<Market>('DE');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected async createCreator(input: CreatorInput): Promise<void> {
    await this.run(async () => this.take({ role: 'creator', id: (await this.api.createCreator(input)).id }));
  }

  protected async createBrand(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.name().trim()) {
      this.error.set('Enter the name of your brand.');
      return;
    }
    await this.run(async () => this.take({ role: 'advertiser', id: (await this.api.createAdvertiser({ name: this.name().trim(), country: this.country() })).id }));
  }

  /** Acts as the one just made, no longer as a guest, and opens its home page. */
  private async take(account: Account): Promise<void> {
    this.session.actAs(account, false);
    await this.session.reload();
    await this.router.navigate(this.session.homeOf(account));
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      await work();
    } catch (error) {
      const api = error as ApiError;
      this.error.set(api.code === 'handle_taken' ? null : api.message);
      this.fieldErrors.set(api.code === 'handle_taken' ? { handle: api.message } : api.fields);
    } finally {
      this.busy.set(false);
    }
  }
}
