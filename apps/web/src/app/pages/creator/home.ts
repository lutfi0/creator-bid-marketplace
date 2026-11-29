import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { followerTier, tierMedianEngagement } from '@bidbrief/domain';
import { describeCreatorActivity } from '../../core/activity';
import { Api, ApiError } from '../../core/api';
import { stageWords } from '../../core/delivery';
import { CompactPipe, DatePipe, formatClosing, formatMoney, MoneyPipe, PercentPipe, PLATFORM_LABEL } from '../../core/format';
import { Live, onEvent } from '../../core/live';
import type { CreatorActivity, CreatorBidEntry, MatchedCampaign } from '../../core/models';
import { Session } from '../../core/session';
import { Avatar } from '../../ui/avatar';
import { CampaignCard } from '../../ui/campaign-card';
import { Guide, type GuideAnswer, type GuideStep } from '../../ui/guide';
import { Icon } from '../../ui/icon';

/** Where a creator lands: what needs them, what fits them, and how they are doing. */
@Component({
  selector: 'app-creator-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, CampaignCard, Guide, Icon, MoneyPipe, CompactPipe, PercentPipe, DatePipe],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class CreatorHomePage {
  private readonly api = inject(Api);
  protected readonly session = inject(Session);
  private readonly live = inject(Live);

  readonly creatorId = input.required<string>();
  protected readonly creator = computed(() => this.session.creator(this.creatorId()));
  protected readonly platformLabel = PLATFORM_LABEL;

  protected readonly campaigns = signal<MatchedCampaign[] | null>(null);
  protected readonly bids = signal<CreatorBidEntry[]>([]);
  private readonly rawActivity = signal<CreatorActivity[]>([]);
  protected readonly error = signal<string | null>(null);

  protected readonly greeting = computed(() => {
    const hour = new Date(this.live.now()).getHours();
    const part = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    return `${part}, ${this.creator()?.displayName.split(' ')[0] ?? ''}`.replace(/, $/, '');
  });

  protected readonly attention = computed(() =>
    [...this.rawActivity()]
      // Work already agreed comes before offers that could be made. The order is otherwise by time.
      .sort((a, b) => Number(a.kind === 'new_match') - Number(b.kind === 'new_match'))
      .map((item) => describeCreatorActivity(item, this.creatorId(), this.live.now()))
      .filter((item) => item.needsAction)
      .slice(0, 4),
  );

  protected readonly summary = computed(() => {
    const waiting = this.rawActivity().filter((item) => item.kind === 'won' && stageWords(item.stage, 'creator').yours).length;
    const closing = this.rawActivity().filter((item) => item.kind === 'closing_soon').length;
    const fresh = this.rawActivity().filter((item) => item.kind === 'new_match').length;
    const parts: string[] = [];
    if (waiting) parts.push(`${waiting} deliver${waiting === 1 ? 'y' : 'ies'} waiting for you`);
    if (closing) parts.push(`${closing} offer${closing === 1 ? '' : 's'} closing within a day`);
    if (fresh) parts.push(`${fresh} new match${fresh === 1 ? '' : 'es'}`);
    return parts.length ? `${parts.join(', ')}.` : 'Nothing needs you right now.';
  });

  protected readonly recommended = computed(() => (this.campaigns() ?? []).filter((campaign) => !campaign.ownBid).slice(0, 4));
  protected readonly recent = computed(() => this.bids().filter((entry) => entry.bid.status === 'won' || entry.bid.status === 'lost').slice(0, 5));

  protected readonly earned = computed(() => {
    const totals = new Map<string, number>();
    for (const entry of this.bids()) {
      if (entry.bid.status === 'won') totals.set(entry.campaign.currency, (totals.get(entry.campaign.currency) ?? 0) + entry.bid.amountMinor);
    }
    const accepted = this.bids().filter((entry) => entry.bid.status === 'won');
    const out = new Map<string, number>();
    for (const entry of accepted) {
      if (entry.bid.payout === 'released') out.set(entry.campaign.currency, (out.get(entry.campaign.currency) ?? 0) + entry.bid.amountMinor);
    }
    return {
      released: out.size
        ? [...out].map(([currency, minor]) => formatMoney(minor, currency as 'EUR' | 'USD')).join(' + ')
        : formatMoney(0, this.creator()?.displayCurrency ?? 'EUR'),
      text: totals.size ? [...totals].map(([currency, minor]) => formatMoney(minor, currency as 'EUR' | 'USD')).join(' + ') : formatMoney(0, this.creator()?.displayCurrency ?? 'EUR'),
      accepted: accepted.length,
      awaiting: accepted.filter((entry) => entry.bid.deliveryStage && stageWords(entry.bid.deliveryStage, 'creator').yours).length,
    };
  });

  /** The guide's steps, ticked off from what this account has actually done. */
  protected readonly steps = computed<GuideStep[]>(() => {
    const base = ['/creator', this.creatorId()];
    const bids = this.bids();
    const accepted = bids.filter((entry) => entry.bid.status === 'won');
    const due = accepted.find((entry) => entry.bid.deliveryStage && stageWords(entry.bid.deliveryStage, 'creator').yours) ?? accepted.find((entry) => !entry.bid.delivery);
    return [
      {
        title: 'Add a photo to your profile',
        body: 'Brands see your profile next to your offer. A face and correct figures make it easier to say yes.',
        done: !!this.creator()?.avatarUrl,
        link: [...base, 'profile'],
        action: 'Open profile',
      },
      {
        title: 'Make your first offer',
        body: 'Pick a campaign that fits, read the brief and name your rate. The suggested range shows what the brand considers fair.',
        done: bids.length > 0,
        link: [...base, 'discover'],
        action: 'Find a campaign',
      },
      {
        title: 'Have an offer accepted',
        body: 'When bidding closes, offers are accepted from the lowest cost per 1,000 views until the budget is used. Nobody has to be online.',
        done: accepted.length > 0,
        link: [...base, 'offers'],
        action: 'See my offers',
      },
      {
        title: 'Deliver your video and get paid',
        body: 'Upload the cut for the brand’s review, post it once it is approved and send the link. That releases what you offered; the platform fee is on the brand’s side.',
        done: accepted.some((entry) => entry.bid.delivery),
        link: due ? [...base, 'discover', due.campaign.id, 'delivery'] : [...base, 'earnings'],
        action: due ? 'Open the delivery' : 'See earnings',
      },
    ];
  });

  protected readonly answers: GuideAnswer[] = [
    {
      question: 'How is my suggested rate worked out?',
      answer:
        'From your average views in the brand’s market, adjusted by how your engagement compares with creators of your size, times what the brand is ready to pay per 1,000 views. Unless a limit on the campaign is lower, the middle of the range meets the brand’s target exactly.',
    },
    {
      question: 'Does it cost me anything?',
      answer: 'No. Joining and making offers is free. You receive the amount you offered; the platform fee is charged to the brand on top of it.',
    },
    {
      question: 'What if the brand does not answer my video?',
      answer:
        'A brand has 5 days to approve your video or to ask for one change. If it says nothing, the video is approved automatically. After a change, version 2 can only be approved.',
    },
    {
      question: 'Do I have to be quick?',
      answer: 'No. Offers are sealed and you can change yours until bidding closes. Being early only matters in an exact tie.',
    },
    {
      question: 'Why can’t I see the brand’s budget?',
      answer:
        'A visible budget pulls every offer up towards it. You see what you need to decide: the brand’s target, your suggested range and the most the campaign can pay you.',
    },
    {
      question: 'Why was my offer not selected?',
      answer: 'Offers are accepted from the lowest cost per 1,000 views upwards until the budget is used. Each result comes with its reason.',
    },
    {
      question: 'When am I paid?',
      answer:
        'The amount you offered is held for you when the campaign closes. You upload the video, the brand approves it or asks once for a change, you post it and send the link, and the payout is released. Payments are simulated in this demo.',
    },
  ];

  protected readonly openOffers = computed(() => {
    const pending = this.bids().filter((entry) => entry.bid.status === 'pending');
    const next = pending.map((entry) => entry.campaign.biddingDeadline).sort()[0];
    return { count: pending.length, next: next ? formatClosing(next, this.live.now()).text.replace('Closes', 'Next closes') : 'None open' };
  });

  protected readonly averageMatch = computed(() => {
    const list = this.campaigns() ?? [];
    return list.length ? Math.round(list.reduce((sum, campaign) => sum + campaign.match.score, 0) / list.length) : null;
  });

  /** How the creator's engagement compares with others of their size, in words. */
  protected readonly standing = computed(() => {
    const creator = this.creator();
    if (!creator) return null;
    const median = tierMedianEngagement(creator.platform, creator.followers);
    const ratio = creator.engagementRate / median;
    const relation = ratio > 1.02 ? 'above' : ratio < 0.98 ? 'below' : 'at';
    // A figure the creator typed can lower the suggested rate but never raise it.
    const effect =
      relation === 'below'
        ? 'That lowers the rate suggested to you.'
        : relation === 'above'
          ? creator.figuresSource === 'measured'
            ? 'That raises the rate suggested to you.'
            : 'It will raise your suggested rate once it is measured from at least 8 of your posts.'
          : '';
    return { relation, effect, median, tier: followerTier(creator.followers).label };
  });

  constructor() {
    effect(() => {
      this.creatorId();
      const id = this.creatorId();
      untracked(() => {
        this.campaigns.set(this.api.matchedCampaigns.peek(id));
        this.bids.set(this.api.creatorBids.peek(id) ?? []);
        this.rawActivity.set(this.api.creatorActivity.peek(id) ?? []);
        void this.load();
      });
    });
    onEvent(() => void this.load());
  }

  private async load(): Promise<void> {
    const id = this.creatorId();
    try {
      const [campaigns, bids, activity] = await Promise.all([this.api.matchedCampaigns(id), this.api.creatorBids(id), this.api.creatorActivity(id)]);
      if (id !== this.creatorId()) return;
      this.campaigns.set(campaigns);
      this.bids.set(bids);
      this.rawActivity.set(activity);
      this.error.set(null);
    } catch (error) {
      this.error.set((error as ApiError).message);
    }
  }
}
