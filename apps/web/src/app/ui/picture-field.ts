import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { Avatar } from './avatar';
import { Icon } from './icon';

const EDGE = 192;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/**
 * Choose, replace or remove a profile photo or a logo.
 *
 * The picture is cut to a square from its middle and scaled down in the browser before it is
 * sent, so any phone photo works and what is stored stays small.
 */
@Component({
  selector: 'ui-picture-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, Icon],
  template: `
    <div class="picture">
      <ui-avatar [name]="name()" [src]="src()" [kind]="kind()" size="xl" />
      <div class="side">
        <strong>{{ kind() === 'brand' ? 'Logo' : 'Profile photo' }}</strong>
        <p class="small muted">
          @if (src()) {
            {{ kind() === 'brand' ? 'Shown on your campaigns and in creators’ notifications.' : 'Shown to brands next to your offers.' }}
          } @else {
            No {{ kind() === 'brand' ? 'logo' : 'photo' }} yet, so your initials are shown. JPG, PNG or WebP, any size.
          }
        </p>
        <div class="actions">
          <label class="btn btn-quiet btn-small" [class.disabled]="busy()">
            <ui-icon name="upload" [size]="16" />
            {{ working() ? 'Preparing' : src() ? 'Replace' : 'Upload' }}
            <input class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" [disabled]="busy() || working()" (change)="pick($event)" />
          </label>
          @if (src()) {
            <button class="link" type="button" [disabled]="busy()" (click)="changed.emit(null)">Remove</button>
          }
        </div>
        @if (problem(); as message) {
          <p class="small error-text" role="alert">{{ message }}</p>
        }
      </div>
    </div>
  `,
  styles: `
    .picture {
      display: flex;
      align-items: center;
      gap: 20px;
    }
    .side {
      display: grid;
      gap: 4px;
      min-width: 0;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-top: 8px;
    }
    label.btn {
      cursor: pointer;
    }
    label.btn:focus-within {
      outline: 2px solid var(--ink);
      outline-offset: 2px;
    }
    label.disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    @media (max-width: 480px) {
      .picture {
        align-items: flex-start;
        gap: 14px;
      }
    }
  `,
})
export class PictureField {
  readonly name = input.required<string>();
  readonly src = input<string | null | undefined>(null);
  readonly kind = input<'person' | 'brand'>('person');
  /** True while the page is saving. */
  readonly busy = input(false);
  /** A data URL for a new picture, or null to remove it. */
  readonly changed = output<string | null>();

  protected readonly working = signal(false);
  protected readonly problem = signal<string | null>(null);

  protected async pick(event: Event): Promise<void> {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];
    field.value = '';
    if (!file) return;
    this.problem.set(null);
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      this.problem.set('Choose a JPG, PNG or WebP picture.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      this.problem.set('This file is larger than 8 MB. Choose a smaller picture.');
      return;
    }
    this.working.set(true);
    try {
      this.changed.emit(await squareDataUrl(file));
    } catch {
      this.problem.set('This picture could not be read. Try another file.');
    } finally {
      this.working.set(false);
    }
  }
}

/** The middle square of a picture, scaled to a fixed edge, as a JPEG data URL. */
async function squareDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = EDGE;
  canvas.height = EDGE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  // Logos often have a transparent background. JPEG has none, so start from white.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, EDGE, EDGE);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, EDGE, EDGE);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.86);
}
