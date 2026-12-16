import { EvalReceiver, EvalSender, type EvalJournal } from './eval-delta';
/**
 * 传输无关的 RPC 契约与两种传输实现（整改手册任务 9）。
 *
 * - 协议本身只依赖纯 JSON 结构，不假设 DSH 提供任何 RPC API；
 * - `createMemoryTransport` 用于同进程/测试；
 * - `createHttpTransport`（浏览器侧 fetch + 轮询）与 `createNodeHttpHandler`
 *   （Node 侧挂到任意 http.Server）用于 DSH Web：服务端挂一个路由，前端用 fetch。
 *
 * 权威状态只存在于服务端（Game 的所有者）；前端只持有快照缓存。
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

export interface GoRpcRequest {
  requestId: string;
  type: string;
  payload?: unknown;
}

export interface GoRpcErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface NavigationReceipt {
  readonly fence?: number;
  readonly before?: number;
  readonly proof?: string;
  readonly requestId: string;
  readonly binding: string;
  readonly bootId: string;
  readonly docEpoch: number;
  readonly nodeId: string;
  readonly treeRev: number;
  readonly rev: number;
  readonly status: 'COMMITTED';
  readonly ok: true;
}

export interface GoRpcResponse {
  navigationReceipt?: NavigationReceipt;
  // Confirmation without a board (receipt lookup or historical replay).
  navigationVersion?: { rev: number; treeRev: number };
  requestId: string;
  ok: boolean;
  payload?: unknown;
  error?: GoRpcErrorPayload;
}

export interface GoRpcEvent {
  bootId?: string;
  docEpoch?: number;
  seq: number;
  type: string;
  payload: unknown;
  /** 产生事件时的 Game.analysisRevision（评估/快照的配置版本） */
  analysisRevision: number;
}

export interface RpcTransport {
  call(request: GoRpcRequest): Promise<GoRpcResponse>;
  subscribe(listener: (event: GoRpcEvent) => void): () => void;
  close?(): void;
}

export interface RpcHostLike {
  handle(request: GoRpcRequest): Promise<GoRpcResponse>;
  subscribe(listener: (event: GoRpcEvent) => void): () => void;
}

export interface RpcPollHostLike extends RpcHostLike {
  navigationCommand?(subject: string, request: GoRpcRequest): Promise<GoRpcResponse>;
  readonly streamBoot?: string;
  /** 长轮询：等待 seq > afterSeq 的下一个事件；超时返回 null */
  waitForEvent(afterSeq: number, timeoutMs: number): Promise<GoRpcEvent | null>;
}

export function ok(requestId: string, payload?: unknown): GoRpcResponse {
  return payload === undefined ? { requestId, ok: true } : { requestId, ok: true, payload };
}

export function fail(requestId: string, code: string, message: string, details?: unknown): GoRpcResponse {
  return { requestId, ok: false, error: details === undefined ? { code, message } : { code, message, details } };
}

/** 同进程传输：客户端直接调用 host.handle / host.subscribe。 */
export function createMemoryTransport(host: RpcHostLike): RpcTransport {
  return {
    call: (request) => host.handle(request),
    subscribe: (listener) => host.subscribe(listener),
  };
}

// Capture the confirmed tree at GET time, independently of later POST replies.
export interface EventTreeBase {
  bootId: string;
  docEpoch: number;
  treeRev: number;
  expand: (value: unknown) => unknown;
}

export interface HttpTransportOptions {
  navigationKey?: Promise<CryptoKey>; // pinned by trusted page bootstrap
  onNavigationReceipt?: (receipt: NavigationReceipt) => void;
  /** Experimental. Independent consumer for mandatory non-snapshot events. */
  evalDelta?: { notice: (e: GoRpcEvent) => void; receipt: (value: unknown) => void };
  eventTree?: () => EventTreeBase | undefined;
  /** 例如 https://host/api/go-rpc 或同源相对路径 /api/go-rpc */
  endpoint: string;
  fetchImpl?: typeof fetch;
  /** 事件轮询间隔（毫秒） */
  pollMs?: number;
  /** Begin polling from the first successful sync cursor instead of replaying history. */
  startAfterSync?: boolean;
  /** Opt in only when the owner can replace state and cursor together. */
  onResync?: (payload: unknown) => void;
  onSyncError?: (error: unknown) => void;
}

