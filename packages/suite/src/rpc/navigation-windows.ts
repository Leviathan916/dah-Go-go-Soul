import type { Game } from '@gosoul/core';

type Entry = { expectedRev?: number; expectedTreeRev?: number; key: string; binding: string; confirmed: boolean; rejected?: string };
type Slot = {
  owner: string; index: number; generation: number; name: string;
  sealed: boolean; floor: number; entries: Map<number, Entry>;
};
type Address = { slot: Slot; seq: number };

// One trusted writer per page. A sealed page is still readable by its owner.
// Neither transport reconnects nor a clock can advance the acknowledgement floor.
export class NavigationWindows {
  private readonly slots: Slot[] = [];
  private readonly pending: number;
  constructor(private readonly game: Game, private readonly boot: string, owners: string[],
    pages: number, private readonly width: number, limits: { receipts: number; pending: number }) {
    const count = pages * owners.length;
    if (!owners.length || new Set(owners).size !== owners.length ||
        owners.some(x => typeof x !== 'string' || !x || x.length > 256) ||
        !Number.isSafeInteger(pages) || pages < 1 || !Number.isSafeInteger(width) || width < 1 ||
        count > Math.min(64, limits.pending) || count * width > limits.receipts) throw Error('Invalid navigation quotas');
    this.pending = Math.floor(limits.pending / count);
    for (const owner of owners) for (let i=0; i<pages; i++)
      this.slots.push({ owner, index: this.slots.length, generation: 0, name: '', sealed: true, floor: 0, entries: new Map() });
  }

  open(owner: string, evalFence = false) {
    const s = this.slots.find(x => x.owner === owner && x.sealed && this.empty(x) && x.generation < Number.MAX_SAFE_INTEGER);
    if (!s) throw Error('NO_FREE_PAGE');
    s.name = (evalFence ? '@nav/e1/' : '@nav/') + this.boot + '/' + s.index + '/' + (++s.generation) + '/';
    s.sealed = false;
    s.floor = 0;
    return s.name;
  }

  private empty(s: Slot) { this.drain(s); return s.entries.size === 0; }

  seal(owner: string, name: string) {
    const s = this.slots.find(x => name && x.name === name && x.owner === owner);
    if (!s) throw Error('SPACE_CLOSED');
    s.sealed = true;
    return this.empty(s);
  }

  // Read-only preflight used by host capacity hints. Abandon still requires
  // the generation to be sealed and repeats the checks at mutation time.
  canAbandon(owner: string, name: string): boolean {
    const s = this.slots.find(x => name && x.name === name && x.owner === owner);
    return !!s && [...s.entries.values()].every(e => e.rejected ||
      (!this.game.navigationPending(e.key) && this.game.navigationReceipt(e.key)?.binding === e.binding));
  }

  // Explicit abandonment is not confirmation. Preflight the whole sealed
  // generation, including notices, before retiring any receipt. No callbacks
  // or awaits between validation and revocation.
  abandon(owner: string, name: string): number | undefined {
    const s = this.slots.find(x => name && x.name === name && x.owner === owner && x.sealed);
    if (!s || !this.canAbandon(owner, name)) return undefined;
    const records = [...s.entries.values()].filter(e => !e.rejected);
    for (const e of records) {
      if (!this.game.retireNavigation(e.key, e.binding)) throw Error('Invalid abandonment');
    }
    const abandoned = records.filter(e => !e.confirmed).length;
    s.entries.clear();
    s.name = ''; // Revoke old generation; never represent abandonment as ACK/floor.
    return abandoned;
  }

  // Trusted recovery inventory for a replacement consumer, never an HTTP write.
  inventory(owner: string) {
    return this.slots.filter(s => s.owner === owner && s.name).map(s => {
      this.drain(s);
      return { name: s.name, sealed: s.sealed, floor: s.floor, entries: [...s.entries].map(([seq,e]) =>
        ({ seq, expectedRev: e.expectedRev, expectedTreeRev: e.expectedTreeRev, confirmed: e.confirmed, rejected: e.rejected, receipt: this.game.navigationReceipt(e.key) })) };
    });
  }

  locate(owner: string, id: string): Address | string {
    const slot = this.slots.find(s => s.owner === owner && s.name && id.startsWith(s.name));
    if (!slot) return 'SPACE_CLOSED';
    const seq = Number(id.slice(slot.name.length));
    if (!Number.isSafeInteger(seq) || seq < 1 || id !== slot.name + seq) return 'BAD_SEQUENCE';
    this.drain(slot);
    return seq <= slot.floor ? 'RETIRED' : { slot, seq };
  }

  admit({slot,seq}: Address, key: string, binding: string, expectedRev?: number, expectedTreeRev?: number) {
    if (slot.sealed) return 'SPACE_CLOSED';
    if (seq !== slot.floor + slot.entries.size + 1) return 'SEQUENCE_GAP';
    if (slot.entries.size >= this.width) return 'WINDOW_FULL';
    // At most one distinct admission in progress per page. This also partitions
    // the host's 64 flights; duplicates already joined the original promise.
    for (const e of slot.entries.values())
      if (!e.rejected && !this.game.navigationReceipt(e.key)) return 'PAGE_BUSY';
    slot.entries.set(seq, { key, binding, expectedRev, expectedTreeRev, confirmed: false });
    return undefined;
  }

  canPublish({slot}: Address) {
    if (slot.sealed) return false;
    let n = 0;
    for (const e of slot.entries.values()) if (this.game.navigationPending(e.key)) n++;
    return n < this.pending;
  }

  finish({slot,seq}: Address, error: string) {
    const e = slot.entries.get(seq);
    // A failure constructing a response after publication must not consume
    // the sequence as a rejection.
    if (e && !this.game.navigationReceipt(e.key)) {
      e.rejected = error;
      this.drain(slot);
    }
  }

  confirm({slot,seq}: Address, proof: Record<string,unknown>) {
    const e = slot.entries.get(seq);
    const r = e && this.game.navigationReceipt(e.key);
    if (!e || !r || proof.fence !== r.fence || proof.before !== r.before || proof.proof !== r.proof ||
        proof.binding !== r.binding || proof.rev !== r.rev || proof.treeRev !== r.treeRev ||
        proof.nodeId !== r.nodeId || proof.docEpoch !== r.docEpoch || proof.status !== 'COMMITTED' ||
        proof.ok !== true || proof.requestId !== r.requestId || proof.bootId !== r.bootId) return false;
    e.confirmed = true;
    this.drain(slot);
    return true;
  }

  private drain(s: Slot) {
    for (;;) {
      const n = s.floor + 1;
      const e = s.entries.get(n);
      if (!e || (!e.confirmed && !e.rejected)) return;
      if (e.confirmed && !this.game.retireNavigation(e.key, e.binding)) return;
      s.entries.delete(n);
      s.floor = n;
    }
  }
}
