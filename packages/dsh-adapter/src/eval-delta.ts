import type { GoRpcEvent, GoRpcResponse, RpcPollHostLike } from './rpc';

// An enabled host must supply a synchronous, restart-safe, bounded outbox.
// IDs are monotonic across boots. Never silently overwrite pending records.
export interface EvalJournal {
  head(): number;
  append(event: GoRpcEvent): number;
  get(id: number): GoRpcEvent | undefined;
  put(key: string, receipt: unknown): void;
  read(key: string): unknown;
}
type Stamp = { bootId: string; docEpoch: number; treeRev: number; rev: number };
type Row = { id: string; evaluationRev?: number; evaluation?: unknown };
interface Tree { id: string; children: Tree[] }
type Snap = { version: number; line: Row[]; currentId: string; tree?: Tree; evaluation?: unknown };
type Index = Map<string,number>;
type Base = { enabled: boolean; stamp: Stamp; index: Index; seq: number; token: string };
type Session = { ack?: Base; sent?: Base; touched: number };
type Op = { nodeId: string; prior: number; version: number; op: 'put'|'invalidate'|'delete'; value?: unknown };
type Patch = { baseRev: number; token: string; ops: Op[] };
type Payload = { snapshot?: Snap; snapshotWithoutTree?: Snap; stamp: Stamp; evalPatch?: Patch; seq?: number };
type Meta = { sid: string; token: string; head: number };
type Packet = { delta?: Meta; events?: GoRpcEvent[]; payload?: unknown; reset?: boolean };
function check(value: unknown): asserts value { if (!value) throw Error('Invalid evaluation baseline'); }
function safe(n: number) { return Number.isSafeInteger(n) && n >= 0; }
async function digest(data: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), x=>x.toString(16).padStart(2,'0')).join('');
}
function linear(s: Snap): boolean {
  if (!s.tree || !s.line.length || s.line.length > 512) return false;
  let n: Tree | undefined = s.tree;
  for (const row of s.line) {
    if (!n || n.id!==row.id || row.id.length>64 || n.children.length>1) return false;
    n=n.children[0];
  }
  return !n;
}
function index(s: Snap): Index {
  return new Map(s.line.filter(x=>x.evaluation).map(x=>[x.id,x.evaluationRev!]));
}
function same(a: Stamp,b: Stamp) {
  return a.bootId===b.bootId && a.docEpoch===b.docEpoch && a.treeRev===b.treeRev;
}
function project(p: Payload, base: Base) {
  const s=p.snapshot??p.snapshotWithoutTree;
  if (!base.enabled || !s || !same(base.stamp,p.stamp) || s.version!==p.stamp.rev ||
      (p.snapshot && !linear(s)) || s.line.length>512) return p;
  const {tree,evaluation,line,...board}=s;
  const ops: Op[]=[];
  const rows=line.map(({evaluation:value,evaluationRev:version,...row})=>{
    const prior=base.index.get(row.id)??0;
    if (value && version!==prior) ops.push({op:'put',nodeId:row.id,prior,version:version!,value});
    else if (!value && prior) ops.push({op:version?'invalidate':'delete',nodeId:row.id,prior,version:version??s.version});
    return row;
  });
  const {snapshot,snapshotWithoutTree,...other}=p;
  return {...other,snapshot:{...board,line:rows},evalPatch:{baseRev:base.stamp.rev,token:base.token,ops}};
}
export class EvalSender {
  private sessions=new Map<string,Session>();
  private notices=new WeakMap<GoRpcEvent,number>();
  private failed=false;
  constructor(private journal:EvalJournal, host:RpcPollHostLike) {
    host.subscribe(e=>{
      if(e.type==='snapshot')return;
      try { this.notices.set(e,journal.append(e)); } catch { this.failed=true; }
    });
  }
  private session(id:string) {
    const s=this.sessions.get(id);
    if (!s || Date.now()-s.touched>120000) { this.sessions.delete(id);return; }
    s.touched=Date.now();return s;
  }
  private accept(s:Session, token:string) {
    if(s.sent && s.sent.token===token){s.ack=s.sent;s.sent=undefined;}
    return s.ack?.token===token?s.ack:undefined;
  }
  private async sign<T extends object>(body:T,id:string,head:number) {
    return {...body,delta:{sid:id,head,token:await digest([id,head,body])}};
  }
  async get(q:URLSearchParams,host:RpcPollHostLike,timeout:number) {
    const id=q.get('ed')!;
    if(q.has('receipt'))return this.sign({receipt:this.journal.read(JSON.stringify([id,q.get('receipt')]))},id,0);
    if(this.failed)throw Error('Outbox unavailable');
    const session=this.session(id);
    if(!session)return {reset:true};
    if(q.has('notice')){
      const n=Number(q.get('notice'));
      check(safe(n)&&n>0);
      return this.sign({notice:this.journal.get(n)},id,n);
    }
    const a=this.accept(session,q.get('ack')??'');
    if(!a || a.seq!==Number(q.get('since')) || a.stamp.bootId!==q.get('boot') || host.streamBoot!==a.stamp.bootId)return {reset:true};
    const event=await host.waitForEvent(a.seq,timeout);
    if(!event)return {events:[],bootId:host.streamBoot};
    if(event.seq!==a.seq+1 || event.bootId!==a.stamp.bootId || session.ack!==a)return {reset:true};
    const p=event.type==='snapshot'?event.payload as Payload:undefined;
    const enabled=p ? !!p.snapshot && linear(p.snapshot) : a.enabled;
    const wire=p?{...event,payload:project(p,a)}:event;
    const h=p?0:this.notices.get(event);
    if(h===undefined || this.failed)throw Error('Missing notification');
    const r=await this.sign({events:[wire],bootId:host.streamBoot},id,h);
    if(session.ack!==a)return {reset:true};
    session.sent={enabled,seq:event.seq,token:r.delta.token,stamp:p?.stamp??a.stamp,index:p?(enabled?index(p.snapshot!):new Map()):a.index};
    return r;
  }
  valid(id: unknown) {
    return typeof id==='string' && !!this.session(id) && !this.failed;
  }
  original(args: Record<string,unknown>,type:string) {
    const {ed,ack,...payload}=args;
    const session=this.session(String(ed));
    if (type==='navigate' && (!session || !this.accept(session,String(ack))?.enabled)) {
      // Without an acknowledged linear baseline request the legacy full reply.
      delete payload.knownTreeRev;
    }
    return payload;
  }
  hasReceipt(id: string,requestId: string) {
    return !!this.journal.read(JSON.stringify([id,requestId]));
  }
  async reply(type:string, requestId:string, args:Record<string,unknown>, r:GoRpcResponse, memoryNavigation=false) {
    const p=r.payload as Payload;
    if(this.failed)throw Error('Outbox unavailable');
    if(type==='sync' && args?.evalDelta===1 && r.ok && p?.snapshot && safe(p.seq!)){
      const id=crypto.randomUUID();
      const msg=await this.sign(r,id,this.journal.head());
      const enabled=linear(p.snapshot);
      if(this.sessions.size>=8)this.sessions.delete(this.sessions.keys().next().value!);
      this.sessions.set(id,{sent:{enabled,stamp:p.stamp,seq:p.seq!,index:enabled?index(p.snapshot):new Map(),token:msg.delta.token},touched:Date.now()});
      return msg;
    }
    const id=args?.ed;
    if(typeof id!=='string')return r;
    const s=this.session(id);
    const receipt={requestId,ok:r.ok,error:r.error?.code,stamp:p?.stamp,type};
    // Preserve the first terminal, even after session eviction or a duplicate POST.
    if (!memoryNavigation && r.error?.code!=='DUPLICATE_REQUEST' && !this.hasReceipt(id,requestId)) {
      try { this.journal.put(JSON.stringify([id,requestId]),receipt); }
      catch { this.failed=true; throw Error('Outbox unavailable'); }
    }
    const a=s && this.accept(s,String(args.ack));
    if(type==='navigate' && a?.enabled && r.ok && p.snapshotWithoutTree){
      return this.sign({...r,payload:project(p,a)},id,0);
    }
    return this.sign(r,id,0);
  }
}

