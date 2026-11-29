import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api } from './api';
import type { MarketEvent, SystemStatus } from './models';

/**
 * Live state shared by every page: a clock that follows the server, the status of the closing
 * job, and the stream of marketplace events.
 */
@Injectable({ providedIn: 'root' })
export class Live {
  private readonly api = inject(Api);
  private socket: WebSocket | null = null;
  private retryDelay = 1000;
  /** Server time minus browser time. Countdowns use the server's clock, the one that closes. */
  private offset = 0;

  /** The current time by the server's clock, updated every second. */
  readonly now = signal(Date.now());
  readonly connected = signal(false);
  readonly status = signal<SystemStatus | null>(null);
  /** The last event received. Pages react to it with `onEvent`. */
  readonly lastEvent = signal<{ event: MarketEvent; at: number } | null>(null);

  readonly secondsSinceLastRun = computed(() => {
    const finished = this.status()?.closingJob.lastFinishedAt;
    return finished ? Math.max(0, Math.round((this.now() - new Date(finished).getTime()) / 1000)) : null;
  });

  constructor() {
    setInterval(() => this.now.set(Date.now() + this.offset), 1000);
    void this.refreshStatus();
    this.connect();
  }

  async refreshStatus(): Promise<void> {
    try {
      const sent = Date.now();
      const status = await this.api.system();
      const received = Date.now();
      this.offset = new Date(status.serverTime).getTime() - (sent + received) / 2;
      this.status.set(status);
    } catch {
      // The status strip simply keeps its last value.
    }
  }

  private connect(): void {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${location.host}/api/ws`);
    this.socket = socket;

    socket.addEventListener('open', () => {
      this.retryDelay = 1000;
      this.connected.set(true);
      // Anything may have changed while the connection was down.
      this.lastEvent.set({ event: { type: 'job.finished', job: 'reconnect' }, at: Date.now() });
      void this.refreshStatus();
    });
    socket.addEventListener('message', (message) => {
      try {
        const event = JSON.parse(String(message.data)) as MarketEvent;
        this.lastEvent.set({ event, at: Date.now() });
        if (event.type === 'job.finished' || event.type === 'campaign.closed' || event.type === 'campaign.funded') {
          void this.refreshStatus();
        }
      } catch {
        // Ignore anything that is not an event.
      }
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.connected.set(false);
      setTimeout(() => this.connect(), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, 15_000);
    });
  }
}

/**
 * Calls `handler` for every marketplace event while the calling component is alive.
 * Must be called in an injection context (a constructor or a field initializer).
 */
export function onEvent(handler: (event: MarketEvent) => void): void {
  const live = inject(Live);
  const mountedAt = Date.now();
  const ref = effect(() => {
    const last = live.lastEvent();
    if (last && last.at >= mountedAt) untracked(() => handler(last.event));
  });
  inject(DestroyRef).onDestroy(() => ref.destroy());
}
