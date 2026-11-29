import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { REVISION_NOTE_MIN_LENGTH, type DeliverySide } from '@bidbrief/domain';
import { Api, ApiError } from '../core/api';
import { DELIVERY_STEPS, formatBytes, stageWords, stepIndex, uploadDeliveryVideo, type Delivery } from '../core/delivery';
import { DatePipe, MARKET_LABEL, MoneyPipe, PLATFORM_LABEL } from '../core/format';
import { onEvent } from '../core/live';
import { Session } from '../core/session';
import { Avatar } from './avatar';
import { DeliveryLog } from './delivery-log';
import { Icon } from './icon';
import { MarkLoader } from './mark';

/**
 * The delivery of an accepted offer, the same view for the creator and the brand.
 *
 * On top, the four steps. On the left, the video and whatever is this side's to do now. On the
 * right, the log both sides read. It follows the live event stream, so when the other side acts
 * the view moves on without a reload.
 */
@Component({
  selector: 'ui-delivery-view',
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Avatar, DeliveryLog, Icon, MoneyPipe, DatePipe, MarkLoader],
  templateUrl: './delivery-view.html',
  styleUrl: './delivery-view.css',
})
export class DeliveryView {
  private readonly api = inject(Api);
  protected readonly session = inject(Session);

  readonly side = input.required<DeliverySide>();
  /** The creator's id on the creator's side, the brand's id on the brand's. */
  readonly accountId = input.required<string>();
  readonly campaignId = input.required<string>();
  /** Only needed on the brand's side, where a campaign has several deliveries. */
  readonly bidId = input<string>();

  protected readonly steps = DELIVERY_STEPS;
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly revisionMin = REVISION_NOTE_MIN_LENGTH;

