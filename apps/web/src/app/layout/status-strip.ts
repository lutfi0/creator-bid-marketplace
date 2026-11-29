import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Live } from '../core/live';

/**
 * A quiet line at the bottom of every page that answers "is the scheduled job running?".
 * The close is the one thing in this product the user cannot trigger, so it should be visible.
 */
@Component({
  selector: 'app-status-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="strip small">
      <span class="item">
        <span class="dot" [class.ok]="jobOk()" [class.bad]="!jobOk()" aria-hidden="true"></span>
        {{ job() }}
      </span>
      <span class="item">{{ ledger() }}</span>
      @if (!live.connected()) {
        <span class="item">Live updates are reconnecting</span>
      }
      <span class="item note">Demo data. Payments and profile figures are simulated.</span>
    </footer>
  `,
  styles: `
    .strip {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      gap: 6px 24px;
      width: 100%;
      max-width: var(--page);
      margin: 0 auto;
      padding: 16px 24px 28px;
      border-top: 1px solid var(--line);
      color: var(--ink-3);
    }
    /* The mark on the rule above the status line, centred. */
    .strip::before {
      content: '';
      position: absolute;
      left: 50%;
      top: -7px;
      width: 20px;
      height: 13px;
      padding: 0 12px;
      transform: translateX(-50%);
      background:
        var(--mark-on-line) center / 20px 13px no-repeat,
        var(--paper);
    }
    .item {
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .note {
      margin-left: auto;
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--line-strong);
    }
    .dot.ok {
      background: #7fb51f;
    }
    .dot.bad {
      background: var(--danger);
    }
    @media (max-width: 640px) {
      .note {
        margin-left: 0;
      }
    }
  `,
})
export class StatusStrip {
  protected readonly live = inject(Live);

  protected readonly jobOk = computed(() => {
    const status = this.live.status();
    const seconds = this.live.secondsSinceLastRun();
    return !!status && !status.closingJob.lastError && seconds !== null && seconds < 180;
  });

  protected readonly job = computed(() => {
    const status = this.live.status();
    if (!status) return 'Checking the closing job';
    if (status.closingJob.lastError) return 'The closing job reported an error on its last run';
    const seconds = this.live.secondsSinceLastRun();
    if (seconds === null) return 'The closing job has not run yet';
    const ago = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m`;
    const waiting = status.campaignsWaitingToClose;
    return `Closing job ran ${ago} ago` + (waiting > 0 ? `. ${waiting} campaign${waiting === 1 ? '' : 's'} waiting to close` : '');
  });

  protected readonly ledger = computed(() => {
    const pending = this.live.status()?.ledgerPostingsPending ?? 0;
    return pending === 0 ? 'Ledger up to date' : `${pending} ledger posting${pending === 1 ? '' : 's'} waiting`;
  });
}
