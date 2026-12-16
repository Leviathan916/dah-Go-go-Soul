import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { Game } from '@gosoul/core';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, mountGoRpcBridge } from '@gosoul/suite';
import type { GoRpcRequest } from '@gosoul/dsh-adapter';
import { mkEngine } from '../../engine/test/helpers';

const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
test('formal plugin-ui: React slider through actual bridge commits signed navigation and retires receipt', {timeout:10000},async()=>{
  const game=Game.fromSgf('(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq];W[dp];B[cc])');
  const engine=mkEngine();const host=createGoRpcHost({game,engine,coach:createGoCoachTools({game,engine}),autoAnalyze:false});
  type Route={path:string;handler:(req:IncomingMessage,res:ServerResponse)=>void|Promise<void>};
  const routes=new Map<string,Route>();
  const peerSignal=new AbortController().signal;
  const unmount=mountGoRpcBridge({webServer:{register(r:Route){routes.set(r.path,r);return()=>routes.delete(r.path);}},connection:{requestRejection:()=>undefined,admit:()=>({peer:{id:'react-test-peer',principal:{kind:'owner'},signal:peerSignal}})}},host)!;
  const server=createServer((req,res)=>{const route=routes.get(new URL(req.url!,'http://localhost').pathname);if(!route){res.statusCode=404;res.end();return;}void route.handler(req,res);});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const origin=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{pretendToBeVisual:true,url:origin});
  const globals=globalThis as unknown as Record<string,unknown>;
  for(const k of ['window','document','HTMLElement','SVGElement','Element','Node','Event','MouseEvent','KeyboardEvent'] as const){
    const v=k==='window'?dom.window:k==='document'?dom.window.document:dom.window[k];Object.defineProperty(globals,k,{value:v,writable:true,configurable:true});
  }
  globals.getComputedStyle=dom.window.getComputedStyle.bind(dom.window);globals.IS_REACT_ACT_ENVIRONMENT=true;
  const nativeFetch=fetch,calls:GoRpcRequest[]=[],paths:string[]=[];
  globals.fetch=async(input:string,init?:RequestInit)=>{
    const url=new URL(input,origin);paths.push(`${init?.method??'GET'} ${url.pathname}`);
    if(url.pathname.endsWith('/diag'))return new Response(null,{status:204});
    const h=new Headers(init?.headers);if(init?.method&&init.method!=='GET')h.set('origin',origin);
    if(init?.body)calls.push(JSON.parse(String(init.body)) as GoRpcRequest);
    return nativeFetch(url,{...init,headers:h});
  };
  let captured:{factory:(require:(id:string)=>unknown)=>unknown}|undefined;
  (dom.window as unknown as Record<string,unknown>).__ModuleLoader__={load(mod:typeof captured){captured=mod;}};
  const React=await import('react');const {createRoot}=await import('react-dom/client');
  await import('../../../plugin-ui/src/client');assert.ok(captured);
  const plugin=captured.factory(id=>{assert.equal(id,'react');return React;}) as {apply(ctx:unknown):void};
  let render:(()=>unknown)|undefined;
  plugin.apply({slots:{inject(_n:string,fn:()=>unknown){fn();},register(spec:{name:string},fn:()=>unknown){if(spec.name==='main')render=fn;return()=>{};}},layout:{selectPanel(){}}});
  assert.ok(render);const app=dom.window.document.getElementById('app')!;const root=createRoot(app);
  try{
    await act(async()=>{root.render(render!() as never);});
    for(let i=0;i<30&&!app.querySelector('input[type=range][max="5"]');i++) await act(async()=>{await sleep(50);});
    const slider=([...app.querySelectorAll('input[type="range"]')] as HTMLInputElement[]).find(s=>s.max==='5');assert.ok(slider);assert.equal(slider.value,'0');
    const set=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!;
    for (const n of [1,3,5]) await act(async()=>{set.call(slider,String(n));slider.dispatchEvent(new dom.window.Event('input',{bubbles:true}));slider.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
    for(let i=0;i<40&&(!calls.some(q=>q.type==='navigationAck')||game.navigationUsage.receipts!==0||!app.textContent?.includes('5/5 手'));i++) await act(async()=>{await sleep(50);});
    assert.match(app.textContent??'',/5\/5 手/);assert.equal(game.getSnapshot().moveNumber,5);
    const nav=calls.filter(q=>q.type==='navigate');assert.equal(nav.length,1);assert.ok(nav[0].requestId.startsWith('@nav/e1/'));
    assert.equal(calls.filter(q=>q.type==='navigationAck').length,1);assert.equal(game.navigationUsage.receipts,0);
    assert.ok(paths.includes('POST /api/gosoul/navigation'));
  }finally{
    await act(async()=>{root.unmount();await sleep(30);});
    globals.fetch=nativeFetch;dom.window.close();unmount();host.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await engine.stop();
  }
  assert.ok(paths.includes('DELETE /api/gosoul/navigation'));
});
