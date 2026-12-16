import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameLibrary } from '../src/library';
import type { AddressInfo } from 'node:net';
import { Game } from '@gosoul/core';
import { createGoCoachTools } from '@gosoul/coach';
import { RemoteGame } from '@gosoul/board-ui';
import { type GoRpcRequest, type GoRpcResponse, type NavigationReceipt } from '@gosoul/dsh-adapter';
import { ReliableNavigation } from '../../../plugin-ui/src/reliable-navigation';
import { mountGoRpcBridge, GO_NAVIGATION_PATH, GO_SOUL_RPC_PATH, GO_RPC_PATH } from '../src/rpc/bridge';
import { NavigationPages, navigationPages } from '../src/rpc/navigation-pages';
import { createGoRpcHost } from '../src/index';
import { mkEngine, until } from '../../engine/test/helpers';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq])';
const TOKEN = 'x-gosoul-navigation';
const OPEN = 'x-gosoul-navigation-open';
let run = 0;

type Route = {path: string; handler: (req: IncomingMessage,res: ServerResponse)=>void|Promise<void>};
type Grant = {token: string; prefix: string; bootId: string; publicKey: JsonWebKey; idleMs: number};

async function fixture(now?: () => number) {
  const game = Game.fromSgf(SGF);
  const engine = mkEngine();
  const host = createGoRpcHost({ game, engine, coach: createGoCoachTools({ game, engine }), autoAnalyze: false });
  if (now) { const original = Date.now; try { Date.now = now; navigationPages(host); } finally { Date.now = original; } }
  const routes = new Map<string,Route>();
  let denied = false;
  const peerB = new AbortController();
  const peerA = new AbortController();
  let routeEntered: (()=>void)|undefined;
  let admission: ((req: {headers: IncomingMessage['headers']})=>unknown) | undefined = ({headers}) => ({peer:{id:headers.cookie === 'peer=B' ? 'B' : 'A',principal:{kind:'owner'},signal:headers.cookie === 'peer=B' ? peerB.signal : peerA.signal}});
  const ctx = { webServer: { register(r: Route) { routes.set(r.path,r); return ()=>routes.delete(r.path); } },
    connection: { requestRejection: () => denied ? 401 : undefined, admit: (req: {headers: IncomingMessage['headers']}) => denied ? {rejection:401} : admission?.(req) } };
  let unmount = mountGoRpcBridge(ctx, host)!;
  const server = createServer((req,res)=>{
    const route = routes.get(new URL(req.url!, 'http://localhost').pathname);
    if (!route) { res.statusCode=404;res.end();return; }
    const handled=route.handler(req,res);routeEntered?.();routeEntered=undefined;
    void Promise.resolve(handled).catch(e=>{res.statusCode=500;res.end(String(e));});
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send: typeof fetch = (input,init) => {
    const headers = new Headers(init?.headers);
    if (init?.method && init.method !== 'GET' && !headers.has('origin')) headers.set('origin',origin);
    return fetch(input,{...init,headers});
  };
  const open = async (headers: Record<string,string> = {}) => send(origin+GO_NAVIGATION_PATH,{method:'POST',headers:{[OPEN]:'1',...headers}});
  const grant = async () => {const r=await open();assert.equal(r.status,200);return await r.json() as Grant;};
  const close = (g:Grant) => send(origin+GO_NAVIGATION_PATH,{method:'DELETE',headers:{[TOKEN]:g.token}});
  const rpc = async (q:GoRpcRequest, g?:Grant, path=GO_SOUL_RPC_PATH, extra: Record<string,string>={}) => {
    const r=await send(origin+path,{method:'POST',headers:{'content-type':'application/json',...(g?{[TOKEN]:g.token}:{}),...extra},body:JSON.stringify(q)});
    return {status:r.status,reply:await r.json() as GoRpcResponse};
  };
  const stamp = async () => (await host.handle({requestId:`test-stamp-${++run}`,type:'snapshot'})).payload as {stamp:{bootId:string;docEpoch:number;rev:number;treeRev:number}};
  const command = async (g:Grant,seq:number,nodeId:string) => {const {stamp:s}=await stamp();return {requestId:g.prefix+seq,type:'navigate',payload:{nodeId,bootId:s.bootId,docEpoch:s.docEpoch,expectedRev:s.rev,expectedTreeRev:s.treeRev,knownTreeRev:s.treeRev,fromNode:game.current.id,evalFence:1,reliableNav:1}};};
  const clients: Array<()=>void> = [];
  async function client(inject?: (q:GoRpcRequest|undefined,send:()=>Promise<Response>)=>Promise<Response>) {
    let remote: RemoteGame | undefined;
    const reports:string[]=[];const calls: GoRpcRequest[]=[];
    const nav = new ReliableNavigation({endpoint:origin+GO_SOUL_RPC_PATH, pollMs:20, startAfterSync:true,
      eventTree:()=>remote?.eventTreeBase(),onResync:p=>remote!.resync(p as Parameters<RemoteGame['resync']>[0]),
      fetchImpl: (input,init) => {
        const q=init?.body ? JSON.parse(String(init.body)) as GoRpcRequest : undefined;
        if(q) calls.push(q);
        return inject ? inject(q,()=>send(input,init)) : send(input,init);
      }
    },origin+GO_NAVIGATION_PATH,m=>reports.push(m));
    const rpcClient={async call<T>(type:string,payload?:unknown){const r=await nav.transport.call({requestId:`page-ui-${++run}`,type,payload});if(!r.ok)throw Error(r.error?.code);return r.payload as T;},subscribe:nav.transport.subscribe};
    remote=await RemoteGame.connect(rpcClient,{reliableNavigate:(g,n)=>nav.navigate(g,n)});
    clients.push(()=>{remote!.dispose();nav.close();});
    return {remote,nav,reports,calls};
  }
  return {game,host,origin,send,open,grant,close,rpc,command,client,
    disposePeerB:()=>peerB.abort(),entered:()=>new Promise<void>(r=>{routeEntered=r;}),setAdmission:(value:typeof admission)=>{admission=value;}, deny:(value:boolean)=>{denied=value;},remount:()=>{unmount();unmount=mountGoRpcBridge(ctx,host)!;},
    async dispose(){for(const c of clients)c();unmount();host.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await engine.stop();}};
}

const count = (calls:GoRpcRequest[],type:string)=>calls.filter(q=>q.type===type).length;

test('reliable web: real bridge + production adapter + RemoteGame adopt before ACK',async()=>{
  const f=await fixture();try{
    let page: Awaited<ReturnType<typeof f.client>>;
    page=await f.client(async(q,send)=>{
      if(q?.type==='navigationAck'){
        const r=q.payload as NavigationReceipt;
        assert.equal(page.remote.current.id,r.nodeId);
        assert.equal(page.remote.stamp!.rev,r.rev);
      }
      return send();
    });
    const line=page.remote.getSnapshot().line;
    for(const i of [1,2,3,0,2,1,0,3,1,0]) assert.equal(await page.remote.navigateTo(line[i].id),true);
    assert.equal(count(page.calls,'navigate'),10);assert.equal(count(page.calls,'navigationAck'),10);
    assert.equal(f.game.current.id,line[0].id);assert.deepEqual(f.game.navigationUsage,{receipts:0,pending:0});
    assert.equal(page.calls.filter(q=>q.type==='navigate').every(q=>q.requestId.startsWith('@nav/e1/')),true);
  }finally{await f.dispose();}
});

test('reliable web: lost committed response, read only lookup, no replay',async()=>{
  const f=await fixture();try{
    let lose=true;
    const p=await f.client(async(q,send)=>{const response=await send();if(q?.type==='navigate'&&lose){lose=false;await response.text();throw Error('injected response loss');}return response;});
    const node=p.remote.getSnapshot().line[2].id;
    assert.equal(await p.remote.navigateTo(node),true);
    assert.equal(count(p.calls,'navigate'),1);assert.ok(count(p.calls,'navigationReceipt')>=1);
    assert.equal(count(p.calls,'navigationAck'),1);assert.equal(f.game.current.id,node);assert.equal(f.game.navigationUsage.receipts,0);
  }finally{await f.dispose();}
});

test('reliable web: lost ACK response, exact receipt retry and RETIRED accepted',async()=>{
  const f=await fixture();try{
    let lose=true;
    const p=await f.client(async(q,send)=>{const response=await send();if(q?.type==='navigationAck'&&lose){lose=false;await response.text();throw Error('injected ack loss');}return response;});
    assert.equal(await p.remote.navigateTo(p.remote.getSnapshot().line[1].id),true);
    assert.equal(count(p.calls,'navigate'),1);assert.equal(count(p.calls,'navigationAck'),2);
    const ack=p.calls.filter(q=>q.type==='navigationAck');assert.deepEqual(ack[0],ack[1]);assert.equal(f.game.navigationUsage.receipts,0);
    assert.equal(await p.remote.navigateTo(p.remote.getSnapshot().line[2].id),true);
  }finally{await f.dispose();}
});

test('reliable web: unknown outcome blocks next write, later lookup settles original',async()=>{
  const f=await fixture();try{
    let offline=true;
    const p=await f.client(async(q,send)=>{
      if(q?.type==='navigationReceipt'&&offline)throw Error('lookup unavailable');
      const response=await send();if(q?.type==='navigate'&&offline){await response.text();throw Error('lost response');}return response;
    });
    const line=p.remote.getSnapshot().line;
    assert.equal(await p.remote.navigateTo(line[1].id),false);
    assert.equal(await p.remote.navigateTo(line[2].id),false);assert.equal(count(p.calls,'navigate'),1);
    assert.equal(f.game.navigationUsage.receipts,1);
    offline=false;
    assert.equal(await p.remote.navigateTo(line[2].id),false);assert.equal(count(p.calls,'navigate'),1);
    assert.equal(f.game.navigationUsage.receipts,0);
    assert.equal(await p.remote.navigateTo(line[2].id),true);assert.equal(count(p.calls,'navigate'),2);
  }finally{await f.dispose();}
});

test('reliable web: trust gate, strict origin, capability isolation and legacy route',async()=>{
  const f=await fixture();try{
    f.deny(true);assert.equal((await f.open()).status,401);f.deny(false);
    assert.equal((await f.open({origin:'http://evil.example'})).status,403);
    assert.equal((await f.open({'sec-fetch-site':'cross-site'})).status,403);
    assert.equal((await fetch(f.origin+GO_NAVIGATION_PATH,{method:'POST',headers:{[OPEN]:'1'}})).status,403);
    const a=await f.grant(),b=await f.grant();assert.notEqual(a.token,b.token);assert.notEqual(a.prefix,b.prefix);
    const q=await f.command(a,1,f.game.getSnapshot().line[1].id);
    assert.equal((await f.rpc(q)).status,403);
    assert.equal((await f.rpc({...q,payload:{...q.payload,subject:'web-page-0'}},b)).reply.error?.code,'SPACE_CLOSED');
    assert.equal((await f.rpc(q,a,GO_RPC_PATH)).status,403);
    assert.equal((await f.rpc(q,a,GO_SOUL_RPC_PATH,{origin:'http://evil.example'})).status,403);
    f.deny(true);assert.equal((await f.rpc(q,a)).status,401);f.deny(false);
    assert.equal(f.game.getSnapshot().moveNumber,0);
    const r=await f.rpc(q,a);assert.ok(r.reply.ok);const receipt=r.reply.navigationReceipt!;
    const ack={type:'navigationAck',requestId:q.requestId,payload:receipt};
    assert.equal((await f.rpc(ack,b)).reply.error?.code,'SPACE_CLOSED');
    assert.equal((await f.rpc(ack,a)).reply.ok,true);assert.equal(f.game.navigationUsage.receipts,0);
    const legacy=await f.rpc({requestId:'legacy-ok',type:'navigate',payload:{nodeId:f.game.getSnapshot().line[0].id}},undefined,GO_RPC_PATH);
    assert.ok(legacy.reply.ok);
  }finally{await f.dispose();}
});

test('reliable web: closing pinned page never erases receipt or permits new command',async()=>{
  const f=await fixture();try{
    const pages=await Promise.all(Array.from({length:8},()=>f.grant()));
    const a=pages[0];const q=await f.command(a,1,f.game.getSnapshot().line[1].id);
    const r=await f.rpc(q,a);assert.ok(r.reply.ok);
    assert.deepEqual(await (await f.close(a)).json(),{ok:true,empty:false});
    assert.equal((await f.open()).status,409);assert.equal(f.game.navigationUsage.receipts,1);
    const q2=await f.command(a,2,f.game.getSnapshot().line[2].id);
    assert.equal((await f.rpc(q2,a)).reply.error?.code,'SPACE_CLOSED');
    const lookup={requestId:'lookup',type:'navigationReceipt',payload:{...q.payload,commandId:q.requestId}};
    assert.equal((await f.rpc(lookup,a)).reply.ok,true);
    assert.equal((await f.rpc({requestId:q.requestId,type:'navigationAck',payload:r.reply.navigationReceipt},a)).reply.ok,true);
    const newPage=await f.grant();assert.notEqual(newPage.prefix,a.prefix);assert.notEqual(newPage.token,a.token);
    assert.equal((await f.rpc(lookup,a)).status,403);assert.equal(f.game.navigationUsage.receipts,0);
    for(const g of pages.slice(1)) assert.equal((await f.close(g)).status,200);
    assert.equal((await f.close(newPage)).status,200);
  }finally{await f.dispose();}
});

test('reliable web: page expiry only seals, never assumes unconfirmed commit processed',async()=>{
  const game=Game.fromSgf(SGF),engine=mkEngine(),host=createGoRpcHost({game,engine,coach:createGoCoachTools({game,engine})});
  let now=0;
  try{
    const pages=new NavigationPages(host,()=>now);const peer={id:'A',signal:new AbortController().signal};
    const grants=Array.from({length:8},()=>pages.open(peer)!);
    const a=grants[0],request={headers:{[TOKEN]:a.token}} as unknown as IncomingMessage;
    const s=(await host.handle({requestId:'stamp',type:'snapshot'})).payload as {stamp:{bootId:string;docEpoch:number;treeRev:number;rev:number}};
    const q={requestId:a.prefix+1,type:'navigate',payload:{nodeId:game.getSnapshot().line[1].id,bootId:s.stamp.bootId,docEpoch:s.stamp.docEpoch,expectedRev:s.stamp.rev,expectedTreeRev:s.stamp.treeRev,knownTreeRev:s.stamp.treeRev,fromNode:game.current.id,evalFence:1}};
    const owner=pages.subject(request,peer)!;assert.ok((await host.navigationCommand(owner,q)).ok);
    now=a.idleMs+1;const fresh=pages.open(peer);assert.ok(fresh);assert.notEqual(fresh.prefix,a.prefix);
    assert.equal(game.navigationUsage.receipts,1);assert.equal(pages.subject(request,peer),owner);
    assert.equal((await host.navigationCommand(owner,{...q,requestId:a.prefix+2})).error?.code,'SPACE_CLOSED');
  }finally{host.close();await engine.stop();}
});

test('reliable web: route remount seals old grant and new grant uses new generation',async()=>{
  const f=await fixture();try{
    const a=await f.grant();f.remount();const b=await f.grant();assert.notEqual(a.prefix,b.prefix);
    const q=await f.command(a,1,f.game.getSnapshot().line[1].id);
    assert.equal((await f.rpc(q,a)).status,403);
    assert.equal((await f.rpc(await f.command(b,1,f.game.getSnapshot().line[1].id),b)).reply.ok,true);
  }finally{await f.dispose();}
});

test('reliable web: rejected stale command cannot advance a replacement document',async()=>{
  const f=await fixture();try{
    let replaced=false;
    const p=await f.client(async(q,send)=>{
      if(q?.type==='navigate'&&!replaced){replaced=true;assert.ok((await f.host.handle({requestId:'replace',type:'loadSgf',payload:{sgf:'(;GM[1]SZ[19];B[aa])'}})).ok);}
      return send();
    });
    assert.equal(await p.remote.navigateTo(p.remote.getSnapshot().line[2].id),false);
    assert.equal(f.game.getSnapshot().moveNumber,0);assert.equal(f.game.navigationUsage.receipts,0);
    await until(()=>p.remote.stamp?.docEpoch===1);
    assert.equal(await p.remote.navigateTo(p.remote.getSnapshot().line[1].id),true);
  }finally{await f.dispose();}
});

test('reliable web: tampered signature is not consumed or acknowledged, later valid lookup recovers',async()=>{
  const f=await fixture();try{
    let corrupt=true;
    const p=await f.client(async(q,send)=>{
      const res=await send();
      if(corrupt&&(q?.type==='navigate'||q?.type==='navigationReceipt')){
        const answer=await res.json() as GoRpcResponse;
        const receipt=q.type==='navigate'?answer.navigationReceipt:answer.payload as NavigationReceipt;
        if(receipt){const altered={...receipt,proof:'AAAA'};if(q.type==='navigate')answer.navigationReceipt=altered;else answer.payload=altered;}
        return new Response(JSON.stringify(answer),{status:res.status});
      }
      return res;
    });
    const line=p.remote.getSnapshot().line;
    assert.equal(await p.remote.navigateTo(line[1].id),false);
    assert.equal(count(p.calls,'navigationAck'),0);assert.equal(f.game.navigationUsage.receipts,1);
    corrupt=false;assert.equal(await p.remote.navigateTo(line[2].id),false);
    assert.equal(count(p.calls,'navigate'),1);assert.equal(count(p.calls,'navigationAck'),1);
    assert.equal(f.game.navigationUsage.receipts,0);
  }finally{await f.dispose();}
});

test('reliable web: remount retains sealed capability for lookup and ACK before new page allocation',async()=>{
  const f=await fixture();try{
    const a=await f.grant();const q=await f.command(a,1,f.game.getSnapshot().line[1].id);
    const r=await f.rpc(q,a);assert.ok(r.reply.ok);
    f.remount();
    assert.equal((await f.rpc({type:'navigationReceipt',requestId:'read-after-mount',payload:{...q.payload,commandId:q.requestId}},a)).reply.ok,true);
    assert.equal((await f.rpc({type:'navigationAck',requestId:q.requestId,payload:r.reply.navigationReceipt},a)).reply.ok,true);
    const b=await f.grant();assert.notEqual(a.prefix,b.prefix);assert.equal(f.game.navigationUsage.receipts,0);
  }finally{await f.dispose();}
});

test('reliable web: overlapping pages reject a stale writer without replay',async()=>{
  const f=await fixture();try{
    let enter!:()=>void,release!:()=>void;
    const entered=new Promise<void>(r=>enter=r),gate=new Promise<void>(r=>release=r);
    let hold=true;
    const a=await f.client(async(q,send)=>{if(q?.type==='navigate'&&hold){hold=false;enter();await gate;}return send();});
    const b=await f.client();const line=a.remote.getSnapshot().line;
    const pending=a.remote.navigateTo(line[1].id);await entered;
    assert.equal(await b.remote.navigateTo(line[2].id),true);release();
    assert.equal(await pending,false);assert.equal(f.game.current.id,line[2].id);assert.equal(count(a.calls,'navigate'),1);
    await until(()=>a.remote.current.id===line[2].id);
    assert.equal(await a.remote.navigateTo(line[3].id),true);assert.equal(f.game.navigationUsage.receipts,0);
  }finally{await f.dispose();}
});

test('reliable web: old host route absent uses compatibility, grant refusal never downgrades',async()=>{
  const f=await fixture();try{
    // Simulate an older embedding with no navigation endpoint; no new write was sent yet.
    const legacy=await f.client(async(q,send)=>q?send():new Response(null,{status:404}));
    assert.equal(await legacy.remote.navigateTo(legacy.remote.getSnapshot().line[1].id),true);
    assert.equal(legacy.calls.filter(q=>q.type==='navigate').every(q=>!q.requestId.startsWith('@nav/')),true);
    const rejected=await f.client(async(q,send)=>q?send():new Response(null,{status:403}));
    assert.equal(await rejected.remote.navigateTo(rejected.remote.getSnapshot().line[2].id),false);
    assert.equal(count(rejected.calls,'navigate'),0);
  }finally{await f.dispose();}
});

// R6.3a: explicit recovery is not a receipt acknowledgement or a replay.
const RECOVER = 'x-gosoul-navigation-recover';
async function fillPinned(f: Awaited<ReturnType<typeof fixture>>) {
  const grants: Grant[] = [], commands: GoRpcRequest[] = [];
  for (let i=0;i<8;i++) {
    const g=await f.grant(); const q=await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id);
    assert.ok((await f.rpc(q,g)).reply.ok); grants.push(g); commands.push(q);
  }
  return {grants,commands};
}
const recover = (f: Awaited<ReturnType<typeof fixture>>, boot: string, headers: Record<string,string>={}) =>
  f.send(f.origin+GO_NAVIGATION_PATH,{method:'POST',headers:{[RECOVER]:boot,...headers}});

test('recovery: explicit authenticated expiry only, no replay, old generation revoked',async()=>{
  let now=0;const f=await fixture(()=>now);try{
    const {grants,commands}=await fillPinned(f);const boot=grants[0].bootId;
    const before=f.game.getSnapshot();
    now=grants[0].idleMs-1;assert.equal((await recover(f,boot)).status,409);
    now++;assert.equal((await f.open()).status,409);assert.equal(f.game.navigationUsage.receipts,8);
    f.deny(true);assert.equal((await recover(f,boot)).status,401);f.deny(false);
    assert.equal((await recover(f,boot,{origin:'http://evil.example'})).status,403);
    assert.equal((await recover(f,'old-boot')).status,409);
    assert.equal((await recover(f,boot,{[OPEN]:'1'})).status,400);
    assert.equal(f.game.navigationUsage.receipts,8);
    const r=await recover(f,boot);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:8,abandoned:8});
    assert.deepEqual(f.game.navigationUsage,{receipts:0,pending:0});assert.deepEqual(f.game.getSnapshot(),before);
    assert.equal((await f.rpc(commands[0],grants[0])).status,403);
    const g=await f.grant();assert.notEqual(g.prefix,grants[0].prefix);
    assert.equal((await f.rpc(commands[0],g)).reply.error?.code,'SPACE_CLOSED');
    assert.ok((await f.rpc(await f.command(g,1,f.game.getSnapshot().line[2].id),g)).reply.ok);
    assert.equal((await recover(f,boot)).status,409);assert.equal(f.game.navigationUsage.receipts,1);
  }finally{await f.dispose();}
});

