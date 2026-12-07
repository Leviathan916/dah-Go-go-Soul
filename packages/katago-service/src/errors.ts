export type KataGoErrorCode =
  | 'CANCELLED' | 'SUPERSEDED' | 'TIMEOUT' | 'STOPPED'
  | 'ENGINE_CRASHED' | 'ENGINE_NOT_READY' | 'START_FAILED'
  | 'QUERY_ERROR' | 'PROTOCOL' | 'CONFIG';

export class KataGoError extends Error {
  readonly code: KataGoErrorCode;
  readonly detail?: unknown;
  constructor(code: KataGoErrorCode, message: string, detail?: unknown) {
    super(message);
    this.name = 'KataGoError';
    this.code = code;
    this.detail = detail;
  }
}

/** 被取消（主动取消或被同 lane 的新请求顶替）——UI 通常应静默忽略 */
export const isCancelled = (e: unknown): boolean =>
  e instanceof KataGoError && (e.code === 'CANCELLED' || e.code === 'SUPERSEDED');
