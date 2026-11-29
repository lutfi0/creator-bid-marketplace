import { ChangeDetectionStrategy, Component, DestroyRef, type ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';

/** The film in motion/src/HowItWorks.tsx gives each step this long. */
const STEP_SECONDS = 4;

const STEPS = [
  { title: 'A brand posts a brief', body: 'What to make, who should make it, a budget and what 1,000 views are worth. Creators never see the budget.' },
  { title: 'Creators name their rate', body: 'Each sees a suggested range worked out for them and sends one private offer. No bidding war.' },
  { title: 'The best value is picked', body: 'At the deadline offers are accepted from the lowest cost per view until the budget is used. By itself.' },
  { title: 'Approve, post, get paid', body: 'The brand approves the video or asks once for a change. It goes live and the payout is released.' },
] as const;

/**
 * How it works: four steps beside one short film of them. The step being shown is marked, and a click
 * on a step takes the film there. It plays only while it is on screen, and stays still for anyone who
 * asks for less motion, who can still step through it.
 */
@Component({
  selector: 'app-how-film',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="steps">
      @for (step of steps; track step.title; let i = $index) {
        <li>
          <button type="button" [attr.aria-current]="i === current() ? 'step' : null" (click)="show(i)">
            <span class="number num">{{ i + 1 }}</span>
            <span class="words">
              <strong>{{ step.title }}</strong>
              <span class="body">{{ step.body }}</span>
              <span class="bar" aria-hidden="true"><span [style.width.%]="i === current() ? progress() : 0"></span></span>
            </span>
          </button>
        </li>
      }
    </ol>
    <video
      #film
      [muted]="true"
      [loop]="true"
      playsinline
      disablepictureinpicture
      preload="metadata"
      width="1200"
      height="900"
      poster="/video/how-it-works.jpg"
      src="/video/how-it-works.mp4"
      [attr.aria-label]="'Step ' + (current() + 1) + ': ' + steps[current()]!.title"
      (timeupdate)="follow()"
    ></video>
  `,
  styleUrl: './how-film.css',
})
export class HowFilm {
  protected readonly steps = STEPS;
  protected readonly current = signal(0);
  protected readonly progress = signal(0);
  private readonly film = viewChild.required<ElementRef<HTMLVideoElement>>('film');
  private readonly moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      if (!this.moving) return;
      const video = this.film().nativeElement;
      const watcher = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) void video.play().catch(() => undefined);
          else video.pause();
        },
        { threshold: 0.35 },
      );
      watcher.observe(video);
      destroyed.onDestroy(() => watcher.disconnect());
    });
  }

  protected show(step: number): void {
    const video = this.film().nativeElement;
    // Standing still shows the step when it has finished arriving; playing starts it from the top.
    video.currentTime = step * STEP_SECONDS + (this.moving ? 0.05 : 3.3);
    this.current.set(step);
    this.progress.set(this.moving ? 0 : 100);
    if (this.moving) void video.play().catch(() => undefined);
  }

  protected follow(): void {
    const time = this.film().nativeElement.currentTime;
    this.current.set(Math.min(STEPS.length - 1, Math.floor(time / STEP_SECONDS)));
    this.progress.set(((time % STEP_SECONDS) / STEP_SECONDS) * 100);
  }
}