test('recovery: recently touched page and undelivered notice remain pinned',async()=>{
  let now=0;const f=await fixture(()=>now);let remove: (()=>void)|undefined;try{
    remove=f.game.subscribe(()=>{throw Error('injected notification failure');});
    const first=await f.grant();const q=await f.command(first,1,f.game.getSnapshot().line[1].id);
    assert.ok((await f.rpc(q,first)).reply.ok);remove();remove=undefined;
    const others: Grant[]=[];for(let i=1;i<8;i++){const g=await f.grant();others.push(g);assert.ok((await f.rpc(await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id),g)).reply.ok);}
    assert.equal(f.game.navigationUsage.pending,1);
    now=first.idleMs-1;
    const active=others[0];const lookup={requestId:'touch-active',type:'snapshot'};assert.equal((await f.rpc(lookup,active)).status,200);
    // A reliable receipt lookup (not a plain snapshot) refreshes the page principal.
    const c=await f.command(active,2,f.game.getSnapshot().line[0].id);
    assert.ok((await f.rpc(c,active)).reply.ok);
    now++;
    const r=await recover(f,first.bootId);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:6,abandoned:6});
    assert.deepEqual(f.game.navigationUsage,{receipts:3,pending:1});
    assert.ok((await f.rpc({requestId:'read-pinned',type:'navigationReceipt',payload:{...q.payload,commandId:q.requestId}},first)).reply.ok);
  }finally{remove?.();await f.dispose();}
});

