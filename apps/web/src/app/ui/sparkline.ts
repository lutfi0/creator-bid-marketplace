import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { formatCompact, formatDate } from '../core/format';

/**
 * A small line of one measure over time, next to the number it explains.
 *
 * One series, one hue, one axis: the line wears a text ink, so it works on both themes without a
 * palette of its own, and the title beside it names what it shows (a single series needs no
 * legend). Two measures are two sparklines side by side, never two scales on one. Hovering or
 * focusing shows a crosshair and the value on that date; the same figures are in the text around
 * it, so nothing is carried by the picture alone.
 */
@Component({
  selector: 'ui-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + width + ' ' + height"
      [attr.width]="width"
      [attr.height]="height"
      role="img"
      [attr.aria-label]="summary()"
      tabindex="0"
      (pointermove)="move($event)"
      (pointerleave)="at.set(null)"
      (blur)="at.set(null)"
      (keydown)="key($event)"
    >
      @if (path(); as d) {
        <path [attr.d]="d" fill="none" stroke="var(--ink-2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      }
      @if (hover(); as h) {
        <line [attr.x1]="h.x" [attr.x2]="h.x" y1="2" [attr.y2]="height - 2" stroke="var(--line-strong)" stroke-width="1" />
        <circle [attr.cx]="h.x" [attr.cy]="h.y" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
      } @else if (last(); as p) {
        <circle [attr.cx]="p.x" [attr.cy]="p.y" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
      }
    </svg>
    @if (hover(); as h) {
      <span class="tip num" [style.left.px]="h.x" role="status">
        <strong>{{ h.value }}</strong>
        <span>{{ h.date }}</span>
      </span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
      line-height: 0;
    }
    svg {
      display: block;
      overflow: visible;
      border-radius: var(--radius-control);
      touch-action: pan-y;
    }
    .tip {
      position: absolute;
      bottom: calc(100% + 6px);
      z-index: 5;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px 9px;
      transform: translateX(-50%);
      border: 1px solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
      box-shadow: var(--shadow-pop);
      color: var(--ink);
      font-size: 12px;
      line-height: 1.2;
      white-space: nowrap;
      pointer-events: none;
    }
    .tip span {
      color: var(--ink-3);
    }
  `,
})
export class Sparkline {
  /** Dated values, oldest first. */
  readonly points = input.required<{ date: string; value: number }[]>();
  /** What the line shows, for assistive technology: "Followers". */
  readonly label = input('');

  protected readonly width = 132;
  protected readonly height = 40;
  private readonly pad = 6;
  /** Index of the point under the pointer, or null. */
  protected readonly at = signal<number | null>(null);

  private readonly coords = computed(() => {
    const points = this.points();
    if (points.length === 0) return [];
    const values = points.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const inner = this.width - this.pad * 2;
    return points.map((point, index) => ({
      x: this.pad + (points.length === 1 ? inner : (inner * index) / (points.length - 1)),
      // A flat series sits in the middle, not on the floor.
      y: max === min ? this.height / 2 : this.height - this.pad - ((point.value - min) / span) * (this.height - this.pad * 2),
      value: formatCompact(point.value),
      date: formatDate(point.date),
    }));
  });

  protected readonly path = computed(() => {
    const coords = this.coords();
    return coords.length > 1 ? coords.map((c, index) => `${index === 0 ? 'M' : 'L'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') : null;
  });
  protected readonly last = computed(() => this.coords().at(-1) ?? null);
  protected readonly hover = computed(() => {
    const index = this.at();
    return index === null ? null : (this.coords()[index] ?? null);
  });

  protected readonly summary = computed(() => {
    const points = this.points();
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last) return `${this.label()}: no history yet`;
    return `${this.label()} from ${formatCompact(first.value)} on ${formatDate(first.date)} to ${formatCompact(last.value)} on ${formatDate(last.date)}`;
  });

  protected move(event: PointerEvent): void {
    const coords = this.coords();
    if (coords.length === 0) return;
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * this.width;
    let nearest = 0;
    for (let i = 1; i < coords.length; i += 1) {
      if (Math.abs((coords[i] as { x: number }).x - x) < Math.abs((coords[nearest] as { x: number }).x - x)) nearest = i;
    }
    this.at.set(nearest);
  }

  /** Arrow keys walk the points, so the values can be read without a pointer. */
  protected key(event: KeyboardEvent): void {
    const count = this.coords().length;
    if (count === 0 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const current = this.at() ?? count - 1;
    this.at.set(Math.min(count - 1, Math.max(0, current + (event.key === 'ArrowRight' ? 1 : -1))));
  }
}
