export {
  KifuAdapterError,
  type AdaptedKifuMetadata,
  type AdaptedKifuResult,
  type KifuPlatformId,
} from './types';

export {
  extractSgfFromHtml,
  gibToSgf,
  jsonMovesToSgf,
  ngfToSgf,
  type GenericKifuJson,
} from './converters';

export {
  fetchAndAdaptKifu,
  normalizeToSgf,
  resolveKifuUrl,
  type AdaptKifuOptions,
  type ResolvedKifuTarget,
} from './adapter';

export { assertSafeRemoteUrl, fetchPinnedText, isPrivateOrReservedIp, type DnsLookupFn, type DnsLookupResult, type PinnedFetchOptions, type PinnedTarget } from './ssrf-guard';

export { fetchFoxKifu, parseFoxShareUrl, type FetchFoxOptions, type FoxShareParsed } from './foxwq';