test('recovery: admitted flight blocks recovery without sealing or cancelling it',async()=>{
  const game=Game.fromSgf(SGF),engine=mkEngine(),host=createGoRpcHost({game,engine,coach:createGoCoachTools({game,engine}),autoAnalyze:false});let now=0;
  try{
    const pages=new NavigationPages(host,()=>now);const peer={id:'A',signal:new AbortController().signal};const grants=Array.from({length:8},()=>pages.open(peer)!);
    const g=grants[0],owner=pages.subject({headers:{[TOKEN]:g.token}} as unknown as IncomingMessage,peer)!;
    const {stamp:s}=(await host.handle({requestId:'flight-stamp',type:'snapshot'})).payload as {stamp:{bootId:string;docEpoch:number;treeRev:number;rev:number}};
    const flight=host.navigationCommand(owner,{requestId:g.prefix+1,type:'navigate',payload:{nodeId:game.getSnapshot().line[1].id,bootId:s.bootId,docEpoch:s.docEpoch,expectedRev:s.rev,expectedTreeRev:s.treeRev,knownTreeRev:s.treeRev,fromNode:game.current.id,evalFence:1}});
    now=g.idleMs;assert.deepEqual(pages.recover(peer),{released:0,abandoned:0});
    assert.ok((await flight).ok);assert.equal(game.navigationUsage.receipts,1);
  }finally{host.close();await engine.stop();}
});

