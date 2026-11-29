import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Theme, type ThemeChoice } from '../core/theme';

/** Three choices in one small control: follow the device, light, dark. */
@Component({
  selector: 'ui-theme-toggle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toggle" role="radiogroup" aria-label="Colour theme">
      @for (option of options; track option.id) {
        <button type="button" role="radio" [attr.aria-checked]="theme.choice() === option.id" [attr.aria-label]="option.label" [title]="option.label" (click)="theme.set(option.id)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path [attr.d]="option.icon" />
          </svg>
        </button>
      }
    </div>
  `,
  styles: `
    .toggle {
      display: inline-flex;
      gap: 2px;
      padding: 3px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    button {
      display: inline-grid;
      place-items: center;
      width: 30px;
      height: 28px;
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      color: var(--ink-3);
      cursor: pointer;
    }
    button:hover {
      color: var(--ink);
    }
    button[aria-checked='true'] {
      background: var(--surface);
      color: var(--ink);
      box-shadow: var(--shadow);
    }
  `,
})
export class ThemeToggle {
  protected readonly theme = inject(Theme);
  protected readonly options: { id: ThemeChoice; label: string; icon: string }[] = [
    { id: 'system', label: 'Same as device', icon: 'M4 5h16v11H4zM9 20h6M12 16v4' },
    { id: 'light', label: 'Light', icon: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400' },
    { id: 'dark', label: 'Dark', icon: 'M20 14.500A8 8 0 0 1 9.500 4a7 7 0 1 0 10.500 10.500z' },
  ];
}
