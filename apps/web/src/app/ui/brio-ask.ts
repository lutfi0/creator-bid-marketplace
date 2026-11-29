import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Brio } from './brio';

/**
 * A quiet way into Brio from the page a brand is already on: the mascot, one line about what Brio can
 * do right here, and a few requests that open Brio with the words filled in. It sits in the page like
 * any other card and never floats over it.
 */
@Component({
  selector: 'ui-brio-ask',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Brio],
  template: `
    <aside class="ask" aria-label="Ask Brio">
      <a class="face" [routerLink]="['/advertiser', advertiserId(), 'brio']" aria-label="Open Brio">
        <ui-brio [size]="64" />
      </a>
      <div class="words">
        <p class="title">{{ title() }} <span class="tag">AI</span></p>
        <ul>
          @for (request of asks(); track request) {
            <li><a [routerLink]="['/advertiser', advertiserId(), 'brio']" [queryParams]="{ q: request }">{{ request }}</a></li>
          }
        </ul>
      </div>
    </aside>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: 20px;
    }
    .ask {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 14px 18px;
      border: 1px solid var(--line-strong);
      border-left: 4px solid var(--lime);
      border-radius: var(--radius-card);
      background: var(--surface);
    }
    .face {
      display: inline-flex;
      flex: none;
      border-radius: 50%;
      transition: transform 0.18s ease;
    }
    .face:hover {
      transform: translateY(-3px) rotate(-4deg);
    }
    .words {
      min-width: 0;
    }
    .title {
      font-weight: 600;
    }
    .tag {
      display: inline-block;
      margin-left: 6px;
      padding: 0 6px;
      border-radius: 3px;
      background: var(--lime);
      color: var(--on-lime);
      font-size: 11px;
      font-weight: 700;
      vertical-align: 2px;
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
    li a {
      display: inline-block;
      padding: 5px 10px;
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-control);
      font-size: 14px;
      text-decoration: none;
    }
    li a:hover {
      border-color: var(--ink);
      background: var(--paper);
    }
    @media (prefers-reduced-motion: reduce) {
      .face {
        transition: none;
      }
    }
    @media (max-width: 520px) {
      .ask {
        align-items: flex-start;
        gap: 12px;
        padding: 12px;
      }
      .face ui-brio {
        zoom: 0.75;
      }
    }
  `,
})
export class BrioAsk {
  readonly advertiserId = input.required<string>();
  readonly title = input('Ask Brio');
  readonly asks = input.required<readonly string[]>();
}