test('recovery: client asks consent, reads authority, never replays gesture even after lost response',async()=>{
  let now=0;const f=await fixture(()=>now);const old=Object.getOwnPropertyDescriptor(globalThis,'confirm');let consent=false,asked=0,recovered=0,reads=0,lose=true;
  Object.defineProperty(globalThis,'confirm',{configurable:true,value:()=>{asked++;return consent;}});
  try{
    const {grants}=await fillPinned(f);now=grants[0].idleMs;
    const p=await f.client(async(q,send)=>{
      const response=await send();
      if(!q&&response.status===200&&response.headers.get('content-type')?.includes('application/json')){
        const copy=await response.clone().json() as {released?:number};
        if(copy.released){recovered++;if(lose){lose=false;throw Error('lost recovery response');}}
      }
      if(q?.type==='snapshot')reads++;
      return response;
    });
    const node=p.remote.getSnapshot().line[2].id;
    assert.equal(await p.remote.navigateTo(node),false);assert.equal(asked,1);assert.equal(recovered,0);assert.equal(f.game.navigationUsage.receipts,8);
    consent=true;assert.equal(await p.remote.navigateTo(node),false);assert.equal(recovered,1);assert.equal(count(p.calls,'navigate'),0);assert.equal(f.game.navigationUsage.receipts,0);
    assert.equal(await p.remote.navigateTo(node),false);assert.ok(reads>=1);assert.equal(count(p.calls,'navigate'),0);
    assert.equal(await p.remote.navigateTo(node),true);assert.equal(count(p.calls,'navigate'),1);assert.equal(count(p.calls,'navigationAck'),1);
  }finally{if(old)Object.defineProperty(globalThis,'confirm',old);else Reflect.deleteProperty(globalThis,'confirm');await f.dispose();}
});

