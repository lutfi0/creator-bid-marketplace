import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked, ElementRef } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { GENRES, type CampaignType, type Currency, type Genre, type Market, type Platform, type Requirement } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import {
  AmountPipe,
  formatAmount,
  genreLabel,
  MARKET_LABEL,
  MoneyPipe,
  NumberPipe,
  parseAmount,
  parseCount,
  parsePercent,
  PercentPipe,
  PLATFORM_LABEL,
  REQUIREMENT_LABEL,
  TYPE_LABEL,
} from '../../core/format';
import type { CampaignTermsInput, Preview } from '../../core/models';
import { Session } from '../../core/session';
import { BrioAsk } from '../../ui/brio-ask';

const WINDOWS = [
  { label: '3 days', seconds: 3 * 86_400 },
  { label: '7 days', seconds: 7 * 86_400 },
  { label: '14 days', seconds: 14 * 86_400 },
  { label: '1 day', seconds: 86_400 },
  // Only useful for trying the product: it lets you watch a campaign close.
  { label: '2 minutes (demo)', seconds: 120 },
];

const STEPS = ['What you want made', 'Who should make it', 'Budget and price'];

/** The server refuses a price per 1,000 views above this. */
const CPM_LIMIT_MINOR = 100_000;

@Component({
  selector: 'app-new-campaign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BrioAsk, MoneyPipe, AmountPipe, NumberPipe, PercentPipe],
  templateUrl: './new-campaign.html',
  styleUrl: './new-campaign.css',
})
export class NewCampaignPage {
  private readonly api = inject(Api);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  protected readonly session = inject(Session);

  readonly advertiserId = input.required<string>();
  protected readonly advertiser = computed(() => this.session.advertiser(this.advertiserId()));

  protected readonly types: CampaignType[] = ['product', 'music', 'app'];
  protected readonly platforms: Platform[] = ['tiktok', 'instagram'];
  protected readonly markets: Market[] = ['DE', 'FR', 'UK', 'US'];
  protected readonly currencies: Currency[] = ['EUR', 'USD'];
  protected readonly allGenres = GENRES;
  protected readonly windows = WINDOWS;
  protected readonly steps = STEPS;
  protected readonly step = signal(0);
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly platformLabel = PLATFORM_LABEL;
  protected readonly marketLabel = MARKET_LABEL;
  protected readonly genreLabel = genreLabel;

  protected readonly title = signal('');
  protected readonly brief = signal('');
  protected readonly type = signal<CampaignType>('product');
  protected readonly platform = signal<Platform>('tiktok');
  protected readonly market = signal<Market>('DE');
  protected readonly currency = signal<Currency>('EUR');
  protected readonly genres = signal<Genre[]>([]);
  protected readonly minFollowers = signal('10000');
  protected readonly minEngagement = signal('3');
  protected readonly budget = signal('5000');
  protected readonly targetCpm = signal('');
  protected readonly maxCpm = signal('');
  protected readonly minCreators = signal('5');
  /** Seconds from publishing, or 0 for a date of the advertiser's own. */
  protected readonly closesIn = signal(7 * 86_400);
  /** The chosen closing date, as the date field gives it (local time). */
  protected readonly deadline = signal('');
  /** Until the advertiser types a CPM, the fields follow the benchmark for the chosen audience. */
  private readonly cpmTouched = signal(false);

  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly previewFailed = signal(false);

  protected readonly benchmark = computed(
    () =>
      this.session
        .meta()
        ?.benchmarkCpm.find((b) => b.platform === this.platform() && b.market === this.market() && b.currency === this.currency())?.cpmMinor ?? null,
  );

  /** The terms as numbers, or null while something is not a valid number yet. */
  protected readonly terms = computed<CampaignTermsInput | null>(() => {
    const budgetMinor = parseAmount(this.budget());
    const targetCpmMinor = parseAmount(this.targetCpm());
    const maxCpmMinor = parseAmount(this.maxCpm());
    const minFollowers = parseCount(this.minFollowers());
    const minCreators = wholeNumber(this.minCreators());
    const engagement = parsePercent(this.minEngagement());
    if (!budgetMinor || !targetCpmMinor || !maxCpmMinor || minFollowers === null || !minCreators) return null;
    if (engagement === null || minCreators > 100 || targetCpmMinor > CPM_LIMIT_MINOR || maxCpmMinor > CPM_LIMIT_MINOR) return null;
    return {
      platform: this.platform(),
      market: this.market(),
      genres: this.genres(),
      currency: this.currency(),
      minFollowers,
      minEngagementRate: Math.round(engagement * 100) / 10_000,
      budgetMinor,
      targetCpmMinor,
      maxCpmMinor,
      minCreators,
    };
  });

