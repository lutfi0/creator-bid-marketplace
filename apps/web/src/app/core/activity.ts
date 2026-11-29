import { formatClosing, formatMoney, LOSS_REASON } from './format';
import type { AdvertiserActivity, CreatorActivity } from './models';

/** An activity entry turned into words: used by the bell and by the home pages. */
export interface ActivityItem {
  key: string;
  at: string;
  /** Who it is about: shown as their picture, or their initials. */
  name: string;
  subject: { kind: 'brand' | 'person'; ref: string };
  title: string;
  body: string;
  link: unknown[];
  /** What the main action is called, when there is one worth a button. */
  action: string | null;
  tone: 'good' | 'info' | 'plain';
  /** True when the user should do something about it. */
  needsAction: boolean;
}

export function describeCreatorActivity(item: CreatorActivity, creatorId: string, now: number): ActivityItem {
  const link = ['/creator', creatorId, 'discover', item.campaignId];
  const base = {
    key: `${item.kind}:${item.campaignId}`,
    at: item.at,
    name: item.advertiserName,
    subject: { kind: 'brand' as const, ref: item.advertiserId ?? item.advertiserName },
    link,
  };
  const money = 'amountMinor' in item ? formatMoney(item.amountMinor, item.currency) : '';
  switch (item.kind) {
    case 'won': {
      // An accepted offer reads differently at each stage of its delivery.
      const delivery = { ...base, link: [...link, 'delivery'] };
      switch (item.stage) {
        case 'in_review':
          return {
            ...delivery,
            title: `Your video for ${item.title} is with ${item.advertiserName}`,
            body: 'They approve it or ask once for a change. Do not post it yet.',
            action: null,
            tone: 'plain',
            needsAction: false,
          };
        case 'revision_requested':
          return {
            ...delivery,
            title: `${item.advertiserName} asked for a change on ${item.title}`,
            body: 'It is the one round of changes. Send version 2 for their approval.',
            action: 'Send version 2',
            tone: 'info',
            needsAction: true,
          };
        case 'approved':
          return {
            ...delivery,
            title: `Approved: post your video for ${item.title}`,
            body: `Post it and send the link. That releases your ${money}.`,
            action: 'Submit link',
            tone: 'good',
            needsAction: true,
          };
        case 'completed':
          return {
            ...delivery,
            title: `${money} earned on ${item.title}`,
            body: `Your video is posted and the payout from ${item.advertiserName} is released.`,
            action: null,
            tone: 'good',
            needsAction: false,
          };
        default:
          return {
            ...delivery,
            title: `You earn ${money} on ${item.title}`,
            body: `${item.advertiserName} accepted your offer. Upload your video for their review.`,
            action: 'Upload video',
            tone: 'good',
            needsAction: true,
          };
      }
    }
    case 'not_selected':
      return {
        ...base,
        title: `Not selected: ${item.title}`,
        body: `${item.lossReason ? LOSS_REASON[item.lossReason] : 'Other offers were chosen'}. Your offer was ${money}.`,
        action: null,
        tone: 'plain',
        needsAction: false,
      };
    case 'closing_soon':
      return {
        ...base,
        title: `${formatClosing(item.deadline, now).text}: ${item.title}`,
        body: `Your offer is ${money}. You can still change it.`,
        action: 'Review offer',
        tone: 'info',
        needsAction: true,
      };
    case 'direct_offer':
      return {
        ...base,
        link: ['/creator', creatorId, 'offers', 'direct'],
        title: `${item.advertiserName} offers you ${money} directly`,
        body: `For ${item.title}. ${formatClosing(item.deadline, now).text.replace('Closes', 'Answer by').replace('Closing now', 'Answer due now')}.`,
        action: 'Read offer',
        tone: 'info',
        needsAction: true,
      };
    case 'direct_counter_declined':
      return {
        ...base,
        link: ['/creator', creatorId, 'offers', 'direct'],
        title: `${item.advertiserName} declined your counter`,
        body: `For ${item.title}. Your counter was ${money}.`,
        action: null,
        tone: 'plain',
        needsAction: false,
      };
    case 'new_match':
      return {
        ...base,
        title: `New match: ${item.title}`,
        body: `${item.advertiserName}. Suggested ${formatMoney(item.rangeLowMinor, item.currency).replace(` ${item.currency}`, '')} to ${formatMoney(item.rangeHighMinor, item.currency)}.`,
        action: 'View',
        tone: 'info',
        needsAction: true,
      };
  }
}

