import type { Color, MovePoint } from '@gosoul/core';
import type { BlunderItem, MoveLossResult, MoveQualityTier } from './types';

function manhattan(a: MovePoint, b: MovePoint): number | null {
  if (!a || !b) return null;
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * 提取问题手（欠佳 / 不好 / 恶手），并支持“不指出重复恶手”折叠：
 * - 同一方在大劣势（bestWinrate < 0.05）下的连续恶手折叠
 * - 同一方在 3 手以内、同局部（曼哈顿距离 <= 4）的连续恶手折叠
 */
export function extractBlunders(
  entries: Array<{ loss: MoveLossResult; tier: MoveQualityTier }>,
  suppressRepeatedBlunders: boolean,
): BlunderItem[] {
  const items: BlunderItem[] = [];
  const lastByColor = new Map<Color, { turn: number; point: MovePoint }>();

  for (const { loss, tier } of entries) {
    if (!loss.color) continue;
    if (tier !== 'inaccuracy' && tier !== 'mistake' && tier !== 'blunder') continue;

    let suppressed = false;
    let suppressionReason: string | undefined;

    if (suppressRepeatedBlunders) {
      const prev = lastByColor.get(loss.color);
      if ((loss.bestWinrate < 0.03 || loss.bestScore < -30) && prev) {
        suppressed = true;
        suppressionReason = 'decided-losing-position';
      } else if (prev && loss.turn - prev.turn <= 3) {
        const dist = manhattan(loss.movePoint, prev.point);
        if (dist !== null && dist <= 4) {
          suppressed = true;
          suppressionReason = 'repeated-local-sequence';
        }
      }
    }

    items.push({
      nodeId: loss.nodeId,
      turn: loss.turn,
      color: loss.color,
      tier,
      movePoint: loss.movePoint,
      bestMove: loss.bestMove,
      scoreLoss: loss.scoreLoss,
      winrateLoss: loss.winrateLoss,
      suppressed,
      suppressionReason,
    });

    if (!suppressed) {
      lastByColor.set(loss.color, { turn: loss.turn, point: loss.movePoint });
    }
  }

  return items;
}
