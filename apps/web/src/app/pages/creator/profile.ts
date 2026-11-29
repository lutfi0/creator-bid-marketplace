import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import type { AudienceInsights } from '@bidbrief/domain';
import { Api, ApiError } from '../../core/api';
import type { Creator, CreatorInput } from '../../core/models';
import { Session } from '../../core/session';
import { CreatorForm } from '../../ui/creator-form';
import { CreatorSummary } from '../../ui/creator-summary';
import { CreatorTax } from '../../ui/creator-tax';
import type { Remeasured } from '../../core/insights';
import { AudienceQuality } from '../../ui/audience-quality';
import { PictureField } from '../../ui/picture-field';
import { PostsEditor } from '../../ui/posts-editor';

const BIO_MAX = 280;

@Component({
  selector: 'app-profile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CreatorForm, CreatorSummary, PictureField, CreatorTax, AudienceQuality, PostsEditor],
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Profile</h1>
          <p class="lede">Who brands see, and the figures that decide which campaigns you see and what rate is suggested.</p>
        </div>
      </header>

      @if (creator(); as c) {
        <div class="layout">
          <div class="stack">
            <section class="card card-pad" aria-labelledby="about-title">
              <h2 id="about-title" class="card-heading">About you</h2>
              <ui-picture-field [name]="c.displayName" [src]="c.avatarUrl" [busy]="busy()" (changed)="savePicture($event)" />
              <hr class="divider" />
              <label class="field">
                <span class="label">Short bio</span>
                <textarea class="textarea" maxlength="280" placeholder="What you make and who watches it, in a sentence or two." [value]="bio()" (input)="bio.set($any($event.target).value); aboutSaved.set(false)"></textarea>
                <span class="hint num">{{ bio().length }} / {{ bioMax }}</span>
              </label>
              <div class="actions">
                <button class="btn btn-small" type="button" [disabled]="busy() || bio().trim() === (c.bio ?? '')" (click)="saveBio()">Save bio</button>
                @if (aboutSaved()) {
                  <span class="small secondary" role="status">Saved.</span>
                }
                @if (aboutError(); as message) {
                  <span class="small error-text" role="alert">{{ message }}</span>
                }
              </div>
            </section>

            <section class="card card-pad" aria-labelledby="figures-title">
              <h2 id="figures-title" class="card-heading">Account and figures</h2>
              <ui-creator-form [creator]="c" [busy]="busy()" [error]="error()" [fieldErrors]="fieldErrors()" (saved)="save($event)">
                @if (saved()) {
                  <span class="small secondary" role="status">Saved. New offers use these figures.</span>
                }
              </ui-creator-form>
            </section>

            <ui-creator-tax [creatorId]="c.id" />

            <p class="notice notice-plain">
              Views and engagement are measured from your posts once there are eight in the last 90 days. Until then they are your own
              word, and the suggested rate holds back the bonus for engagement. A change applies to new offers. Offers you have already
              made keep the figures they were made with.
            </p>

            <section id="audience" class="card card-pad" aria-labelledby="audience-title">
              <h2 id="audience-title" class="card-heading">Audience quality</h2>
              <ui-audience-quality [insights]="insights()" viewer="creator" [failed]="insightsFailed()" />
            </section>

            <section id="posts" class="card card-pad" aria-labelledby="posts-title">
              <h2 id="posts-title" class="card-heading">Posts</h2>
              <ui-posts-editor [creatorId]="c.id" (measured)="remeasured($event)" />
            </section>
          </div>

          <aside>
            <p class="label preview-label">How brands see you</p>
            <div class="card card-pad"><ui-creator-summary [creator]="c" /></div>
          </aside>
        </div>
      } @else {
        <div class="skeleton" style="height: 520px" aria-busy="true"></div>
      }
    </div>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1.6fr) minmax(280px, 1fr);
      gap: 24px;
      align-items: start;
    }
    .stack {
      display: grid;
      gap: 16px;
      min-width: 0;
    }
    .card-heading {
      margin-bottom: 16px;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-top: 12px;
    }
    .preview-label {
      margin-bottom: 8px;
      font-size: 13px;
    }
    aside {
      position: sticky;
      top: 84px;
      min-width: 0;
    }
    @media (max-width: 1000px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
      aside {
        position: static;
      }
    }
  `,
})
export class ProfilePage {
  protected readonly session = inject(Session);
  private readonly api = inject(Api);

  readonly creatorId = input.required<string>();
  protected readonly creator = computed(() => this.session.creator(this.creatorId()));
  protected readonly bioMax = BIO_MAX;

  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});
  protected readonly bio = signal('');
  protected readonly aboutSaved = signal(false);
  protected readonly aboutError = signal<string | null>(null);

  protected readonly insights = signal<AudienceInsights | null>(null);
  protected readonly insightsFailed = signal(false);

  /** The posts changed: the figures on the profile and the insights follow. */
  protected remeasured(result: Remeasured): void {
    this.session.updateCreator(result.creator);
    this.insights.set(result.insights);
  }

  private async loadInsights(id: string): Promise<void> {
    try {
      const insights = await this.api.insights(id);
      if (id === this.creatorId()) this.insights.set(insights);
      this.insightsFailed.set(false);
    } catch {
      // The section says so; the rest of the profile works without it.
      this.insightsFailed.set(true);
    }
  }

  constructor() {
    effect(() => {
      const id = this.creatorId();
      this.insights.set(this.api.insights.peek(id));
      void this.loadInsights(id);
    });
    // The bio field follows the account, not every save made elsewhere on the page.
    let shown: string | null = null;
    effect(() => {
      const creator = this.creator();
      if (creator && creator.id !== shown) {
        shown = creator.id;
        this.bio.set(creator.bio ?? '');
        this.aboutSaved.set(false);
        this.saved.set(false);
      }
    });
  }

  protected async save(input: CreatorInput): Promise<void> {
    this.busy.set(true);
    this.saved.set(false);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      // The form covers the figures. The photo and the bio stay as they are.
      // Photo and bio are left out, which the server reads as "keep": another tab may have changed them.
      this.session.updateCreator(await this.api.updateCreator(this.creatorId(), input));
      this.saved.set(true);
    } catch (error) {
      const api = error as ApiError;
      this.error.set(api.code === 'handle_taken' ? null : api.message);
      this.fieldErrors.set(api.code === 'handle_taken' ? { handle: api.message } : api.fields);
    } finally {
      this.busy.set(false);
    }
  }

  protected savePicture(avatarUrl: string | null): Promise<void> {
    return this.saveAbout({ avatarUrl });
  }

  protected saveBio(): Promise<void> {
    return this.saveAbout({ bio: this.bio().trim() || null });
  }

  private async saveAbout(change: Partial<Pick<Creator, 'avatarUrl' | 'bio'>>): Promise<void> {
    const current = this.creator();
    if (!current) return;
    this.busy.set(true);
    this.aboutSaved.set(false);
    this.aboutError.set(null);
    try {
      // Start from what the server holds now, not from what this tab loaded a while ago.
      const { id: _id, createdAt: _createdAt, ...rest } = await this.api.creator(current.id);
      this.session.updateCreator(await this.api.updateCreator(current.id, { ...rest, ...change }));
      this.aboutSaved.set(true);
    } catch (error) {
      this.aboutError.set((error as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }
}
