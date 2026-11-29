/**
 * Links to a place on the same page.
 *
 * The app's base address is `/`, so the browser reads `href="#how"` as `/#how`: on the front page
 * the router then scrolls back to the top right after the browser scrolled down, and on any other
 * page the link leaves for the front page. This handles such links itself: it moves the view and
 * the keyboard focus to the target and leaves the address alone.
 */
export function followAnchors(): void {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest?.('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    const target = document.getElementById(link.getAttribute('href')!.slice(1));
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  });
}