test('recovery: ordinary empty expiry is preferred over abandonment',async()=>{
  let now=0;const f=await fixture(()=>now);try{
    const g=await f.grant();const q=await f.command(g,1,f.game.getSnapshot().line[1].id);assert.ok((await f.rpc(q,g)).reply.ok);
    for(let i=1;i<8;i++)await f.grant();now=g.idleMs;
    const r=await recover(f,g.bootId);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:7,abandoned:0});
    assert.equal(f.game.navigationUsage.receipts,1);
    assert.ok((await f.rpc({requestId:'ordinary-expiry-read',type:'navigationReceipt',payload:{...q.payload,commandId:q.requestId}},g)).reply.ok);
  }finally{await f.dispose();}
});

test('recovery: all undelivered notices block release until actually delivered',async()=>{
  let now=0;const f=await fixture(()=>now);const remove=f.game.subscribe(()=>{throw Error('notification failed');});try{
    const {grants}=await fillPinned(f);now=grants[0].idleMs;
    assert.deepEqual(f.game.navigationUsage,{receipts:8,pending:8});
    assert.equal((await recover(f,grants[0].bootId)).status,409);assert.deepEqual(f.game.navigationUsage,{receipts:8,pending:8});
    remove();f.game.retryNavigationNotifications();assert.equal(f.game.navigationUsage.pending,0);
    const r=await recover(f,grants[0].bootId);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:8,abandoned:8});
  }finally{remove();await f.dispose();}
});

test('recovery: successful response does not authorize writes until snapshot read succeeds',async()=>{
  let now=0;const f=await fixture(()=>now);const old=Object.getOwnPropertyDescriptor(globalThis,'confirm');let allowRead=false,reads=0;
  Object.defineProperty(globalThis,'confirm',{configurable:true,value:()=>true});
  try{
    const {grants}=await fillPinned(f);now=grants[0].idleMs;
    const p=await f.client(async(q,send)=>{
      if(q?.type==='snapshot'&&q.requestId.startsWith('nav-recovery-')){reads++;if(!allowRead)throw Error('snapshot unavailable');}
      return send();
    });
    const target=p.remote.getSnapshot().line[2].id;
    assert.equal(await p.remote.navigateTo(target),false);assert.equal(f.game.navigationUsage.receipts,0);assert.equal(reads,1);
    assert.equal(await p.remote.navigateTo(target),false);assert.equal(reads,2);assert.equal(count(p.calls,'navigate'),0);
    allowRead=true;assert.equal(await p.remote.navigateTo(target),false);assert.equal(reads,3);assert.equal(count(p.calls,'navigate'),0);
    assert.equal(await p.remote.navigateTo(target),true);assert.equal(count(p.calls,'navigate'),1);assert.equal(f.game.navigationUsage.receipts,0);
  }finally{if(old)Object.defineProperty(globalThis,'confirm',old);else Reflect.deleteProperty(globalThis,'confirm');await f.dispose();}
});


test('peer boundary: another authenticated Peer cannot recover or use a stolen page capability',async()=>{
  let now=0;const f=await fixture(()=>now);try{
    const {grants,commands}=await fillPinned(f);const boot=grants[0].bootId;
    const before=f.game.getSnapshot();now=grants[0].idleMs;
    const b={cookie:'peer=B'};
    assert.equal((await f.rpc(await f.command(grants[0],2,f.game.getSnapshot().line[2].id),grants[0],GO_SOUL_RPC_PATH,b)).status,403);
    const stolen=await f.rpc({requestId:'foreign-lookup',type:'navigationReceipt',payload:{...(commands[0].payload as Record<string,unknown>),commandId:commands[0].requestId}},grants[0],GO_SOUL_RPC_PATH,b);
    assert.equal(stolen.status,403);
    assert.equal((await f.rpc({requestId:commands[0].requestId,type:'navigationAck',payload:{}},grants[0],GO_SOUL_RPC_PATH,b)).status,403);
    assert.equal((await f.send(f.origin+GO_NAVIGATION_PATH,{method:'DELETE',headers:{[TOKEN]:grants[0].token,...b}})).status,404);
    assert.equal((await recover(f,boot,{...b,'x-peer-id':'A'})).status,409);
    assert.deepEqual(f.game.navigationUsage,{receipts:8,pending:0});
    assert.deepEqual(f.game.getSnapshot(),before);
    assert.equal((await recover(f,boot)).status,200);
    assert.deepEqual(f.game.navigationUsage,{receipts:0,pending:0});
  }finally{await f.dispose();}
});

