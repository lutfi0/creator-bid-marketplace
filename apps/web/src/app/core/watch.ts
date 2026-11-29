import { inject, Injectable, signal } from '@angular/core';
import { DirectApi } from './direct';

/**
 * Who the current brand follows, kept in one place so every star on every page agrees and a
 * click on one is seen by the others at once.
 */
@Injectable({ providedIn: 'root' })
export class WatchState {
  private readonly api = inject(DirectApi);
  private loadedFor: string | null = null;

  readonly ids = signal<ReadonlySet<string>>(new Set());

  /** Loads the brand's watchlist once per brand. Later calls for the same brand do nothing. */
  async ensure(advertiserId: string): Promise<void> {
    if (this.loadedFor === advertiserId) return;
    this.loadedFor = advertiserId;
    this.ids.set(new Set());
    await this.refresh(advertiserId);
  }

  async refresh(advertiserId: string): Promise<void> {
    try {
      const list = await this.api.watchlist(advertiserId);
      if (this.loadedFor === advertiserId) this.ids.set(new Set(list.ids));
    } catch {
      // The stars stay as they were.
    }
  }

  /** Follows or unfollows. The star changes at once and goes back if the server refuses. */
  async toggle(advertiserId: string, creatorId: string): Promise<void> {
    const before = this.ids();
    const following = before.has(creatorId);
    const next = new Set(before);
    if (following) next.delete(creatorId);
    else next.add(creatorId);
    this.ids.set(next);
    try {
      await (following ? this.api.unfollow(advertiserId, creatorId) : this.api.follow(advertiserId, creatorId));
    } catch (error) {
      this.ids.set(before);
      throw error;
    }
  }
}
