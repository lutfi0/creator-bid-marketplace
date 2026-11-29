import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { Currency, Market } from '@bidbrief/domain';
import { Api, ApiError } from '../core/api';
import { formatMoney, MARKET_LABEL } from '../core/format';
import { deviceSignals, type CountryChoice, type CreatorTaxView } from '../core/payments';

/**
 * Where a creator is taxed and whether they charge VAT, and what that means for the invoice
 * behind each payout. On the profile it is a form; on the earnings page (`readOnly`) it is the
 * note under the table, with the VAT each payout would carry.
 */
@Component({
  selector: 'ui-creator-tax',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tax(); as t) {
      <section class="card card-pad" aria-labelledby="tax-title">
        <h2 id="tax-title">{{ readOnly() ? 'Tax on these payouts' : 'Tax details' }}</h2>

        @if (!readOnly()) {
          <p class="small muted intro">Where you are taxed, and whether you add VAT to your invoices. Each payout is invoiced to BidBrief for you.</p>
          <div class="form-grid">
            <label class="field">
              <span class="label">Country you are taxed in</span>
              <select class="select" (change)="country.set($any($event.target).value); reset()">
                @for (m of markets; track m) {
                  <option [value]="m" [selected]="country() === m">{{ marketLabel[m] }}</option>
                }
              </select>
            </label>
            <fieldset class="field plain">
              <legend class="label">VAT</legend>
              <div class="choice-row">
                <label class="choice"><input type="radio" name="vat" [checked]="!registered()" (change)="registered.set(false); reset()" />Not VAT registered</label>
                <label class="choice"><input type="radio" name="vat" [checked]="registered()" (change)="registered.set(true); reset()" />VAT registered</label>
              </div>
              <span class="hint">Small businesses are often not registered. Ask your tax adviser if unsure.</span>
            </fieldset>
          </div>
        }

        <p class="notice notice-plain line">
          <span>
            <strong>{{ t.payoutTax.label }}.</strong> {{ t.payoutTax.explanation }}
            <span class="muted">Indicative: worked out from these details for an invoice to BidBrief in Germany. Not tax advice.</span>
          </span>
        </p>

        @if (readOnly() && payouts().length > 0) {
          <ul class="rows payouts">
            @for (payout of withVat(); track $index) {
              <li class="row">
                <span class="row-text"><strong>{{ payout.title }}</strong></span>
                <span class="small num">{{ payout.text }}</span>
              </li>
            }
          </ul>
        }

        @if (!readOnly()) {
          @if (choices().length > 0) {
            <div class="notice confirm" role="alert">
              <span>
                <strong>Your connection is in another country than the one you chose.</strong>
                Which one are you taxed in? The answer is kept with your details.
                <span class="choice-row">
                  @for (choice of choices(); track choice.country) {
                    <button class="btn btn-small btn-quiet" type="button" [disabled]="busy()" (click)="save(choice.country)">
                      {{ choice.name }} ({{ choice.source === 'profile' ? 'what I chose' : 'my connection' }})
                    </button>
                  }
                </span>
              </span>
            </div>
          }
          @if (error(); as message) {
            <p class="notice notice-error" role="alert">{{ message }}</p>
          }
          <div class="actions">
            <button class="btn btn-small" type="button" [disabled]="busy()" (click)="save(null)">{{ busy() ? 'Saving' : 'Save tax details' }}</button>
            @if (saved()) {
              <span class="small secondary" role="status">Saved.</span>
            } @else if (!t.confirmed) {
              <span class="small muted">Not saved yet: taken from your audience country.</span>
            }
          </div>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    :host(.tax) {
      margin-top: 16px;
    }
    .intro {
      margin: 4px 0 16px;
    }
    .plain {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .plain legend {
      padding: 0;
      margin-bottom: 6px;
      font-size: 13px;
      color: var(--ink-2);
    }
    .line {
      margin-top: 14px;
    }
    .line .muted {
      display: block;
      margin-top: 4px;
    }
    .payouts {
      margin-top: 14px;
    }
    .payouts .row {
      padding: 10px 0;
    }
    .confirm {
      margin-top: 12px;
    }
    .confirm .choice-row {
      margin-top: 10px;
    }
    .notice-error {
      margin-top: 12px;
    }
    .actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 14px;
    }
  `,
})
export class CreatorTax {
  private readonly api = inject(Api);

  readonly creatorId = input.required<string>();
  /** On the earnings page: no form, and the VAT for each payout. */
  readonly readOnly = input(false);
  readonly payouts = input<{ title: string; amountMinor: number; currency: Currency }[]>([]);

  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly marketLabel = MARKET_LABEL;

  protected readonly tax = signal<CreatorTaxView | null>(null);
  protected readonly country = signal<Market>('DE');
  protected readonly registered = signal(false);
  protected readonly choices = signal<CountryChoice[]>([]);
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly withVat = computed(() => {
    const rate = this.tax()?.payoutTax.rateBps ?? 0;
    return this.payouts().map((payout) => {
      const vat = Math.floor((payout.amountMinor * rate + 5000) / 10_000);
      return {
        title: payout.title,
        text:
          vat > 0
            ? `${formatMoney(payout.amountMinor, payout.currency)} + ${formatMoney(vat, payout.currency, 'always')} VAT`
            : `${formatMoney(payout.amountMinor, payout.currency)}, no VAT added`,
      };
    });
  });

  constructor() {
    effect(() => {
      const id = this.creatorId();
      untracked(async () => {
        try {
          this.show(await this.api.creatorTax(id));
        } catch {
          // The card is simply not shown.
        }
      });
    });
  }

  protected reset(): void {
    this.saved.set(false);
    this.choices.set([]);
    this.error.set(null);
  }

  /** `confirmed` is the creator's answer when the connection names another country. */
  protected async save(confirmed: string | null): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.saved.set(false);
    try {
      this.show(
        await this.api.updateCreatorTax(this.creatorId(), {
          taxCountry: this.country(),
          vatRegistered: this.registered(),
          device: deviceSignals(),
          confirmedCountry: confirmed,
        }),
      );
      this.choices.set([]);
      this.saved.set(true);
    } catch (error) {
      const api = error as ApiError;
      if (api.code === 'location_conflict') {
        this.choices.set((api.details as { countryChoices?: CountryChoice[] } | undefined)?.countryChoices ?? []);
      } else {
        this.error.set(api.message);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private show(tax: CreatorTaxView): void {
    this.tax.set(tax);
    this.country.set(tax.taxCountry);
    this.registered.set(tax.vatRegistered);
  }
}