test('peer boundary: recovery only abandons caller-owned expired pages in a mixed registry',async()=>{
  let now=0;const f=await fixture(()=>now);try{
    const b={cookie:'peer=B'};const all:Grant[]=[];
    for(let i=0;i<8;i++){
      const h=i%2?b:{};const r=await f.open(h);assert.equal(r.status,200);const g=await r.json() as Grant;all.push(g);
      assert.ok((await f.rpc(await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id),g,GO_SOUL_RPC_PATH,h)).reply.ok);
    }
    now=all[0].idleMs;const before=f.game.getSnapshot();const r=await recover(f,all[0].bootId);
    assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:4,abandoned:4});
    assert.equal(f.game.navigationUsage.receipts,4);assert.deepEqual(f.game.getSnapshot(),before);
    assert.equal((await f.send(f.origin+GO_NAVIGATION_PATH,{method:'DELETE',headers:{[TOKEN]:all[1].token,...b}})).status,200);
  }finally{await f.dispose();}
});

test('peer boundary: missing, malformed, rejected or non-owner admission cannot grant or abandon',async()=>{
  let now=0;const f=await fixture(()=>now);try{
    const {grants}=await fillPinned(f);now=grants[0].idleMs;
    for(const [value,status] of [[undefined,503],[null,503],[{},503],[{peer:{id:''}},503],[{peer:{id:'A',principal:{kind:'viewer'},signal:{aborted:false}}},403],[{rejection:401},401],[{peer:{id:'A',principal:{kind:'owner'},signal:AbortSignal.abort()}},401],[{peer:{id:'A',principal:{kind:'owner'}},rejection:401},503]] as const){
      f.setAdmission(()=>value);assert.equal((await f.open()).status,status);assert.equal((await recover(f,grants[0].bootId)).status,status);
      assert.equal(f.game.navigationUsage.receipts,8);
    }
    f.setAdmission(()=>{throw Error('admission unavailable');});assert.equal((await recover(f,grants[0].bootId)).status,503);
    f.setAdmission(undefined);assert.equal((await recover(f,grants[0].bootId)).status,503);
  }finally{await f.dispose();}
});


test('peer hardening: missing or malformed lifetime signal fails closed',async()=>{
 const f=await fixture();try{
  for(const signal of [undefined,{}, {aborted:'false'}]){
   f.setAdmission(()=>({peer:{id:'A',principal:{kind:'owner'},signal}}));
   assert.equal((await f.open()).status,503);
  }
 }finally{await f.dispose();}
});

