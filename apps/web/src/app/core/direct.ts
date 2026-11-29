import { inject, Injectable } from '@angular/core';
import type { CampaignType, Currency, Genre, Market, Platform, Trend } from '@bidbrief/domain';
import { Api, ApiError } from './api';

/** Shapes and calls for direct offers, the watchlist with its reports, and Brio. */

export type DirectOfferStatus = 'sent' | 'countered' | 'accepted' | 'declined' | 'expired' | 'withdrawn';

interface DirectOfferBase {
  id: string;
  title: string;
  brief: string;
  type: CampaignType;
  platform: Platform;
  market: Market;
  currency: Currency;
  /** What the creator would receive. */
  feeMinor: number;
  counterMinor: number | null;
  counterNote: string | null;
  counteredAt: string | null;
  status: DirectOfferStatus;
  declinedBy: 'creator' | 'brand' | null;
  declineReason: string | null;
  agreedMinor: number | null;
  /** The private campaign that carries an agreed deal. */
  campaignId: string | null;
  answerBy: string;
  createdAt: string;
  decidedAt: string | null;
}

/** A direct offer as the brand that made it sees it. */
export interface BrandDirectOffer extends DirectOfferBase {
  creator: { id: string; handle: string; displayName: string; avatarUrl: string | null; followers: number };
  feeBps: number;
  /** What the brand pays, platform fee included. */
  costMinor: number;
  counterCostMinor: number | null;
  agreedCostMinor: number | null;
}

/** A direct offer as the creator it was made to sees it. No fee on top, no brand-side figures. */
export interface CreatorDirectOffer extends DirectOfferBase {
  advertiser: { id: string; name: string; logoUrl: string | null };
  guide: { suggestedMinor: number; rangeLowMinor: number; rangeHighMinor: number; expectedViews: number; benchmarkCpmMinor: number } | null;
}

/** What a fair fee for one creator would be, with the working. */
export interface FairFee {
  currency: Currency;
  market: Market;
  platform: Platform;
  feeBps: number;
  benchmarkCpmMinor: number;
  expectedViews: number;
  qualityFactor: number;
  tierMedianEngagement: number;
  suggestedMinor: number;
  rangeLowMinor: number;
  rangeHighMinor: number;
  suggestedCostMinor: number;
}

export interface DirectOfferInput {
  creatorId: string;
  title: string;
  brief: string;
  type: CampaignType;
  currency: Currency;
  feeMinor: number;
  answerInSeconds: number;
}

export interface SeriesPoint {
  date: string;
  followers: number;
  avgViews: number;
}

/** A creator with their trend, as the watchlist and the reports show them. */
export interface TrendCreator {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  platform: Platform;
  genres: Genre[];
  audienceCountry: Market;
  followers: number;
  avgViews: number;
  engagementRate: number;
  trend: Trend;
  series: SeriesPoint[];
}

export interface Watchlist {
  ids: string[];
  creators: (TrendCreator & { followedAt: string })[];
}

export interface ReportContent {
  headline: string;
  focus: { genres: Genre[]; markets: Market[]; basedOn: 'campaigns' | 'watchlist' | 'none' };
  watchlist: (TrendCreator & { open: { kind: 'campaign_offer' | 'direct_offer'; title: string } | null })[];
  rising: TrendCreator[];
}

export interface BrandReport {
  id: string;
  trigger: 'scheduled' | 'manual';
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  content: ReportContent;
}

/* ---------- Brio ---------- */

export interface CreatorCard {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  platform: Platform;
  genres: Genre[];
  audienceCountry: Market;
  audienceShare: number;
  followers: number;
  avgViews: number;
  engagementRate: number;
  engagementVsTier: number;
  tier: string;
  trend: Trend;
  followed: boolean;
  /** Audience quality from 0 to 100, or null while the figures are self-reported. */
  qualityScore?: number | null;
  /** The conditions of the request this creator does not meet. Absent when they meet all of them. */
  misses?: string[];
  fairFee: { currency: Currency; suggestedMinor: number; rangeLowMinor: number; rangeHighMinor: number; costMinor: number; cpmMinor: number };
}

