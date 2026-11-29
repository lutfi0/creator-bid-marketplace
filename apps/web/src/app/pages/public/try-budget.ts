import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { selectWinners } from '@bidbrief/domain';
import { AmountPipe, NumberPipe } from '../../core/format';
import { Avatar } from '../../ui/avatar';
import { EXAMPLE_OFFERS, EXAMPLE_TERMS } from './landing-example';

/** A brand's side to try: move the budget and see who the closing rules would accept. */
@Component({
  selector: 'app-try-budget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, AmountPipe, NumberPipe],
  template: `
    <div class="sheet">
      <label class="head" for="try-budget">
        <span>Your budget</span>
        <span class="soft">Six offers are in. Move it.</span>
      </label>
      <output class="figure num" for="try-budget">{{ budget() | amount }} <small>EUR</small></output>
      <div class="track">
        <input id="try-budget" type="range" min="150000" max="360000" step="10000" [value]="budget()" (input)="budget.set(+$any($event.target).value)" />
      </div>

      <div class="filled" aria-hidden="true">
        @for (row of rows(); track row.id) {
          @if (row.won) {
            <span [style.flex-grow]="row.costMinor"></span>
          }
        }
        <span class="rest" [style.flex-grow]="result().refundMinor"></span>
      </div>

      <ul class="people">
        @for (row of rows(); track row.id) {
          <li [class.out]="!row.won">
            <ui-avatar [name]="row.name" [src]="row.photo" size="small" />
            <span class="name">{{ row.name }}</span>
            <span class="num soft">{{ row.costMinor | amount }}</span>
            <span class="tag">{{ row.won ? 'Accepted' : row.reason }}</span>
          </li>
        }
      </ul>

      <p class="sum num" aria-live="polite">
        <strong>{{ result().winners }} creator{{ result().winners === 1 ? '' : 's' }}</strong>
        {{ result().expectedViews | num }} expected views · {{ result().refundMinor | amount }} EUR comes back
      </p>
    </div>
  `,
  styleUrl: './try.css',
})
export class TryBudget {
  protected readonly budget = signal(EXAMPLE_TERMS.budgetMinor);
  protected readonly result = computed(() => selectWinners({ ...EXAMPLE_TERMS, budgetMinor: this.budget() }, EXAMPLE_OFFERS));
  /** In the order the rules look at them: the lowest cost per view first. */
  protected readonly rows = computed(() =>
    this.result().outcomes.map((outcome) => {
      const offer = EXAMPLE_OFFERS.find((one) => one.id === outcome.bidId)!;
      return {
        ...offer,
        costMinor: outcome.costMinor,
        won: outcome.status === 'won',
        reason: outcome.lossReason === 'exceeds_remaining_budget' ? 'No room left' : outcome.lossReason === 'above_creator_cap' ? 'Over one creator’s limit' : 'Too expensive',
      };
    }),
  );
}
