import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Mark, type MarkTone } from './mark';

/** The logo: the mark (see `mark.ts`) with the name next to it. */
@Component({
  selector: 'ui-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Mark],
  template: `
    <ui-mark [size]="size()" [tone]="tone()" />
    @if (wordmark()) {
      <span class="word">BidBrief</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-size: 21px;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: var(--ink);
    }
  `,
})
export class Logo {
  readonly size = input(19);
  readonly wordmark = input(true);
  readonly tone = input<MarkTone>('ink');
}
