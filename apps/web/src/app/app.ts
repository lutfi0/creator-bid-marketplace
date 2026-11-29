import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { NavigationEnd, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { followAnchors } from './core/anchors';
import { Api } from './core/api';
import { keepFocus } from './core/focus';
import { Live } from './core/live';
import { Session } from './core/session';
import { AccountDialog } from './ui/account-dialog';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, AccountDialog],
  template: `
    @if (api.trouble() || offline()) {
      <div class="trouble" role="alert">
        <span>{{ api.trouble() ? 'Something could not be loaded or saved. Check your connection.' : 'Live updates are reconnecting.' }}</span>
        <button class="btn btn-small" type="button" (click)="reload()">Try again</button>
      </div>
    }
    <router-outlet />
    <ui-account-dialog />
  `,
})
export class App {
  protected readonly api = inject(Api);
  private readonly live = inject(Live);
  /** The live connection has been gone for more than a few seconds. */
  protected readonly offline = signal(false);

  protected reload(): void {
    location.reload();
  }

  constructor() {
    keepFocus();
    followAnchors();
    // The network is back: what failed meanwhile is no longer worth a warning.
    addEventListener('online', () => this.api.clearTrouble());
    effect((onCleanup) => {
      if (this.live.connected()) {
        this.offline.set(false);
        return;
      }
      const timer = setTimeout(() => this.offline.set(!this.live.connected()), 4000);
      onCleanup(() => clearTimeout(timer));
    });
    // A new page is announced by moving focus to it. The first load is left alone.
    let first = true;
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) this.api.clearTrouble();
      if (!(event instanceof NavigationEnd)) return;
      if (first) {
        first = false;
        return;
      }
      setTimeout(() => {
        const main = document.querySelector<HTMLElement>('main');
        if (!main || document.querySelector('dialog[open]')) return;
        const focused = document.activeElement;
        // Typing in a field of the new page (or the search box) is not interrupted.
        if (focused && /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName)) return;
        main.setAttribute('tabindex', '-1');
        main.focus({ preventScroll: true });
      });
    });
    void inject(Session).load();
  }
}
