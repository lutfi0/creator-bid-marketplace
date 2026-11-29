import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Currency } from '@bidbrief/domain';
import { formatAmount } from '../core/format';

/**
 * The price scale of one campaign for one creator: the suggested range, the ceiling, and where
 * the creator's bid sits. The scale runs from zero to a little past the ceiling.
 */
@Component({
  selector: 'ui-range-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="track" role="img" [attr.aria-label]="description()">
      <div class="range" [style.left.%]="pos(low())" [style.width.%]="pos(high()) - pos(low())"></div>
      <div class="tick" [style.left.%]="pos(ceiling())"></div>
      @if (bid() !== null) {
        <div class="marker" [class.out]="bid()! > ceiling()" [style.left.%]="pos(bid()!)"></div>
      }
    </div>
    <div class="scale small num" aria-hidden="true">
      <span [style.left.%]="pos(low())">{{ text(low()) }}</span>
      @if (pos(ceiling()) - pos(high()) > 14 && pos(high()) - pos(low()) > 10) {
        <span [style.left.%]="pos(high())">{{ text(high()) }}</span>
      }
      <span class="max" [style.left.%]="pos(ceiling())">Max {{ text(ceiling()) }}</span>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .track {
      position: relative;
      height: 8px;
      margin: 10px 0 8px;
      border-radius: 4px;
      background: var(--fill);
    }
    .range {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 4px;
      background: var(--lime);
    }
    .tick {
      position: absolute;
      top: -5px;
      bottom: -5px;
      width: 2px;
      margin-left: -1px;
      background: var(--ink);
    }
    .marker {
      position: absolute;
      top: 50%;
      width: 16px;
      height: 16px;
      margin: -8px 0 0 -8px;
      border: 3px solid var(--surface);
      border-radius: 50%;
      background: var(--ink);
      box-shadow: 0 0 0 1px var(--ink);
      transition: left 0.15s ease-out;
    }
    .marker.out {
      background: var(--danger);
      box-shadow: 0 0 0 1px var(--danger);
    }
    .scale {
      position: relative;
      height: 20px;
      color: var(--ink-3);
    }
    .scale span {
      position: absolute;
      transform: translateX(-50%);
      white-space: nowrap;
    }
    .scale .max {
      color: var(--ink);
      transform: translateX(-100%);
      padding-right: 0;
      margin-left: 14px;
    }
  `,
})
export class RangeBar {
  readonly low = input.required<number>();
  readonly high = input.required<number>();
  readonly ceiling = input.required<number>();
  readonly bid = input<number | null>(null);
  readonly currency = input.required<Currency>();

  private readonly end = computed(() => Math.max(this.ceiling() * 1.08, 1));

  protected readonly description = computed(
    () =>
      `Suggested range ${this.text(this.low())} to ${this.text(this.high())} ${this.currency()}, maximum ${this.text(this.ceiling())} ${this.currency()}` +
      (this.bid() !== null ? `, your bid ${this.text(this.bid() as number)} ${this.currency()}` : ''),
  );

  protected pos(value: number): number {
    return Math.min(100, Math.max(0, (value / this.end()) * 100));
  }

  protected text(minor: number): string {
    return formatAmount(Math.floor(minor / 100) * 100);
  }
}
