import { computed, Injectable, signal } from '@angular/core';
import type { AudienceInsights } from '@bidbrief/domain';
import type { Delivery } from './delivery';
import type { CreatorPost, CreatorPostInput, PostCommentInput, Remeasured } from './insights';
import type {
  Advertiser,
  AdvertiserActivity,
  AdvertiserCampaign,
  AdvertiserCampaignDetail,
  AdvertiserCampaignListItem,
  AdvertiserInput,
  BrandProfile,
  CampaignInput,
  CampaignTermsInput,
  Creator,
  CreatorActivity,
  CreatorBidEntry,
  CreatorInput,
  Identities,
  MatchedCampaign,
  Meta,
  OwnBid,
  Preview,
  SystemStatus,
} from './models';

/** An error the server explained. `code` is stable, `message` is written for a person. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  /** Field errors of a rejected form, keyed by field name. */
  get fields(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries((this.details as { field: string; message: string }[]).map((d) => [d.field, d.message]));
  }
}

/** A read that also offers its last answer without waiting, for showing a page at once. */
interface Read<T, A extends unknown[]> {
  (...args: A): Promise<T>;
  peek(...args: A): T | null;
}

import type { BillingInput, BillingView, CreatorTaxView, LocationInput, PaymentsConfig, PaymentView } from './payments';

@Injectable({ providedIn: 'root' })
export class Api {
  /** The last successful answer to each read, by address. */
  private readonly last = new Map<string, unknown>();

  /** Addresses whose last request found the server unreachable or failing. */
  private readonly failing = signal<ReadonlySet<string>>(new Set());
  readonly trouble = computed(() => this.failing().size > 0);

  /** Notes whether a request got through. */
  report(url: string, ok: boolean): void {
    if (this.failing().has(url) !== ok) return;
    const next = new Set(this.failing());
    if (ok) next.delete(url);
    else next.add(url);
    this.failing.set(next);
  }

  /** A new page starts with a clean line. */
  clearTrouble(): void {
    if (this.failing().size > 0) this.failing.set(new Set());
  }


  /** Forgets every remembered answer, when the visitor acts as someone else. */
  clear(): void {
    this.last.clear();
  }

  meta = this.read<Meta, []>(() => '/api/meta');
  system = this.read<SystemStatus, []>(() => '/api/system');
  identities = this.read<Identities, []>(() => '/api/identities');

  createAdvertiser = (input: AdvertiserInput): Promise<Advertiser> => this.request('POST', '/api/advertisers', input);
  updateAdvertiser = (id: string, input: AdvertiserInput): Promise<Advertiser> => this.request('PUT', `/api/advertisers/${id}`, input);
  brand = this.read<BrandProfile, [id: string]>((id) => `/api/brands/${id}`);
  createCreator = (input: CreatorInput): Promise<Creator> => this.request('POST', '/api/creators', input);
  updateCreator = (id: string, input: CreatorInput): Promise<Creator> => this.request('PUT', `/api/creators/${id}`, input);

  creator = this.read<Creator, [id: string]>((id) => `/api/creators/${id}`);