/**
 * 浏览器/Node 通用：POST JSON 发请求，GET ?since=seq 轮询事件。
 * 断线时调用方重建 transport 与 client，再用 sync 拉回完整状态。
 */
export interface NavigationHttpTransport extends RpcTransport {
  confirmNavigation(receipt: NavigationReceipt,
    consume: (verified: NavigationReceipt) => boolean | Promise<boolean>): Promise<GoRpcResponse>;
}

export function createHttpTransport(options: HttpTransportOptions): NavigationHttpTransport {
  // Weak identity, not a log. A deserialized copy must go through a fresh lookup.
  const verified = new WeakMap<NavigationReceipt, { processed?: Promise<boolean> }>();
  const endpoint = options.endpoint;
  const fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
  const pollMs = options.pollMs ?? 250;
  let disposed = false;
  let polling = false;
  let lastSeq = 0;
  let generation = 0;
  let boot: string | undefined;
  let reuse = false;
  const offer = options.eventTree && options.onResync && options.startAfterSync;
  const delta = options.evalDelta && options.onResync && options.startAfterSync
    ? new EvalReceiver(async q=>(await fetchImpl(endpoint+q)).json(),e=>{if(!disposed)options.evalDelta!.notice(e);})
    : undefined;
  let recovery = false;
  let attempt = 0;
  const restore = async (): Promise<void> => {
    recovery = true;
    const response = await fetchImpl(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'sync', requestId: 'recover-' + Date.now() + '-' + (++attempt),
        payload: { sinceSeq: 0, boardOnly: true, ...(offer && { eventTree: 1 }), ...(delta && { evalDelta: 1 }) } }),
    });
    if (!response.ok) throw Error('同步失败');
    const reply = await response.json();
    if (disposed) return;
    const p = reply?.payload;
    if (!reply.ok || !Number.isSafeInteger(p?.seq) || p.seq < 0 ||
        (boot && !p.stamp?.bootId)) throw Error('同步水位无效');
    if(delta)await delta.sync(reply);
    if (disposed) return;
    options.onResync!(p);
    reuse = !!offer && p.eventTree === 1;
    generation++;
    lastSeq = p.seq;
    boot = p.stamp?.bootId;
    recovery = false;
  };
  let awaitingSync = options.startAfterSync === true;
  const listeners = new Set<(event: GoRpcEvent) => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const dispatch = (events: GoRpcEvent[]): void => {
    for (const event of events) {
      if (event.seq <= lastSeq) continue;
      lastSeq = event.seq;
      for (const listener of [...listeners]) {
        try { listener(event); } catch { /* 订阅方异常不影响其他订阅 */ }
      }
    }
  };

  const poll = async (): Promise<void> => {
    if (disposed || polling) return;
    polling = true;
    const started = Date.now();
    let hadEvents = false;
    try {
      if (recovery) { await restore(); return; }
      const suffix = boot && options.onResync ? '&boot=' + encodeURIComponent(boot) : '';
      const base = reuse ? options.eventTree?.() : undefined;
      const ref = base && boot && base.bootId === boot ? base : undefined;
      const hint = ref ? `&tree1=${ref.docEpoch}.${ref.treeRev}` : '';
      const ed=delta?.view?.meta;
      const requestHint=ed ? `&ed=${ed.sid}&ack=${ed.token}` : hint;
      const response = await fetchImpl(`${endpoint}?since=${lastSeq}${suffix}${requestHint}`);
      if(ed && !response.ok){await restore();return;}
      if (response.ok) {
        const body = await response.json() as { bootId?: string; events?: GoRpcEvent[] };
        if (ed && ((body as {reset?:boolean}).reset || !Array.isArray(body.events))) {await restore();return;}
        const events = Array.isArray(body.events) ? body.events : [];
        if (disposed) return;
        if (options.onResync && ((body.bootId && body.bootId !== boot) ||
            events.some((event, i) => (event.bootId && event.bootId !== boot) ||
              event.seq !== lastSeq + 1 + i))) {
          await restore();
          return;
        }
        if(ed && recovery){await restore();return;}
        if(ed && events.length) {
          try {
            const commit=await delta!.event(body);
            if(disposed)return;
            commit();
          } catch { await restore();return; }
        }
        // Validate before advancing the cursor or notifying any listener.
        for (const event of events) {
          const p = event.payload as { snapshot?: { tree?: unknown }; treeRef?: unknown } | undefined;
          if (event.type !== 'snapshot' || (!reuse && p?.treeRef === undefined)) continue;
          if (p?.treeRef === undefined && p?.snapshot?.tree) continue;
          let full: unknown;
          if (ref && body.bootId === boot && event.bootId === boot &&
              event.docEpoch === ref.docEpoch && p?.treeRef === 1 && !p.snapshot?.tree) {
            try { full = ref.expand(p); } catch { /* recover below */ }
          }
          if (!full) {
            if (options.onResync) await restore();
            return;
          }
          event.payload = full;
        }
        hadEvents = events.length > 0;
        dispatch(events);
      }
    } catch (error) {
      if (recovery && !disposed) options.onSyncError?.(error);
    } finally {
      polling = false;
      // 服务端 GET 本就是长轮询：带回事件或响应被挂起足够久时立即续询；
      // 仅当响应为空且返回很快时才等 pollMs，避免对非长轮询服务忙轮询。
      const delay = recovery ? Math.max(250, pollMs) : hadEvents || Date.now() - started >= pollMs ? 0 : pollMs;
      if (!disposed) timer = setTimeout(() => void poll(), delay);
    }
  };

  return {
    async confirmNavigation(receipt, consume) {
      const id = receipt?.requestId;
      const entry = verified.get(receipt);
      if (!entry || disposed) return fail(id, 'NOT_VERIFIED', '回执未验证');
      // A failed/lost ACK may be sent again, never reissue the navigation.
      const done = entry.processed ??= Promise.resolve().then(() => consume(receipt));
      let accepted = false;
      try { accepted = (await done) === true; } catch { /* consumer did not commit */ }
      if (!accepted) {
        if (entry.processed === done) delete entry.processed;
        return fail(id, 'NOT_PROCESSED', '命令结果未处理');
      }
      if (disposed) return fail(id, 'STALE_CONNECTION', '连接已更新');
      try {
        const response = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'navigationAck', requestId: id, payload: receipt }) });
        const answer = await response.json();
        if (response.ok && answer.requestId === id &&
            ((answer.ok === true && answer.payload?.confirmed === id) ||
             (answer.ok === false && typeof answer.error?.code === 'string'))) return answer;
      } catch { /* host may or may not have received this acknowledgement */ }
      return fail(id, 'ACK_UNKNOWN', '确认状态未知');
    },
    async call(request) {
      if (request.type === 'navigationAck') return fail(request.requestId,'NOT_VERIFIED','必须先处理回执');
      const token = generation;
      const v=request.type==='sync'||request.type==='navigationReceipt'?undefined:delta?.view;
      const payload=v || request.type==='sync' || request.type==='navigate' ? {...(request.payload as object)} : {};
      if(request.type==='sync' && offer)Object.assign(payload,{eventTree:1});
      if(request.type==='sync' && delta)Object.assign(payload,{evalDelta:1});
      if(v)Object.assign(payload,{ed:v.meta.sid,ack:v.meta.token});
      const navigation = request.type === 'navigate' && !!(v || options.onNavigationReceipt || request.requestId.startsWith('@nav/'));
      if (navigation) Object.assign(payload,{reliableNav:1});
      const lookup = request.type === 'navigationReceipt';
      const command = navigation || lookup ? { ...(request.payload as Record<string,unknown>) } : {};
      const id = request.requestId;
      const commandId = lookup ? command.commandId : id;
      const acceptReceipt = async (answer: GoRpcResponse, read: boolean) => {
        const r = read ? answer.payload as NavigationReceipt : answer.navigationReceipt;
        const valid = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
        if (answer.ok !== true || answer.requestId !== id || !r || r.status !== 'COMMITTED' ||
            r.ok !== true || typeof commandId !== 'string' || !commandId || r.requestId !== commandId ||
            typeof r.bootId !== 'string' || !r.bootId || r.bootId !== command.bootId ||
            !valid(r.docEpoch) || r.docEpoch !== command.docEpoch || typeof r.nodeId !== 'string' ||
            !r.nodeId || r.nodeId !== command.nodeId || !valid(r.rev) || !valid(r.treeRev)) return false;
        const { expectedTreeRev, expectedRev } = command;
        if (expectedTreeRev !== undefined && expectedTreeRev !== r.treeRev) return false;
        const extended = commandId.startsWith('@nav/e1/');
        const fromNode = command.fromNode;
        if (extended) {
          if (!options.navigationKey || command.evalFence !== 1 || typeof fromNode !== 'string' || !fromNode ||
              !valid(expectedTreeRev) || !valid(expectedRev) || command.knownTreeRev !== expectedTreeRev ||
              !valid(r.fence) || !valid(r.before) || r.fence > expectedRev || r.before < expectedRev ||
              r.rev !== r.before + Number(fromNode !== r.nodeId) || typeof r.proof !== 'string') return false;
          Object.freeze(r);
        } else if (command.evalFence !== undefined || r.proof !== undefined ||
            (expectedRev !== undefined && (!valid(expectedRev) ||
             (r.rev !== expectedRev && r.rev !== expectedRev + 1)))) return false;
        const p = answer.payload as { replay?: boolean; superseded?: boolean;
          stamp?: NavigationReceipt; snapshot?: { version: number; currentId: string };
          snapshotWithoutTree?: { version: number; currentId: string } };
        if (read || p?.replay === true || p?.superseded === true) {
          if (answer.navigationVersion?.rev !== r.rev || answer.navigationVersion.treeRev !== r.treeRev ||
              (!read && (p.snapshot || p.snapshotWithoutTree || p.stamp))) return false;
        } else {
          const snap = p?.snapshot ?? p?.snapshotWithoutTree;
          if (!snap || (p.snapshot && p.snapshotWithoutTree) || snap.version !== r.rev ||
              snap.currentId !== r.nodeId || p.stamp?.bootId !== r.bootId ||
              p.stamp.docEpoch !== r.docEpoch || p.stamp.rev !== r.rev || p.stamp.treeRev !== r.treeRev) return false;
        }
        try {
          const bytes = new TextEncoder().encode(JSON.stringify([...(extended ? ['navigate/3', commandId, fromNode] : commandId.startsWith('@nav/') ? ['navigate/2', commandId] : ['navigate/1']), r.bootId, r.docEpoch,
            expectedTreeRev ?? null, expectedRev ?? null, r.nodeId]));
          if (extended) {
            const data = new TextEncoder().encode(JSON.stringify(['nav-proof/1', r.binding, r.fence, r.before, r.rev]));
            const sig = Uint8Array.from(atob(r.proof!), c => c.charCodeAt(0));
            if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await options.navigationKey!, sig, data)) return false;
          }
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          if (r.binding !== Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')) return false;
        } catch { return false; }
        if (disposed || token !== generation) return false;
        if (commandId.startsWith('@nav/')) verified.set(Object.freeze(r), {});
        if (lookup) return true;
        const notify = options.onNavigationReceipt ?? options.evalDelta?.receipt;
        if (!disposed && notify) {
          try { notify(r); } catch { /* an observer cannot change the command outcome */ }
        }
        return true;
      };
      const missing = async () => {
        if (navigation) {
          if (v) recovery=true;
          // Read only. No sid, no original POST retry, and no snapshot adoption.
          try {
            const res = await fetchImpl(endpoint, {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ type: 'navigationReceipt', requestId: id,
                payload: { ...command, commandId: id } }),
            });
            const result = await res.json();
            if (res.ok && result.ok && await acceptReceipt(result, true)) {
              return { ...fail(request.requestId, 'RESULT_LOST', '导航已提交，请同步棋局'),
                navigationReceipt: result.payload };
            }
          } catch { /* query unavailable, never replay */ }
          return fail(request.requestId, 'OUTCOME_UNKNOWN', '导航结果未知，请勿自动重试');
        }
        recovery=true;
        try {
          const receipt=await delta!.receipt(v!,request.requestId);
          if (!disposed) options.evalDelta!.receipt(receipt);
          return fail(request.requestId,'RESULT_LOST','已核对命令状态，未取得结果');
        } catch {
          return fail(request.requestId,'OUTCOME_UNKNOWN','未确认命令结果，请勿自动重试');
        }
      };
      let response:Response;
      let reply:GoRpcResponse;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(v || navigation || (request.type==='sync' && (offer||delta)) ? {...request,payload} : request),
        });
        if (!response.ok) {
          if(v || navigation)return missing();
          return fail(request.requestId, 'HTTP_ERROR', `HTTP ${response.status}`);
        }
        reply = await response.json() as GoRpcResponse;
      } catch(error) { if(v || navigation)return missing();throw error; }
      if(v && !disposed){
        try {
          await delta!.reply(reply,v);
          if(request.type!=='cancel' && reply.requestId!==request.requestId)return missing();
          if (!navigation) options.evalDelta!.receipt({requestId:request.requestId,ok:reply.ok,error:reply.error?.code});
        } catch {
          return missing();
        }
      }
      if (navigation || lookup) {
        if (!reply || reply.requestId !== id || typeof reply.ok !== 'boolean' ||
            (!reply.ok && (reply.navigationReceipt || reply.payload)) ||
            (reply.ok && !(await acceptReceipt(reply, lookup)))) {
          if (navigation && !disposed && token === generation) return missing();
          return fail(id, 'OUTCOME_UNKNOWN', '导航回执校验失败');
        }
      }
      if (disposed || token !== generation) return fail(request.requestId, 'STALE_CONNECTION', '连接已更新');
      if (awaitingSync && !disposed && request.type === 'sync' && reply.ok) {
        if(delta)await delta.sync(reply);
        const cursor = (reply.payload as { seq?: number })?.seq;
        if (typeof cursor === 'number' && Number.isSafeInteger(cursor) && cursor >= 0) lastSeq = cursor;
        boot = (reply.payload as {stamp?: {bootId?: string}})?.stamp?.bootId;
        reuse = !!offer && (reply.payload as { eventTree?: number })?.eventTree === 1;
        awaitingSync = false;
        // Let the caller attach the snapshot listener before the first GET.
        if (listeners.size) timer = setTimeout(() => void poll(), 0);
      }
      return reply;
    },
    subscribe(listener) {
      listeners.add(listener);
      if (!timer && !disposed && !awaitingSync) void poll();
      return () => { listeners.delete(listener); };
    },
    close() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}

