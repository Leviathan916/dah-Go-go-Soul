import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { GoRpcHost } from './host';

// Per-host bounded page slots, each bound to a DSH-admitted Peer ID.
// Peer ID is a connection scope, not an account ID.
const PAGE_COUNT = 8;
const IDLE_MS = 15 * 60_000;
export const NAVIGATION_HEADER = 'x-gosoul-navigation';
export const NAVIGATION_OPEN_HEADER = 'x-gosoul-navigation-open';
export const NAVIGATION_RECOVER_HEADER = 'x-gosoul-navigation-recover';
export const NAVIGATION_REAP_HEADER = 'x-gosoul-navigation-reap';

// The lifetime comes from DSH admission, never from HTTP headers.
export type NavigationPeer = { id: string; signal: AbortSignal };
const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')!.get!;
export function peerTerminated(signal: AbortSignal): boolean { return aborted.call(signal) === true; }

type Page = { peer: NavigationPeer; owner: string; prefix: string; token: string; touched: number; sealed: boolean };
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

  open(peer: NavigationPeer) {
    if (peerTerminated(peer.signal)) return undefined;
    for (const p of this.pages.values()) {
      if (p.sealed || this.now() - p.touched >= IDLE_MS) this.seal(p);
    }
    const busy = new Set([...this.pages.values()].map(p => p.owner));
    const owner = this.owners.find(o => !busy.has(o));
    if (!owner) return undefined;
    const grant = this.windows.openEval(owner);
    const token = randomBytes(32).toString('hex');
    this.pages.set(token, { peer, owner, prefix: grant.prefix, token, touched: this.now(), sealed: false });
    return { ...grant, token, bootId: this.host.streamBoot, idleMs: IDLE_MS };
  }

  // Explicit same-Peer recovery, only when capacity is exhausted. A clock
  // never confirms a command. Recent or notification-pinned pages survive.
  recover(peer: NavigationPeer): { released: number; abandoned: number } {
    const result = { released: 0, abandoned: 0 };
    if (peerTerminated(peer.signal) || !this.windows.canRecover() || this.pages.size < PAGE_COUNT) return result;
    const now = this.now();
    const expired = [...this.pages.values()].filter(p => p.peer.id === peer.id && p.peer.signal === peer.signal && now - p.touched >= IDLE_MS);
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

  // Pressure-driven, two-step host reclamation. The hint is read-only; the
  // caller cannot name a target and does not acquire the dead Peer's rights.
  canReapTerminated(): boolean {
    const now = this.now();
    return this.pages.size >= PAGE_COUNT && this.windows.canRecover() &&
      [...this.pages.values()].some(p => this.expiredTerminated(p, now) && this.windows.canAbandon(p.owner, p.prefix));
  }

  private expiredTerminated(p: Page, now: number): boolean {
    return peerTerminated(p.peer.signal) && now - p.touched >= IDLE_MS;
  }

  reapTerminated(): { released: number; abandoned: number } {
    const result = { released: 0, abandoned: 0 };
    if (!this.canReapTerminated()) return result;
    const now = this.now();
    const expired = [...this.pages.values()].filter(p => this.expiredTerminated(p, now));
    // Prefer non-destructive expiry before discarding a receipt.
    for (const p of this.pages.values()) {
      if ((p.sealed || now - p.touched >= IDLE_MS) && this.seal(p)) result.released++;
    }
    if (result.released) return result;
    for (const p of expired) {
      // The original host abandonment primitive checks notices and bindings;
      // canRecover/abandon also check in-flight writes and document replacement.
      const n = this.windows.abandon(p.owner, p.prefix);
      if (n === undefined) continue;
      this.pages.delete(p.token);
      result.released++;
      result.abandoned += n;
    }
    return result;
  }

  subject(req: IncomingMessage, peer: NavigationPeer): string | undefined {
    const p = this.get(req, peer);
    if (!p) return undefined;
    p.touched = this.now();
    // Sealed windows can still answer receipt queries and ACKs; the host
    // independently rejects any new admissions. Never advance a floor here.
    return p.owner;
  }

  close(req: IncomingMessage, peer: NavigationPeer): boolean | undefined {
    const p = this.get(req, peer);
    return p ? this.seal(p) : undefined;
  }

  sealAll(): void { for (const p of this.pages.values()) this.seal(p); }

  private get(req: IncomingMessage, peer: NavigationPeer): Page | undefined {
    const token = req.headers[NAVIGATION_HEADER];
    const page = typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) ? this.pages.get(token) : undefined;
    return page?.peer.id === peer.id && page.peer.signal === peer.signal && !peerTerminated(peer.signal) ? page : undefined;
  }
}