type View = { meta: Meta; stamp: Stamp; snapshot: Snap; seq: number; hash: string };
async function verify(raw: Packet,id?:string){
  const {delta,...body}=raw;
  check(delta && (!id||delta.sid===id) && safe(delta.head));
  check(delta.token===await digest([delta.sid,delta.head,body]));
  return delta;
}
function validate(s:Snap,stamp:Stamp){
  check(s.tree && s.version===stamp.rev && safe(stamp.rev) && safe(stamp.treeRev) && safe(stamp.docEpoch) && stamp.bootId);
  let n:Tree|undefined=s.tree;
  const path=(s as Snap & {path:string[]}).path;
  check(path.length && path.length<=s.line.length && s.currentId===path.at(-1));
  for(let i=0;i<s.line.length;i++){
    const row=s.line[i];
    check(n && n.id===row.id && (i>=path.length||path[i]===row.id));
    n=n.children.find(x=>x.id===s.line[i+1]?.id);
  }
}
async function inflate(p:Payload,v:View){
  const patch=p.evalPatch;
  check(patch && patch.token===v.meta.token && patch.baseRev===v.stamp.rev &&
    same(v.stamp,p.stamp) && p.stamp.rev>=v.stamp.rev && p.snapshot);
  check(linear(v.snapshot) && v.hash===await digest([v.stamp,v.snapshot]));
  const changes=new Map(patch.ops.map(op=>[op.nodeId,op]));
  check(changes.size===patch.ops.length && p.snapshot.line.length===v.snapshot.line.length);
  const line=p.snapshot.line.map((row,i)=>{
    const old=v.snapshot.line[i];
    check(old.id===row.id && !row.evaluation);
    const op=changes.get(row.id);
    if(!op)return old.evaluation?{...row,evaluation:old.evaluation,evaluationRev:old.evaluationRev}:row;
    changes.delete(row.id);
    check((old.evaluationRev??0)===op.prior && safe(op.version));
    if(op.op==='put'){
      check(op.version>op.prior && op.value);
      return {...row,evaluation:op.value,evaluationRev:op.version};
    }
    check((op.op==='delete'||op.op==='invalidate') && op.prior>0);
    return row;
  });
  check(!changes.size);
  const current=line.find(r=>r.id===p.snapshot!.currentId);
  check(current);
  const s={...p.snapshot,line,tree:v.snapshot.tree,...(current.evaluation?{evaluation:current.evaluation}:{})};
  validate(s,p.stamp);
  const {evalPatch,...rest}=p;
  return {...rest,snapshot:s};
}