test('peer hardening: simultaneous recovery releases receipts once',async()=>{
 let now=0;const f=await fixture(()=>now);try{
  const {grants}=await fillPinned(f);now=grants[0].idleMs;const before=f.game.getSnapshot();
  const responses=await Promise.all([recover(f,grants[0].bootId),recover(f,grants[0].bootId)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual(await responses.find(r=>r.status===200)!.json(),{ok:true,released:8,abandoned:8});
  assert.deepEqual(f.game.navigationUsage,{receipts:0,pending:0});assert.deepEqual(f.game.getSnapshot(),before);
 }finally{await f.dispose();}
});

test('peer hardening: disposed foreign Peer cannot be taken over, even after 24 hours',async()=>{
 let now=0;const f=await fixture(()=>now);try{
  const b={cookie:'peer=B'};const gs:Grant[]=[];
  for(let i=0;i<8;i++){const r=await f.open(b);assert.equal(r.status,200);const g=await r.json() as Grant;gs.push(g);assert.ok((await f.rpc(await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id),g,GO_SOUL_RPC_PATH,b)).reply.ok);}
  const before=f.game.getSnapshot();f.disposePeerB();now=gs[0].idleMs*96;
  assert.equal((await recover(f,gs[0].bootId,b)).status,401);assert.equal((await recover(f,gs[0].bootId)).status,409);assert.equal((await f.open()).status,409);
  assert.deepEqual(f.game.navigationUsage,{receipts:8,pending:0});assert.deepEqual(f.game.getSnapshot(),before);
 }finally{await f.dispose();}
});

test('peer hardening: re-admission rejects a Peer revoked during body read',async()=>{
 const f=await fixture();try{
  const b={cookie:'peer=B'};const r=await f.open(b);assert.equal(r.status,200);const g=await r.json() as Grant;
  const q=await f.command(g,1,f.game.getSnapshot().line[1].id);const before=f.game.getSnapshot(),body=JSON.stringify(q);const entered=f.entered();
  const req=httpRequest(f.origin+GO_SOUL_RPC_PATH,{method:'POST',headers:{...b,origin:f.origin,[TOKEN]:g.token,'content-type':'application/json','content-length':Buffer.byteLength(body)}});
  const response=new Promise<number|undefined>((resolve,reject)=>{req.on('error',reject);req.on('response',res=>{res.resume();res.on('end',()=>resolve(res.statusCode));res.on('error',reject);});});
  req.write(body.slice(0,1));await entered;f.disposePeerB();req.end(body.slice(1));
  assert.equal(await response,403);assert.deepEqual(f.game.getSnapshot(),before);assert.equal(f.game.navigationUsage.receipts,0);
 }finally{await f.dispose();}
});

const REAP = 'x-gosoul-navigation-reap';
const reap = (f:Awaited<ReturnType<typeof fixture>>,boot:string,headers:Record<string,string>={}) =>
 f.send(f.origin+GO_NAVIGATION_PATH,{method:'POST',headers:{[REAP]:boot,...headers}});
async function foreignPinned(f:Awaited<ReturnType<typeof fixture>>,n=8){
 const grants:Grant[]=[],commands:GoRpcRequest[]=[],receipts:NavigationReceipt[]=[];
 for(let i=0;i<n;i++){
  const b={cookie:'peer=B'};const res=await f.open(b);assert.equal(res.status,200);const g=await res.json() as Grant;
  const q=await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id);const r=await f.rpc(q,g,GO_SOUL_RPC_PATH,b);
  assert.ok(r.reply.ok);assert.ok(r.reply.navigationReceipt);grants.push(g);commands.push(q);receipts.push(r.reply.navigationReceipt!);
 }
 return {grants,commands,receipts};
}
test('dual recovery: only trusted terminated, expired foreign pages are reaped; no takeover or replay',async()=>{
 let now=0;const f=await fixture(()=>now);try{
  const {grants,commands}=await foreignPinned(f,4);
  const active:Grant[]=[];for(let i=0;i<4;i++){const g=await f.grant();active.push(g);assert.ok((await f.rpc(await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id),g)).reply.ok);}
  const boot=grants[0].bootId,before=f.game.getSnapshot();f.disposePeerB();now=grants[0].idleMs-1;
  assert.equal((await reap(f,boot)).status,409);assert.equal((await f.open()).status,409);now++;
  const pressure=await f.open();assert.equal(pressure.status,409);assert.equal((await pressure.json()).reapTerminated,true);
  assert.equal(f.game.navigationUsage.receipts,8); // hint is not mutation
  f.deny(true);assert.equal((await reap(f,boot)).status,401);f.deny(false);
  assert.equal((await reap(f,'wrong-boot')).status,409);
  assert.equal((await reap(f,boot,{[OPEN]:'1'})).status,400);
  const r=await reap(f,boot);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:4,abandoned:4});
  assert.equal(f.game.navigationUsage.receipts,4);assert.deepEqual(f.game.getSnapshot(),before);
  assert.equal((await reap(f,boot)).status,409);assert.equal((await f.rpc(commands[0],grants[0])).status,403);
  const fresh=await f.grant();assert.equal((await f.rpc(commands[0],fresh)).reply.error?.code,'SPACE_CLOSED');
  const q=await f.command(fresh,1,f.game.getSnapshot().line[1].id),rr=await f.rpc(q,fresh);assert.ok(rr.reply.ok);
  assert.ok((await f.rpc({requestId:q.requestId,type:'navigationAck',payload:rr.reply.navigationReceipt},fresh)).reply.ok);
  assert.equal(f.game.navigationUsage.receipts,4);
 }finally{await f.dispose();}
});
test('dual recovery: live foreign Peer cannot be automatically reaped even after 24h',async()=>{
 let now=0;const f=await fixture(()=>now);try{
  const {grants}=await foreignPinned(f);now=grants[0].idleMs*96;
  const p=await f.open();assert.equal(p.status,409);assert.notEqual((await p.json()).reapTerminated,true);
  assert.equal((await reap(f,grants[0].bootId)).status,409);assert.equal((await recover(f,grants[0].bootId)).status,409);
  assert.equal(f.game.navigationUsage.receipts,8);
 }finally{await f.dispose();}
});
test('dual recovery: terminated Peer notices stay pinned until actual delivery',async()=>{
 let now=0;const f=await fixture(()=>now);const remove=f.game.subscribe(()=>{throw Error('pending notice');});try{
  const {grants}=await foreignPinned(f);f.disposePeerB();now=grants[0].idleMs;
  assert.equal((await reap(f,grants[0].bootId)).status,409);assert.deepEqual(f.game.navigationUsage,{receipts:8,pending:8});
  remove();f.game.retryNavigationNotifications();assert.equal(f.game.navigationUsage.pending,0);
  const r=await reap(f,grants[0].bootId);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:8,abandoned:8});
 }finally{remove();await f.dispose();}
});
test('dual recovery: lost automatic recovery response requires authority read, no replay and no consent for dead Peer',async()=>{
 let now=0;const f=await fixture(()=>now);const old=Object.getOwnPropertyDescriptor(globalThis,'confirm');let asked=0,reads=0,losses=0;
 Object.defineProperty(globalThis,'confirm',{configurable:true,value:()=>{asked++;return false;}});
 try{
  const {grants}=await foreignPinned(f);f.disposePeerB();now=grants[0].idleMs;
  const p=await f.client(async(q,send)=>{
   const r=await send();if(!q&&r.status===200&&r.headers.get('content-type')?.includes('application/json')){
    const copy=await r.clone().json() as {released?:number};if(copy.released){losses++;throw Error('lost reap response');}
   }
   if(q?.type==='snapshot'&&q.requestId.startsWith('nav-recovery-'))reads++;
   return r;
  });
  const target=p.remote.getSnapshot().line[2].id;
  assert.equal(await p.remote.navigateTo(target),false);assert.equal(losses,1);assert.equal(asked,0);assert.equal(f.game.navigationUsage.receipts,0);
  assert.equal(await p.remote.navigateTo(target),false);assert.equal(reads,1);assert.equal(count(p.calls,'navigate'),0);
  assert.equal(await p.remote.navigateTo(target),true);assert.equal(count(p.calls,'navigate'),1);assert.equal(count(p.calls,'navigationAck'),1);
 }finally{if(old)Object.defineProperty(globalThis,'confirm',old);else Reflect.deleteProperty(globalThis,'confirm');await f.dispose();}
});

