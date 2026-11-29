import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { EVENT_ICON, type Delivery, type DeliveryEvent } from '../core/delivery';
import { formatAgo, formatDate, formatDateTime, formatMoney } from '../core/format';
import { Live } from '../core/live';
import { Session } from '../core/session';
import { Avatar } from './avatar';
import { Icon, type IconName } from './icon';
import { Logo } from './logo';

interface Line {
  id: number;
  icon: IconName;
  tone: 'plain' | 'good' | 'info';
  who: { kind: 'person' | 'brand' | 'system'; name: string; src: string | null };
  text: string;
  note: string | null;
  at: string;
}

/**
 * The workflow log of a delivery: what happened, who did it and when, oldest first, as one line
 * per step with any note set under it as a quote. Both sides read the same log. The step that is
 * expected next closes it as a hollow entry, so the log also says what everyone is waiting for.
 */
@Component({
  selector: 'ui-delivery-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, Icon, Logo],
  template: `
    <ol class="log" aria-label="Workflow log">
      @for (line of lines(); track line.id) {
        <li class="entry" [class.good]="line.tone === 'good'" [class.info]="line.tone === 'info'">
          <span class="dot" aria-hidden="true"><ui-icon [name]="line.icon" [size]="14" /></span>
          <div class="body">
            <p class="what">
              @if (line.who.kind === 'system') {
                <ui-logo [wordmark]="false" [size]="20" />
              } @else {
                <ui-avatar [name]="line.who.name" [src]="line.who.src" [kind]="line.who.kind" size="small" />
              }
              <span>{{ line.text }}</span>
            </p>
            @if (line.note) {
              <blockquote>{{ line.note }}</blockquote>
            }
            <time class="small muted" [attr.datetime]="line.at" [title]="exact(line.at)">{{ ago(line.at) }}</time>
          </div>
        </li>
      } @empty {
        <li class="entry start">
          <span class="dot" aria-hidden="true"><ui-icon name="check" [size]="14" /></span>
          <div class="body">
            <p class="what"><span>The offer was accepted. Nothing has been uploaded yet.</span></p>
          </div>
        </li>
      }
      @if (next(); as text) {
        <li class="entry next">
          <span class="dot" aria-hidden="true"></span>
          <div class="body">
            <p class="what"><span>{{ text }}</span></p>
            <span class="small muted">Next</span>
          </div>
        </li>
      }
    </ol>
  `,
  styles: `
    .log {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .entry {
      position: relative;
      display: flex;
      gap: 12px;
      padding-bottom: 18px;
    }
    .entry:last-child {
      padding-bottom: 0;
    }
    /* The line that connects one step to the next. */
    .entry:not(:last-child)::before {
      content: '';
      position: absolute;
      left: 13px;
      top: 28px;
      bottom: 0;
      width: 2px;
      border-radius: 2px;
      background: var(--line);
    }
    .dot {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--fill);
      color: var(--ink-2);
    }
    .good .dot {
      background: var(--lime);
      color: var(--on-lime);
    }
    .info .dot {
      background: var(--apricot);
      color: var(--on-apricot);
    }
    .next .dot {
      background: none;
      box-shadow: inset 0 0 0 2px var(--line-strong);
    }
    .next .dot::after {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--line-strong);
    }
    .body {
      display: grid;
      gap: 6px;
      min-width: 0;
      padding-top: 3px;
    }
    .what {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 14px;
      line-height: 1.4;
    }
    .what ui-avatar,
    .what ui-logo {
      margin-top: -3px;
      transform: scale(0.8);
      transform-origin: left center;
      margin-right: -6px;
    }
    .next .what {
      color: var(--ink-3);
    }
    blockquote {
      margin: 0;
      padding: 8px 12px;
      border-left: 3px solid var(--line-strong);
      border-radius: 0 10px 10px 0;
      background: var(--paper);
      color: var(--ink-2);
      font-size: 14px;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
    .info blockquote {
      border-left-color: var(--apricot);
      background: var(--apricot-soft);
      color: var(--apricot-ink);
    }
  `,
})
export class DeliveryLog {
  private readonly session = inject(Session);
  private readonly live = inject(Live);

  readonly delivery = input.required<Delivery>();

  protected readonly lines = computed<Line[]>(() => {
    const d = this.delivery();
    const creator = { kind: 'person' as const, name: d.creator.displayName, src: this.session.creatorPhoto(d.creator.id) };
    const brand = { kind: 'brand' as const, name: d.campaign.advertiserName, src: this.session.brandLogo(d.campaign.advertiserId) };
    const system = { kind: 'system' as const, name: 'BidBrief', src: null };
    return d.events.map((event) => describe(event, d, { creator, brand, system }));
  });

  /** What everyone is waiting for now. Null once the delivery is complete. */
  protected readonly next = computed(() => {
    const d = this.delivery();
    const creator = d.creator.displayName;
    const brand = d.campaign.advertiserName;
    switch (d.stage) {
      case 'awaiting_upload':
        return `${creator} uploads the video` + (d.deliverBy ? `, by ${formatDate(d.deliverBy)}` : '');
      case 'in_review':
        return `${brand} reviews version ${d.version}` + (d.autoApproveAt ? `. Without an answer it is approved automatically on ${formatDate(d.autoApproveAt)}` : '');
      case 'revision_requested':
        return `${creator} sends version 2`;
      case 'approved':
        return `${creator} posts the video and sends the link`;
      case 'completed':
        return null;
    }
  });

  protected ago(at: string): string {
    return formatAgo(at, this.live.now());
  }

  protected exact(at: string): string {
    return formatDateTime(at);
  }
}

type Who = Line['who'];

function describe(event: DeliveryEvent, d: Delivery, who: { creator: Who; brand: Who; system: Who }): Line {
  const creator = d.creator.displayName;
  const brand = d.campaign.advertiserName;
  const version = event.version ?? d.version;
  const base = { id: event.id, icon: EVENT_ICON[event.kind], note: event.note, at: event.at };
  switch (event.kind) {
    case 'uploaded':
      return { ...base, tone: 'plain', who: who.creator, text: `${creator} uploaded version ${version}` };
    case 'revised':
      return { ...base, tone: 'plain', who: who.creator, text: `${creator} sent version ${version}` };
    case 'downloaded':
      return { ...base, tone: 'plain', who: who.brand, text: `${brand} downloaded version ${version}` };
    case 'revision_requested':
      return { ...base, tone: 'info', who: who.brand, text: `${brand} asked for a revision` };
    case 'approved':
      return { ...base, tone: 'good', who: who.brand, text: `${brand} approved version ${version}` };
    case 'auto_approved':
      return { ...base, tone: 'good', who: who.system, text: `Version ${version} was approved automatically: the review period passed` };
    case 'link_submitted':
      return { ...base, tone: 'plain', who: who.creator, text: `${creator} posted the video and sent the link` };
    case 'payout_released':
      return { ...base, tone: 'good', who: who.system, text: `${formatMoney(d.amountMinor, d.campaign.currency)} released to ${creator}` };
    case 'note': {
      const author = event.actor === 'brand' ? who.brand : event.actor === 'creator' ? who.creator : who.system;
      return { ...base, tone: 'plain', who: author, text: `${author.name} left a note` };
    }
  }
}
