export type KifuPlatformId =
  | 'ogs'
  | 'fox'
  | 'yike'
  | 'kgs'
  | 'gib'
  | 'ngf'
  | 'direct-sgf'
  | 'generic-share';

export interface AdaptedKifuMetadata {
  black: string;
  white: string;
  rankBlack?: string;
  rankWhite?: string;
  result?: string;
  komi?: number;
  rules?: string;
  date?: string;
  moveCount: number;
}

export interface AdaptedKifuResult {
  platform: KifuPlatformId;
  sourceUrl: string;
  title: string;
  /** 标准 SGF（FF[4]GM[1]，与 GoSoul 棋谱库及 FGS 元数据兼容） */
  sgf: string;
  metadata: AdaptedKifuMetadata;
}

export class KifuAdapterError extends Error {
  constructor(
    public readonly code: 'INVALID_URL' | 'FETCH_FAILED' | 'UNSUPPORTED_FORMAT' | 'LOGIN_REQUIRED' | 'INVALID_KIFU' | 'CANCELLED',
    message: string,
  ) {
    super(message);
    this.name = 'KifuAdapterError';
  }
}