  /** What is still wrong on each step. A step with problems cannot be left forwards. */
  protected readonly stepProblems = computed(() => {
    const terms = this.terms();
    const what: string[] = [];
    if (this.title().trim().length < 3) what.push('Give the campaign a title.');
    if (this.brief().trim().length < 10) what.push('Write a brief so creators know what to make.');

    const who: string[] = [];
    if (parseCount(this.minFollowers()) === null) who.push('Minimum followers: enter a number such as 10000 or 10k. Use 0 for no minimum.');
    if (parsePercent(this.minEngagement()) === null) who.push('Minimum engagement must be a percentage from 0 to 100.');

    const money: string[] = [];
    if (!parseAmount(this.budget())) money.push(this.budget().trim() ? 'The budget cannot be read. Write it like 5000 or 5,000.50.' : 'Enter a budget.');
    if (!parseAmount(this.targetCpm()) || !parseAmount(this.maxCpm())) money.push('Enter a target and a maximum CPM, like 15 or 15.50.');
    else if ((parseAmount(this.targetCpm()) ?? 0) > CPM_LIMIT_MINOR || (parseAmount(this.maxCpm()) ?? 0) > CPM_LIMIT_MINOR)
      money.push('A CPM can be at most 1,000. It is the price for 1,000 views.');
    else if (terms && terms.maxCpmMinor < terms.targetCpmMinor) money.push('The maximum CPM cannot be below the target CPM.');
    const creators = wholeNumber(this.minCreators());
    if (!creators || creators > 100) money.push('The minimum number of creators must be from 1 to 100.');
    if (this.closesIn() === 0 && !this.chosenDate()) money.push('Choose a closing date between five minutes and 60 days from now.');
    return [what, who, money];
  });

  /** Which fields to mark, once the person has tried to go on. */
  protected readonly wrong = computed(() => {
    const on = this.submitted();
    return {
      title: on && this.title().trim().length < 3,
      brief: on && this.brief().trim().length < 10,
      followers: on && parseCount(this.minFollowers()) === null,
      engagement: on && parsePercent(this.minEngagement()) === null,
      budget: on && !parseAmount(this.budget()),
      targetCpm: on && !parseAmount(this.targetCpm()),
      maxCpm: on && !parseAmount(this.maxCpm()),
      minCreators: on && !wholeNumber(this.minCreators()),
    };
  });

  protected readonly problems = computed(() => this.stepProblems()[this.step()] ?? []);
  protected readonly windowLabel = computed(() => {
    if (this.closesIn() !== 0) return WINDOWS.find((w) => w.seconds === this.closesIn())?.label ?? '';
    const date = this.chosenDate();
    return date ? date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'No date chosen yet';
  });

  /** The chosen date when it can be used: at least five minutes and at most sixty days from now. */
  private chosenDate(): Date | null {
    const date = new Date(this.deadline());
    const ahead = (date.getTime() - Date.now()) / 1000;
    return Number.isFinite(ahead) && ahead >= 5 * 60 && ahead <= 60 * 86_400 ? date : null;
  }

