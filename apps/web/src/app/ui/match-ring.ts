import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A match score from 0 to 100, as a number inside a ring that fills with it. */
@Component({
  selector: 'ui-match-ring',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 36 36" [attr.width]="size()" [attr.height]="size()" aria-hidden="true">
      <circle cx="18" cy="18" r="15" fill="none" stroke="var(--fill)" stroke-width="3.500" />
      <circle cx="18" cy="18" r="15" fill="none" [attr.stroke]="score() >= 70 ? '#9fd32f' : '#f0a676'" stroke-width="3.500" stroke-linecap="round" pathLength="100" [attr.stroke-dasharray]="score() + ' 100'" transform="rotate(-90 18 18)" />
    </svg>
    <span class="num value">{{ score() }}</span>
    <span class="visually-hidden">of 100 {{ label() }}</span>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
    }
    .value {
      position: absolute;
      font-family: var(--font-display);
      font-size: 14px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
  `,
})
export class MatchRing {
  readonly score = input.required<number>();
  readonly label = input('match');
  readonly size = input(46);
}
