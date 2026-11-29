import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { DateTimePipe, MoneyPipe } from '../core/format';
import { onEvent } from '../core/live';
import type { PaymentView } from '../core/payments';

/** The payment behind a campaign, as the brand sees it on the Money tab: status, invoice, refund. */
@Component({
  selector: 'ui-payment-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MoneyPipe, DateTimePipe],
  template: `
    @if (payment(); as p) {
      <section class="card card-pad" aria-labelledby="payment-title">
        <div class="card-title">
          <h2 id="payment-title">Payment</h2>
          @if (p.status === 'succeeded') {
            <span class="chip chip-good">Paid {{ p.paidAt | dateTime }}</span>
          } @else {
            <a class="btn btn-small" [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaignId(), 'pay']">Pay now</a>
          }
        </div>

        @if (p.invoice; as invoice) {
          <div class="invoice">
            <div class="parties">
              <div>
                <span class="label">From</span>
                <strong>{{ invoice.seller.name }}</strong>
                <span class="small muted">{{ invoice.seller.address }}</span>
                <span class="small muted">VAT id {{ invoice.seller.vatId }}</span>
              </div>
              <div>
                <span class="label">To</span>
                <strong>{{ invoice.buyer.name }}</strong>
                <span class="small muted">{{ invoice.buyer.country }}</span>
                <span class="small muted">{{ invoice.buyer.vatId ? 'VAT id ' + invoice.buyer.vatId : 'No VAT id on file' }}</span>
              </div>
              <div>
                <span class="label">Invoice</span>
                <strong class="num">{{ invoice.number }}</strong>
                <span class="small muted">{{ invoice.issuedAt | dateTime }}</span>
              </div>
            </div>
            <ul class="lines">
              @for (line of invoice.lines; track line.label) {
                <li><span>{{ line.label }}</span><span class="num">{{ line.amountMinor | money: p.currency : 'always' }}</span></li>
              }
              <li class="total"><span>Total paid</span><span class="num">{{ invoice.totalMinor | money: p.currency : 'always' }}</span></li>
            </ul>
            <p class="small muted">{{ invoice.note }}</p>
          </div>
        } @else {
          <p class="secondary">
            {{ p.totalMinor | money: p.currency : 'always' }} is due ({{ p.netMinor | money: p.currency }} budget, {{ p.tax.label }}). Creators see the
            campaign once it is paid.
          </p>
        }

        <dl class="kv facts">
          <dt>Paid with</dt>
          <dd>
            @if (p.demoSkipped) {
              Demo shortcut, no card
            } @else if (p.card) {
              {{ p.card.brand }} ending in {{ p.card.last4 }}
            } @else {
              Not paid yet
            }
          </dd>
          <dt>Provider</dt>
          <dd>
            {{ p.provider === 'paysim' ? 'Simulated provider' : p.provider === 'seed' ? 'Demo history' : p.provider === 'none' ? 'Payments switched off' : p.provider }}
            @if (p.providerRef) {
              <span class="small muted num ref">{{ p.providerRef }}</span>
            }
          </dd>
          <dt>Taxed in</dt>
          <dd>{{ p.tax.countryName }}{{ p.evidence.confirmedCountry ? ', confirmed by you' : p.evidence.confidence === 'confirmed' ? ', matches your connection' : ', from your billing details' }}</dd>
          @if (p.refund; as refund) {
            <dt>Returned to you, VAT included</dt>
            <dd class="num">
              {{ refund.netMinor + refund.vatMinor | money: p.currency : 'always' }}
              <span class="small muted ref">
                {{ refund.status === 'succeeded' ? 'unused budget' + (refund.vatMinor > 0 ? ' with its VAT' : '') : 'refund failed, it is tried again automatically' }}
              </span>
            </dd>
          }
        </dl>
        <p class="small muted note">
          No card is charged in this demo: payments go through a simulated provider that behaves like a real one.
        </p>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: 16px;
    }
    .parties {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .parties > div {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .parties strong {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .lines {
      margin: 16px 0 10px;
      padding: 0;
      list-style: none;
      border-top: 1px solid var(--line);
    }
    .lines li {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 10px 0;
      border-bottom: 1px solid var(--line);
    }
    .lines .total {
      font-weight: 600;
    }
    .facts {
      margin-top: 16px;
    }
    .ref {
      display: block;
      overflow-wrap: anywhere;
    }
    .note {
      margin-top: 14px;
    }
    @media (max-width: 640px) {
      .parties {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class PaymentSummary {
  private readonly api = inject(Api);

  readonly advertiserId = input.required<string>();
  readonly campaignId = input.required<string>();
  protected readonly payment = signal<PaymentView | null>(null);

  constructor() {
    effect(() => {
      const advertiserId = this.advertiserId();
      const campaignId = this.campaignId();
      untracked(() => {
        this.payment.set(this.api.payment.peek(advertiserId, campaignId));
        void this.load();
      });
    });
    onEvent((event) => {
      if (event.type === 'job.finished' || ('campaignId' in event && event.campaignId === this.campaignId())) void this.load();
    });
  }

  private async load(): Promise<void> {
    const campaignId = this.campaignId();
    try {
      const payment = await this.api.payment(this.advertiserId(), campaignId);
      if (campaignId === this.campaignId()) this.payment.set(payment);
    } catch {
      // A campaign may have no payment (none was required). The section is then left out.
    }
  }
}
