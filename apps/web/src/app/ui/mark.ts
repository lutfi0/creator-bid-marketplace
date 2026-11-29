import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The geometry of the mark, in a 30 by 20 box: two bowls side by side, the first leaning into the
 * second. One is the brief, one is the offer that answers it. Everything branded in the product is
 * drawn from these two paths, so a separator, a loader and the artwork on the first page are visibly the
 * same thing as the logo.
 */
export const BRIEF_BOWL = 'M1 1h3a9 9 0 0 1 0 18H1z';
export const OFFER_BOWL = 'M19 1h1.500a9 9 0 0 1 0 18H15z';

/**
 * How the two bowls are coloured:
 *   ink      both in the current text colour (the logo)
 *   duo      the brief in apricot, the offer in lime: the two accents and their meanings
 *   lime     both lime, for dark surfaces
 *   outline  drawn as lines only
 */
export type MarkTone = 'ink' | 'duo' | 'lime' | 'outline';

/** The mark on its own, in any size and tone. */
@Component({
  selector: 'ui-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.width]="size() * 1.500" [attr.height]="size()" viewBox="0 0 30 20" aria-hidden="true">
      <path class="brief" [attr.d]="brief" />
      <path class="offer" [attr.d]="offer" />
    </svg>
  `,
  host: { '[class]': '"tone-" + tone()' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    path {
      fill: currentColor;
    }
    :host(.tone-duo) .brief {
      fill: var(--apricot);
    }
    :host(.tone-duo) .offer {
      fill: var(--lime);
    }
    :host(.tone-lime) path {
      fill: var(--lime);
    }
    :host(.tone-outline) path {
      fill: none;
      stroke: var(--mark-stroke, currentColor);
      stroke-width: 1.500px;
      vector-effect: non-scaling-stroke;
    }
  `,
})
export class Mark {
  readonly size = input(19);
  readonly tone = input<MarkTone>('ink');
  protected readonly brief = BRIEF_BOWL;
  protected readonly offer = OFFER_BOWL;
}

/**
 * A separator that carries the mark.
 *
 *   start    the mark, then a hairline: opens a section
 *   center   hairline, mark, hairline: divides two parts of a page
 *   strip    a row of marks, alternating accents: the loud one, between big blocks
 */
@Component({
  selector: 'ui-brand-rule',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Mark],
  template: `
    @switch (variant()) {
      @case ('strip') {
        <span class="strip"></span>
      }
      @case ('center') {
        <span class="line"></span>
        <ui-mark [size]="12" tone="duo" />
        <span class="line"></span>
      }
      @default {
        <ui-mark [size]="12" tone="duo" />
        <span class="line"></span>
      }
    }
  `,
  host: { role: 'separator' },
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
    }
    .line {
      flex: 1;
      height: 1px;
      background: var(--line-strong);
    }
    .strip {
      flex: 1;
      height: 16px;
      background: var(--mark-strip) left center / 96px 16px repeat-x;
    }
  `,
})
export class BrandRule {
  readonly variant = input<'start' | 'center' | 'strip'>('start');
}

/**
 * An oversized mark bleeding off a corner of a surface. Purely decorative. The surface needs
 * `position: relative` and `overflow: hidden`, and its content should sit above (`z-index: 1`).
 */
@Component({
  selector: 'ui-watermark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Mark],
  template: `<ui-mark [size]="size()" [tone]="tone()" />`,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host {
      position: absolute;
      right: -12%;
      bottom: -28%;
      display: block;
      --mark-stroke: var(--lime);
      opacity: 0.450;
      pointer-events: none;
    }
  `,
})
export class Watermark {
  readonly size = input(110);
  readonly tone = input<MarkTone>('outline');
}

/** Waiting, said with the mark: the offer steps away from the brief and comes back to meet it. */
@Component({
  selector: 'ui-mark-loader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.width]="size() * 1.700" [attr.height]="size()" viewBox="-2 0 34 20" aria-hidden="true">
      <path class="brief" [attr.d]="brief" />
      <path class="offer" [attr.d]="offer" />
    </svg>
    @if (label()) {
      <span>{{ label() }}</span>
    }
  `,
  host: { role: 'status' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: inherit;
    }
    .brief {
      fill: var(--apricot);
      animation: lean 1.300s ease-in-out infinite;
    }
    .offer {
      fill: currentColor;
      animation: answer 1.300s ease-in-out infinite;
    }
    @keyframes answer {
      0%,
      100% {
        transform: translateX(2.500px);
      }
      50% {
        transform: translateX(-2px);
      }
    }
    @keyframes lean {
      0%,
      100% {
        transform: translateX(-1.500px);
      }
      50% {
        transform: translateX(0.500px);
      }
    }
  `,
})
export class MarkLoader {
  readonly size = input(14);
  readonly label = input('');
  protected readonly brief = BRIEF_BOWL;
  protected readonly offer = OFFER_BOWL;
}
