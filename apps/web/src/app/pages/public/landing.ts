import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../../core/session';
import { Logo } from '../../ui/logo';
import { BrandRule, Mark, Watermark } from '../../ui/mark';
import { ThemeToggle } from '../../ui/theme-toggle';
import { HowFilm } from './how-film';
import { TryBudget } from './try-budget';
import { TryRate } from './try-rate';

type Side = 'creator' | 'brand';

/** What the top of the page says to each side. */
const HERO = {
  creator: {
    title: 'Name your rate. Get paid for your video.',
    lede: 'See what a campaign is worth to you, send one private offer, and know exactly what you earn.',
    action: 'Start as a creator',
    link: '/join/creator',
    film: '/video/creator-filming',
    filmLabel: 'A creator at home films a video about a small parcel',
    note: { label: 'Suggested for you', value: '465 to 698 EUR' },
    result: { label: 'Offer accepted. You earn', value: '581 EUR' },
  },
  brand: {
    title: 'One brief. The right creators. Never over budget.',
    lede: 'Set a budget and what a view is worth to you. Creators answer with their rate, and the best value is picked for you.',
    action: 'Post a brief',
    link: '/join/brand',
    film: '/video/brio-loop',
    filmLabel: 'Brio, the assistant, searching for creators and finding them',
    note: { label: 'Your budget', value: '3,000 EUR' },
    result: { label: 'Picked at the deadline', value: '5 creators' },
  },
} as const;

/** The front door: one promise for each side, how it works, and something to try for both. */
@Component({
  selector: 'app-landing',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BrandRule, Logo, Mark, ThemeToggle, Watermark, HowFilm, TryBudget, TryRate],
  templateUrl: './landing.html',
  styleUrl: './landing.css',
})
export class LandingPage {
  protected readonly session = inject(Session);

  protected readonly moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Whose words the top of the page shows: the visitor's choice, or the side they acted as last. */
  protected readonly side = linkedSignal<Side>(() => (this.session.actor()?.role === 'advertiser' ? 'brand' : 'creator'));
  protected readonly hero = computed(() => HERO[this.side()]);

  /** The account acted as last time, if it still exists. */
  protected readonly returning = computed(() => {
    const actor = this.session.actor();
    if (!actor) return null;
    const name = actor.role === 'creator' ? this.session.creator(actor.id)?.displayName : this.session.advertiser(actor.id)?.name;
    return name ? { name, link: this.session.homeOf(actor) } : null;
  });
}
