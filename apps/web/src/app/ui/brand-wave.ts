import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BRIEF_BOWL, OFFER_BOWL } from './mark';

/**
 * The wave: the mark itself, thrown from the top right corner and running down the panel.
 *
 * The first one is large and ringed by echoes of its own outline (the burst). The rest follow one
 * smooth curve, each turned along it and a step smaller than the one before, with even air
 * between them. Order is the point: every shape on this panel is recognisably the logo, and none
 * of them touch.
 *
 * Positions are computed once from a few numbers, so the artwork is the same on every visit.
 */

interface Piece {
  x: number;
  y: number;
  angle: number;
  scale: number;
  tone: 'lime' | 'apricot' | 'paper' | 'line';
  delay: number;
}

const WIDTH = 720;
const HEIGHT = 1100;
const TONES: Piece['tone'][] = ['lime', 'apricot', 'line', 'paper'];

/**
 * The spine of the wave, t from 0 (top right) to 1 (past the bottom edge). It swings left in the
 * upper half and comes back, staying clear of the words at the bottom left.
 */
function spine(t: number): [number, number] {
  const swing = Math.sin(t * Math.PI * 2.150);
  return [548 - 150 * swing - 55 * swing * swing + 40 * t, 190 + t * 1020];
}

/** The mark is 29 units wide and 18 tall. It stacks along the curve, so its height sets the spacing. */
function layOut(): Piece[] {
  const pieces: Piece[] = [];
  let t = 0;
  let scale = 9.600;
  for (let index = 0; t < 1 && index < 30; index += 1) {
    const [x, y] = spine(t);
    const [x2, y2] = spine(t + 0.004);
    pieces.push({
      x,
      y,
      // Upright where the curve falls straight, leaning gently with it where it swings.
      angle: ((Math.atan2(y2 - y, x2 - x) * 180) / Math.PI - 90) * 0.700,
      scale,
      tone: TONES[index % TONES.length]!,
      delay: index * 0.075,
    });
    const next = Math.max(1.500, scale * 0.800);
    const step = ((scale + next) * 18) / 2 + 12 + scale * 2.400;
    let travelled = 0;
    let [px, py] = [x, y];
    while (travelled < step && t < 1.100) {
      t += 0.002;
      const [qx, qy] = spine(t);
      travelled += Math.hypot(qx - px, qy - py);
      [px, py] = [qx, qy];
    }
    scale = next;
  }
  return pieces;
}

@Component({
  selector: 'ui-brand-wave',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="'0 0 ' + width + ' ' + height" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
      <!-- The burst: the outline of the first mark, three times, each wider and fainter. -->
      @for (echo of echoes; track echo) {
        <g [attr.transform]="place(first, echo.grow)">
          <g transform="translate(-14.500 -10)">
            <path class="echo" [style.opacity]="echo.opacity" [style.animation-delay.s]="echo.delay" [attr.d]="brief" />
            <path class="echo" [style.opacity]="echo.opacity" [style.animation-delay.s]="echo.delay" [attr.d]="offer" />
          </g>
        </g>
      }
      @for (piece of pieces; track $index) {
        <g [attr.transform]="place(piece, 1)">
          <g class="piece" [class]="'piece ' + piece.tone" [style.animation-delay.s]="piece.delay">
            <g transform="translate(-14.500 -10)">
              <path [attr.d]="brief" />
              <path [attr.d]="offer" />
            </g>
          </g>
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      overflow: hidden;
      pointer-events: none;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    path {
      vector-effect: non-scaling-stroke;
    }
    .lime path {
      fill: var(--lime);
    }
    .apricot path {
      fill: var(--apricot);
    }
    .paper path {
      fill: #f5f4ef;
    }
    .line path {
      fill: none;
      stroke: var(--lime);
      stroke-width: 1.500;
    }
    .echo {
      fill: none;
      stroke: var(--lime);
      stroke-width: 1.200;
      animation: ripple 1.400s ease-out both;
    }
    .piece {
      transform-box: fill-box;
      transform-origin: center;
      animation: arrive 0.800s cubic-bezier(0.160, 0.840, 0.300, 1) both;
    }
    @keyframes arrive {
      from {
        opacity: 0;
        transform: translate(-26px, 0) scale(0.600);
      }
    }
    @keyframes ripple {
      from {
        opacity: 0;
      }
    }
  `,
})
export class BrandWave {
  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;
  protected readonly brief = BRIEF_BOWL;
  protected readonly offer = OFFER_BOWL;
  protected readonly pieces = layOut();
  protected readonly first = this.pieces[0]!;
  protected readonly echoes = [
    { grow: 1.220, opacity: 0.450, delay: 0.250 },
    { grow: 1.480, opacity: 0.220, delay: 0.420 },
    { grow: 1.780, opacity: 0.100, delay: 0.600 },
  ];

  protected place(piece: Piece, grow: number): string {
    return `translate(${piece.x.toFixed(1)} ${piece.y.toFixed(1)}) rotate(${piece.angle.toFixed(1)}) scale(${(piece.scale * grow).toFixed(3)})`;
  }
}