test('dual recovery: pinned terminated pages do not mask explicit recovery of live caller pages',async()=>{
 let now=0;const f=await fixture(()=>now);let remove:(()=>void)|undefined=f.game.subscribe(()=>{throw Error('pending B notice');});try{
  const {grants}=await foreignPinned(f,4);remove();remove=undefined;
  // The failing listener leaves B notices pinned; new A commits can deliver.
  for(let i=0;i<4;i++){const g=await f.grant();assert.ok((await f.rpc(await f.command(g,1,f.game.getSnapshot().line[(i+1)%4].id),g)).reply.ok);}
  f.disposePeerB();now=grants[0].idleMs;
  assert.equal(f.game.navigationUsage.pending,4);
  const p=await f.open();assert.equal(p.status,409);assert.notEqual((await p.json()).reapTerminated,true);
  assert.equal((await reap(f,grants[0].bootId)).status,409);
  const r=await recover(f,grants[0].bootId);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,released:4,abandoned:4});
  assert.deepEqual(f.game.navigationUsage,{receipts:4,pending:4});
 }finally{remove?.();await f.dispose();}
});
test('dual recovery: in-flight write prevents host reclamation; no premature seal or abandonment',async()=>{
 const game=Game.fromSgf(SGF),engine=mkEngine(),host=createGoRpcHost({game,engine,coach:createGoCoachTools({game,engine}),autoAnalyze:false});let now=0;
 try{
  const pages=new NavigationPages(host,()=>now);const b=new AbortController(),peer={id:'B',signal:b.signal};
  const gs=Array.from({length:8},()=>pages.open(peer)!);
  const command=async(g:Grant)=>{const {stamp:s}=(await host.handle({requestId:`flight-${++run}`,type:'snapshot'})).payload as {stamp:{bootId:string;docEpoch:number;rev:number;treeRev:number}};
    return {requestId:g.prefix+1,type:'navigate',payload:{nodeId:game.getSnapshot().line[1].id,bootId:s.bootId,docEpoch:s.docEpoch,expectedRev:s.rev,expectedTreeRev:s.treeRev,knownTreeRev:s.treeRev,fromNode:game.current.id,evalFence:1}};};
  const owner=(g:Grant)=>pages.subject({headers:{[TOKEN]:g.token}} as unknown as IncomingMessage,peer)!;
  for(const g of gs.slice(0,7)){const q=await command(g);assert.ok((await host.navigationCommand(owner(g),q)).ok);}
  const q=await command(gs[7]),flight=host.navigationCommand(owner(gs[7]),q);b.abort();now=gs[0].idleMs;
  assert.equal(pages.canReapTerminated(),false);assert.deepEqual(pages.reapTerminated(),{released:0,abandoned:0});
  assert.ok((await flight).ok);assert.equal(game.navigationUsage.receipts,8);
  assert.deepEqual(pages.reapTerminated(),{released:8,abandoned:8});assert.equal(game.navigationUsage.receipts,0);
 }finally{host.close();await engine.stop();}
});
test('dual recovery: fake signal or reused Peer ID cannot inherit another lifetime',async()=>{
 let now=0;const f=await fixture(()=>now);try{
  const {grants,commands}=await foreignPinned(f);const boot=grants[0].bootId;now=grants[0].idleMs;
  f.setAdmission(()=>({peer:{id:'B',principal:{kind:'owner'},signal:{aborted:false}}}));assert.equal((await f.open()).status,503);
  const replacement=new AbortController();f.setAdmission(()=>({peer:{id:'B',principal:{kind:'owner'},signal:replacement.signal}}));
  assert.equal((await f.rpc(commands[0],grants[0])).status,403);assert.equal((await recover(f,boot)).status,409);
  assert.equal((await reap(f,boot)).status,409);assert.equal(f.game.navigationUsage.receipts,8);
  f.disposePeerB();const results=await Promise.all([reap(f,boot),reap(f,boot)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(f.game.navigationUsage.receipts,0);
 }finally{await f.dispose();}
});

// Real libraryOpen awaits a file load while the host holds its replacement fence.
test('dual recovery: document replacement blocks reclamation until the replacement settles',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'gosoul-reap-replace-'));
 const library=new GameLibrary({dir});const game=Game.fromSgf(SGF),engine=mkEngine();
 const host=createGoRpcHost({game,engine,coach:createGoCoachTools({game,engine}),autoAnalyze:false,library});
 let now=0,release!:()=>void;const gate=new Promise<void>(r=>{release=r;});let opening:Promise<GoRpcResponse>|undefined;
 try{
  const entry=await library.save({name:'synthetic replacement',sgf:'(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[aa])'});
  const load=library.load.bind(library);library.load=async(id)=>{await gate;return load(id);};
  const pages=new NavigationPages(host,()=>now);const b=new AbortController(),peer={id:'B',signal:b.signal};
  const gs=Array.from({length:8},()=>pages.open(peer)!);
  for(const g of gs){
   const {stamp:s}=(await host.handle({requestId:`replace-stamp-${++run}`,type:'snapshot'})).payload as {stamp:{bootId:string;docEpoch:number;rev:number;treeRev:number}};
   const owner=pages.subject({headers:{[TOKEN]:g.token}} as unknown as IncomingMessage,peer)!;
   const q={requestId:g.prefix+1,type:'navigate',payload:{nodeId:game.getSnapshot().line[1].id,bootId:s.bootId,docEpoch:s.docEpoch,expectedRev:s.rev,expectedTreeRev:s.treeRev,knownTreeRev:s.treeRev,fromNode:game.current.id,evalFence:1}};
   assert.ok((await host.navigationCommand(owner,q)).ok);
  }
  b.abort();now=gs[0].idleMs;opening=host.handle({requestId:'replace-during-reap',type:'libraryOpen',payload:{id:entry.id}});
  const state=await host.handle({requestId:'replace-in-flight',type:'snapshot'});assert.equal((state.payload as {replacing?:boolean}).replacing,true);
  assert.equal(pages.canReapTerminated(),false);assert.deepEqual(pages.reapTerminated(),{released:0,abandoned:0});assert.equal(game.navigationUsage.receipts,8);
  release();assert.ok((await opening).ok);const afterReplace=game.getSnapshot();
  assert.deepEqual(pages.reapTerminated(),{released:8,abandoned:8});assert.equal(game.navigationUsage.receipts,0);assert.deepEqual(game.getSnapshot(),afterReplace);
 }finally{release();await opening?.catch(()=>undefined);host.close();await engine.stop();await rm(dir,{recursive:true,force:true});}
});

test('reliable web: default fetch is bound to the global window object', async () => {
  const f = await fixture();
  const original = globalThis.fetch;
  try {
    globalThis.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      if (this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      return original(input, init);
    } as typeof fetch;
    const nav = new ReliableNavigation({ endpoint: f.origin + GO_SOUL_RPC_PATH, pollMs: 20, startAfterSync: false }, f.origin + GO_NAVIGATION_PATH, () => {});
    try {
      const r = await nav.transport.call({ requestId: `fetch-binding-${++run}`, type: 'snapshot' });
      assert.equal(r.ok, true);
    } finally { nav.close(); }
  } finally {
    globalThis.fetch = original;
    await f.dispose();
  }
});