export function describeAdvertiserActivity(item: AdvertiserActivity, advertiserId: string, now: number, brand = ''): ActivityItem {
  const link = ['/advertiser', advertiserId, 'campaigns', item.campaignId];
  const base = {
    key: `${item.kind}:${item.campaignId}:${item.handle ?? ''}`,
    at: item.at,
    name: brand || item.title,
    subject: { kind: 'brand' as const, ref: advertiserId },
    link,
  };
  switch (item.kind) {
    case 'direct_countered':
    case 'direct_accepted':
    case 'direct_declined':
    case 'direct_expired': {
      const who = item.handle ? `@${item.handle}` : 'The creator';
      const amount = formatMoney(item.spentMinor ?? 0, item.currency);
      const words = {
        direct_countered: { title: `${who} countered with ${amount}`, body: `On your direct offer: ${item.title}. Accept or decline.`, action: 'Answer', needs: true },
        direct_accepted: { title: `${who} accepted your direct offer`, body: `${item.title}, for ${amount}. They upload the video next.`, action: 'View', needs: false },
        direct_declined: { title: `${who} declined your direct offer`, body: `${item.title}.`, action: null, needs: false },
        direct_expired: { title: `Your direct offer to ${who} expired`, body: `${item.title}. Nobody answered in time and nothing was charged.`, action: null, needs: false },
      }[item.kind];
      return {
        ...base,
        name: item.handle ?? item.title,
        subject: { kind: 'person', ref: item.handle ?? '' },
        link: ['/advertiser', advertiserId, 'direct'],
        title: words.title,
        body: words.body,
        action: words.action,
        tone: item.kind === 'direct_accepted' ? 'good' : item.kind === 'direct_countered' ? 'info' : 'plain',
        needsAction: words.needs,
      };
    }
    case 'report_ready':
      return {
        ...base,
        link: ['/advertiser', advertiserId, 'watchlist', 'reports'],
        title: 'Your watchlist report is ready',
        body: item.title,
        action: 'Read report',
        tone: 'info',
        needsAction: false,
      };
    case 'campaign_closed':
      return {
        ...base,
        title: `Closed: ${item.title}`,
        body:
          (item.winners ?? 0) > 0
            ? `${item.winners} of ${item.count} offers accepted. ${formatMoney(item.spentMinor ?? 0, item.currency)} spent.`
            : (item.count ?? 0) > 0
              ? 'No offer could be accepted. Your budget was returned.'
              : 'Nobody made an offer. Your budget was returned.',
        action: 'See result',
        tone: 'good',
        needsAction: false,
      };
    case 'offers_received':
      return {
        ...base,
        title: `${item.count} offer${item.count === 1 ? '' : 's'} on ${item.title}`,
        body: `${formatClosing(item.deadline, now).text}. Offers are accepted then.`,
        action: 'View offers',
        tone: 'info',
        needsAction: false,
      };
    case 'closing_soon':
      return {
        ...base,
        title: `${formatClosing(item.deadline, now).text}: ${item.title}`,
        body: 'Offers are accepted automatically when bidding closes.',
        action: 'View',
        tone: 'info',
        needsAction: false,
      };
    case 'video_delivered':
      return {
        ...base,
        name: item.handle ?? item.title,
        subject: { kind: 'person', ref: item.handle ?? '' },
        title: `@${item.handle} posted their video`,
        body: `For ${item.title}.`,
        action: 'View',
        tone: 'good',
        needsAction: false,
        link: item.bidId ? [...link, 'deliveries', item.bidId] : link,
      };
    case 'video_uploaded':
      return {
        ...base,
        name: item.handle ?? item.title,
        subject: { kind: 'person', ref: item.handle ?? '' },
        title: `@${item.handle} sent version ${item.count ?? 1} for review`,
        body: `For ${item.title}. Approve it, or ask once for a change.`,
        action: 'Review',
        tone: 'info',
        needsAction: true,
        link: item.bidId ? [...link, 'deliveries', item.bidId] : link,
      };
  }
}
