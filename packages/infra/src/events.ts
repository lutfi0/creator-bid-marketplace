import pg from 'pg';
import type { Queryable } from './db';

/**
 * Events travel over Postgres LISTEN/NOTIFY. The worker and the server are separate processes;
 * this lets the worker tell every server instance "campaign X just closed" without a broker.
 * A notification sent inside a transaction is delivered only if that transaction commits.
 *
 * Events carry ids only. Listeners fetch what they are allowed to see.
 */
export const EVENT_CHANNEL = 'bidbrief_events';

export type MarketEvent =
  | { type: 'campaign.created'; campaignId: string }
  | { type: 'campaign.closed'; campaignId: string }
  | { type: 'campaign.funded'; campaignId: string }
  | { type: 'bid.changed'; campaignId: string }
  | { type: 'delivery.submitted'; campaignId: string }
  | { type: 'delivery.changed'; campaignId: string }
  | { type: 'job.finished'; job: string };

export async function publish(db: Queryable, event: MarketEvent): Promise<void> {
  await db.query('SELECT pg_notify($1, $2)', [EVENT_CHANNEL, JSON.stringify(event)]);
}

/** Opens a dedicated connection and calls `onEvent` for every event. Reconnects when it drops. */
export function subscribe(
  connectionString: string,
  onEvent: (event: MarketEvent) => void,
  onError: (error: Error) => void = () => undefined,
): { close: () => Promise<void> } {
  let client: pg.Client | null = null;
  let closed = false;
  let retry: NodeJS.Timeout | null = null;

  const connect = async (): Promise<void> => {
    if (closed) return;
    const next = new pg.Client({ connectionString, application_name: 'bidbrief-events' });
    next.on('notification', (message) => {
      if (!message.payload) return;
      try {
        onEvent(JSON.parse(message.payload) as MarketEvent);
      } catch (error) {
        onError(error as Error);
      }
    });
    next.on('error', (error) => {
      onError(error);
      scheduleReconnect();
    });
    next.on('end', scheduleReconnect);
    try {
      await next.connect();
      await next.query(`LISTEN ${EVENT_CHANNEL}`);
      client = next;
    } catch (error) {
      onError(error as Error);
      scheduleReconnect();
    }
  };

  const scheduleReconnect = (): void => {
    if (closed || retry) return;
    client = null;
    retry = setTimeout(() => {
      retry = null;
      void connect();
    }, 2000);
  };

  void connect();

  return {
    close: async () => {
      closed = true;
      if (retry) clearTimeout(retry);
      await client?.end().catch(() => undefined);
    },
  };
}
