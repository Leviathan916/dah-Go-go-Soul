import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { GoRpcHost } from './host';

// Per-host, bounded page principals. A capability is not a DSH account ID.
// It is issued only by the bridge after the existing trust and origin checks.
const PAGE_COUNT = 8;
const IDLE_MS = 15 * 60_000;
export const NAVIGATION_HEADER = 'x-gosoul-navigation';
export const NAVIGATION_OPEN_HEADER = 'x-gosoul-navigation-open';
export const NAVIGATION_RECOVER_HEADER = 'x-gosoul-navigation-recover';

type Page = { owner: string; prefix: string; token: string; touched: number; sealed: boolean };
const registries = new WeakMap<GoRpcHost, NavigationPages>();
export function existingNavigationPages(host: GoRpcHost): NavigationPages | undefined { return registries.get(host); }
export function navigationPages(host: GoRpcHost): NavigationPages {
  let pages = registries.get(host);
  if (!pages) { pages = new NavigationPages(host); registries.set(host, pages); }
  return pages;
}

export class NavigationPages {
  private readonly owners = Array.from({ length: PAGE_COUNT }, (_, i) => `web-page-${i}`);
  private readonly windows;
  private readonly pages = new Map<string, Page>();
  constructor(private readonly host: GoRpcHost, private readonly now = Date.now) {
    this.windows = host.configureNavigationWindows(this.owners, 1, 4);
  }

  private seal(p: Page): boolean {
    p.sealed = true;
    const empty = this.windows.seal(p.owner, p.prefix);
    if (empty) this.pages.delete(p.token);
    return empty;
  }

  open() {
    for (const p of this.pages.values()) {
      if (p.sealed || this.now() - p.touched >= IDLE_MS) this.seal(p);
    }
    const busy = new Set([...this.pages.values()].map(p => p.owner));
    const owner = this.owners.find(o => !busy.has(o));
    if (!owner) return undefined;
    const grant = this.windows.openEval(owner);
    const token = randomBytes(32).toString('hex');
    this.pages.set(token, { owner, prefix: grant.prefix, token, touched: this.now(), sealed: false });
    return { ...grant, token, bootId: this.host.streamBoot, idleMs: IDLE_MS };
  }

  // Explicit shared-host recovery, only when capacity is exhausted. A clock
  // never confirms a command. Recent or notification-pinned pages survive.
  recover(): { released: number; abandoned: number } {
    const result = { released: 0, abandoned: 0 };
    if (!this.windows.canRecover() || this.pages.size < PAGE_COUNT) return result;
    const now = this.now();
    const expired = [...this.pages.values()].filter(p => now - p.touched >= IDLE_MS);
    for (const p of expired) if (this.seal(p)) result.released++;
    // If ordinary expiry freed capacity, do not discard any receipt.
    if (result.released) return result;
    for (const p of expired) {
      const n = this.windows.abandon(p.owner, p.prefix);
      if (n === undefined) continue;
      this.pages.delete(p.token);
      result.released++;
      result.abandoned += n;
    }
    return result;
  }

  subject(req: IncomingMessage): string | undefined {
    const p = this.get(req);
    if (!p) return undefined;
    p.touched = this.now();
    // Sealed windows can still answer receipt queries and ACKs; the host
    // independently rejects any new admissions. Never advance a floor here.
    return p.owner;
  }

  close(req: IncomingMessage): boolean | undefined {
    const p = this.get(req);
    return p ? this.seal(p) : undefined;
  }

  sealAll(): void { for (const p of this.pages.values()) this.seal(p); }

  private get(req: IncomingMessage): Page | undefined {
    const token = req.headers[NAVIGATION_HEADER];
    return typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) ? this.pages.get(token) : undefined;
  }
}
