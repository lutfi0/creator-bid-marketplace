import { randomUUID } from 'node:crypto';
import { PaymentProviderError, type PaymentIntent, type PaymentProvider } from './payments';

/**
 * An in-memory payment provider for tests. It keeps intents, applies the same test cards as the
 * simulated provider and hands out webhook messages the test delivers itself, so a test decides
 * when, and how often, a webhook arrives.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'paysim';
  readonly intents = new Map<string, PaymentIntent>();
  readonly refunds: { id: string; intentId: string; amountMinor: number }[] = [];
  /** While true, every call fails the way an unreachable provider would. */
  down = false;
  private readonly byKey = new Map<string, string>();
  private readonly refundByKey = new Map<string, string>();

  async createIntent(input: { amountMinor: number; currency: string; metadata: Record<string, string>; idempotencyKey: string }): Promise<PaymentIntent> {
    this.check();
    const known = this.byKey.get(input.idempotencyKey);
    if (known) return this.get(known);
    const intent: PaymentIntent = {
      id: `pi_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
      clientSecret: `secret_${randomUUID()}`,
      status: 'requires_payment',
      amountMinor: input.amountMinor,
      currency: input.currency,
      card: null,
      failure: null,
      demo: false,
    };
    this.intents.set(intent.id, intent);
    this.byKey.set(input.idempotencyKey, intent.id);
    return { ...intent };
  }

  async updateIntent(id: string, amountMinor: number): Promise<PaymentIntent> {
    this.check();
    const intent = this.get(id);
    if (intent.status === 'succeeded') throw new PaymentProviderError(400, 'intent_already_paid', 'A paid intent cannot change.');
    intent.amountMinor = amountMinor;
    return { ...intent };
  }

  async retrieveIntent(id: string): Promise<PaymentIntent> {
    this.check();
    return { ...this.get(id) };
  }

  async refund(input: { intentId: string; amountMinor: number; idempotencyKey: string }): Promise<{ id: string }> {
    this.check();
    const known = this.refundByKey.get(input.idempotencyKey);
    if (known) return { id: known };
    this.get(input.intentId);
    const id = `re_${this.refunds.length + 1}`;
    this.refunds.push({ id, intentId: input.intentId, amountMinor: input.amountMinor });
    this.refundByKey.set(input.idempotencyKey, id);
    return { id };
  }

  async completeForDemo(id: string): Promise<PaymentIntent> {
    this.check();
    const intent = this.get(id);
    intent.status = 'succeeded';
    intent.demo = true;
    intent.failure = null;
    return { ...intent };
  }

  /** In tests the "signature" is the word valid: what is tested is that a wrong one is refused. */
  readWebhook(rawBody: string, signature: string | undefined): { eventId: string; type: string; intent: PaymentIntent } | null {
    if (signature !== 'valid') return null;
    return JSON.parse(rawBody) as { eventId: string; type: string; intent: PaymentIntent };
  }

  /* What the browser and the provider would do, done by the test. */

  /** Pays an intent with a test card, as the browser would at the provider. */
  pay(id: string, cardNumber: string): PaymentIntent {
    const intent = this.get(id);
    const number = cardNumber.replaceAll(' ', '');
    intent.card = { brand: 'visa', last4: number.slice(-4) };
    if (number === '4242424242424242') {
      intent.status = 'succeeded';
      intent.failure = null;
    } else if (number === '4000002760003184') {
      intent.status = 'requires_action';
      intent.failure = null;
    } else {
      intent.status = 'failed';
      intent.failure =
        number === '4000000000009995'
          ? { code: 'insufficient_funds', message: 'The card has insufficient funds.' }
          : { code: 'card_declined', message: 'The card was declined.' };
    }
    return { ...intent };
  }

  /** The customer approves or refuses at the bank's confirmation step. */
  authorize(id: string, approve: boolean): PaymentIntent {
    const intent = this.get(id);
    intent.status = approve ? 'succeeded' : 'failed';
    intent.failure = approve ? null : { code: 'authentication_failed', message: 'The payment was not approved at the bank.' };
    return { ...intent };
  }

  /** The webhook the provider would send for the intent's current state. */
  webhook(id: string, eventId = `evt_${randomUUID()}`): { body: string; signature: string } {
    const intent = this.get(id);
    const type =
      intent.status === 'succeeded' ? 'payment_intent.succeeded' : intent.status === 'failed' ? 'payment_intent.payment_failed' : 'payment_intent.requires_action';
    return { body: JSON.stringify({ eventId, type, intent }), signature: 'valid' };
  }

  private get(id: string): PaymentIntent {
    const intent = this.intents.get(id);
    if (!intent) throw new PaymentProviderError(404, 'resource_missing', `No such payment intent: ${id}`);
    return intent;
  }

  private check(): void {
    if (this.down) throw new PaymentProviderError(503, 'provider_unreachable', 'The payment provider could not be reached.');
  }
}