  protected readonly delivery = signal<Delivery | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);

  protected readonly shownVersion = signal(0);
  protected readonly chosen = signal<File | null>(null);
  protected readonly uploadNote = signal('');
  protected readonly progress = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly approveNote = signal('');
  protected readonly revisionNote = signal('');
  protected readonly asking = signal(false);
  protected readonly link = signal('');
  private cancelUpload: (() => void) | null = null;

  protected readonly base = computed(() => [this.side() === 'creator' ? '/creator' : '/advertiser', this.accountId()]);
  protected readonly back = computed(() =>
    this.side() === 'creator' ? [...this.base(), 'discover', this.campaignId()] : [...this.base(), 'campaigns', this.campaignId()],
  );
  protected readonly step = computed(() => stepIndex(this.delivery()?.stage ?? 'awaiting_upload'));
  protected readonly words = computed(() => stageWords(this.delivery()?.stage ?? 'awaiting_upload', this.side()));
  protected readonly can = computed(() => new Set(this.delivery()?.actions ?? []));
  protected readonly file = computed(() => {
    const files = this.delivery()?.files ?? [];
    return files.find((file) => file.version === this.shownVersion()) ?? files.at(-1) ?? null;
  });
  /** What the brand asked to change, shown to the creator above the upload of version 2. */
  protected readonly request = computed(() => (this.delivery()?.events ?? []).filter((event) => event.kind === 'revision_requested').at(-1)?.note ?? null);
  protected readonly limit = computed(() => formatBytes(this.delivery()?.maxUploadBytes ?? 0));
  protected readonly chosenSize = computed(() => {
    const file = this.chosen();
    return file ? formatBytes(file.size) : '';
  });
  protected readonly tooLarge = computed(() => (this.chosen()?.size ?? 0) > (this.delivery()?.maxUploadBytes ?? Infinity));

  constructor() {
    effect(() => {
      this.side();
      this.accountId();
      this.campaignId();
      this.bidId();
      untracked(() => {
        const seen =
          this.side() === 'creator'
            ? this.api.creatorDelivery.peek(this.accountId(), this.campaignId())
            : this.api.brandDelivery.peek(this.accountId(), this.campaignId(), this.bidId() ?? '');
        this.show(seen);
        this.problem.set(null);
        this.chosen.set(null);
        void this.load();
      });
    });
    onEvent((event) => {
      if (event.type === 'job.finished' || event.campaignId === this.campaignId()) void this.load();
    });
  }

  /** Asked before the page is left. Leaving cancels the upload, so it must be a choice. */
  confirmLeave(): boolean {
    if (this.progress() === null) return true;
    if (!window.confirm('Your video is still uploading. Leave this page and cancel the upload?')) return false;
    this.cancelUpload?.();
    return true;
  }

  /** Closing or reloading the tab: the browser asks with its own words. */
  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.progress() !== null) event.preventDefault();
  }

  protected formatBytes = formatBytes;

  protected pick(event: Event): void {
    const field = event.target as HTMLInputElement;
    this.chosen.set(field.files?.[0] ?? null);
    this.problem.set(null);
    field.value = '';
  }

  protected async upload(): Promise<void> {
    const file = this.chosen();
    if (!file || this.tooLarge()) return;
    this.busy.set(true);
    this.problem.set(null);
    this.progress.set(0);
    const running = uploadDeliveryVideo(this.accountId(), this.campaignId(), file, this.uploadNote(), (fraction) => this.progress.set(fraction));
    this.cancelUpload = running.cancel;
    try {
      this.show(await running.done);
      this.chosen.set(null);
      this.uploadNote.set('');
    } catch (error) {
      if ((error as ApiError).code !== 'cancelled') this.problem.set((error as ApiError).message);
    } finally {
      this.cancelUpload = null;
      this.progress.set(null);
      this.busy.set(false);
    }
  }

  protected cancel(): void {
    this.cancelUpload?.();
  }

  protected approve(): Promise<void> {
    return this.act(() => this.api.approveDelivery(this.accountId(), this.campaignId(), this.bidId() ?? '', this.approveNote().trim() || undefined), () =>
      this.approveNote.set(''),
    );
  }

  protected askForRevision(): Promise<void> {
    return this.act(() => this.api.requestRevision(this.accountId(), this.campaignId(), this.bidId() ?? '', this.revisionNote().trim()), () => {
      this.revisionNote.set('');
      this.asking.set(false);
    });
  }

  protected addNote(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.note().trim();
    if (!text) return Promise.resolve();
    return this.act(
      () =>
        this.side() === 'creator'
          ? this.api.creatorDeliveryNote(this.accountId(), this.campaignId(), text)
          : this.api.brandDeliveryNote(this.accountId(), this.campaignId(), this.bidId() ?? '', text),
      () => this.note.set(''),
    );
  }

  protected async submitLink(event: Event): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.api.submitDelivery(this.accountId(), this.campaignId(), this.link().trim());
      this.link.set('');
      await this.load();
    } catch (error) {
      const api = error as ApiError;
      this.problem.set(api.fields['url'] ?? api.message);
    } finally {
      this.busy.set(false);
    }
  }

  private async act(work: () => Promise<Delivery>, after: () => void): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      this.show(await work());
      after();
    } catch (error) {
      const api = error as ApiError;
      this.problem.set(api.fields['note'] ?? api.message);
      // The other side may have moved in the meantime: show where things stand now.
      if (api.status === 409) void this.load();
    } finally {
      this.busy.set(false);
    }
  }

  private show(delivery: Delivery | null): void {
    this.delivery.set(delivery);
    if (delivery) this.shownVersion.set(delivery.version);
  }

  private async load(): Promise<void> {
    const side = this.side();
    const campaignId = this.campaignId();
    try {
      const delivery =
        side === 'creator'
          ? await this.api.creatorDelivery(this.accountId(), campaignId)
          : await this.api.brandDelivery(this.accountId(), campaignId, this.bidId() ?? '');
      if (campaignId !== this.campaignId()) return;
      const before = this.delivery();
      this.delivery.set(delivery);
      if (!before || before.version !== delivery.version) this.shownVersion.set(delivery.version);
      this.loadError.set(null);
    } catch (error) {
      this.loadError.set((error as ApiError).status === 404 ? 'missing' : (error as ApiError).message);
    }
  }
}
