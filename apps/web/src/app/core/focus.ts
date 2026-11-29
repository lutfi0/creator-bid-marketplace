/**
 * Keyboard focus that is not lost.
 *
 * Two things drop focus to the top of the document without the person doing anything: a button
 * that is disabled while its request runs, and an element that disappears because the page
 * changed under it. Both leave a keyboard or screen reader user at the start of the page again.
 * This watches for them: focus returns to the button once it works again, or moves to the page's
 * main area when the element is gone.
 *
 * It also gives arrow keys to tab lists and radio groups built from buttons, as those roles promise.
 */
export function keepFocus(): void {
  let last: HTMLElement | null = null;
  let waiting: HTMLButtonElement | null = null;

  const lost = (): boolean => !document.activeElement || document.activeElement === document.body;
  const main = (): HTMLElement | null => document.querySelector<HTMLElement>('main');

  /** The container this code moved focus to, while its button could not be used. */
  let stoodOn: HTMLElement | null = null;
  document.addEventListener('focusin', (event) => {
    const target = event.target as HTMLElement;
    // Only losing a control matters. Anything else that takes focus for a moment is let go.
    last = target === stoodOn || target.matches('a, button, input, select, textarea, summary') ? target : null;
  });
  // A click on empty space moves focus away on purpose.
  document.addEventListener('mousedown', (event) => {
    if (!(event.target as Element).closest('a, button, input, select, textarea, label, summary, [tabindex]')) {
      last = null;
      waiting = null;
    }
  });

  /** The form or section around an element: somewhere sensible to stand while it cannot be used. */
  const around = (element: HTMLElement): HTMLElement | null => element.closest<HTMLElement>('form, section, dialog, main');
  let home: HTMLElement | null = null;
  const stand = (target: HTMLElement | null): void => {
    if (!target) return;
    stoodOn = target;
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };

  new MutationObserver(() => {
    if (last instanceof HTMLButtonElement && last.disabled && last.isConnected) {
      waiting = last;
      home = around(last);
      // The browser may not have dropped focus from the disabled button yet.
      if (lost() || document.activeElement === last) stand(home);
    } else if (last && !last.isConnected && lost() && home?.isConnected) {
      // The pressed button was replaced by something else in the same place.
      const place = home;
      last = null;
      waiting = null;
      home = null;
      stand(place);
      return;
    } else if (last instanceof HTMLElement && last.isConnected) {
      home = around(last);
    }
    if (waiting && waiting.isConnected && !waiting.disabled) {
      const button = waiting;
      waiting = null;
      if (lost() || document.activeElement === button || document.activeElement === home) button.focus({ preventScroll: true });
      return;
    }
    if (last && !last.isConnected && lost() && !document.querySelector('dialog[open]')) {
      last = null;
      waiting = null;
      const target = main();
      if (target) {
        target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });

  document.addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    const current = (event.target as Element).closest?.('[role="tab"], [role="radio"]') as HTMLElement | null;
    if (!step || !current) return;
    const group = current.closest('[role="tablist"], [role="radiogroup"]');
    if (!group) return;
    const items = [...group.querySelectorAll<HTMLElement>('[role="tab"], [role="radio"]')];
    const next = items[(items.indexOf(current) + step + items.length) % items.length];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
  });
}
