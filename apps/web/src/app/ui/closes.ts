import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { formatClosing, formatDateTime } from '../core/format';
import { Live } from '../core/live';

/**
 * When bidding on a campaign closes, by the server's clock. A date until the last day, hours on
 * the last day, minutes in the last hour. Never seconds: offers are sealed, there is no race.
 */
@Component({
  selector: 'ui-closes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<time [attr.datetime]="deadline()" [title]="exact()" [class.soon]="state().soon">{{ text() }}</time>`,
  styles: `
    .soon {
      color: var(--apricot-ink);
    }
  `,
})
export class Closes {
  private readonly live = inject(Live);
  readonly deadline = input.required<string>();
  /** `short` drops the leading word: "Fri 4 Dec" in place of "Closes Fri 4 Dec". */
  readonly short = input(false);

  protected readonly exact = computed(() => formatDateTime(this.deadline()));
  protected readonly state = computed(() => formatClosing(this.deadline(), this.live.now()));
  protected readonly text = computed(() => {
    const text = this.state().text;
    return this.short() ? text.replace(/^Closes (in )?/, '').replace(/^Closing now$/, 'now') : text;
  });
}
