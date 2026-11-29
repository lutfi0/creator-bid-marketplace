import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { Session } from './session';

/**
 * Opening an account's page, by a link or by address, takes up that account. Nobody is turned away:
 * there is no sign-in. A guest stays a guest.
 */
export const actingAs: CanActivateFn = (route) => {
  const creatorId = route.paramMap.get('creatorId');
  const id = creatorId ?? route.paramMap.get('advertiserId');
  if (id) inject(Session).actAs({ role: creatorId ? 'creator' : 'advertiser', id });
  return true;
};
