import type { RemoteGame } from '@gosoul/board-ui';

interface Target {
  game: RemoteGame;
  node: string;
  turn?: number;
  generation: number;
  boot?: string;
  epoch?: number;
  tree?: number;
}

/** Fixed first deadline, one running navigation, one replaceable target. */
export class LatestNavigation {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queued?: Target;
  private running = false;
  private generation = 0;
  private pointer = false;
  private due = false;

  constructor(
    private readonly game: () => RemoteGame | null,
    private readonly thumb: (turn: number | null) => void,
    private readonly message: (message: string) => void,
  ) {}

  get dragging(): boolean { return this.pointer; }

  begin(): void { this.pointer = true; }

  jump(turn: number): void {
    const game = this.game();
    if (!game) return;
    const entry = game.getSnapshot().line[turn];
    if (!entry) {
      this.cancel();
      this.message(`没有第 ${turn} 手可跳转`);
      return;
    }
    this.thumb(turn);
    this.enqueue(game, entry.id, turn);
    if (this.timer === undefined && !this.due) {
      // Successive input replaces the value without moving the deadline.
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.due = true;
        void this.drain();
      }, this.pointer ? 48 : 32);
    }
  }

  select(node: string): void {
    const game = this.game();
    if (!game) return;
    this.thumb(null);
    this.enqueue(game, node);
    this.release();
  }

  release(): void {
    this.pointer = false;
    this.clearTimer();
    if (this.queued) {
      this.due = true;
      void this.drain();
    } else if (!this.running) this.thumb(null);
  }

  cancel(unmount = false): void {
    this.generation++;
    this.clearTimer();
    this.pointer = false;
    this.queued = undefined;
    this.due = false;
    // A submitted write can still commit. Same-document replies remain authoritative.
    if (!unmount) this.thumb(null);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private enqueue(game: RemoteGame, node: string, turn?: number): void {
    const stamp = game.stamp;
    this.queued = { game, node, turn, generation: this.generation,
      boot: stamp?.bootId, epoch: stamp?.docEpoch, tree: stamp?.treeRev };
  }

  private valid(t: Target): boolean {
    const stamp = t.game.stamp;
    return this.generation === t.generation && this.game() === t.game &&
      t.boot === stamp?.bootId && t.epoch === stamp?.docEpoch && t.tree === stamp?.treeRev;
  }

  private async drain(): Promise<void> {
    if (this.running || !this.queued || !this.due) return;
    const t = this.queued;
    this.queued = undefined;
    this.due = false;
    if (!this.valid(t) || (t.turn !== undefined && t.game.getSnapshot().line[t.turn]?.id !== t.node)) {
      this.cancel();
      return;
    }
    this.running = true;
    let ok = false;
    try {
      // A matching event or the preceding in-flight request may already have committed the target.
      ok = t.game.current.id === t.node || await t.game.navigateTo(t.node);
    } finally {
      this.running = false;
      if (this.valid(t) && !this.queued) {
        if (!this.pointer) this.thumb(null);
        if (!ok) this.message('翻谱失败，请重试');
        else if (t.turn !== undefined) this.message(`已跳转到第 ${t.turn} 手`);
      }
      if (this.due) void this.drain();
    }
  }
}