  /* Audience insights and the posts they are measured from. */
  insights = this.read<AudienceInsights, [creatorId: string]>((id) => `/api/insights/creators/${id}`);
  creatorPosts = this.read<CreatorPost[], [creatorId: string]>((id) => `/api/creators/${id}/posts`);
  addPost = (creatorId: string, input: CreatorPostInput): Promise<Remeasured & { post: CreatorPost }> =>
    this.request('POST', `/api/creators/${creatorId}/posts`, input);
  updatePost = (creatorId: string, postId: string, input: CreatorPostInput): Promise<Remeasured & { post: CreatorPost }> =>
    this.request('PUT', `/api/creators/${creatorId}/posts/${postId}`, input);
  deletePost = (creatorId: string, postId: string): Promise<Remeasured> => this.request('DELETE', `/api/creators/${creatorId}/posts/${postId}`);
  addPostComment = (creatorId: string, postId: string, input: PostCommentInput): Promise<Remeasured> =>
    this.request('POST', `/api/creators/${creatorId}/posts/${postId}/comments`, input);
  deletePostComment = (creatorId: string, postId: string, commentId: string): Promise<Remeasured> =>
    this.request('DELETE', `/api/creators/${creatorId}/posts/${postId}/comments/${commentId}`);
  matchedCampaigns = this.read<MatchedCampaign[], [creatorId: string]>((id) => `/api/creators/${id}/campaigns`);
  creatorCampaign = this.read<MatchedCampaign, [creatorId: string, campaignId: string]>((id, campaignId) => `/api/creators/${id}/campaigns/${campaignId}`);
  creatorActivity = this.read<CreatorActivity[], [creatorId: string]>((id) => `/api/creators/${id}/activity`);
  creatorBids = this.read<CreatorBidEntry[], [creatorId: string]>((id) => `/api/creators/${id}/bids`);
  submitDelivery = (creatorId: string, campaignId: string, url: string): Promise<OwnBid> =>
    this.request('PUT', `/api/creators/${creatorId}/bids/${campaignId}/delivery`, { url });
  placeBid = (creatorId: string, campaignId: string, amountMinor: number): Promise<MatchedCampaign> =>
    this.request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor });
  withdrawBid = (creatorId: string, campaignId: string): Promise<void> =>
    this.request('DELETE', `/api/creators/${creatorId}/bids/${campaignId}`);

  advertiserActivity = this.read<AdvertiserActivity[], [advertiserId: string]>((id) => `/api/advertisers/${id}/activity`);
  advertiserCampaigns = this.read<AdvertiserCampaignListItem[], [advertiserId: string]>((id) => `/api/advertisers/${id}/campaigns`);
  advertiserCampaign = this.read<AdvertiserCampaignDetail, [advertiserId: string, campaignId: string]>(
    (id, campaignId) => `/api/advertisers/${id}/campaigns/${campaignId}`,
  );
  createCampaign = (advertiserId: string, input: CampaignInput): Promise<AdvertiserCampaign> =>
    this.request('POST', `/api/advertisers/${advertiserId}/campaigns`, input);
  previewCampaign = (terms: CampaignTermsInput): Promise<Preview> => this.request('POST', '/api/campaigns/preview', terms);

  /* Paying for a campaign, billing details and tax settings. */
  paymentsConfig = this.read<PaymentsConfig, []>(() => '/api/payments/config');
  payment = this.read<PaymentView, [advertiserId: string, campaignId: string]>((id, campaignId) => `/api/advertisers/${id}/campaigns/${campaignId}/payment`);
  paymentQuote = (advertiserId: string, campaignId: string, input: LocationInput): Promise<PaymentView> =>
    this.request('POST', `/api/advertisers/${advertiserId}/campaigns/${campaignId}/payment/quote`, input);
  skipPayment = (advertiserId: string, campaignId: string): Promise<PaymentView> =>
    this.request('POST', `/api/advertisers/${advertiserId}/campaigns/${campaignId}/payment/skip`, {});
  billing = this.read<BillingView, [advertiserId: string]>((id) => `/api/advertisers/${id}/billing`);
  updateBilling = (advertiserId: string, input: BillingInput): Promise<BillingView> => this.request('PUT', `/api/advertisers/${advertiserId}/billing`, input);
  creatorTax = this.read<CreatorTaxView, [creatorId: string]>((id) => `/api/creators/${id}/tax`);
  updateCreatorTax = (creatorId: string, input: LocationInput & { taxCountry: string; vatRegistered: boolean }): Promise<CreatorTaxView> =>
    this.request('PUT', `/api/creators/${creatorId}/tax`, input);

  /* The delivery of an accepted offer: the same view for both sides, each through its own address. */
  creatorDelivery = this.read<Delivery, [creatorId: string, campaignId: string]>((id, campaignId) => `/api/creators/${id}/bids/${campaignId}/delivery`);
  brandDelivery = this.read<Delivery, [advertiserId: string, campaignId: string, bidId: string]>(
    (id, campaignId, bidId) => `/api/advertisers/${id}/campaigns/${campaignId}/deliveries/${bidId}`,
  );
  creatorDeliveryNote = (creatorId: string, campaignId: string, note: string): Promise<Delivery> =>
    this.request('POST', `/api/creators/${creatorId}/bids/${campaignId}/delivery/notes`, { note });
  brandDeliveryNote = (advertiserId: string, campaignId: string, bidId: string, note: string): Promise<Delivery> =>
    this.request('POST', `/api/advertisers/${advertiserId}/campaigns/${campaignId}/deliveries/${bidId}/notes`, { note });
  approveDelivery = (advertiserId: string, campaignId: string, bidId: string, note?: string): Promise<Delivery> =>
    this.request('POST', `/api/advertisers/${advertiserId}/campaigns/${campaignId}/deliveries/${bidId}/approve`, note ? { note } : {});
  requestRevision = (advertiserId: string, campaignId: string, bidId: string, note: string): Promise<Delivery> =>
    this.request('POST', `/api/advertisers/${advertiserId}/campaigns/${campaignId}/deliveries/${bidId}/revision`, { note });

  private read<T, A extends unknown[]>(address: (...args: A) => string): Read<T, A> {
    const read = (async (...args: A): Promise<T> => {
      const url = address(...args);
      const answer = await this.request<T>('GET', url);
      this.last.set(url, answer);
      return answer;
    }) as Read<T, A>;
    read.peek = (...args: A): T | null => (this.last.get(address(...args)) as T | undefined) ?? null;
    return read;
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
      this.report(url, false);
      throw new ApiError(0, 'offline', 'The server could not be reached. Check your connection and try again.');
    }
    this.report(url, response.status < 500);
    if (response.status === 204) return undefined as T;

    const payload = (await response.json().catch(() => null)) as { error?: { code: string; message: string; details?: unknown } } | null;
    if (!response.ok) {
      throw new ApiError(
        response.status,
        payload?.error?.code ?? 'unknown',
        payload?.error?.message ?? 'Something went wrong. Please try again.',
        payload?.error?.details,
      );
    }
    return payload as T;
  }
}
