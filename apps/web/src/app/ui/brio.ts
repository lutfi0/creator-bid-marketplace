import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type BrioState = 'idle' | 'thinking' | 'search' | 'done';

/**
 * Brio, the assistant's mascot: one character in a few states, on a round paper-coloured disc.
 *
 * The disc keeps one light colour in both themes on purpose. The character's body is dark green
 * and would vanish on the dark theme's surfaces; on its own disc it reads the same everywhere.
 * The artwork is four pictures of the same framing in /img/brio, so a state change is a swap.
 * Decorative: the text next to it says what is happening.
 */
@Component({
  selector: 'ui-brio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<img [src]="src()" alt="" [attr.width]="size()" [attr.height]="size()" decoding="async" />`,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()', '[class.working]': 'state() === "thinking" || state() === "search"', 'aria-hidden': 'true' },
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex: none;
      overflow: hidden;
      border-radius: 50%;
      /* A fixed light disc, not a theme token: see the note above. */
      background: #f5f4ef;
      box-shadow: inset 0 0 0 1px rgb(16 32 26 / 8%);
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      /* The pictures leave room for the sparks; at small sizes the face matters more. */
      scale: 1.14;
    }
    :host(.working) img {
      animation: bob 1.6s ease-in-out infinite;
    }
    @keyframes bob {
      50% {
        transform: translateY(-3%);
      }
    }
  `,
})
export class Brio {
  readonly state = input<BrioState>('idle');
  readonly size = input(56);
  // The server lets pictures be cached for a day; the number changes when the artwork does.
  protected readonly src = computed(() => `/img/brio/brio-${this.state()}.png?v=2`);
}
