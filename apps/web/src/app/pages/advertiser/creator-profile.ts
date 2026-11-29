import { pageTitle } from '../../core/page-title';
import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked, computed } from '@angular/core';
import type { AudienceInsights } from '@bidbrief/domain';
import { Location } from '@angular/common';
import { Api, ApiError } from '../../core/api';
import { DatePipe } from '../../core/format';
import type { Creator } from '../../core/models';
import { AudienceQuality } from '../../ui/audience-quality';
import { BrandActions } from '../../ui/brand-actions';
import { CreatorSummary } from '../../ui/creator-summary';

/** A creator's profile, as a brand sees it when it looks at who made an offer. */
@Component({
  selector: 'app-creator-profile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CreatorSummary, AudienceQuality, BrandActions, DatePipe],
  template: `
    <div class="page narrow">
      <button class="link back" type="button" (click)="location.back()">Back</button>

      @if (error(); as message) {
        <div class="card empty">
          <h1 class="visually-hidden">Creator</h1>
          <h3>{{ missing() ? 'This creator could not be found' : 'This page could not be loaded' }}</h3>
          <p>{{ message }}</p>
        </div>
      } @else if (creator(); as c) {
        <h1 class="visually-hidden">{{ c.displayName }}</h1>
        <ui-brand-actions [advertiserId]="advertiserId()" [creatorId]="c.id" [name]="c.displayName" />
        @if (warning(); as w) {
          <p class="notice notice-error weak" role="status">
            <span>{{ w }}</span>
            <button class="link" type="button" (click)="evidence()">See the evidence</button>
          </p>
        }
        <div class="columns">
          <div>
            <div class="card card-pad"><ui-creator-summary [creator]="c" /></div>
            <p class="small muted note">
              On BidBrief since {{ c.createdAt | date }}. “Views per post there” is what counts towards your cost per 1,000 views. The
              engagement factor compares the creator with others of the same size and moves their price by up to 20% either way; it only
              rises above 1 when the figures are measured.
            </p>
          </div>
          <section class="card card-pad" aria-labelledby="audience-title">
            <h2 id="audience-title" class="heading">How real is the engagement?</h2>
            <ui-audience-quality [insights]="insights()" viewer="brand" [failed]="insightsFailed()" />
          </section>
        </div>
      } @else {
        <div class="skeleton" style="height: 360px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .narrow {
      max-width: 1100px;
    }
    .columns {
      display: grid;
      grid-template-columns: minmax(280px, 1fr) minmax(0, 1.5fr);
      gap: 24px;
      align-items: start;
    }
    .weak {
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .heading {
      margin-bottom: 16px;
    }
    @media (max-width: 1150px) {
      .columns {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .back {
      margin-bottom: 16px;
    }
    .note {
      margin-top: 14px;
    }
  `,
})
export class CreatorProfilePage {
  private readonly api = inject(Api);
  protected readonly location = inject(Location);

  readonly advertiserId = input.required<string>();
  readonly profileId = input.required<string>();
  protected readonly creator = signal<Creator | null>(null);
  protected readonly insights = signal<AudienceInsights | null>(null);
  protected readonly insightsFailed = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly warning = computed(() => {
    const x = this.insights();
    if (!x?.enough || x.score === null || x.flags.length === 0) return null;
    return `Audience quality ${x.score} of 100, with ${x.flags.length} warning${x.flags.length === 1 ? '' : 's'}: ${x.flags[0]!.title}.`;
  });

  protected evidence(): void {
    document.getElementById('audience-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  protected readonly missing = signal(false);

  constructor() {
    pageTitle(() => this.creator()?.displayName);
    effect(() => {
      const id = this.profileId();
      untracked(async () => {
        this.creator.set(this.api.creator.peek(id));
        this.insights.set(this.api.insights.peek(id));
        void this.api.insights(id).then(
          (insights) => id === this.profileId() && this.insights.set(insights),
          () => this.insightsFailed.set(true),
        );
        try {
          this.creator.set(await this.api.creator(id));
          this.error.set(null);
        } catch (error) {
          this.error.set((error as ApiError).message);
      this.missing.set((error as ApiError).status === 404);
        }
      });
    });
  }
}
