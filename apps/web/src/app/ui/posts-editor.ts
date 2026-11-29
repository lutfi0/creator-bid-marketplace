import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { POST_KINDS, type PostKind } from '@bidbrief/domain';
import { Api, ApiError } from '../core/api';
import { DatePipe, NumberPipe } from '../core/format';
import type { CreatorPost, CreatorPostInput, Remeasured } from '../core/insights';
import { Icon } from './icon';

const KIND_LABEL: Record<PostKind, string> = { review: 'Review', tutorial: 'Tutorial', lifestyle: 'Everyday', comedy: 'Comedy', music: 'Music', other: 'Other' };

interface Draft {
  /** Null for a new post. */
  id: string | null;
  date: string;
  kind: PostKind;
  caption: string;
  views: string;
  likes: string;
  likesHidden: boolean;
  comments: string;
  shares: string;
  sharesShown: boolean;
  sponsored: boolean;
}

/**
 * A creator's posts and the comment samples under them, with the means to change them.
 *
 * THIS STANDS IN FOR A PLATFORM CONNECTION. On a real marketplace the creator connects TikTok or
 * Instagram and these rows arrive by themselves; nobody types them. Here they can be added,
 * changed and removed so that the measurement can be tried with any data. Every change is saved
 * and measured again at once.
 */
