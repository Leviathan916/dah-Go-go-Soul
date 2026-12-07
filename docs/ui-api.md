# GoSoul UI API v1

UI 只通过 HTTP 访问宿主；不持有 `Game`/`KataGoEngine`，不实现棋规。

- 默认端点：`/api/gosoul/rpc`（DSH 内嵌或 standalone）
- 旧别名：`/api/go-katago/rpc`（兼容期保留）
- 客户端：`@gosoul/rpc-client`
- 独立服务：`@gosoul/service-server`（Bearer token）

## 方法

| type | payload | 返回 |
| --- | --- | --- |
| `sync` | `{ sinceSeq?: number }` | `{ snapshot, analysisRevision, sgf, seq, evaluations, sourceInfo, engine }` |
| `snapshot` | — | `{ snapshot, analysisRevision }` |
| `navigate` | `{ nodeId }` | 快照 |
| `play` | `{ point: {x,y}\|null, color? }` | 快照 + `created/nodeId` |
| `setName` / `deleteNode` | `{ nodeId, name? }` | 快照；主线上节点不可删 |
| `setInfo` | `{ komi?, rules? }` | `{ snapshot, analysisRevision, info, sourceInfo }`；服务端校验，成功后清评估、revision++ |
| `analyze` | `{ nodeId?, maxVisits?, includeOwnership?, topN?, pvLength? }` | `{ nodeId, analysisRevision, evaluation }` |
| `requestAnalysis` | `{ nodeId?, reason: 'navigate'\|'research-move'\|'manual'\|'settings', mode?, maxVisits? }` | `{ queued, skipped? }` |
| `cancelAnalysis` | — | `{ cancelled }` |
| `review` | `{ quickVisits?, deepVisits?, keyMoves?, side?, fromMove?, toMove?, annotate? }` | 复盘结构（keyMoves/curve/sides…） |
| `engineStatus` | — | `EngineStatus` |
| `engineStart` / `engineStop` / `engineRestart` | — | `EngineStatus`；重复启动返回 `ENGINE_BUSY` |
| `setAutoAnalyze` | `{ enabled }` | `{ enabled }` |
| `setLiveOptions` | `{ maxVisits?, topN?, includeOwnership?, partialEverySec?, debounceMs? }` | 生效值 |
| `loadSgf` | `{ sgf, mode? }` | 快照 |
| `exportSgf` | — | `{ sgf }` |

## 事件（长轮询 `GET ?since=<seq>`）

`snapshot`、`engineStatus`、`evaluation`、`reviewProgress`、`reviewDone`、`cancelled`。

## 错误

响应 `{ ok:false, error:{ code, message, details? } }`。常见 code：
`BAD_REQUEST / DUPLICATE_REQUEST / INVALID_MOVE / INVALID_KOMI / RULES_UNSUPPORTED / NOT_FOUND / MAINLINE / ENGINE_NOT_READY / ENGINE_BUSY / ENGINE_ERROR / CANCELLED / UNAVAILABLE`。

## 使用

```ts
import { createGosoulClient } from '@gosoul/rpc-client';
const client = createGosoulClient({ endpoint: '/api/gosoul/rpc' }); // standalone 加 token
const sync = await client.call('sync', { sinceSeq: 0 });
client.subscribe((event) => { /* snapshot / engineStatus / ... */ });
```

## UI 约束（评审强制）

1. 入口用紧凑控件（侧栏行/小图标按钮），不允许撑满侧栏；
2. 默认不用全屏遮罩；必须用遮罩时提供 Esc、点遮罩、显式关闭三条路径；
3. 所有 CSS 使用 `gosoul-`/`gk-` 前缀，禁止覆盖宿主的全局 `[data-slot]` 规则；
4. UI 与宿主是两个包；UI 被禁用后工具必须照常工作；
5. 不在 UI 层实现棋规/分析计算，只消费契约数据；
6. 旧结果必须按 `analysisRevision` 标为 stale，不得当成新结果展示。

## 本地开发（无需 KataGo）

```bash
npm run mock:service     # 假引擎 + 真 HTTP，默认 127.0.0.1:34100
# 端点 http://127.0.0.1:34100/api/gosoul/rpc
```
