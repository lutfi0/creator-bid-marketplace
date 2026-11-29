import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Line icons drawn on a 24 by 24 grid. Decorative: the text next to an icon carries the meaning. */
const PATHS = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  discover: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM15.500 8.500l-2 5-5 2 2-5z',
  offers: 'M4 5h7l9 9-7 7-9-9zM8.500 9.500h.010',
  earnings: 'M4 7h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7V6a2 2 0 0 1 2-2h10M16 13h.010',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0',
  campaigns: 'M4 6h16M4 12h16M4 18h10',
  plus: 'M12 5v14M5 12h14',
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l1.500 2h-15zM10 20a2 2 0 0 0 4 0',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-right': 'M9 6l6 6-6 6',
  check: 'M5 12.500 9.500 17 19 7.500',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  external: 'M14 5h5v5M19 5l-8 8M11 7H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5',
  switch: 'M7 7h11l-3-3M17 17H6l3 3',
  leave: 'M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H10',
  star: 'M12 3.600l2.600 5.300 5.800.800-4.200 4.100 1 5.800L12 16.900l-5.200 2.700 1-5.800-4.200-4.100 5.800-.800z',
  spark: 'M12 3.500c.600 4.400 2.600 6.400 7 7-4.400.600-6.400 2.600-7 7-.600-4.400-2.600-6.400-7-7 4.400-.600 6.400-2.600 7-7zM19 16.500v3M17.500 18h3',
  send: 'M4.500 11.500 20 4.500l-5.500 15.500-3-6.500zM11.500 13.500 20 4.500',
  more: 'M5 12h.010M12 12h.010M19 12h.010',
  search: 'M11 5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM20 20l-4.800-4.800',
  compass: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM15.500 8.500l-2 5-5 2 2-5z',
  users: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20a6.500 6.500 0 0 1 13 0M16 4.200a3.500 3.500 0 0 1 0 6.600M18 14.300a6.500 6.500 0 0 1 3.500 5.700',
  help: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.500 9.500a2.500 2.500 0 1 1 3.600 2.200c-.700.400-1.100.900-1.100 1.800M12 16.500h.010',
  close: 'M6 6l12 12M18 6 6 18',
  upload: 'M12 16V5M7.500 9.500 12 5l4.500 4.500M5 19h14',
  video: 'M4 7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 10l4-2.500v9L16 14',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7.500V12l3 2',
  building: 'M5 20V6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v14M15 10h3a1 1 0 0 1 1 1v9M3 20h18M8.500 9h3M8.500 12.500h3M8.500 16h3',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  rows: 'M4 5h16v5H4zM4 14h16v5H4z',
  download: 'M12 4v11M7.500 10.500 12 15l4.500-4.500M5 19h14',
  revise: 'M4 12a8 8 0 0 1 13.700-5.600L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 0 1-13.700 5.600L4 15.500M4 20v-4.500h4.500',
  link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
  note: 'M5 5h14v10H10l-4 4v-4H5z',
  coins: 'M9 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM13.500 11.300a5 5 0 1 1 1.200 9.200 5 5 0 0 1-3.700-2.600',
} as const;

export type IconName = keyof typeof PATHS;

@Component({
  selector: 'ui-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path [attr.d]="path()" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(20);
  protected readonly path = computed(() => PATHS[this.name()]);
}
