import { Injectable, signal } from '@angular/core';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'bidbrief.theme';

/**
 * Light, dark, or whatever the device prefers. The choice is kept in the browser and written to
 * the root element, where the colour tokens in styles.css switch on it. A small script in
 * index.html applies it before the app starts, so a dark page never flashes white.
 */
@Injectable({ providedIn: 'root' })
export class Theme {
  readonly choice = signal<ThemeChoice>(read());

  set(choice: ThemeChoice): void {
    this.choice.set(choice);
    if (choice === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', choice);
    try {
      if (choice === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
    } catch {
      // Private browsing: the choice lasts until the tab closes.
    }
  }
}

function read(): ThemeChoice {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}
