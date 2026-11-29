import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from './icon';
import { Watermark } from './mark';

export interface GuideStep {
  title: string;
  body: string;
  done: boolean;
  /** Where the step is done, and what the link is called. */
  link?: unknown[];
  action?: string;
}

export interface GuideAnswer {
  question: string;
  answer: string;
}

/**
 * A small guidebook for the home page: where the account stands in the loop, what to do next, and
 * short answers to the questions the product raises. Steps tick themselves off from real data.
 */
@Component({
  selector: 'ui-guide',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Watermark],
  template: `
    <section class="card guide" aria-labelledby="guide-title">
      <header>
        <ui-watermark [size]="70" />
        <div>
          <p class="eyebrow">Guide</p>
          <h2 id="guide-title">{{ heading() }}</h2>
        </div>
        <span class="progress num" [attr.aria-label]="doneCount() + ' of ' + steps().length + ' steps done'">
          <svg viewBox="0 0 36 36" width="44" height="44" aria-hidden="true">
            <circle cx="18" cy="18" r="15" fill="none" stroke="rgb(255 255 255 / 16%)" stroke-width="3.500" />
            <circle cx="18" cy="18" r="15" fill="none" stroke="#c9f26b" stroke-width="3.500" stroke-linecap="round" pathLength="100" [attr.stroke-dasharray]="percent() + ' 100'" transform="rotate(-90 18 18)" />
          </svg>
          <span class="progress-text">{{ doneCount() }}/{{ steps().length }}</span>
        </span>
      </header>

      <div class="tabs" role="tablist" aria-label="Guide">
        <button type="button" role="tab" [attr.aria-selected]="tab() === 'steps'" (click)="tab.set('steps')">Your next steps</button>
        <button type="button" role="tab" [attr.aria-selected]="tab() === 'answers'" (click)="tab.set('answers')">How it works</button>
      </div>

      @if (tab() === 'steps') {
        <ol class="steps">
          @for (step of steps(); track step.title; let i = $index) {
            <li [class.done]="step.done" [class.next]="i === nextIndex()">
              <span class="bullet" aria-hidden="true">
                @if (step.done) {
                  <ui-icon name="check" [size]="14" />
                } @else {
                  {{ i + 1 }}
                }
              </span>
              <div class="step-text">
                <strong>{{ step.title }}<span class="visually-hidden">{{ step.done ? ', done' : '' }}</span></strong>
                @if (i === nextIndex() || allDone()) {
                  <span class="small muted">{{ step.body }}</span>
                }
                @if (i === nextIndex() && step.link) {
                  <a class="btn btn-small" [routerLink]="step.link">{{ step.action ?? 'Open' }}</a>
                }
              </div>
            </li>
          }
        </ol>
        @if (allDone()) {
          <p class="small secondary done-note">You have been through the whole loop once. From here it repeats.</p>
        }
      } @else {
        <div class="answers">
          @for (item of answers(); track item.question; let first = $first) {
            <details [attr.open]="first ? '' : null">
              <summary>{{ item.question }}<ui-icon name="chevron-down" [size]="16" /></summary>
              <p class="small secondary">{{ item.answer }}</p>
            </details>
          }
        </div>
      }
    </section>
  `,
  styles: `
    .guide {
      overflow: hidden;
    }
    header > :not(ui-watermark) {
      position: relative;
      z-index: 1;
    }
    header ui-watermark {
      right: 52px;
      bottom: -26px;
      opacity: 0.450;
    }
    header {
      position: relative;
      overflow: hidden;
      background: var(--night);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 18px 18px 18px 20px;
      color: var(--on-night);
    }
    header .eyebrow {
      color: var(--lime);
    }
    header h2 {
      margin-top: 2px;
      font-size: 18px;
      text-wrap: balance;
    }
    .progress {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
    }
    .progress circle {
      transition: stroke-dasharray 0.4s ease;
    }
    .progress-text {
      position: absolute;
      font-size: 11px;
      font-weight: 600;
    }
    .tabs {
      display: flex;
      gap: 4px;
      margin: 12px 12px 0;
      padding: 4px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    .tabs button {
      flex: 1;
      min-height: 32px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      color: var(--ink-2);
      font-size: 13px;
      cursor: pointer;
    }
    .tabs button[aria-selected='true'] {
      background: var(--surface);
      color: var(--ink);
      font-weight: 600;
      box-shadow: var(--shadow);
    }
    .steps {
      display: grid;
      gap: 2px;
      margin: 0;
      padding: 12px 12px 14px;
      list-style: none;
    }
    .steps li {
      display: flex;
      gap: 12px;
      padding: 8px;
      border-radius: var(--radius-control);
    }
    .steps li.next {
      background: var(--lime-soft);
    }
    .bullet {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      box-shadow: inset 0 0 0 1.5px var(--line-strong);
      color: var(--ink-3);
      font-size: 12px;
      font-weight: 600;
    }
    li.next .bullet {
      box-shadow: inset 0 0 0 1.5px var(--lime-ink);
      color: var(--lime-ink);
    }
    li.done .bullet {
      background: var(--night);
      box-shadow: none;
      color: var(--lime);
    }
    .step-text {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 3px;
      min-width: 0;
      padding-top: 1px;
    }
    .step-text strong {
      font-size: 14px;
      font-weight: 600;
    }
    li.done:not(.next) .step-text strong {
      color: var(--ink-3);
      font-weight: 400;
    }
    .step-text .btn {
      margin-top: 8px;
    }
    .done-note {
      padding: 0 20px 16px;
    }
    .answers {
      padding: 8px 20px 14px;
    }
    details {
      border-top: 1px solid var(--line);
    }
    details:first-child {
      border-top: 0;
    }
    summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 0;
      font-size: 14px;
      font-weight: 600;
      list-style: none;
      cursor: pointer;
    }
    summary::-webkit-details-marker {
      display: none;
    }
    summary ui-icon {
      color: var(--ink-3);
      transition: transform 0.15s;
    }
    details[open] summary ui-icon {
      transform: rotate(180deg);
    }
    details p {
      padding-bottom: 14px;
    }
  `,
})
export class Guide {
  readonly heading = input.required<string>();
  readonly steps = input.required<GuideStep[]>();
  readonly answers = input.required<GuideAnswer[]>();

  protected readonly tab = signal<'steps' | 'answers'>('steps');
  protected readonly doneCount = computed(() => this.steps().filter((step) => step.done).length);
  protected readonly percent = computed(() => (this.steps().length ? Math.round((this.doneCount() / this.steps().length) * 100) : 0));
  /** The first step that is not done yet: the one to do now. */
  protected readonly nextIndex = computed(() => this.steps().findIndex((step) => !step.done));
  protected readonly allDone = computed(() => this.nextIndex() === -1);

  constructor() {
    // Someone who has done everything is better served by the answers.
    let decided = false;
    effect(() => {
      if (!decided && this.steps().length > 0) {
        decided = true;
        if (this.allDone()) this.tab.set('answers');
      }
    });
  }
}