  /** Switches to a date of one's own, starting from a week ahead. */
  protected pickDate(): void {
    this.closesIn.set(0);
    if (this.deadline()) return;
    const week = new Date(Date.now() + 7 * 86_400_000);
    week.setSeconds(0, 0);
    // The date field speaks local time without a zone.
    this.deadline.set(new Date(week.getTime() - week.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  }

  protected readonly blockers = computed(() =>
    Object.entries(this.preview()?.blockers ?? {}).map(([requirement, count]) => ({
      count: count as number,
      text: REQUIREMENT_LABEL[requirement as Requirement],
    })),
  );

  /** The words typed so far, kept for this tab until the campaign is published. */
  private keepDraft(): void {
    let restored = '';
    effect(() => {
      const key = `bidbrief.draft.${this.advertiserId()}`;
      if (restored !== key) {
        restored = key;
        try {
          const kept = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { title?: string; brief?: string; budget?: string } | null;
          if (kept) {
            untracked(() => {
              this.title.set(kept.title ?? '');
              this.brief.set(kept.brief ?? '');
              if (kept.budget) this.budget.set(kept.budget);
            });
          }
        } catch {
          // No storage: the form simply starts empty.
        }
        return;
      }
    });
    effect(() => {
      const draft = { title: this.title(), brief: this.brief(), budget: this.budget() };
      try {
        const key = `bidbrief.draft.${untracked(this.advertiserId)}`;
        if (draft.title || draft.brief) sessionStorage.setItem(key, JSON.stringify(draft));
      } catch {
        // No storage: nothing to keep.
      }
    });
  }

  constructor() {
    this.keepDraft();
    // Start from the advertiser's own country.
    effect(() => {
      const advertiser = this.advertiser();
      if (!advertiser) return;
      untracked(() => {
        this.market.set(advertiser.country);
        this.currency.set(advertiser.country === 'US' ? 'USD' : 'EUR');
      });
    });

    effect(() => {
      const benchmark = this.benchmark();
      if (benchmark === null || untracked(this.cpmTouched)) return;
      this.targetCpm.set(formatAmount(benchmark, 'always'));
      this.maxCpm.set(formatAmount(Math.round(benchmark * 1.2), 'always'));
    });

    // Ask the server what these terms would reach, shortly after the advertiser stops typing.
    effect((onCleanup) => {
      const terms = this.terms();
      if (!terms || terms.maxCpmMinor < terms.targetCpmMinor) {
        // Figures for terms that are no longer on screen would mislead.
        this.preview.set(null);
        return;
      }
      const timer = setTimeout(async () => {
        try {
          const preview = await this.api.previewCampaign(terms);
          if (this.terms() === terms) this.preview.set(preview);
          this.previewFailed.set(false);
        } catch {
          this.previewFailed.set(true);
        }
      }, 300);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
  }

  protected setCpm(field: 'target' | 'max', event: Event): void {
    this.cpmTouched.set(true);
    (field === 'target' ? this.targetCpm : this.maxCpm).set(this.text(event));
  }

  protected useBenchmark(): void {
    const benchmark = this.benchmark();
    if (benchmark === null) return;
    this.cpmTouched.set(true);
    this.targetCpm.set(formatAmount(benchmark, 'always'));
    this.maxCpm.set(formatAmount(Math.round(benchmark * 1.2), 'always'));
  }

  protected toggleGenre(genre: Genre): void {
    this.genres.update((list) => (list.includes(genre) ? list.filter((g) => g !== genre) : [...list, genre]));
  }

  protected go(step: number): void {
    // Going back is always allowed. Going forward needs every earlier step to be complete.
    if (step > this.step()) {
      const blocked = this.stepProblems().findIndex((list, index) => index < step && list.length > 0);
      if (blocked >= 0) {
        // Go to the step that needs attention, so its message can be seen.
        this.step.set(blocked);
        this.submitted.set(true);
        this.show('.problems');
        return;
      }
    }
    this.submitted.set(false);
    this.step.set(step);
    this.show('form h2');
  }

  /** Brings a part of the form into view and moves focus to it, so it is read out. */
  private show(selector: string): void {
    setTimeout(() => {
      const target = this.host.nativeElement.querySelector<HTMLElement>(selector);
      if (!target) return;
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    });
  }

  protected async publish(event: Event): Promise<void> {
    event.preventDefault();
    if (this.step() < STEPS.length - 1) {
      this.go(this.step() + 1);
      return;
    }
    this.submitted.set(true);
    const terms = this.terms();
    if (!terms || this.stepProblems().some((list) => list.length > 0)) return;

    this.busy.set(true);
    this.error.set(null);
    try {
      const campaign = await this.api.createCampaign(this.advertiserId(), {
        ...terms,
        title: this.title().trim(),
        brief: this.brief().trim(),
        type: this.type(),
        ...(this.closesIn() === 0 ? { biddingDeadline: new Date(this.deadline()).toISOString() } : { closesInSeconds: this.closesIn() }),
      });
      // A campaign is paid for before creators see it. Without a payment provider it is open already.
      try {
        sessionStorage.removeItem(`bidbrief.draft.${this.advertiserId()}`);
      } catch {
        // Nothing to remove.
      }
      // Replacing the wizard in the history: Back from the checkout must not return to an empty form.
      await this.router.navigate(['/advertiser', this.advertiserId(), 'campaigns', campaign.id, ...(campaign.status === 'unpaid' ? ['pay'] : [])], {
        replaceUrl: true,
      });
    } catch (error) {
      const api = error as ApiError;
      const fields = Object.values(api.fields);
      this.error.set(fields.length > 0 ? `${api.message} ${fields.join(' ')}` : api.message);
    } finally {
      this.busy.set(false);
    }
  }
}

function wholeNumber(text: string): number | null {
  const cleaned = text.replace(/[\s,]/g, '');
  return /^\d{1,10}$/.test(cleaned) ? Number(cleaned) : null;
}