@Component({
  selector: 'ui-posts-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, DatePipe, NumberPipe],
  template: `
    <p class="notice">
      <ui-icon name="help" [size]="18" />
      <span>
        <strong>Entered by hand in this demo.</strong> On a real marketplace you would connect your account and your posts would be read from the
        platform. Here you can add, change and remove them to see how the measurement reacts. Every change is saved and measured again.
      </span>
    </p>

    <div class="bar">
      <span class="small muted">
        @if (posts(); as list) {
          {{ list.length }} post{{ list.length === 1 ? '' : 's' }}. The last 90 days are measured, 8 or more are needed.
        }
      </span>
      <button class="btn btn-quiet btn-small" type="button" [disabled]="busy()" (click)="start(null)"><ui-icon name="plus" [size]="16" /> Add a post</button>
    </div>

    @if (draft(); as d) {
      <form class="editor" (submit)="save($event)" novalidate>
        <strong>{{ d.id ? 'Change post' : 'New post' }}</strong>
        <div class="grid">
          <label class="field"><span class="label">Posted on</span><input class="input" type="date" [value]="d.date" (input)="set('date', $event)" required /></label>
          <label class="field">
            <span class="label">Kind</span>
            <select class="select" (change)="set('kind', $event)">
              @for (kind of kinds; track kind) {
                <option [value]="kind" [selected]="d.kind === kind">{{ kindLabel[kind] }}</option>
              }
            </select>
          </label>
          <label class="field wide"><span class="label">Caption</span><input class="input" maxlength="300" [value]="d.caption" (input)="set('caption', $event)" /></label>
          <label class="field"><span class="label">Views</span><input class="input num" inputmode="numeric" [value]="d.views" (input)="set('views', $event)" required /></label>
          <label class="field">
            <span class="label">Likes</span>
            <input class="input num" inputmode="numeric" [value]="d.likesHidden ? '' : d.likes" [disabled]="d.likesHidden" [placeholder]="d.likesHidden ? 'hidden' : ''" (input)="set('likes', $event)" />
          </label>
          <label class="field"><span class="label">Comments</span><input class="input num" inputmode="numeric" [value]="d.comments" (input)="set('comments', $event)" required /></label>
          <label class="field">
            <span class="label">Shares</span>
            <input class="input num" inputmode="numeric" [value]="d.sharesShown ? d.shares : ''" [disabled]="!d.sharesShown" [placeholder]="d.sharesShown ? '' : 'not shown'" (input)="set('shares', $event)" />
          </label>
        </div>
        <div class="choice-row">
          <label class="choice"><input type="checkbox" [checked]="d.likesHidden" (change)="toggle('likesHidden')" />Like count hidden</label>
          <label class="choice"><input type="checkbox" [checked]="d.sharesShown" (change)="toggle('sharesShown')" />Shares shown</label>
          <label class="choice"><input type="checkbox" [checked]="d.sponsored" (change)="toggle('sponsored')" />Sponsored</label>
        </div>
        @if (problem(); as message) {
          <p class="small error-text" role="alert">{{ message }}</p>
        }
        <div class="actions">
          <button class="btn btn-small" type="submit" [disabled]="busy()">{{ busy() ? 'Saving' : d.id ? 'Save post' : 'Add post' }}</button>
          <button class="link" type="button" (click)="draft.set(null)">Cancel</button>
        </div>
      </form>
    }

    @if (loadError(); as message) {
      <p class="notice notice-error" role="alert">{{ message }}</p>
    } @else if (posts(); as list) {
      @if (list.length === 0) {
        <p class="small muted none">No posts yet. Add eight from the last 90 days and your figures are measured.</p>
      } @else {
        <ul class="posts">
          @for (post of list; track post.id) {
            <li>
              <div class="post">
                <span class="what">
                  <strong>{{ post.caption || kindLabel[post.kind] }}</strong>
                  <span class="small muted">{{ post.postedAt | date }} · {{ kindLabel[post.kind] }}{{ post.isSponsored ? ' · sponsored' : '' }}</span>
                </span>
                <span class="numbers small num">
                  <span><strong>{{ post.views | num }}</strong> views</span>
                  <span><strong>{{ post.likes === null ? 'hidden' : (post.likes | num) }}</strong> likes</span>
                  <span><strong>{{ post.commentsCount | num }}</strong> comments</span>
                  @if (post.shares !== null) {
                    <span><strong>{{ post.shares | num }}</strong> shares</span>
                  }
                </span>
                <span class="tools">
                  <button class="link" type="button" [attr.aria-expanded]="open() === post.id" (click)="open.set(open() === post.id ? null : post.id)">
                    {{ post.comments.length }} sampled
                  </button>
                  <button class="link" type="button" [disabled]="busy()" (click)="start(post)">Change</button>
                  <button class="link" type="button" [disabled]="busy()" (click)="remove(post)">Remove</button>
                </span>
              </div>

              @if (open() === post.id) {
                <div class="sample">
                  <p class="small muted">A sample of the comments under this post. The measurement reads what they say and who wrote them.</p>
                  <ul class="comments">
                    @for (comment of post.comments; track comment.id) {
                      <li>
                        <span class="comment-text">
                          <q>{{ comment.text }}</q>
                          <span class="small muted num">
                            {{ '@' + comment.authorHandle }} · {{ comment.authorFollowers === null ? 'profile not readable' : (comment.authorFollowers | num) + ' followers' }}
                          </span>
                        </span>
                        <button class="link" type="button" [disabled]="busy()" (click)="removeComment(post, comment.id)">Remove</button>
                      </li>
                    } @empty {
                      <li class="small muted">Nothing sampled under this post.</li>
                    }
                  </ul>
                  <form class="add-comment" (submit)="addComment($event, post)" novalidate>
                    <input class="input" name="text" maxlength="500" placeholder="Comment text" aria-label="Comment text" required />
                    <input class="input" name="handle" maxlength="40" placeholder="commenter handle" aria-label="Commenter handle" required />
                    <input class="input num" name="followers" inputmode="numeric" placeholder="followers (optional)" aria-label="Commenter followers" />
                    <button class="btn btn-quiet btn-small" type="submit" [disabled]="busy()">Add comment</button>
                  </form>
                  @if (commentProblem(); as message) {
                    <p class="small error-text" role="alert">{{ message }}</p>
                  }
                </div>
              }
            </li>
          }
        </ul>
      }
    } @else if (!loadError()) {
      <div class="skeleton" style="height: 180px" aria-busy="true"></div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin: 14px 0;
    }
    .editor {
      display: grid;
      gap: 14px;
      margin-bottom: 16px;
      padding: 16px;
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-control);
      background: var(--paper);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
    }
    .grid .wide {
      grid-column: span 2;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .posts,
    .comments {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .posts > li {
      border-top: 1px solid var(--line);
    }
    .post {
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(0, 1.4fr) auto;
      align-items: center;
      gap: 12px 16px;
      padding: 12px 0;
    }
    .what {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .what strong {
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .numbers {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      color: var(--ink-2);
    }
    .numbers strong {
      color: var(--ink);
      font-weight: 600;
    }
    .tools {
      display: flex;
      gap: 12px;
      white-space: nowrap;
    }
    .sample {
      display: grid;
      gap: 10px;
      margin-bottom: 14px;
      padding: 14px;
      border-radius: var(--radius-control);
      background: var(--fill);
    }
    .comments {
      display: grid;
      gap: 8px;
    }
    .comments li {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .comment-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      font-size: 14px;
    }
    .add-comment {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto;
      gap: 8px;
    }
    .add-comment .input {
      min-height: 36px;
      padding: 6px 10px;
      font-size: 14px;
    }
    .none {
      padding: 12px 0;
    }
    @media (max-width: 760px) {
      .grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .post {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
      }
      .add-comment {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class PostsEditor {
  private readonly api = inject(Api);

  readonly creatorId = input.required<string>();
  /** The creator and their insights after a change was saved. */
  readonly measured = output<Remeasured>();

  protected readonly kinds = POST_KINDS;
  protected readonly kindLabel = KIND_LABEL;

  protected readonly posts = signal<CreatorPost[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly draft = signal<Draft | null>(null);
  protected readonly open = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly commentProblem = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.creatorId();
      untracked(() => {
        this.posts.set(this.api.creatorPosts.peek(id));
        this.draft.set(null);
        this.open.set(null);
        void this.load();
      });
    });
  }

  protected start(post: CreatorPost | null): void {
    this.problem.set(null);
    this.draft.set(
      post
        ? {
            id: post.id,
            date: post.postedAt.slice(0, 10),
            kind: post.kind,
            caption: post.caption,
            views: String(post.views),
            likes: post.likes === null ? '' : String(post.likes),
            likesHidden: post.likes === null,
            comments: String(post.commentsCount),
            shares: post.shares === null ? '' : String(post.shares),
            sharesShown: post.shares !== null,
            sponsored: post.isSponsored,
          }
        : { id: null, date: new Date().toISOString().slice(0, 10), kind: 'lifestyle', caption: '', views: '', likes: '', likesHidden: false, comments: '0', shares: '', sharesShown: false, sponsored: false },
    );
  }

  protected set(field: 'date' | 'kind' | 'caption' | 'views' | 'likes' | 'comments' | 'shares', event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLSelectElement).value;
    this.draft.update((draft) => (draft ? { ...draft, [field]: value } : draft));
  }

  protected toggle(field: 'likesHidden' | 'sharesShown' | 'sponsored'): void {
    this.draft.update((draft) => (draft ? { ...draft, [field]: !draft[field] } : draft));
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const draft = this.draft();
    if (!draft) return;
    const views = whole(draft.views);
    const likes = draft.likesHidden ? null : whole(draft.likes);
    const comments = whole(draft.comments);
    const shares = draft.sharesShown ? whole(draft.shares) : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || views === null || comments === null || (!draft.likesHidden && likes === null) || (draft.sharesShown && shares === null)) {
      this.problem.set('Give a date and whole numbers for views, likes, comments and shares. Tick “Like count hidden” if likes are not shown.');
      return;
    }
    // Midday, so the date is the same in every time zone; today's date becomes "now".
    const noon = new Date(`${draft.date}T12:00:00`);
    const input: CreatorPostInput = {
      postedAt: new Date(Math.min(noon.getTime(), Date.now())).toISOString(),
      kind: draft.kind,
      caption: draft.caption.trim(),
      views,
      likes,
      commentsCount: comments,
      shares,
      durationSeconds: 30,
      isSponsored: draft.sponsored,
    };
    const id = this.creatorId();
    await this.run(this.problem, async () => {
      const result = draft.id ? await this.api.updatePost(id, draft.id, input) : await this.api.addPost(id, input);
      this.draft.set(null);
      return result;
    });
  }

  protected async remove(post: CreatorPost): Promise<void> {
    await this.run(this.problem, () => this.api.deletePost(this.creatorId(), post.id));
  }

  protected async addComment(event: Event, post: CreatorPost): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const text = String(data.get('text') ?? '').trim();
    const handle = String(data.get('handle') ?? '').trim().toLowerCase().replace(/^@/, '');
    const followersText = String(data.get('followers') ?? '').trim();
    const followers = followersText === '' ? null : whole(followersText);
    if (!text || !/^[a-z0-9._]{1,40}$/.test(handle) || (followersText !== '' && followers === null)) {
      this.commentProblem.set('Give the comment, a handle of lowercase letters, digits, dots or underscores, and a whole number of followers or nothing.');
      return;
    }
    const done = await this.run(this.commentProblem, () => this.api.addPostComment(this.creatorId(), post.id, { text, authorHandle: handle, authorFollowers: followers }));
    if (done) form.reset();
  }

  protected async removeComment(post: CreatorPost, commentId: string): Promise<void> {
    await this.run(this.commentProblem, () => this.api.deletePostComment(this.creatorId(), post.id, commentId));
  }

  /** Saves, tells the page what was measured, and reads the posts again. */
  private async run(problem: { set(value: string | null): void }, work: () => Promise<Remeasured>): Promise<boolean> {
    this.busy.set(true);
    problem.set(null);
    try {
      const result = await work();
      this.measured.emit({ creator: result.creator, insights: result.insights });
      await this.load();
      return true;
    } catch (error) {
      const api = error as ApiError;
      problem.set(Object.values(api.fields ?? {})[0] ?? api.message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    const id = this.creatorId();
    try {
      const posts = await this.api.creatorPosts(id);
      if (id === this.creatorId()) this.posts.set(posts);
      this.loadError.set(null);
    } catch (error) {
      this.loadError.set((error as ApiError).message);
    }
  }
}

function whole(text: string): number | null {
  const cleaned = text.replace(/[\s,.]/g, '');
  return /^\d{1,10}$/.test(cleaned) ? Number(cleaned) : null;
}