export interface OfferDraft {
  creatorId: string;
  creatorName: string;
  title: string;
  brief: string;
  type: CampaignType;
  currency: Currency;
  feeMinor: number;
  answerInDays: number;
}

export interface BriefDraft {
  title: string;
  brief: string;
  type: CampaignType;
  platform: Platform;
  market: Market;
  genres: Genre[];
  targetCpmMinor: number;
  currency: Currency;
  matchingCreators: number;
}

export type AssistantBlock =
  /** `note` is what the brand has to be told about the result, whoever wrote the answer. */
  | { type: 'creators'; title: string; creators: CreatorCard[]; total: number; note?: string }
  | { type: 'profile'; note?: string; creator: CreatorCard; series: SeriesPoint[]; history: { kind: 'campaign' | 'direct'; title: string; status: string; amountMinor: number; currency: Currency; at: string }[] }
  | { type: 'comparison'; creators: CreatorCard[]; note?: string }
  | { type: 'watchlist'; creators: CreatorCard[] }
  | { type: 'offer_draft'; draft: OfferDraft; creator: CreatorCard }
  | { type: 'brief_draft'; draft: BriefDraft };

export interface AssistantStep {
  tool: string;
  label: string;
}

export interface AssistantRequest {
  id: string;
  prompt: string;
  status: 'running' | 'done' | 'failed';
  answer: string;
  steps: AssistantStep[];
  blocks: AssistantBlock[];
  createdAt: string;
  finishedAt: string | null;
}

export interface AssistantPage {
  /** "full" with its language model, "basic" without. What it is made of is not the brand's concern. */
  mode: 'full' | 'basic';
  usage: { used: number; allowance: number; remaining: number };
  suggestions: string[];
  history: { id: string; prompt: string; status: 'done' | 'failed'; createdAt: string }[];
}

export type AssistantEvent =
  | { type: 'step'; step: AssistantStep }
  | { type: 'block'; block: AssistantBlock }
  | { type: 'text'; delta: string }
  | { type: 'reset' }
  | { type: 'done'; request: AssistantRequest }
  | { type: 'error'; message: string };

/** A draft handed from one page to the next: from Brio to the offer form, without a round trip to the server. */
let pendingOfferDraft: OfferDraft | null = null;
export const handOverDraft = (draft: OfferDraft): void => {
  pendingOfferDraft = draft;
};
export const takeDraft = (creatorId: string): OfferDraft | null => {
  const draft = pendingOfferDraft?.creatorId === creatorId ? pendingOfferDraft : null;
  pendingOfferDraft = null;
  return draft;
};

@Injectable({ providedIn: 'root' })
export class DirectApi {
  private readonly api = inject(Api);
  /* Direct offers, brand side. */
  brandOffers = (advertiserId: string): Promise<BrandDirectOffer[]> => this.request('GET', `/api/advertisers/${advertiserId}/direct-offers`);
  fairFee = (advertiserId: string, creatorId: string, currency?: Currency): Promise<FairFee> =>
    this.request('GET', `/api/advertisers/${advertiserId}/direct-offers/quote?creatorId=${creatorId}${currency ? `&currency=${currency}` : ''}`);
  sendOffer = (advertiserId: string, input: DirectOfferInput): Promise<BrandDirectOffer> => this.request('POST', `/api/advertisers/${advertiserId}/direct-offers`, input);
  acceptCounter = (advertiserId: string, offerId: string): Promise<BrandDirectOffer> =>
    this.request('POST', `/api/advertisers/${advertiserId}/direct-offers/${offerId}/accept-counter`);
  declineCounter = (advertiserId: string, offerId: string, reason?: string): Promise<BrandDirectOffer> =>
    this.request('POST', `/api/advertisers/${advertiserId}/direct-offers/${offerId}/decline-counter`, { reason });
  withdrawOffer = (advertiserId: string, offerId: string): Promise<BrandDirectOffer> =>
    this.request('POST', `/api/advertisers/${advertiserId}/direct-offers/${offerId}/withdraw`);

