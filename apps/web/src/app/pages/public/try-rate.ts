import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { evaluateAgainstQuote } from '@bidbrief/domain';
import { AmountPipe } from '../../core/format';
import { Avatar } from '../../ui/avatar';
import { EXAMPLE_TERMS, MILA_QUOTE } from './landing-example';

const FROM = 30_000;
const TO = 80_000;

/** A creator's side to try: move your rate and see what the brand's rules would make of it. */
@Component({
  selector: 'app-try-rate',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, AmountPipe],
  template: `
    <div class="sheet">
      <header>
        <ui-avatar name="Luma Beauty" src="/img/brands/luma-beauty.png" kind="brand" />
        <span>
          <strong>Glow Renew Serum</strong>
          <span class="soft">Luma Beauty · TikTok · Germany</span>
        </span>
      </header>

      <label class="head" for="try-rate">
        <span>Your rate for one video</span>
        <span class="soft num">Suggested {{ quote.rangeLowMinor | amount }} to {{ quote.rangeHighMinor | amount }} EUR</span>
      </label>
      <output class="figure num" for="try-rate">{{ rate() | amount }} <small>EUR</small></output>
      <div class="track">
        <span class="band" [style.left.%]="at(quote.rangeLowMinor)" [style.width.%]="at(quote.rangeHighMinor) - at(quote.rangeLowMinor)"></span>
        <input id="try-rate" type="range" [min]="from" [max]="to" step="100" [value]="rate()" (input)="rate.set(+$any($event.target).value)" [attr.aria-valuetext]="(rate() | amount) + ' euros. ' + verdict().title" />
      </div>

      <p class="verdict" [class.good]="verdict().tone === 'good'" [class.stop]="verdict().tone === 'stop'" aria-live="polite">
        <span class="dot" aria-hidden="true">{{ verdict().tone === 'good' ? '✓' : '!' }}</span>
        <span><strong>{{ verdict().title }}</strong><span class="soft">{{ verdict().body }}</span></span>
      </p>
    </div>
  `,
  styleUrl: './try.css',
})
export class TryRate {
  protected readonly quote = MILA_QUOTE;
  protected readonly from = FROM;
  protected readonly to = TO;
  protected readonly rate = signal(Math.floor(MILA_QUOTE.suggestedMinor / 100) * 100);

  protected readonly verdict = computed(() => {
    const { verdict } = evaluateAgainstQuote(MILA_QUOTE, EXAMPLE_TERMS, this.rate());
    if (verdict === 'at_or_below_target') return { tone: 'good', title: 'At or under the brand’s target', body: 'Lower costs per view are accepted first, while the budget lasts.' };
    if (verdict === 'above_target') return { tone: 'warn', title: 'Above the brand’s target', body: 'Accepted only if budget is left after lower-cost offers.' };
    return { tone: 'stop', title: 'More than this campaign pays', body: 'The app would not send this one, so you never waste an offer.' };
  });

  protected at(minor: number): number {
    return ((minor - FROM) / (TO - FROM)) * 100;
  }
}