export class EvalReceiver {
  view?: View;
  private notice?: number;
  constructor(private read:(q:string)=>Promise<Packet & {notice?:GoRpcEvent}>,
    private deliver:(e:GoRpcEvent)=>void) {}
  async sync(raw:Packet){
    if(!raw.delta && !this.view)return;
    const meta=await verify(raw);
    const p=raw.payload as Payload;
    check(p.snapshot && safe(p.seq!));
    validate(p.snapshot,p.stamp);
    const hash=await digest([p.stamp,p.snapshot]);
    if(this.notice===undefined)this.notice=meta.head;
    check(meta.head>=this.notice);
    while(this.notice<meta.head){
      const i:number=this.notice+1;
      const record=await this.read('?ed='+meta.sid+'&notice='+i);
      const m=await verify(record,meta.sid);
      check(record.notice && m.head===i);
      this.deliver(record.notice);
      this.notice=i;
    }
    this.view={meta,stamp:p.stamp,snapshot:p.snapshot,seq:p.seq!,hash};
  }
  async event(raw:Packet){
    const v=this.view;
    check(v && raw.events?.length===1);
    const m=await verify(raw,v.meta.sid),e=raw.events[0];
    check(e.bootId===v.stamp.bootId && e.seq===v.seq+1);
    let next={...v,meta:m,seq:e.seq};
    if(e.type==='snapshot'){
      const p=e.payload as Payload;
      const f=p.evalPatch?await inflate(p,v):p;
      check(f.snapshot && f.stamp.bootId===e.bootId && f.stamp.docEpoch===e.docEpoch);
      validate(f.snapshot,f.stamp);
      check(f.stamp.docEpoch>v.stamp.docEpoch ||
        (f.stamp.docEpoch===v.stamp.docEpoch && f.stamp.rev>v.stamp.rev));
      next={...next,snapshot:f.snapshot,stamp:f.stamp,hash:await digest([f.stamp,f.snapshot])};
      e.payload=f;
    } else {
      check(this.notice!==undefined && m.head===this.notice+1);
    }
    return ()=>{
      check(this.view===v);
      if(e.type!=='snapshot'){this.deliver(e);this.notice=m.head;}
      this.view=next;
    };
  }
  async receipt(v:View,requestId:string){
    const raw=await this.read('?ed='+v.meta.sid+'&receipt='+encodeURIComponent(requestId)) as Packet & {receipt?:{requestId:string}};
    await verify(raw,v.meta.sid);
    check(raw.receipt?.requestId===requestId);
    return raw.receipt;
  }
  async reply(raw:GoRpcResponse & Packet,v:View){
    await verify(raw,v.meta.sid);
    if(raw.ok && (raw.payload as Payload)?.evalPatch)raw.payload=await inflate(raw.payload as Payload,v);
  }
}
