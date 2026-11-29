import { pageTitle } from '../../core/page-title';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { DeliveryStage } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import { stageWords } from '../../core/delivery';
import {
  AmountPipe,
  CompactPipe,
  DatePipe,
  DateTimePipe,
  genreLabel,
  LOSS_REASON,
  MARKET_LABEL,
  MoneyPipe,
  NumberPipe,
  PercentPipe,
  PLATFORM_LABEL,
  TYPE_LABEL,
} from '../../core/format';
import { onEvent } from '../../core/live';
import type { AdvertiserCampaignDetail, MoneyMovement } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { BrioAsk } from '../../ui/brio-ask';
import { Closes } from '../../ui/closes';
import { PaymentSummary } from '../../ui/payment-summary';

const MOVEMENT_LABEL: Record<MoneyMovement['lines'][number]['label'], string> = {
  budget_reserved: 'Budget reserved',
  paid_to_creators: 'Paid to creators',
  platform_fee: 'Platform fee',
  returned_to_advertiser: 'Unused budget returned, before VAT',
};

@Component({
  selector: 'app-campaign-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, BrioAsk, Closes, MoneyPipe, AmountPipe, NumberPipe, CompactPipe, PercentPipe, DateTimePipe, DatePipe, PaymentSummary],
  templateUrl: './campaign-detail.html',
  styleUrl: './campaign-detail.css',
})
export class CampaignDetailPage {
  private readonly api = inject(Api);
  protected readonly session = inject(Session);

  readonly advertiserId = input.required<string>();
  readonly campaignId = input.required<string>();

  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly lossReason = LOSS_REASON;
  protected readonly words = (stage: DeliveryStage) => stageWords(stage, 'brand');
  protected readonly movementLabel = MOVEMENT_LABEL;
  protected readonly genreLabel = genreLabel;

  protected readonly detail = signal<AdvertiserCampaignDetail | null>(null);
  protected readonly tab = signal<'offers' | 'details' | 'money'>('offers');
  protected readonly videos = computed(() => (this.detail()?.bids ?? []).filter((bid) => bid.delivery).length);
  protected readonly error = signal<string | null>(null);

  protected readonly open = computed(() => this.detail()?.campaign.status === 'open');

  /** A search for more creators like the ones this campaign is looking for, in words Brio reads. */
  protected readonly asks = computed(() => {
    const campaign = this.detail()?.campaign;
    if (!campaign) return [];
    const genre = campaign.genres[0] ? `${genreLabel(campaign.genres[0])} creators` : 'Creators';
    return [`${genre} in ${this.marketLabel[campaign.market]} on ${campaign.platform === 'tiktok' ? 'TikTok' : 'Instagram'}`];
  });

  /** Ledger lines in the order they happened, without the ones that moved nothing. */
  protected readonly movements = computed(() =>
    (this.detail()?.moneyMovements ?? []).flatMap((movement) =>
      movement.lines
        .filter((line) => line.amountMinor > 0 || line.label === 'budget_reserved')
        .map((line) => ({ ...line, status: movement.status, at: movement.postedAt ?? movement.createdAt, problem: movement.lastError })),
    ),
  );

  /** Whether the accepted offers meet the target, judged the way offers are ranked. */
  protected readonly cpmOnTarget = computed(() => {
    const detail = this.detail();
    const effective = detail?.summary.effectiveCpmMinor;
    return effective !== null && effective !== undefined && detail ? effective <= detail.campaign.targetCpmMinor : null;
  });

  constructor() {
    pageTitle(() => this.detail()?.campaign.title);
    effect(() => {
      this.advertiserId();
      this.campaignId();
      untracked(() => {
        this.detail.set(this.api.advertiserCampaign.peek(this.advertiserId(), this.campaignId()));
        void this.load();
      });
    });
    onEvent((event) => {
      if (event.type === 'job.finished' || event.campaignId === this.campaignId()) void this.load();
    });
  }

  private async load(): Promise<void> {
    try {
      this.detail.set(await this.api.advertiserCampaign(this.advertiserId(), this.campaignId()));
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
