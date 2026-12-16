import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Game } from '@gosoul/core';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, apply } from '../src/index';
import { mountGoRpcBridge, GO_RPC_PATH, GO_SOUL_RPC_PATH, GO_DIAG_PATH, GO_NAVIGATION_PATH } from '../src/rpc/bridge';
import { mkEngine } from '../../engine/test/helpers';
import type { CordisLikeContext } from '@gosoul/dsh-adapter';

type Route = { path: string; handler(req: IncomingMessage, res: ServerResponse): void | Promise<void> };
type Gate = { requestRejection(request: {headers: IncomingMessage['headers']}): unknown; admit?(request: {headers: IncomingMessage['headers']}): unknown };
const acceptedPeer = {peer:{id:'auth-test-peer',principal:{kind:'owner'},signal:new AbortController().signal}};
const probes = [
  [GO_RPC_PATH, 'POST'], [GO_SOUL_RPC_PATH, 'POST'],
  [GO_RPC_PATH+'?boot=old-boot&since=0', 'GET'], [GO_SOUL_RPC_PATH+'?boot=old-boot&since=0', 'GET'],
  [GO_DIAG_PATH, 'POST'], [GO_NAVIGATION_PATH, 'POST'], [GO_NAVIGATION_PATH, 'DELETE'],
] as const;

