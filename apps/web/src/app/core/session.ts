import { inject, Injectable, signal } from '@angular/core';
import { Api } from './api';
import type { Advertiser, Creator, Identities, Meta } from './models';

export type Role = 'creator' | 'advertiser';
export interface Account {
  role: Role;
  id: string;
}
/** Who the visitor is acting as. A guest looks at the same pages and changes nothing. */
export interface Actor extends Account {
  guest: boolean;
}

const ACTOR = 'bidbrief.actor';
/** The server refuses changes from a request that carries this. */
const GUEST_COOKIE = 'bidbrief_guest';

/**
 * Who the visitor is acting as, and the reference data the forms need.
 *
 * There is no sign-in: the visitor picks a creator, a brand, or to look around as a guest. The
 * account is also part of the address, so a page can be reloaded or shared.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly api = inject(Api);
  private loading: Promise<void> | null = null;

  readonly actor = signal<Actor | null>(readActor());

  readonly identities = signal<Identities | null>(null);
  readonly meta = signal<Meta | null>(null);
  readonly failed = signal(false);
  /** Which side the account dialog is showing, or null when it is closed. */
  readonly choosing = signal<Role | 'any' | null>(null);

  constructor() {
    markGuest(this.actor()?.guest ?? false);
  }

  /** Loads once. Later calls return the same promise. */
  load(): Promise<void> {
    this.loading ??= this.reload();
    return this.loading;
  }

  async reload(): Promise<void> {
    try {
      const [meta, identities] = await Promise.all([this.meta() ?? this.api.meta(), this.api.identities()]);
      this.meta.set(meta);
      this.identities.set(identities);
      this.failed.set(false);
    } catch {
      this.failed.set(true);
      this.loading = null;
    }
  }

  /** Takes up an account. A guest stays a guest unless said otherwise. */
  actAs(account: Account, guest = this.actor()?.guest ?? false): void {
    const current = this.actor();
    if (current && current.id === account.id && current.role === account.role && current.guest === guest) return;
    // What was read for one account is not shown for another.
    this.api.clear();
    const actor: Actor = { role: account.role, id: account.id, guest };
    this.actor.set(actor);
    markGuest(guest);
    try {
      localStorage.setItem(ACTOR, JSON.stringify(actor));
    } catch {
      // Private browsing: the app works without it.
    }
  }

  /** Back to choosing. */
  leave(): void {
    this.api.clear();
    this.actor.set(null);
    this.choosing.set(null);
    markGuest(false);
    try {
      localStorage.removeItem(ACTOR);
    } catch {
      // Nothing to remove.
    }
  }

  /** The first page of an account. */
  homeOf(account: Account): unknown[] {
    return [account.role === 'creator' ? '/creator' : '/advertiser', account.id, 'home'];
  }

  creator(id: string): Creator | undefined {
    return this.identities()?.creators.find((creator) => creator.id === id);
  }

  advertiser(id: string): Advertiser | undefined {
    return this.identities()?.advertisers.find((advertiser) => advertiser.id === id);
  }

  /** The brand's logo, looked up by id or, where only a name is known, by name. */
  brandLogo(idOrName: string | null | undefined): string | null {
    if (!idOrName) return null;
    const list = this.identities()?.advertisers ?? [];
    return (list.find((a) => a.id === idOrName) ?? list.find((a) => a.name === idOrName))?.logoUrl ?? null;
  }

  /** The creator's photo, looked up by id or by handle. */
  creatorPhoto(idOrHandle: string | null | undefined): string | null {
    if (!idOrHandle) return null;
    const list = this.identities()?.creators ?? [];
    return (list.find((c) => c.id === idOrHandle) ?? list.find((c) => c.handle === idOrHandle))?.avatarUrl ?? null;
  }

  updateAdvertiser(advertiser: Advertiser): void {
    const current = this.identities();
    if (!current) return;
    const others = current.advertisers.filter((a) => a.id !== advertiser.id);
    this.identities.set({ ...current, advertisers: [...others, advertiser].sort((a, b) => a.name.localeCompare(b.name)) });
  }

  updateCreator(creator: Creator): void {
    const current = this.identities();
    if (!current) return;
    const others = current.creators.filter((c) => c.id !== creator.id);
    this.identities.set({ ...current, creators: [...others, creator].sort((a, b) => a.displayName.localeCompare(b.displayName)) });
  }
}

function markGuest(guest: boolean): void {
  document.cookie = `${GUEST_COOKIE}=${guest ? 1 : 0}; Path=/; SameSite=Lax; Max-Age=${guest ? 7 * 86_400 : 0}`;
}

function readActor(): Actor | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACTOR) ?? 'null') as Actor | null;
    return parsed && (parsed.role === 'creator' || parsed.role === 'advertiser') && typeof parsed.id === 'string' ? { ...parsed, guest: parsed.guest === true } : null;
  } catch {
    return null;
  }
}
