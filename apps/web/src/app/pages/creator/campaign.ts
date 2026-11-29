import { pageTitle } from '../../core/page-title';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { convertMinor, evaluateAgainstQuote, wholeUnits, type BidEvaluation } from '@bidbrief/domain';
import type { DeliveryStage } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { stageWords } from '../../core/delivery';
import {
  AmountPipe,
  DatePipe,
  formatAmount,
  LOSS_REASON,
  MARKET_LABEL,
  MoneyPipe,
  NumberPipe,
  parseAmount,
  PercentPipe,
  PLATFORM_LABEL,
  SCORE_PART_LABEL,
  TYPE_LABEL,
} from '../../core/format';
import { onEvent } from '../../core/live';
import type { MatchedCampaign } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { matchReason } from '../../ui/campaign-card';
import { Closes } from '../../ui/closes';
import { RangeBar } from '../../ui/range-bar';

/**
 * One campaign for one creator: read the brief, see what it would pay, name a rate.
 * After bidding closes the same page shows the result and, for a winner, the delivery step.
 */
@Component({
  selector: 'app-creator-campaign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, Closes, RangeBar, MoneyPipe, AmountPipe, NumberPipe, PercentPipe, DatePipe],
  templateUrl: './campaign.html',
  styleUrl: './campaign.css',
})
export class CreatorCampaignPage {
  private readonly api = inject(Api);
  protected readonly session = inject(Session);

  readonly creatorId = input.required<string>();
  readonly campaignId = input.required<string>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly partLabel = SCORE_PART_LABEL;
  protected readonly lossReason = LOSS_REASON;
  protected readonly deliveryWords = (stage: DeliveryStage) => stageWords(stage, 'creator');

  protected readonly campaign = signal<MatchedCampaign | null>(null);
  protected readonly loadError = signal<{ message: string; missing: boolean } | null>(null);
  protected readonly amountText = signal('');
  protected readonly busy = signal(false);
  protected readonly offerError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly confirmingWithdraw = signal(false);
  protected readonly videoUrl = signal('');
  protected readonly deliveryError = signal<string | null>(null);

  protected readonly creator = computed(() => this.session.creator(this.creatorId()));
  protected readonly open = computed(() => this.campaign()?.status === 'open');
  protected readonly amountMinor = computed(() => parseAmount(this.amountText()));
  protected readonly reason = computed(() => {
    const campaign = this.campaign();
    return campaign ? matchReason(campaign, this.creator()) : '';
  });

  /** The same rules the server applies, run while the creator types. */
  protected readonly evaluation = computed(() => {
    const campaign = this.campaign();
    const amount = this.amountMinor();
    return campaign && amount !== null ? evaluateAgainstQuote(campaign.quote, campaign, amount) : null;
  });

  protected readonly unchanged = computed(() => {
    const bid = this.campaign()?.ownBid;
    return !!bid && bid.amountMinor === this.amountMinor();
  });

  /** The amount in the creator's own currency, when the campaign pays in another one. */
  protected readonly converted = computed(() => {
    const campaign = this.campaign();
    const creator = this.creator();
    const amount = this.amountMinor();
    if (!campaign || !creator || amount === null || creator.displayCurrency === campaign.currency) return null;
    return { minor: convertMinor(amount, campaign.currency, creator.displayCurrency), currency: creator.displayCurrency };
  });

  constructor() {
    pageTitle(() => this.campaign()?.title);
    effect(() => {
      this.creatorId();
      this.campaignId();
      untracked(() => {
        const seen = this.api.creatorCampaign.peek(this.creatorId(), this.campaignId());
        this.campaign.set(seen);
        if (seen) this.startAmount(seen);
        this.notice.set(null);
        this.videoUrl.set('');
        void this.load(seen === null);
      });
    });
    onEvent((event) => {
      if (event.type === 'job.finished' || event.campaignId === this.campaignId()) void this.load(false);
    });
  }

  protected typed(event: Event): void {
    this.amountText.set((event.target as HTMLInputElement).value);
    this.offerError.set(null);
  }