async function fixture(connection?: unknown) {
  const game = Game.create();
  const engine = mkEngine();
  const host = createGoRpcHost({game,engine,coach:createGoCoachTools({game,engine}),autoAnalyze:false});
  const routes = new Map<string,Route>();
  const webServer = {register(r:Route){routes.set(r.path,r);return ()=>routes.delete(r.path);}};
  const unmount = mountGoRpcBridge({webServer,connection},host)!;
  const server = createServer((req,res)=>{
    const route=routes.get(new URL(req.url!,'http://localhost').pathname);
    if(!route){res.writeHead(404);res.end();return;}
    void Promise.resolve().then(()=>route.handler(req,res)).catch(()=>{res.writeHead(500);res.end();});
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let serial=0;
  const send=(path:string,method:string,headers:Record<string,string>={},body?:unknown)=>fetch(origin+path,{
    method,headers:{origin,'content-type':'application/json','x-gosoul-navigation-open':'1',...headers},
    ...(method==='POST'?{body:JSON.stringify(body??{requestId:`auth-probe-${++serial}`,type:'snapshot'})}:{})});
  const denied=async (status:number,headers:Record<string,string>={})=>{
    const failures:string[]=[];
    for(const [path,method] of probes){const r=await send(path,method,headers);const body=await r.text();if(r.status!==status)failures.push(`${method} ${path}: ${r.status} != ${status}`);if(r.status>=400)assert.doesNotMatch(body,/"snapshot"|"publicKey"|"token"/);}
    assert.deepEqual(failures,[]);
  };
  return {game,host,send,denied,async dispose(){unmount?.();host.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await engine.stop();}};
}

for(const [name,connection] of [
  ['missing connection',undefined],['missing method',{}],
  ['throws',{requestRejection(){throw Error('unavailable');}}],
  ['null return',{requestRejection:()=>null}],['false return',{requestRejection:()=>false}],
  ['zero return',{requestRejection:()=>0}],['200 return',{requestRejection:()=>200}],
  ['unexpected object',{requestRejection:()=>({status:200})}],
  ['async return',{requestRejection:()=>Promise.resolve(undefined)}],
] as const){
  test(`route auth: ${name} denies all 7 entry paths`,async()=>{const f=await fixture(connection);try{await f.denied(503);}finally{await f.dispose();}});
}

test('route auth: documented DSH gate rejects absent and forged credentials; valid session works',async()=>{
  let available=true;let calls=0;
  const gate:Gate={admit:()=>acceptedPeer,requestRejection({headers}){assert.equal(this,gate);calls++;if(!available)throw Error('service lost');if(headers.origin==='http://evil.example')return 403;return headers.cookie==='test-session=accepted'?undefined:401;}};
  const f=await fixture(gate);try{
    await f.denied(401);await f.denied(401,{cookie:'test-session=forged'});assert.equal(calls,14);
    const auth={cookie:'test-session=accepted'};
    for(const path of [GO_RPC_PATH,GO_SOUL_RPC_PATH]){const r=await f.send(path,'POST',auth);assert.equal(r.status,200);assert.equal((await r.json() as {ok:boolean}).ok,true);const poll=await f.send(path+'?boot=old-boot&since=0','GET',auth);assert.equal(poll.status,200);await poll.text();}
    const diag=await f.send(GO_DIAG_PATH,'POST',auth,{message:'synthetic auth test'});assert.equal(diag.status,204);
    const g=await f.send(GO_NAVIGATION_PATH,'POST',auth);assert.equal(g.status,200);const grant=await g.json() as {token:string};
    const noauthClose=await f.send(GO_NAVIGATION_PATH,'DELETE',{'x-gosoul-navigation':grant.token});assert.equal(noauthClose.status,401);
    const close=await f.send(GO_NAVIGATION_PATH,'DELETE',{...auth,'x-gosoul-navigation':grant.token});assert.equal(close.status,200);assert.equal((await close.json() as {empty:boolean}).empty,true);
    await f.denied(403,{...auth,origin:'http://evil.example'});
    // Authentication service loss is not an instruction to fall back to Host/Origin.
    available=false;await f.denied(503,auth);
  }finally{await f.dispose();}
});

test('route auth: denied write never changes game and denied grants never consume slots',async()=>{
  const f=await fixture({admit:()=>acceptedPeer,requestRejection:({headers}:Parameters<Gate['requestRejection']>[0])=>headers.cookie==='test-session=accepted'?undefined:401});
  try{
    const before=f.game.getSnapshot();
    const r=await f.send(GO_SOUL_RPC_PATH,'POST',{}, {requestId:'denied-write',type:'play',payload:{point:{x:3,y:3}}});assert.equal(r.status,401);assert.equal(f.game.getSnapshot().version,before.version);
    for(let i=0;i<9;i++){const r=await f.send(GO_NAVIGATION_PATH,'POST');assert.equal(r.status,401);}
    const grants:string[]=[];
    for(let i=0;i<8;i++){const r=await f.send(GO_NAVIGATION_PATH,'POST',{cookie:'test-session=accepted'});assert.equal(r.status,200);grants.push((await r.json() as {token:string}).token);}
    for(const token of grants){const r=await f.send(GO_NAVIGATION_PATH,'DELETE',{cookie:'test-session=accepted','x-gosoul-navigation':token});assert.equal(r.status,200);}
  }finally{await f.dispose();}
});

test('route auth: suite mounts only through combined Web and connection injection',async()=>{
  const depsSeen:string[][]=[];const disposers:Array<()=>unknown>=[];let mountCount=0;
  const ctx: CordisLikeContext={
    set(name,value){ctx[name]=value;return ()=>{delete ctx[name];};},
    on(event,cb){if(event==='dispose')disposers.push(cb);},
    inject(deps:string[],cb:(c:CordisLikeContext)=>void){depsSeen.push(deps);if(deps.includes('connection'))return;cb({webServer:{register(){mountCount++;return ()=>{};}}});},
    logger:()=>({debug(){},info(){},warn(){},error(){}}),
  };
  try{await apply(ctx,{autoAnalyze:false});assert.deepEqual(depsSeen,[['webServer','connection']]);assert.equal(mountCount,0);assert.ok(ctx.goRpc,'headless service remains available');}
  finally{for(const dispose of disposers)await dispose();}
});


test('route auth: identity method absent leaves ordinary authenticated RPC available but denies navigation grant',async()=>{
  const f=await fixture({requestRejection:()=>undefined});try{
    assert.equal((await f.send(GO_SOUL_RPC_PATH,'POST')).status,200);
    assert.equal((await f.send(GO_NAVIGATION_PATH,'POST')).status,503);
    assert.equal((await f.send(GO_NAVIGATION_PATH,'DELETE')).status,503);
    assert.equal(f.game.navigationUsage.receipts,0);
  }finally{await f.dispose();}
});
