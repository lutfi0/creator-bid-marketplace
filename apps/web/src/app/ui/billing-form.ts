import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import type { Market } from '@bidbrief/domain';
import { Api, ApiError } from '../core/api';
import { MARKET_LABEL } from '../core/format';
import type { BillingView } from '../core/payments';

/** Who a brand's invoices go to: company, country and VAT id. They decide the tax on a campaign. */
@Component({
  selector: 'ui-billing-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="card card-pad" (submit)="save($event)" novalidate aria-labelledby="billing-title">
      <h2 id="billing-title">Billing details</h2>
      <p class="small muted intro">Used on your invoices and to work out the VAT on a campaign.</p>

      @if (billing(); as b) {
        <div class="form-grid">
          <label class="field">
            <span class="label">Company name</span>
            <input class="input" name="company" autocomplete="organization" maxlength="120" [value]="company()" (input)="company.set(text($event)); saved.set(false)" />
          </label>
          <label class="field">
            <span class="label">Billing country</span>
            <select class="select" (change)="country.set($any(text($event))); saved.set(false)">
              @for (m of markets; track m) {
                <option [value]="m" [selected]="country() === m">{{ marketLabel[m] }}</option>
              }
            </select>
          </label>
          <label class="field wide">
            <span class="label">VAT id</span>
            <input
              class="input"
              name="vat"
              autocomplete="off"
              spellcheck="false"
              maxlength="24"
              [placeholder]="country() === 'US' ? 'Not used in the United States' : 'For example ' + (examples[country()] ?? '')"
              [disabled]="country() === 'US'"
              [value]="country() === 'US' ? '' : vatId()"
              (input)="vatId.set(text($event)); saved.set(false); fieldError.set(null)"
            />
            <span class="hint" [class.error]="fieldError()">
              {{ fieldError() ?? 'Checked for its format only, not against a tax office. Leave empty if you have none.' }}
            </span>
          </label>
        </div>

        <p class="notice notice-plain tax">
          <span>
            <strong>{{ b.tax.label }}.</strong> {{ b.tax.explanation }}
            <span class="muted">This is how the saved details are taxed. BidBrief is treated as a company in Germany; that is an assumption of this demo, not tax advice.</span>
          </span>
        </p>

        @if (error(); as message) {
          <p class="notice notice-error" role="alert">{{ message }}</p>
        }
        <div class="actions">
          <button class="btn btn-small" type="submit" [disabled]="busy()">{{ busy() ? 'Saving' : 'Save billing details' }}</button>
          @if (saved()) {
            <span class="small secondary" role="status">Saved. New campaigns use these details.</span>
          }
        </div>
      } @else if (error(); as message) {
        <p class="notice notice-error" role="alert">{{ message }}</p>
      } @else {
        <div class="skeleton" style="height: 160px" aria-busy="true"></div>
      }
    </form>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .intro {
      margin: 4px 0 16px;
    }
    .tax {
      margin-top: 16px;
    }
    .tax .muted {
      display: block;
      margin-top: 4px;
    }
    .actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 14px;
    }
    .notice-error {
      margin-top: 12px;
    }
  `,
})
export class BillingForm {
  private readonly api = inject(Api);
  readonly advertiserId = input.required<string>();

  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly examples: Partial<Record<Market, string>> = { DE: 'DE123456789', FR: 'FR12345678901', UK: 'GB123456789' };

  protected readonly billing = signal<BillingView | null>(null);
  protected readonly company = signal('');
  protected readonly country = signal<Market>('DE');
  protected readonly vatId = signal('');
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.advertiserId();
      untracked(async () => {
        this.billing.set(null);
        this.saved.set(false);
        try {
          this.show(await this.api.billing(id));
          this.error.set(null);
        } catch (error) {
          this.error.set((error as ApiError).message);
        }
      });
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.saved.set(false);
    this.error.set(null);
    this.fieldError.set(null);
    try {
      this.show(
        await this.api.updateBilling(this.advertiserId(), {
          billingCountry: this.country(),
          vatId: this.country() === 'US' ? null : this.vatId().trim() || null,
          companyName: this.company().trim() || null,
        }),
      );
      this.saved.set(true);
    } catch (error) {
      const api = error as ApiError;
      if (api.fields['vatId']) this.fieldError.set(api.fields['vatId']);
      else this.error.set(api.message);
    } finally {
      this.busy.set(false);
    }
  }

  private show(billing: BillingView): void {
    this.billing.set(billing);
    this.company.set(billing.companyName ?? '');
    this.country.set(billing.billingCountry);
    this.vatId.set(billing.vatId ?? '');
  }
}
