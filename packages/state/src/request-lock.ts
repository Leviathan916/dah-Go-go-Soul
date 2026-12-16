import type { GameSnapshot } from '@gosoul/core';
import type {
  AcceptResultOutcome,
  ActiveRequestLock,
  GameSession,
  RequestLockInput,
} from './types';

/**
 * 浏览器安全的确定性双 32-bit FNV-1a 哈希（无 node:crypto 依赖）。
 */
export function stableHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * 基于棋盘布局、轮次、劫点、规则与贴目计算确定性局面哈希。
 */
export function computePositionHash(
  snapshot: Pick<GameSnapshot, 'size' | 'board' | 'koPoint' | 'nextPlayer' | 'info' | 'currentId'>,
): string {
  const rows = snapshot.board
    .map((r) => r.map((c) => (c === 'B' ? 'B' : c === 'W' ? 'W' : '.')).join(''))
    .join('/');
  const ko = snapshot.koPoint ? `${snapshot.koPoint.x},${snapshot.koPoint.y}` : '-';
  const raw = [
    `${snapshot.size.w}x${snapshot.size.h}`,
    snapshot.info.rules,
    String(snapshot.info.komi),
    snapshot.nextPlayer,
    ko,
    snapshot.currentId,
    rows,
  ].join('|');
  return stableHash(raw);
}

/**
 * 规范要求的请求版本锁：
 * Hash(gameId + positionHash + analysisRequestId + engineVersion + modelId + configHash)
 */
export function computeRequestKey(input: RequestLockInput): string {
  const raw = [
    input.gameId,
    input.positionHash,
    input.analysisRequestId,
    input.engineVersion,
    input.modelId,
    input.configHash,
    String(input.analysisRevision),
  ].join('|');
  return stableHash(raw);
}

export class RequestLockManager {
  private active: ActiveRequestLock | null = null;

  get current(): ActiveRequestLock | null {
    return this.active;
  }

  beginRequest(input: RequestLockInput): ActiveRequestLock {
    const requestKey = computeRequestKey(input);
    this.active = { ...input, requestKey };
    return this.active;
  }

  invalidate(): void {
    this.active = null;
  }

  acceptResult(requestKey: string, session: GameSession | null): AcceptResultOutcome {
    if (!session) return { accepted: false, reason: 'no-session' };
    if (!this.active) return { accepted: false, reason: 'no-active-request' };
    if (this.active.requestKey !== requestKey) return { accepted: false, reason: 'request-key-mismatch' };
    if (this.active.gameId !== session.gameId) return { accepted: false, reason: 'game-mismatch' };
    if (this.active.positionHash !== session.currentPositionHash) return { accepted: false, reason: 'position-mismatch' };
    if (this.active.analysisRevision !== session.analysisRevision) return { accepted: false, reason: 'revision-mismatch' };
    return { accepted: true };
  }
}
