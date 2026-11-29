import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ApiError } from '../core/api';
import { WatchState } from '../core/watch';

/** The star that puts a creator on a brand's watchlist, or takes them off it. */
@Component({
  selector: 'ui-follow-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="follow"
      [class.on]="following()"
      [class.labelled]="labelled()"
      [attr.aria-pressed]="following()"
      [attr.title]="problem() ?? (following() ? 'On your watchlist. Click to remove.' : 'Add to your watchlist')"
      (click)="toggle($event)"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M12 3.600l2.600 5.300 5.800.800-4.200 4.100 1 5.800L12 16.900l-5.200 2.700 1-5.800-4.200-4.100 5.800-.800z"
          [attr.fill]="following() ? 'currentColor' : 'none'"
          stroke="currentColor"
          stroke-width="1.700"
          stroke-linejoin="round"
        />
      </svg>
      @if (labelled()) {
        <span>{{ following() ? 'Following' : 'Follow' }}</span>
      } @else {
        <span class="visually-hidden">{{ following() ? 'Remove ' + name() + ' from your watchlist' : 'Add ' + name() + ' to your watchlist' }}</span>
      }
    </button>
    @if (problem()) {
      <span class="failed" role="alert">Could not save. Try again.</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
    }
    .failed {
      color: var(--ink);
      font-size: 12px;
      font-weight: 600;
    }
    .follow {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      min-width: 36px;
      height: 36px;
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
      color: var(--ink-3);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition:
        border-color 0.15s,
        color 0.15s;
    }
    .follow.labelled {
      padding: 0 13px 0 10px;
      color: var(--ink);
    }
    .follow:hover {
      border-color: var(--line-strong);
      color: var(--ink);
    }
    .follow.on {
      border-color: var(--apricot);
      background: var(--apricot-soft);
      color: var(--apricot-ink);
    }
  `,
})
export class FollowButton {
  private readonly watch = inject(WatchState);

  readonly advertiserId = input.required<string>();
  readonly creatorId = input.required<string>();
  /** The creator's name, for the label read to assistive technology. */
  readonly name = input('this creator');
  readonly labelled = input(false);

  protected readonly problem = signal<string | null>(null);
  protected readonly following = computed(() => this.watch.ids().has(this.creatorId()));

  constructor() {
    effect(() => {
      const id = this.advertiserId();
      untracked(() => void this.watch.ensure(id));
    });
  }

  protected async toggle(event: Event): Promise<void> {
    // The star often sits on a card that is itself a link.
    event.preventDefault();
    event.stopPropagation();
    this.problem.set(null);
    try {
      await this.watch.toggle(this.advertiserId(), this.creatorId());
    } catch (error) {
      this.problem.set((error as ApiError).message);
    }
  }
}