  /** The cost per 1,000 views in minor units, rounded so the text never contradicts the verdict. */
  protected cpm(evaluation: BidEvaluation, targetCpmMinor: number): number {
    const rounded = Math.round(evaluation.adjustedCpm);
    if (evaluation.verdict === 'above_target') return Math.max(rounded, targetCpmMinor + 1);
    if (evaluation.verdict === 'at_or_below_target') return Math.min(rounded, targetCpmMinor);
    return rounded;
  }

  /** How many changes this page has made itself. A reload that began before the latest one is old news. */
  private writes = 0;

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const campaign = this.campaign();
    const amount = this.amountMinor();
    if (!campaign || amount === null || !this.evaluation()?.acceptable) return;

    this.busy.set(true);
    this.writes++;
    this.offerError.set(null);
    try {
      const updated = await this.api.placeBid(this.creatorId(), campaign.id, amount);
      this.campaign.set(updated);
      this.notice.set(campaign.ownBid ? 'Your offer is updated.' : 'Your offer is in. You can change it until bidding closes.');
    } catch (error) {
      this.offerError.set((error as ApiError).message);
      if ((error as ApiError).code === 'bidding_closed') void this.load(false);
    } finally {
      this.busy.set(false);
    }
  }

  protected async withdraw(): Promise<void> {
    const campaign = this.campaign();
    if (!campaign?.ownBid) return;
    this.busy.set(true);
    this.writes++;
    this.offerError.set(null);
    try {
      await this.api.withdrawBid(this.creatorId(), campaign.id);
      this.confirmingWithdraw.set(false);
      this.campaign.set({ ...campaign, ownBid: null });
      this.notice.set('Your offer is withdrawn.');
    } catch (error) {
      this.offerError.set((error as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async deliver(event: Event): Promise<void> {
    event.preventDefault();
    const campaign = this.campaign();
    if (!campaign?.ownBid) return;
    this.busy.set(true);
    this.deliveryError.set(null);
    try {
      const bid = await this.api.submitDelivery(this.creatorId(), campaign.id, this.videoUrl().trim());
      this.campaign.set({ ...campaign, ownBid: bid });
    } catch (error) {
      const api = error as ApiError;
      this.deliveryError.set(api.fields['url'] ?? api.message);
    } finally {
      this.busy.set(false);
    }
  }

  /** The rate field starts at the creator's own offer, or at the middle of the suggested range. */
  private startAmount(campaign: MatchedCampaign): void {
    this.amountText.set(formatAmount(campaign.ownBid?.amountMinor ?? wholeUnits(campaign.quote.suggestedMinor)).replaceAll(',', ''));
  }

  private async load(first: boolean): Promise<void> {
    const id = this.campaignId();
    try {
      const writes = this.writes;
      const campaign = await this.api.creatorCampaign(this.creatorId(), id);
      if (id !== this.campaignId() || writes !== this.writes) return;
      // This page's own offer is on its way: its answer is the one to show. The live event it
      // causes can overtake it, and must not read as a change made elsewhere.
      if (this.busy()) return;
      const before = this.campaign();
      this.campaign.set(campaign);
      this.loadError.set(null);
      if (first) {
        this.startAmount(campaign);
      } else if (before?.status === 'open' && campaign.status === 'closed') {
        this.notice.set('Bidding has closed. The result is below.');
      } else if (before && before.ownBid?.amountMinor !== campaign.ownBid?.amountMinor) {
        // The offer was changed somewhere else, for example in a second tab. Never leave an old
        // amount in the field, where one press would put it back.
        this.startAmount(campaign);
        this.confirmingWithdraw.set(false);
        this.notice.set('Your offer was changed in another window. This is the current one.');
      }
    } catch (error) {
      const api = error as ApiError;
      // A campaign that closed without an offer from this creator is no longer theirs to see.
      this.loadError.set({ message: api.message, missing: api.status === 404 });
      this.campaign.set(null);
    }
  }
}