  /* Direct offers, creator side. */
  creatorOffers = (creatorId: string): Promise<CreatorDirectOffer[]> => this.request('GET', `/api/creators/${creatorId}/direct-offers`);
  acceptOffer = (creatorId: string, offerId: string): Promise<CreatorDirectOffer> => this.request('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/accept`);
  counterOffer = (creatorId: string, offerId: string, amountMinor: number, note?: string): Promise<CreatorDirectOffer> =>
    this.request('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/counter`, { amountMinor, note });
  declineOffer = (creatorId: string, offerId: string, reason?: string): Promise<CreatorDirectOffer> =>
    this.request('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/decline`, { reason });

  /* Watchlist, trends and reports. */
  watchlist = (advertiserId: string): Promise<Watchlist> => this.request('GET', `/api/advertisers/${advertiserId}/watchlist`);
  follow = (advertiserId: string, creatorId: string): Promise<void> => this.request('PUT', `/api/advertisers/${advertiserId}/watchlist/${creatorId}`);
  unfollow = (advertiserId: string, creatorId: string): Promise<void> => this.request('DELETE', `/api/advertisers/${advertiserId}/watchlist/${creatorId}`);
  trend = (advertiserId: string, creatorId: string): Promise<TrendCreator & { followed: boolean }> =>
    this.request('GET', `/api/advertisers/${advertiserId}/trends/${creatorId}`);
  rising = (advertiserId: string, scope: 'focus' | 'all' = 'focus'): Promise<{ focus: ReportContent['focus']; scope: string; creators: TrendCreator[] }> =>
    this.request('GET', `/api/advertisers/${advertiserId}/rising?scope=${scope}`);
  reports = (advertiserId: string): Promise<BrandReport[]> => this.request('GET', `/api/advertisers/${advertiserId}/reports`);
  createReport = (advertiserId: string): Promise<BrandReport> => this.request('POST', `/api/advertisers/${advertiserId}/reports`);

  /* Brio. */
  assistant = (advertiserId: string): Promise<AssistantPage> => this.request('GET', `/api/advertisers/${advertiserId}/assistant`);
  assistantRequest = (advertiserId: string, requestId: string): Promise<AssistantRequest> =>
    this.request('GET', `/api/advertisers/${advertiserId}/assistant/requests/${requestId}`);

  /**
   * Asks Brio. The answer arrives as events while it works: what it looked at, each result, the
   * text. Resolves when the stream ends; a problem before the stream starts is thrown.
   */
  async ask(advertiserId: string, prompt: string, onEvent: (event: AssistantEvent) => void): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`/api/advertisers/${advertiserId}/assistant/requests`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
    } catch {
      throw new ApiError(0, 'offline', 'The server could not be reached. Check your connection and try again.');
    }
    if (!response.ok || !response.body) {
      const payload = (await response.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
      throw new ApiError(response.status, payload?.error?.code ?? 'unknown', payload?.error?.message ?? 'Brio could not start this request. Try again.');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end = buffer.indexOf('\n\n');
      while (end !== -1) {
        const chunk = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (chunk.startsWith('data: ')) {
          try {
            onEvent(JSON.parse(chunk.slice(6)) as AssistantEvent);
          } catch {
            // A broken event is skipped; the "done" event carries the whole answer again.
          }
        }
        end = buffer.indexOf('\n\n');
      }
    }
  }

  private async request<T>(method: string, url: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      this.api.report(url, false);
      throw new ApiError(0, 'offline', 'The server could not be reached. Check your connection and try again.');
    }
    this.api.report(url, response.status < 500);
    if (response.status === 204) return undefined as T;
    const payload = (await response.json().catch(() => null)) as { error?: { code: string; message: string; details?: unknown } } | null;
    if (!response.ok) {
      throw new ApiError(response.status, payload?.error?.code ?? 'unknown', payload?.error?.message ?? 'Something went wrong. Please try again.', payload?.error?.details);
    }
    return payload as T;
  }
}

/** "+6.1%", "-2%", or a dash when the history is too short to say. */
export function formatChange(change: number | null): string {
  if (change === null) return '–';
  const percent = Math.round(change * 1000) / 10;
  return `${percent > 0 ? '+' : ''}${percent}%`;
}

export const DIRECTION_LABEL: Record<Trend['direction'], string> = { rising: 'Rising', up: 'Growing', flat: 'Steady', down: 'Falling' };