export interface NodeHttpHandlerOptions {
  /** Trusted embedding only. No identity is taken from the command payload. */
  navigationSubject?: (req: IncomingMessage) => string | undefined;
  evalDelta?: EvalJournal;
  /** 路由路径，默认 /api/go-rpc */
  path?: string;
  /** 长轮询等待上限，默认 25s */
  pollTimeoutMs?: number;
  maxBodyBytes?: number;
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Node 侧 HTTP 处理器：POST 请求走 host.handle；GET ?since=seq 长轮询事件。
 * 返回 true 表示该请求已被处理（未匹配路径时返回 false，交还给宿主路由）。
 */
export function createNodeHttpHandler(
  host: RpcPollHostLike,
  options: NodeHttpHandlerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const path = options.path ?? '/api/go-rpc';
  const delta=options.evalDelta ? new EvalSender(options.evalDelta,host) : undefined;
  const localSubject = delta && !options.navigationSubject ? crypto.randomUUID() : undefined;
  const pollTimeoutMs = options.pollTimeoutMs ?? 25_000;
  const maxBodyBytes = options.maxBodyBytes ?? 1_000_000;

  const sendJson = (res: ServerResponse, status: number, body: unknown): void => {
    const text = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(text);
  };

  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== path) return false;

    if (req.method === 'GET') {
      if(delta && url.searchParams.has('ed')){
        try { sendJson(res,200,await delta.get(url.searchParams,host,pollTimeoutMs)); }
        catch { sendJson(res,503,{reset:true}); }
        return true;
      }
      const since = Number(url.searchParams.get('since') ?? '0');
      const boot = url.searchParams.get('boot');
      const event = boot && host.streamBoot && boot !== host.streamBoot ? null : await host.waitForEvent(Number.isFinite(since) ? since : 0, pollTimeoutMs);
      let wire = event;
      const hint = url.searchParams.get('tree1');
      if (hint && boot && boot === host.streamBoot && event?.type === 'snapshot' && event.bootId === boot) {
        const p = event.payload as { stamp?: { bootId: string; docEpoch: number; treeRev: number; rev: number };
          snapshot?: { tree?: unknown; version: number } };
        const stamp = p?.stamp;
        if (stamp?.bootId === boot && stamp.docEpoch === event.docEpoch &&
            Number.isSafeInteger(stamp.treeRev) && hint === `${stamp.docEpoch}.${stamp.treeRev}` &&
            p.snapshot?.tree && p.snapshot.version === stamp.rev) {
          const { tree, ...snapshot } = p.snapshot;
          // The retained event remains full for all other consumers.
          wire = { ...event, payload: { ...p, snapshot, treeRef: 1 } };
        }
      }
      sendJson(res, 200, { ...(boot && host.streamBoot ? { bootId: host.streamBoot } : {}), events: wire ? [wire] : [] });
      return true;
    }

