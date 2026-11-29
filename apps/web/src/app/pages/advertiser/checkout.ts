import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api';
import { MoneyPipe } from '../../core/format';
import { onEvent } from '../../core/live';
import type { AdvertiserCampaignDetail } from '../../core/models';
import { deviceSignals, type PaymentsConfig, type PaymentView, type ProviderIntent } from '../../core/payments';
import { Icon } from '../../ui/icon';
import { MarkLoader } from '../../ui/mark';
import { CARD_NAME, cardKind, codeDigits, formatCardNumber, formatCode, formatExpiry, reformat } from '../../core/card';

/**
 * Paying for a campaign.
 *
 * The card goes from this page straight to the payment provider, with a secret that is good for
 * this one payment. It never passes through the BidBrief server. The provider reports the result
 * to the server with a signed message, and the page waits for the server to say the campaign is
 * paid. In this demo the provider is a simulation: no card is charged.
 */
@Component({
  selector: 'app-checkout',
  host: { '(window:pageshow)': 'restored($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, MoneyPipe, MarkLoader],
  template: `
    <div class="page">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a [routerLink]="['/advertiser', advertiserId(), 'campaigns']">Campaigns</a>
        <span aria-hidden="true">/</span>
        <a [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaignId()]">{{ title() }}</a>
        <span aria-hidden="true">/</span>
        <span>Payment</span>
      </nav>

      @if (loadError(); as message) {
        <div class="card empty">
          <h1 class="as-h3">This payment could not be loaded</h1>
          <p>{{ message }}</p>
          <a class="btn" style="margin-top: 16px" [routerLink]="['/advertiser', advertiserId(), 'campaigns']">Back to campaigns</a>
        </div>
      } @else if (payment(); as p) {
        @if (p.status === 'succeeded') {
          <div class="card done">
            <div class="band pattern-accent"></div>
            <div class="done-body">
              <span class="tick"><ui-icon name="check" [size]="26" /></span>
              <h1>Paid. Your campaign is open.</h1>
              <p class="lede">
                {{ p.totalMinor | money: p.currency : 'always' }}
                {{ p.demoSkipped ? 'marked as paid with the demo shortcut' : p.card ? 'paid with the card ending in ' + p.card.last4 : 'paid' }}.
                Matching creators can see it now, and bidding time has started.
              </p>
              <div class="done-actions">
                <a class="btn" [routerLink]="['/advertiser', advertiserId(), 'campaigns', campaignId()]">Open the campaign</a>
                <a class="btn btn-quiet" [routerLink]="['/advertiser', advertiserId(), 'home']">Home</a>
              </div>
            </div>
          </div>
        } @else {
          <header class="page-head">
            <div>
              <h1>Pay to publish</h1>
              <p class="lede">Creators see “{{ title() }}” as soon as the payment arrives. Budget you do not use comes back to you when bidding closes.</p>
            </div>
          </header>

          <div class="layout">
            <div class="stack">
              @if (p.needsConfirmation) {
                <section class="card card-pad" aria-labelledby="where-title">
                  <h2 id="where-title">Which country are you billed in?</h2>
                  <p class="secondary gap">
                    Your billing details say one country and your connection says another. The tax on this invoice depends on it, so please
                    confirm. Your answer is stored with the payment.
                  </p>
                  <div class="choice-row">
                    @for (choice of p.countryChoices; track choice.country) {
                      <button class="btn btn-quiet" type="button" [disabled]="busy()" (click)="confirmCountry(choice.country)">
                        {{ choice.name }} ({{ choice.source === 'profile' ? 'billing details' : 'connection' }})
                      </button>
                    }
                  </div>
                </section>
              } @else {
                <form class="card card-pad" (submit)="pay($event)" novalidate aria-labelledby="card-title">
                  <div class="card-title">
                    <h2 id="card-title">Card</h2>
                    <span class="chip chip-info">Simulated provider: no card is charged</span>
                  </div>

                  @if (p.status === 'failed' && p.failure && !cardError()) {
                    <p class="notice notice-error gap" role="alert">{{ p.failure.message }} Try again, or use another card.</p>
                  }
                  @if (p.status === 'requires_action') {
                    <p class="notice gap" role="status">
                      <span>This payment is waiting for approval at the bank.</span>
                      <button class="link" type="button" (click)="toBank()">Go to the approval page</button>
                    </p>
                  }

                  <div class="form-grid">
                    <label class="field wide">
                      <span class="label">Name on card</span>
                      <input class="input" name="ccname" autocomplete="cc-name" [value]="name()" (input)="name.set(text($event)); cardError.set(null)" />
                    </label>
                    <label class="field wide">
                      <span class="label card-label">Card number <span class="card-kind">{{ cardName() }}</span></span>
                      <input class="input num" name="cardnumber" inputmode="numeric" autocomplete="cc-number" placeholder="1234 1234 1234 1234" [value]="number()" (input)="typeNumber($event)" />
                    </label>
                    <label class="field">
                      <span class="label">Expires</span>
                      <input class="input num" name="exp" inputmode="numeric" autocomplete="cc-exp" placeholder="MM/YY" [value]="exp()" (input)="typeExpiry($event)" />
                    </label>
                    <label class="field">
                      <span class="label">Security code</span>
                      <input class="input num" name="cvc" inputmode="numeric" autocomplete="cc-csc" [placeholder]="codeLength() === 4 ? '4 digits' : '3 digits'" [value]="cvc()" (input)="typeCode($event)" />
                    </label>
                  </div>

                  @if (cardError(); as message) {
                    <p class="notice notice-error gap-top" role="alert">{{ message }}</p>
                  }
                  @if (!p.intent) {
                    <p class="notice gap-top" role="status">The payment provider could not be reached. <button class="link" type="button" (click)="refresh()">Try again</button></p>
                  }

                  <button class="btn btn-block pay" type="submit" [disabled]="busy() || !p.intent">
                    @if (waiting() || busy()) {
                      <ui-mark-loader [label]="waiting() ? 'Waiting for the payment to arrive' : 'Paying'" />
                    } @else {
                      {{ 'Pay ' + money(p.totalMinor, p) }}
                    }
                  </button>
                  <p class="small muted after">
                    The card goes straight to the payment provider and never through BidBrief’s server. The campaign opens when the provider
                    confirms the payment.
                  </p>
                </form>

                @if (config(); as c) {
                  <section class="card card-pad demo" aria-labelledby="demo-title">
                    <p class="eyebrow">For testing</p>
                    <h2 id="demo-title">Test cards</h2>
                    <p class="small muted gap">The provider is a stand-in that behaves like a real one. These numbers decide what happens. Any future date, any code.</p>
                    <ul class="cards">
                      @for (card of c.testCards; track card.number) {
                        <li>
                          <button type="button" class="test-card" (click)="fill(card.number)">
                            <span class="num">{{ card.number }}</span>
                            <span class="small muted">{{ card.outcome }}</span>
                            <span class="link">Fill in</span>
                          </button>
                        </li>
                      }
                    </ul>

                    @if (c.demoAccess) {
                      <hr class="divider" />
                      <div class="bypass">
                        <div>
                          <strong>Skip payment (demo)</strong>
                          <p class="small muted">
                            Marks this payment as made without a card. The provider still sends its confirmation, so the campaign opens the same
                            way. Only available while demo access is on.
                          </p>
                        </div>
                        <button class="btn btn-quiet btn-small" type="button" [disabled]="busy()" (click)="skip()">Skip payment (demo)</button>
                      </div>
                      <hr class="divider" />
                      <label class="field simulate">
                        <span class="label">Pretend my connection is in (demo)</span>
                        <select class="select" (change)="simulate($any($event.target).value)">
                          <option value="" [selected]="!simulated()">My real connection</option>
                          @for (country of simulateOptions; track country.code) {
                            <option [value]="country.code" [selected]="simulated() === country.code">{{ country.name }}</option>
                          }
                        </select>
                        <span class="hint">On a laptop the connection has no country. Choose one to see what happens when it disagrees with your billing country.</span>
                      </label>
                    }
                  </section>
                }
              }
            </div>

            <aside class="stack">
              <section class="card card-pad" aria-labelledby="order-title">
                <h2 id="order-title">Order</h2>
                <ul class="lines">
                  <li>
                    <span>Campaign budget<span class="small muted block">Platform fee included. Unused budget is returned.</span></span>
                    <span class="num">{{ p.netMinor | money: p.currency : 'always' }}</span>
                  </li>
                  <li>
                    <span>{{ p.tax.label }}</span>
                    <span class="num">{{ p.vatMinor | money: p.currency : 'always' }}</span>
                  </li>
                  <li class="total">
                    <span>Total</span>
                    <span class="num">{{ p.totalMinor | money: p.currency : 'always' }}</span>
                  </li>
                </ul>
                <p class="small secondary">{{ p.tax.explanation }}</p>
                <a class="link" [routerLink]="['/advertiser', advertiserId(), 'profile']">Change billing details</a>
              </section>

              <section class="card card-pad" aria-labelledby="evidence-title">
                <h2 id="evidence-title">Where you are billed</h2>
                <p class="small muted gap">
                  @switch (p.evidence.confidence) {
                    @case ('confirmed') {
                      {{ p.evidence.confirmedCountry ? 'You confirmed ' + p.tax.countryName + '.' : 'Your connection agrees with your billing details: ' + p.tax.countryName + '.' }}
                    }
                    @case ('conflict') {
                      Your billing details and your connection disagree. Please confirm on the left.
                    }
                    @default {
                      Taken from your billing details: {{ p.tax.countryName }}. Your connection could not confirm it.
                    }
                  }
                </p>
                <ul class="signals">
                  @for (signal of p.evidence.signals; track signal.source) {
                    <li>
                      <span class="signal-name">{{ signal.source === 'profile' ? 'Billing details' : signal.source === 'ip' ? 'Connection' : 'Device' }}</span>
                      <span class="small muted">{{ signal.detail }}</span>
                      <span class="chip" [class.chip-good]="signal.country && signal.country === p.evidence.country">{{ signal.country ?? 'unknown' }}</span>
                    </li>
                  }
                </ul>
                <p class="small muted">Tax assumes BidBrief is a company in Germany. It is a demo calculation, not tax advice.</p>
              </section>
            </aside>
          </div>
        }
      } @else {
        <div aria-busy="true">
          <div class="skeleton" style="height: 96px; margin-bottom: 16px"></div>
          <div class="skeleton" style="height: 360px"></div>
        </div>
      }
    </div>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(300px, 1fr);
      gap: 24px;
      align-items: start;
    }
    .stack {
      display: grid;
      gap: 16px;
      min-width: 0;
    }
    .gap {
      margin: 4px 0 16px;
    }
    .gap-top {
      margin-top: 14px;
    }
    .pay {
      margin-top: 18px;
    }
    .after {
      margin-top: 10px;
    }
    .card-label {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .card-kind {
      color: var(--ink-3);
      font-weight: 400;
    }
    .cards {
      display: grid;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .test-card {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 12px;
      width: 100%;
      padding: 9px 10px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .test-card:hover {
      background: var(--fill);
    }
    .bypass {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .bypass .btn {
      flex: none;
    }
    .simulate .select {
      max-width: 280px;
    }
    .lines {
      margin: 12px 0;
      padding: 0;
      list-style: none;
    }
    .lines li {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 10px 0;
      border-bottom: 1px solid var(--line);
    }
    .lines .total {
      border-bottom: 0;
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 700;
    }
    .block {
      display: block;
    }
    .signals {
      display: grid;
      gap: 10px;
      margin: 0 0 14px;
      padding: 0;
      list-style: none;
    }
    .signals li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0 12px;
      align-items: center;
    }
    .signal-name {
      font-weight: 600;
      font-size: 14px;
    }
    .signals .small {
      grid-column: 1;
    }
    .signals .chip {
      grid-column: 2;
      grid-row: 1 / span 2;
    }
    .done {
      overflow: hidden;
    }
    .band {
      height: 96px;
      background-color: var(--paper);
    }
    .done-body {
      display: grid;
      justify-items: start;
      gap: 6px;
      padding: 0 28px 28px;
    }
    .tick {
      display: inline-grid;
      place-items: center;
      width: 56px;
      height: 56px;
      margin-top: -28px;
      margin-bottom: 8px;
      border-radius: 50%;
      background: var(--lime);
      color: var(--on-lime);
      box-shadow: 0 0 0 5px var(--surface);
    }
    .done-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 16px;
    }
    @media (max-width: 1000px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 560px) {
      .bypass {
        flex-direction: column;
        align-items: flex-start;
      }
      .test-card {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .test-card .small {
        grid-column: 1;
        grid-row: 2;
      }
      .test-card .link {
        grid-row: 1 / span 2;
      }
    }
  `,
})
export class CheckoutPage {
  private readonly api = inject(Api);

  readonly advertiserId = input.required<string>();
  readonly campaignId = input.required<string>();

  protected readonly payment = signal<PaymentView | null>(null);
  protected readonly config = signal<PaymentsConfig | null>(null);
  private readonly campaign = signal<AdvertiserCampaignDetail | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** True between the provider taking the card and the server hearing about it. */
  protected readonly waiting = signal(false);
  protected readonly cardError = signal<string | null>(null);
  protected readonly simulated = signal('');

  protected readonly name = signal('');
  protected readonly number = signal('');
  protected readonly exp = signal('');
  protected readonly cvc = signal('');

  protected readonly title = computed(() => this.campaign()?.campaign.title ?? 'Campaign');
  /** Countries a tester can pretend to connect from: the ones served, and one that is not. */
  protected readonly simulateOptions = [
    { code: 'DE', name: 'Germany' },
    { code: 'FR', name: 'France' },
    { code: 'GB', name: 'United Kingdom' },
    { code: 'US', name: 'United States' },
    { code: 'NL', name: 'Netherlands (not a billing country here)' },
  ];

  /** The browser brought this page back from memory: what it shows may be long out of date. */
  protected restored(event: PageTransitionEvent): void {
    if (event.persisted) location.reload();
  }

  constructor() {
    effect(() => {
      const advertiserId = this.advertiserId();
      const campaignId = this.campaignId();
      untracked(() => {
        this.payment.set(null);
        this.loadError.set(null);
        this.simulated.set('');
        void this.start(advertiserId, campaignId);
      });
    });
    onEvent((event) => {
      if ('campaignId' in event && event.campaignId === this.campaignId() && this.payment()?.status !== 'succeeded') void this.reload();
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected readonly cardName = computed(() => CARD_NAME[cardKind(this.number())]);
  protected readonly codeLength = computed(() => codeDigits(cardKind(this.number())));

  protected typeNumber(event: Event): void {
    this.number.set(reformat(event.target as HTMLInputElement, formatCardNumber));
    // A shorter code may be all this kind of card has.
    this.cvc.set(formatCode(this.cvc(), cardKind(this.number())));
    this.cardError.set(null);
  }

  protected typeExpiry(event: Event): void {
    this.exp.set(reformat(event.target as HTMLInputElement, formatExpiry));
    this.cardError.set(null);
  }

  protected typeCode(event: Event): void {
    this.cvc.set(reformat(event.target as HTMLInputElement, (text) => formatCode(text, cardKind(this.number()))));
    this.cardError.set(null);
  }

  protected money(minor: number, payment: PaymentView): string {
    return new MoneyPipe().transform(minor, payment.currency, 'always');
  }

  protected fill(number: string): void {
    this.number.set(formatCardNumber(number));
    if (!this.name().trim()) this.name.set('Test Buyer');
    this.exp.set('12/34');
    this.cvc.set('123');
    this.cardError.set(null);
  }

  protected refresh(): Promise<void> {
    return this.quote({});
  }

  protected confirmCountry(country: string): Promise<void> {
    return this.quote({ confirmedCountry: country });
  }

  protected simulate(country: string): Promise<void> {
    this.simulated.set(country);
    return this.quote({});
  }

  /** Sends the card to the provider and waits for the server to hear that it worked. */
  protected async pay(event: Event): Promise<void> {
    event.preventDefault();
    const payment = this.payment();
    const config = this.config();
    if (!payment?.intent || !config) return;

    this.busy.set(true);
    this.cardError.set(null);
    try {
      const response = await fetch(`${config.providerUrl}/v1/payment_intents/${payment.intent.id}/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_secret: payment.intent.clientSecret,
          card: { number: this.number(), exp: this.exp(), cvc: this.cvc(), name: this.name() },
          return_url: location.pathname,
        }),
      });
      const body = (await response.json().catch(() => null)) as (ProviderIntent & { error?: { message: string } }) | null;
      if (!response.ok || !body) {
        const message = body?.error?.message ?? 'The payment provider did not answer. Try again in a moment.';
        // The simulated provider only takes numbers that could be real ones: point at the list that works.
        this.cardError.set(body && /card number/i.test(message) ? `${message} In this demo, use one of the test cards listed here: “Fill in” does it for you.` : message);
        return;
      }
      if (body.status === 'requires_action' && body.next_action) {
        location.assign(`${config.providerUrl}/${body.next_action.url}`);
        return;
      }
      if (body.status !== 'succeeded') {
        this.cardError.set(`${body.last_payment_error?.message ?? 'The payment did not go through.'} Try again, or use another card.`);
        await this.reload();
        return;
      }
      await this.waitUntilPaid();
    } catch {
      this.cardError.set('The payment provider could not be reached. Check your connection and try again.');
    } finally {
      this.busy.set(false);
      this.waiting.set(false);
    }
  }

  protected toBank(): void {
    const payment = this.payment();
    const config = this.config();
    if (!payment?.intent || !config) return;
    location.assign(
      `${config.providerUrl}/v1/payment_intents/${payment.intent.id}/authorize?client_secret=${payment.intent.clientSecret}&return_url=${encodeURIComponent(location.pathname)}`,
    );
  }

  protected async skip(): Promise<void> {
    this.busy.set(true);
    this.cardError.set(null);
    try {
      this.payment.set(await this.api.skipPayment(this.advertiserId(), this.campaignId()));
    } catch (error) {
      this.cardError.set((error as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }

  /** The provider confirms to the server a moment after it answers the browser. */
  private async waitUntilPaid(): Promise<void> {
    this.waiting.set(true);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await this.reload();
      if (this.payment()?.status === 'succeeded') return;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    this.cardError.set('The payment went through at the provider, but the confirmation has not arrived yet. This page updates when it does.');
  }

  private async start(advertiserId: string, campaignId: string): Promise<void> {
    void this.api.paymentsConfig().then((config) => this.config.set(config)).catch(() => undefined);
    void this.api.advertiserCampaign(advertiserId, campaignId).then((detail) => this.campaign.set(detail)).catch(() => undefined);
    await this.quote({});
  }

  /**
   * Works out the tax with what this browser knows and gets the payment ready at the provider.
   * A guest may not change anything, so for a guest the payment is only read.
   */
  private async quote(extra: { confirmedCountry?: string }): Promise<void> {
    this.busy.set(true);
    try {
      this.payment.set(
        await this.api.paymentQuote(this.advertiserId(), this.campaignId(), {
          device: deviceSignals(),
          simulateIpCountry: this.simulated() || null,
          ...extra,
        }),
      );
      this.loadError.set(null);
    } catch (error) {
      const api = error as ApiError;
      if (api.code === 'read_only') {
        await this.reload();
        this.cardError.set(api.message);
      } else if (this.payment()) {
        this.cardError.set(api.message);
      } else {
        this.loadError.set(api.message);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async reload(): Promise<void> {
    try {
      this.payment.set(await this.api.payment(this.advertiserId(), this.campaignId()));
      this.loadError.set(null);
    } catch (error) {
      if (!this.payment()) this.loadError.set((error as ApiError).message);
    }
  }
}
