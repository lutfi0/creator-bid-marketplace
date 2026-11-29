import { effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';

/**
 * Names the browser tab after the thing a page is about, once it has loaded. Until then the title
 * of the route stands. Call from a component's constructor.
 */
export function pageTitle(name: () => string | null | undefined): void {
  const title = inject(Title);
  effect(() => {
    const value = name();
    if (value) title.setTitle(`${value} · BidBrief`);
  });
}
