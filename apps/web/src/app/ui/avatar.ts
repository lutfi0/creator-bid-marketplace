import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import { initials } from '../core/format';

const TONES = ['lime', 'apricot', 'sage', 'sand', 'ink', 'plain'] as const;

/**
 * A person or a brand, as a picture when there is one and as initials when there is not.
 *
 * Every case ends in something that looks intended: no picture, a picture that fails to load, a
 * one-word name, a very long name. Initials get one of six tints, chosen from the name, so the
 * same account always looks the same and a list of accounts without pictures is not a grey column.
 * People are round, brands are rounded squares.
 */
@Component({
  selector: 'ui-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src() && !broken()) {
      <img [src]="src()" alt="" loading="lazy" decoding="async" (error)="broken.set(true)" />
    } @else {
      <span aria-hidden="true">{{ letters() }}</span>
    }
  `,
  host: { '[class]': '"avatar size-" + size() + " kind-" + kind() + " tone-" + tone()' },
  styles: `
    :host {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
      overflow: hidden;
      font-weight: 600;
      letter-spacing: 0.01em;
      line-height: 1;
      user-select: none;
      box-shadow: inset 0 0 0 1px rgb(16 32 26 / 6%);
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    :host(.kind-person) {
      border-radius: 50%;
    }
    :host(.tone-lime) {
      background: var(--lime-soft);
      color: var(--lime-ink);
    }
    :host(.tone-apricot) {
      background: var(--apricot-soft);
      color: var(--apricot-ink);
    }
    :host(.tone-sage) {
      background: light-dark(#e3eee7, #1c3328);
      color: light-dark(#1f4a36, #a9d8be);
    }
    :host(.tone-sand) {
      background: light-dark(#f3ead7, #332a16);
      color: light-dark(#6b4e12, #ecd18f);
    }
    :host(.tone-ink) {
      background: var(--night);
      color: var(--lime);
    }
    :host(.tone-plain) {
      background: var(--fill);
      color: var(--ink);
    }
    :host(.size-small) {
      width: 30px;
      height: 30px;
      font-size: 11px;
    }
    :host(.size-small.kind-brand) {
      border-radius: var(--radius-control);
    }
    :host(.size-medium) {
      width: 40px;
      height: 40px;
      font-size: 14px;
    }
    :host(.size-medium.kind-brand) {
      border-radius: var(--radius-control);
    }
    :host(.size-large) {
      width: 56px;
      height: 56px;
      font-size: 19px;
    }
    :host(.size-large.kind-brand) {
      border-radius: var(--radius-card);
    }
    :host(.size-xl) {
      width: 88px;
      height: 88px;
      font-size: 30px;
    }
    :host(.size-xl.kind-brand) {
      border-radius: var(--radius-card);
    }
  `,
})
export class Avatar {
  readonly name = input.required<string>();
  /** Address of the picture. Empty, null or a broken link all fall back to initials. */
  readonly src = input<string | null | undefined>(null);
  readonly kind = input<'person' | 'brand'>('person');
  readonly size = input<'small' | 'medium' | 'large' | 'xl'>('medium');

  protected readonly broken = signal(false);
  protected readonly letters = computed(() => initials(this.name()));
  protected readonly tone = computed(() => TONES[hash(this.name()) % TONES.length]);

  constructor() {
    // A new address deserves a new try.
    effect(() => {
      this.src();
      this.broken.set(false);
    });
  }
}

function hash(text: string): number {
  let value = 0;
  for (const char of text.trim().toLowerCase()) value = (value * 31 + char.codePointAt(0)!) >>> 0;
  return value;
}