    if (req.method === 'POST') {
      try {
        const body = JSON.parse(await readBody(req, maxBodyBytes)) as GoRpcRequest;
        if (typeof body?.requestId !== 'string' || typeof body?.type !== 'string') {
          sendJson(res, 400, fail(String(body?.requestId ?? ''), 'BAD_REQUEST', 'requestId/type 必填'));
          return true;
        }
        const ed=(body.payload as {ed?:unknown})?.ed;
        const lookup = body.type === 'navigationReceipt';
        const command = body.type === 'navigate';
        // Existing isolated delta harness is a single trusted local principal.
        // Shared hosts must inject their own authenticated subject resolver.
        const requested = command && (body.payload as {reliableNav?:unknown})?.reliableNav === 1;
        if (body.type === 'navigationAck') {
          const subject = options.navigationSubject?.(req);
          if (!subject || !host.navigationCommand) {
            sendJson(res,403,fail(body.requestId,'FORBIDDEN','缺少调用主体'));return true;
          }
          sendJson(res,200,await host.navigationCommand(subject, body));
          return true;
        }
        if (lookup || requested || (command && delta && typeof ed === 'string')) {
          const subject = options.navigationSubject ? options.navigationSubject(req) : localSubject;
          if (!host.navigationCommand) { sendJson(res,400,fail(body.requestId,'UNSUPPORTED','导航回执不可用'));return true; }
          if (!subject) { sendJson(res,403,fail(body.requestId,'FORBIDDEN','缺少调用主体'));return true; }
          if (!lookup && delta && ed !== undefined && !delta.valid(ed)) {
            sendJson(res,409,fail(body.requestId,'STALE_CONNECTION','连接已更新'));return true;
          }
          const result = await host.navigationCommand(subject, body);
          const receipt = lookup ? result.payload as NavigationReceipt : result.navigationReceipt;
          const historical = result.payload as { replay?: boolean; superseded?: boolean };
          const reply = result.ok && receipt && (lookup || historical?.replay || historical?.superseded)
            ? { ...result, navigationVersion: { rev: receipt.rev, treeRev: receipt.treeRev } }
            : result;
          sendJson(res,200,!lookup && delta && typeof ed === 'string'
            ? await delta.reply(body.type,body.requestId,body.payload as Record<string,unknown>,reply,true)
            : reply);
          return true;
        }
        if(delta && ed!==undefined && !delta.valid(ed)){
          sendJson(res,409,fail(body.requestId,'STALE_CONNECTION','连接已更新'));return true;
        }
        if(delta && typeof ed==='string' && delta.hasReceipt(ed,body.requestId)){
          sendJson(res,409,fail(body.requestId,'DUPLICATE_REQUEST','请核对原命令回执'));return true;
        }
        const reply=await host.handle(delta && typeof ed==='string'
          ? {...body,payload:delta.original(body.payload as Record<string,unknown>,body.type)} : body);
        sendJson(res,200,delta?await delta.reply(body.type,body.requestId,body.payload as Record<string,unknown>,reply):reply);
      } catch (error) {
        sendJson(res, 400, fail('', 'BAD_REQUEST', (error as Error).message));
      }
      return true;
    }

    res.statusCode = 405;
    res.end();
    return true;
  };
}
