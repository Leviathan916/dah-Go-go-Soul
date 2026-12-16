"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __typeError = (msg) => {
    throw TypeError(msg);
  };
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
  var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
  var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
  var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
  var __privateSet = (obj, member, value, setter) => (__accessCheck(obj, member, "write to private field"), setter ? setter.call(obj, value) : member.set(obj, value), value);

  // plugin-ui/src/navigation.ts
  var LatestNavigation = class {
    constructor(game, thumb, message) {
      this.game = game;
      this.thumb = thumb;
      this.message = message;
      __publicField(this, "timer");
      __publicField(this, "queued");
      __publicField(this, "running", false);
      __publicField(this, "generation", 0);
      __publicField(this, "pointer", false);
      __publicField(this, "due", false);
    }
    get dragging() {
      return this.pointer;
    }
    begin() {
      this.pointer = true;
    }
    jump(turn) {
      const game = this.game();
      if (!game) return;
      const entry = game.getSnapshot().line[turn];
      if (!entry) {
        this.cancel();
        this.message(`\u6CA1\u6709\u7B2C ${turn} \u624B\u53EF\u8DF3\u8F6C`);
        return;
      }
      this.thumb(turn);
      this.enqueue(game, entry.id, turn);
      if (this.timer === void 0 && !this.due) {
        this.timer = setTimeout(() => {
          this.timer = void 0;
          this.due = true;
          void this.drain();
        }, this.pointer ? 48 : 32);
      }
    }
    select(node) {
      const game = this.game();
      if (!game) return;
      this.thumb(null);
      this.enqueue(game, node);
      this.release();
    }
    release() {
      this.pointer = false;
      this.clearTimer();
      if (this.queued) {
        this.due = true;
        void this.drain();
      } else if (!this.running) this.thumb(null);
    }
    cancel(unmount = false) {
      this.generation++;
      this.clearTimer();
      this.pointer = false;
      this.queued = void 0;
      this.due = false;
      if (!unmount) this.thumb(null);
    }
    clearTimer() {
      if (this.timer !== void 0) clearTimeout(this.timer);
      this.timer = void 0;
    }
    enqueue(game, node, turn) {
      const stamp = game.stamp;
      this.queued = {
        game,
        node,
        turn,
        generation: this.generation,
        boot: stamp?.bootId,
        epoch: stamp?.docEpoch,
        tree: stamp?.treeRev
      };
    }
    valid(t) {
      const stamp = t.game.stamp;
      return this.generation === t.generation && this.game() === t.game && t.boot === stamp?.bootId && t.epoch === stamp?.docEpoch && t.tree === stamp?.treeRev;
    }
    async drain() {
      if (this.running || !this.queued || !this.due) return;
      const t = this.queued;
      this.queued = void 0;
      this.due = false;
      if (!this.valid(t) || t.turn !== void 0 && t.game.getSnapshot().line[t.turn]?.id !== t.node) {
        this.cancel();
        return;
      }
      this.running = true;
      let ok = false;
      try {
        ok = t.game.current.id === t.node || await t.game.navigateTo(t.node);
      } finally {
        this.running = false;
        if (this.valid(t) && !this.queued) {
          if (!this.pointer) this.thumb(null);
          if (!ok) this.message("\u7FFB\u8C31\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5");
          else if (t.turn !== void 0) this.message(`\u5DF2\u8DF3\u8F6C\u5230\u7B2C ${t.turn} \u624B`);
        }
        if (this.due) void this.drain();
      }
    }
  };

  // packages/dsh-adapter/src/eval-delta.ts
  function check(value) {
    if (!value) throw Error("Invalid evaluation baseline");
  }
  function safe(n) {
    return Number.isSafeInteger(n) && n >= 0;
  }
  async function digest(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (x) => x.toString(16).padStart(2, "0")).join("");
  }
  function linear(s) {
    if (!s.tree || !s.line.length || s.line.length > 512) return false;
    let n = s.tree;
    for (const row of s.line) {
      if (!n || n.id !== row.id || row.id.length > 64 || n.children.length > 1) return false;
      n = n.children[0];
    }
    return !n;
  }
  function same(a, b) {
    return a.bootId === b.bootId && a.docEpoch === b.docEpoch && a.treeRev === b.treeRev;
  }
  async function verify(raw, id) {
    const { delta, ...body } = raw;
    check(delta && (!id || delta.sid === id) && safe(delta.head));
    check(delta.token === await digest([delta.sid, delta.head, body]));
    return delta;
  }
  function validate(s, stamp) {
    check(s.tree && s.version === stamp.rev && safe(stamp.rev) && safe(stamp.treeRev) && safe(stamp.docEpoch) && stamp.bootId);
    let n = s.tree;
    const path = s.path;
    check(path.length && path.length <= s.line.length && s.currentId === path.at(-1));
    for (let i = 0; i < s.line.length; i++) {
      const row = s.line[i];
      check(n && n.id === row.id && (i >= path.length || path[i] === row.id));
      n = n.children.find((x) => x.id === s.line[i + 1]?.id);
    }
  }
  async function inflate(p, v) {
    const patch = p.evalPatch;
    check(patch && patch.token === v.meta.token && patch.baseRev === v.stamp.rev && same(v.stamp, p.stamp) && p.stamp.rev >= v.stamp.rev && p.snapshot);
    check(linear(v.snapshot) && v.hash === await digest([v.stamp, v.snapshot]));
    const changes = new Map(patch.ops.map((op) => [op.nodeId, op]));
    check(changes.size === patch.ops.length && p.snapshot.line.length === v.snapshot.line.length);
    const line = p.snapshot.line.map((row, i) => {
      const old = v.snapshot.line[i];
      check(old.id === row.id && !row.evaluation);
      const op = changes.get(row.id);
      if (!op) return old.evaluation ? { ...row, evaluation: old.evaluation, evaluationRev: old.evaluationRev } : row;
      changes.delete(row.id);
      check((old.evaluationRev ?? 0) === op.prior && safe(op.version));
      if (op.op === "put") {
        check(op.version > op.prior && op.value);
        return { ...row, evaluation: op.value, evaluationRev: op.version };
      }
      check((op.op === "delete" || op.op === "invalidate") && op.prior > 0);
      return row;
    });
    check(!changes.size);
    const current = line.find((r) => r.id === p.snapshot.currentId);
    check(current);
    const s = { ...p.snapshot, line, tree: v.snapshot.tree, ...current.evaluation ? { evaluation: current.evaluation } : {} };
    validate(s, p.stamp);
    const { evalPatch, ...rest } = p;
    return { ...rest, snapshot: s };
  }
  var EvalReceiver = class {
    constructor(read, deliver) {
      this.read = read;
      this.deliver = deliver;
      __publicField(this, "view");
      __publicField(this, "notice");
    }
    async sync(raw) {
      if (!raw.delta && !this.view) return;
      const meta = await verify(raw);
      const p = raw.payload;
      check(p.snapshot && safe(p.seq));
      validate(p.snapshot, p.stamp);
      const hash = await digest([p.stamp, p.snapshot]);
      if (this.notice === void 0) this.notice = meta.head;
      check(meta.head >= this.notice);
      while (this.notice < meta.head) {
        const i = this.notice + 1;
        const record = await this.read("?ed=" + meta.sid + "&notice=" + i);
        const m = await verify(record, meta.sid);
        check(record.notice && m.head === i);
        this.deliver(record.notice);
        this.notice = i;
      }
      this.view = { meta, stamp: p.stamp, snapshot: p.snapshot, seq: p.seq, hash };
    }
    async event(raw) {
      const v = this.view;
      check(v && raw.events?.length === 1);
      const m = await verify(raw, v.meta.sid), e = raw.events[0];
      check(e.bootId === v.stamp.bootId && e.seq === v.seq + 1);
      let next = { ...v, meta: m, seq: e.seq };
      if (e.type === "snapshot") {
        const p = e.payload;
        const f = p.evalPatch ? await inflate(p, v) : p;
        check(f.snapshot && f.stamp.bootId === e.bootId && f.stamp.docEpoch === e.docEpoch);
        validate(f.snapshot, f.stamp);
        check(f.stamp.docEpoch > v.stamp.docEpoch || f.stamp.docEpoch === v.stamp.docEpoch && f.stamp.rev > v.stamp.rev);
        next = { ...next, snapshot: f.snapshot, stamp: f.stamp, hash: await digest([f.stamp, f.snapshot]) };
        e.payload = f;
      } else {
        check(this.notice !== void 0 && m.head === this.notice + 1);
      }
      return () => {
        check(this.view === v);
        if (e.type !== "snapshot") {
          this.deliver(e);
          this.notice = m.head;
        }
        this.view = next;
      };
    }
    async receipt(v, requestId) {
      const raw = await this.read("?ed=" + v.meta.sid + "&receipt=" + encodeURIComponent(requestId));
      await verify(raw, v.meta.sid);
      check(raw.receipt?.requestId === requestId);
      return raw.receipt;
    }
    async reply(raw, v) {
      await verify(raw, v.meta.sid);
      if (raw.ok && raw.payload?.evalPatch) raw.payload = await inflate(raw.payload, v);
    }
  };

  // packages/dsh-adapter/src/rpc.ts
  function fail(requestId, code2, message, details) {
    return { requestId, ok: false, error: details === void 0 ? { code: code2, message } : { code: code2, message, details } };
  }
  function createHttpTransport(options) {
    const verified = /* @__PURE__ */ new WeakMap();
    const endpoint = options.endpoint;
    const fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
    const pollMs = options.pollMs ?? 250;
    let disposed = false;
    let polling = false;
    let lastSeq = 0;
    let generation = 0;
    let boot;
    let reuse = false;
    const offer = options.eventTree && options.onResync && options.startAfterSync;
    const delta = options.evalDelta && options.onResync && options.startAfterSync ? new EvalReceiver(async (q) => (await fetchImpl(endpoint + q)).json(), (e) => {
      if (!disposed) options.evalDelta.notice(e);
    }) : void 0;
    let recovery = false;
    let attempt = 0;
    const restore = async () => {
      recovery = true;
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "sync",
          requestId: "recover-" + Date.now() + "-" + ++attempt,
          payload: { sinceSeq: 0, boardOnly: true, ...offer && { eventTree: 1 }, ...delta && { evalDelta: 1 } }
        })
      });
      if (!response.ok) throw Error("\u540C\u6B65\u5931\u8D25");
      const reply = await response.json();
      if (disposed) return;
      const p = reply?.payload;
      if (!reply.ok || !Number.isSafeInteger(p?.seq) || p.seq < 0 || boot && !p.stamp?.bootId) throw Error("\u540C\u6B65\u6C34\u4F4D\u65E0\u6548");
      if (delta) await delta.sync(reply);
      if (disposed) return;
      options.onResync(p);
      reuse = !!offer && p.eventTree === 1;
      generation++;
      lastSeq = p.seq;
      boot = p.stamp?.bootId;
      recovery = false;
    };
    let awaitingSync = options.startAfterSync === true;
    const listeners = /* @__PURE__ */ new Set();
    let timer = null;
    const dispatch = (events) => {
      for (const event of events) {
        if (event.seq <= lastSeq) continue;
        lastSeq = event.seq;
        for (const listener of [...listeners]) {
          try {
            listener(event);
          } catch {
          }
        }
      }
    };
    const poll = async () => {
      if (disposed || polling) return;
      polling = true;
      const started = Date.now();
      let hadEvents = false;
      try {
        if (recovery) {
          await restore();
          return;
        }
        const suffix = boot && options.onResync ? "&boot=" + encodeURIComponent(boot) : "";
        const base = reuse ? options.eventTree?.() : void 0;
        const ref = base && boot && base.bootId === boot ? base : void 0;
        const hint = ref ? `&tree1=${ref.docEpoch}.${ref.treeRev}` : "";
        const ed = delta?.view?.meta;
        const requestHint = ed ? `&ed=${ed.sid}&ack=${ed.token}` : hint;
        const response = await fetchImpl(`${endpoint}?since=${lastSeq}${suffix}${requestHint}`);
        if (ed && !response.ok) {
          await restore();
          return;
        }
        if (response.ok) {
          const body = await response.json();
          if (ed && (body.reset || !Array.isArray(body.events))) {
            await restore();
            return;
          }
          const events = Array.isArray(body.events) ? body.events : [];
          if (disposed) return;
          if (options.onResync && (body.bootId && body.bootId !== boot || events.some((event, i) => event.bootId && event.bootId !== boot || event.seq !== lastSeq + 1 + i))) {
            await restore();
            return;
          }
          if (ed && recovery) {
            await restore();
            return;
          }
          if (ed && events.length) {
            try {
              const commit = await delta.event(body);
              if (disposed) return;
              commit();
            } catch {
              await restore();
              return;
            }
          }
          for (const event of events) {
            const p = event.payload;
            if (event.type !== "snapshot" || !reuse && p?.treeRef === void 0) continue;
            if (p?.treeRef === void 0 && p?.snapshot?.tree) continue;
            let full;
            if (ref && body.bootId === boot && event.bootId === boot && event.docEpoch === ref.docEpoch && p?.treeRef === 1 && !p.snapshot?.tree) {
              try {
                full = ref.expand(p);
              } catch {
              }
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
        const delay = recovery ? Math.max(250, pollMs) : hadEvents || Date.now() - started >= pollMs ? 0 : pollMs;
        if (!disposed) timer = setTimeout(() => void poll(), delay);
      }
    };
    return {
      async confirmNavigation(receipt, consume) {
        const id = receipt?.requestId;
        const entry = verified.get(receipt);
        if (!entry || disposed) return fail(id, "NOT_VERIFIED", "\u56DE\u6267\u672A\u9A8C\u8BC1");
        const done = entry.processed ?? (entry.processed = Promise.resolve().then(() => consume(receipt)));
        let accepted = false;
        try {
          accepted = await done === true;
        } catch {
        }
        if (!accepted) {
          if (entry.processed === done) delete entry.processed;
          return fail(id, "NOT_PROCESSED", "\u547D\u4EE4\u7ED3\u679C\u672A\u5904\u7406");
        }
        if (disposed) return fail(id, "STALE_CONNECTION", "\u8FDE\u63A5\u5DF2\u66F4\u65B0");
        try {
          const response = await fetchImpl(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "navigationAck", requestId: id, payload: receipt })
          });
          const answer = await response.json();
          if (response.ok && answer.requestId === id && (answer.ok === true && answer.payload?.confirmed === id || answer.ok === false && typeof answer.error?.code === "string")) return answer;
        } catch {
        }
        return fail(id, "ACK_UNKNOWN", "\u786E\u8BA4\u72B6\u6001\u672A\u77E5");
      },
      async call(request) {
        if (request.type === "navigationAck") return fail(request.requestId, "NOT_VERIFIED", "\u5FC5\u987B\u5148\u5904\u7406\u56DE\u6267");
        const token = generation;
        const v = request.type === "sync" || request.type === "navigationReceipt" ? void 0 : delta?.view;
        const payload = v || request.type === "sync" || request.type === "navigate" ? { ...request.payload } : {};
        if (request.type === "sync" && offer) Object.assign(payload, { eventTree: 1 });
        if (request.type === "sync" && delta) Object.assign(payload, { evalDelta: 1 });
        if (v) Object.assign(payload, { ed: v.meta.sid, ack: v.meta.token });
        const navigation = request.type === "navigate" && !!(v || options.onNavigationReceipt || request.requestId.startsWith("@nav/"));
        if (navigation) Object.assign(payload, { reliableNav: 1 });
        const lookup = request.type === "navigationReceipt";
        const command = navigation || lookup ? { ...request.payload } : {};
        const id = request.requestId;
        const commandId = lookup ? command.commandId : id;
        const acceptReceipt = async (answer, read) => {
          const r = read ? answer.payload : answer.navigationReceipt;
          const valid = (x) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
          if (answer.ok !== true || answer.requestId !== id || !r || r.status !== "COMMITTED" || r.ok !== true || typeof commandId !== "string" || !commandId || r.requestId !== commandId || typeof r.bootId !== "string" || !r.bootId || r.bootId !== command.bootId || !valid(r.docEpoch) || r.docEpoch !== command.docEpoch || typeof r.nodeId !== "string" || !r.nodeId || r.nodeId !== command.nodeId || !valid(r.rev) || !valid(r.treeRev)) return false;
          const { expectedTreeRev, expectedRev } = command;
          if (expectedTreeRev !== void 0 && expectedTreeRev !== r.treeRev) return false;
          const extended = commandId.startsWith("@nav/e1/");
          const fromNode = command.fromNode;
          if (extended) {
            if (!options.navigationKey || command.evalFence !== 1 || typeof fromNode !== "string" || !fromNode || !valid(expectedTreeRev) || !valid(expectedRev) || command.knownTreeRev !== expectedTreeRev || !valid(r.fence) || !valid(r.before) || r.fence > expectedRev || r.before < expectedRev || r.rev !== r.before + Number(fromNode !== r.nodeId) || typeof r.proof !== "string") return false;
            Object.freeze(r);
          } else if (command.evalFence !== void 0 || r.proof !== void 0 || expectedRev !== void 0 && (!valid(expectedRev) || r.rev !== expectedRev && r.rev !== expectedRev + 1)) return false;
          const p = answer.payload;
          if (read || p?.replay === true || p?.superseded === true) {
            if (answer.navigationVersion?.rev !== r.rev || answer.navigationVersion.treeRev !== r.treeRev || !read && (p.snapshot || p.snapshotWithoutTree || p.stamp)) return false;
          } else {
            const snap = p?.snapshot ?? p?.snapshotWithoutTree;
            if (!snap || p.snapshot && p.snapshotWithoutTree || snap.version !== r.rev || snap.currentId !== r.nodeId || p.stamp?.bootId !== r.bootId || p.stamp.docEpoch !== r.docEpoch || p.stamp.rev !== r.rev || p.stamp.treeRev !== r.treeRev) return false;
          }
          try {
            const bytes = new TextEncoder().encode(JSON.stringify([
              ...extended ? ["navigate/3", commandId, fromNode] : commandId.startsWith("@nav/") ? ["navigate/2", commandId] : ["navigate/1"],
              r.bootId,
              r.docEpoch,
              expectedTreeRev ?? null,
              expectedRev ?? null,
              r.nodeId
            ]));
            if (extended) {
              const data = new TextEncoder().encode(JSON.stringify(["nav-proof/1", r.binding, r.fence, r.before, r.rev]));
              const sig = Uint8Array.from(atob(r.proof), (c) => c.charCodeAt(0));
              if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await options.navigationKey, sig, data)) return false;
            }
            const digest2 = await crypto.subtle.digest("SHA-256", bytes);
            if (r.binding !== Array.from(new Uint8Array(digest2), (b) => b.toString(16).padStart(2, "0")).join("")) return false;
          } catch {
            return false;
          }
          if (disposed || token !== generation) return false;
          if (commandId.startsWith("@nav/")) verified.set(Object.freeze(r), {});
          if (lookup) return true;
          const notify = options.onNavigationReceipt ?? options.evalDelta?.receipt;
          if (!disposed && notify) {
            try {
              notify(r);
            } catch {
            }
          }
          return true;
        };
        const missing = async () => {
          if (navigation) {
            if (v) recovery = true;
            try {
              const res = await fetchImpl(endpoint, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  type: "navigationReceipt",
                  requestId: id,
                  payload: { ...command, commandId: id }
                })
              });
              const result = await res.json();
              if (res.ok && result.ok && await acceptReceipt(result, true)) {
                return {
                  ...fail(request.requestId, "RESULT_LOST", "\u5BFC\u822A\u5DF2\u63D0\u4EA4\uFF0C\u8BF7\u540C\u6B65\u68CB\u5C40"),
                  navigationReceipt: result.payload
                };
              }
            } catch {
            }
            return fail(request.requestId, "OUTCOME_UNKNOWN", "\u5BFC\u822A\u7ED3\u679C\u672A\u77E5\uFF0C\u8BF7\u52FF\u81EA\u52A8\u91CD\u8BD5");
          }
          recovery = true;
          try {
            const receipt = await delta.receipt(v, request.requestId);
            if (!disposed) options.evalDelta.receipt(receipt);
            return fail(request.requestId, "RESULT_LOST", "\u5DF2\u6838\u5BF9\u547D\u4EE4\u72B6\u6001\uFF0C\u672A\u53D6\u5F97\u7ED3\u679C");
          } catch {
            return fail(request.requestId, "OUTCOME_UNKNOWN", "\u672A\u786E\u8BA4\u547D\u4EE4\u7ED3\u679C\uFF0C\u8BF7\u52FF\u81EA\u52A8\u91CD\u8BD5");
          }
        };
        let response;
        let reply;
        try {
          response = await fetchImpl(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(v || navigation || request.type === "sync" && (offer || delta) ? { ...request, payload } : request)
          });
          if (!response.ok) {
            if (v || navigation) return missing();
            return fail(request.requestId, "HTTP_ERROR", `HTTP ${response.status}`);
          }
          reply = await response.json();
        } catch (error) {
          if (v || navigation) return missing();
          throw error;
        }
        if (v && !disposed) {
          try {
            await delta.reply(reply, v);
            if (request.type !== "cancel" && reply.requestId !== request.requestId) return missing();
            if (!navigation) options.evalDelta.receipt({ requestId: request.requestId, ok: reply.ok, error: reply.error?.code });
          } catch {
            return missing();
          }
        }
        if (navigation || lookup) {
          if (!reply || reply.requestId !== id || typeof reply.ok !== "boolean" || !reply.ok && (reply.navigationReceipt || reply.payload) || reply.ok && !await acceptReceipt(reply, lookup)) {
            if (navigation && !disposed && token === generation) return missing();
            return fail(id, "OUTCOME_UNKNOWN", "\u5BFC\u822A\u56DE\u6267\u6821\u9A8C\u5931\u8D25");
          }
        }
        if (disposed || token !== generation) return fail(request.requestId, "STALE_CONNECTION", "\u8FDE\u63A5\u5DF2\u66F4\u65B0");
        if (awaitingSync && !disposed && request.type === "sync" && reply.ok) {
          if (delta) await delta.sync(reply);
          const cursor = reply.payload?.seq;
          if (typeof cursor === "number" && Number.isSafeInteger(cursor) && cursor >= 0) lastSeq = cursor;
          boot = reply.payload?.stamp?.bootId;
          reuse = !!offer && reply.payload?.eventTree === 1;
          awaitingSync = false;
          if (listeners.size) timer = setTimeout(() => void poll(), 0);
        }
        return reply;
      },
      subscribe(listener) {
        listeners.add(listener);
        if (!timer && !disposed && !awaitingSync) void poll();
        return () => {
          listeners.delete(listener);
        };
      },
      close() {
        disposed = true;
        if (timer) clearTimeout(timer);
        timer = null;
        listeners.clear();
      }
    };
  }

  // plugin-ui/src/reliable-navigation.ts
  var HEADER = "x-gosoul-navigation";
  var REJECTED = /* @__PURE__ */ new Set(["STALE_DOCUMENT", "NOT_FOUND", "NAVIGATION_BUSY", "WINDOW_FULL", "SEQUENCE_GAP", "PAGE_BUSY", "BAD_REQUEST", "SPACE_CLOSED"]);
  var ReliableNavigation = class {
    constructor(options, grantEndpoint, report) {
      this.grantEndpoint = grantEndpoint;
      this.report = report;
      __publicField(this, "transport");
      __publicField(this, "options");
      __publicField(this, "fetchImpl");
      __publicField(this, "grant");
      __publicField(this, "pending");
      __publicField(this, "seq", 0);
      __publicField(this, "readSeq", 0);
      __publicField(this, "lastUse", 0);
      __publicField(this, "busy", false);
      __publicField(this, "closed", false);
      __publicField(this, "negotiated", false);
      __publicField(this, "legacy", false);
      __publicField(this, "recoverySync", false);
      this.fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
      this.options = { ...options, fetchImpl: (input, init) => {
        if (this.grant && init?.method === "POST") {
          const headers = new Headers(init.headers);
          headers.set(HEADER, this.grant.token);
          return this.fetchImpl(input, { ...init, headers, redirect: "error" });
        }
        return this.fetchImpl(input, init);
      } };
      this.transport = createHttpTransport(this.options);
    }
    async seal(grant) {
      try {
        await this.fetchImpl(this.grantEndpoint, { method: "DELETE", headers: { [HEADER]: grant.token }, keepalive: true, redirect: "error" });
      } catch {
      }
    }
    async release() {
      const grant = this.grant;
      this.grant = void 0;
      this.options.navigationKey = void 0;
      if (grant) await this.seal(grant);
    }
    async syncAfterRecovery(game) {
      const read = await this.transport.call({ requestId: `nav-recovery-${crypto.randomUUID()}`, type: "snapshot" });
      const data = read.payload;
      if (this.closed || !read.ok || !data?.stamp || !data.snapshot?.tree || data.replacing || data.snapshot.version !== data.stamp.rev || data.stamp.bootId !== game.stamp?.bootId) {
        throw Error("\u9875\u9762\u6062\u590D\u540E\u5C1A\u672A\u540C\u6B65\uFF0C\u8BF7\u91CD\u8BD5");
      }
      game.adoptSnapshot(data);
      const at = game.stamp;
      if (!at || at.bootId !== data.stamp.bootId || game.getSnapshot().version !== at.rev || !(at.docEpoch > data.stamp.docEpoch || at.docEpoch === data.stamp.docEpoch && (at.rev > data.stamp.rev || at.rev === data.stamp.rev && at.treeRev === data.stamp.treeRev && game.current.id === data.snapshot.currentId))) throw Error("\u9875\u9762\u6062\u590D\u540E\u5C1A\u672A\u540C\u6B65\uFF0C\u8BF7\u91CD\u8BD5");
      this.recoverySync = false;
      this.report("\u5DF2\u91CD\u65B0\u8BFB\u53D6\u6743\u5A01\u68CB\u5C40\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u5BFC\u822A\u4F4D\u7F6E");
    }
    async open(game) {
      const stamp = game.stamp;
      if (!stamp?.bootId || stamp.treeRev === void 0) return this.negotiated ? false : void 0;
      if (!Number.isSafeInteger(stamp.rev) || !Number.isSafeInteger(stamp.treeRev)) return false;
      if (this.legacy && !this.negotiated) return void 0;
      if (this.grant && this.grant.bootId === stamp.bootId && Date.now() - this.lastUse < this.grant.idleMs / 2) return true;
      if (this.grant) await this.release();
      if (this.closed) return false;
      const response = await this.fetchImpl(this.grantEndpoint, { method: "POST", headers: { "x-gosoul-navigation-open": "1" }, cache: "no-store", redirect: "error" });
      if (response.status === 404 && !this.negotiated) {
        this.legacy = true;
        return void 0;
      }
      if (response.status === 409) {
        this.negotiated = true;
        const pressure = await response.json().catch(() => void 0);
        if (pressure?.reapTerminated === true) {
          if (this.closed) return false;
          this.recoverySync = true;
          const reaped = await this.fetchImpl(this.grantEndpoint, {
            method: "POST",
            headers: { "x-gosoul-navigation-reap": stamp.bootId },
            cache: "no-store",
            redirect: "error"
          });
          if (!reaped.ok) throw Error(`\u5DF2\u7EC8\u6B62\u9875\u9762\u56DE\u6536\u672A\u5B8C\u6210\uFF08HTTP ${reaped.status}\uFF09\uFF0C\u8BF7\u91CD\u65B0\u540C\u6B65`);
          await this.syncAfterRecovery(game);
          return false;
        }
        if (this.closed || typeof globalThis.confirm !== "function" || !globalThis.confirm("\u5BFC\u822A\u9875\u9762\u5DF2\u6EE1\u3002\u662F\u5426\u653E\u5F03\u5F53\u524D DSH \u8EAB\u4EFD\u4E0B\u7A7A\u95F2\u81F3\u5C1115\u5206\u949F\u3001\u53EF\u5B89\u5168\u91CA\u653E\u9875\u9762\u7684\u672A\u786E\u8BA4\u5BFC\u822A\u56DE\u6267\uFF08DSH \u5171\u4EAB\u6D4F\u89C8\u5668 owner \u7684\u5176\u4ED6\u9875\u9762\u4E5F\u53EF\u80FD\u53D7\u5F71\u54CD\uFF09\uFF1F\u65E7\u5BFC\u822A\u4E0D\u91CD\u53D1\uFF0C\u68CB\u5C40\u4E0D\u56DE\u6EDA\uFF1B\u6062\u590D\u540E\u8BF7\u91CD\u65B0\u9009\u62E9\u3002")) {
          this.report("\u5BFC\u822A\u9875\u9762\u5BB9\u91CF\u5DF2\u6EE1\uFF0C\u672A\u653E\u5F03\u4EFB\u4F55\u56DE\u6267");
          return false;
        }
        if (this.closed) return false;
        this.recoverySync = true;
        const recovered = await this.fetchImpl(this.grantEndpoint, {
          method: "POST",
          headers: { "x-gosoul-navigation-recover": stamp.bootId },
          cache: "no-store",
          redirect: "error"
        });
        if (!recovered.ok) throw Error(`\u9875\u9762\u6062\u590D\u672A\u5B8C\u6210\uFF08HTTP ${recovered.status}\uFF09\uFF0C\u8BF7\u91CD\u65B0\u540C\u6B65`);
        await this.syncAfterRecovery(game);
        return false;
      }
      if (!response.ok) throw Error(`\u53EF\u9760\u5BFC\u822A\u521D\u59CB\u5316\u5931\u8D25\uFF08HTTP ${response.status}\uFF09`);
      const g = await response.json();
      if (!g || typeof g.token !== "string" || !/^[0-9a-f]{64}$/.test(g.token) || typeof g.prefix !== "string" || typeof g.bootId !== "string" || !g.prefix.startsWith(`@nav/e1/${g.bootId}/`) || !Number.isSafeInteger(g.idleMs) || g.idleMs <= 0 || !g.publicKey) throw Error("\u65E0\u6548\u5BFC\u822A\u6388\u6743");
      this.negotiated = true;
      if (this.closed || g.bootId !== stamp.bootId || game.stamp?.bootId !== g.bootId) {
        await this.seal(g);
        return false;
      }
      try {
        const key = await crypto.subtle.importKey("jwk", g.publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        if (this.closed || game.stamp?.bootId !== g.bootId) {
          await this.seal(g);
          return false;
        }
        this.options.navigationKey = Promise.resolve(key);
      } catch (e) {
        await this.seal(g);
        throw e;
      }
      this.grant = g;
      this.seq = 0;
      this.lastUse = Date.now();
      return true;
    }
    target(game, r) {
      const at = game.stamp;
      return !!at && at.bootId === r.bootId && at.docEpoch === r.docEpoch && at.rev >= r.rev && game.getSnapshot().version === at.rev && game.current.id === r.nodeId;
    }
    covers(game, r) {
      const at = game.stamp;
      return !!at && at.bootId === r.bootId && game.getSnapshot().version === at.rev && (at.docEpoch > r.docEpoch || at.docEpoch === r.docEpoch && (at.rev > r.rev || at.rev === r.rev && at.treeRev === r.treeRev && game.current.id === r.nodeId));
    }
    async settle(game, p, reply, tree) {
      if (this.closed) return false;
      if (!p.receipt) {
        p.receipt = reply?.navigationReceipt;
        if (!p.receipt) {
          const read = await this.transport.call({
            requestId: `${p.id}/read/${++this.readSeq}`,
            type: "navigationReceipt",
            payload: { ...p.payload, commandId: p.id }
          });
          if (read.ok) p.receipt = read.payload;
        }
      }
      const r = p.receipt;
      if (!r || this.closed) {
        this.report("\u5BFC\u822A\u7ED3\u679C\u672A\u77E5\uFF1B\u53EA\u5141\u8BB8\u67E5\u8BE2\uFF0C\u4E0D\u81EA\u52A8\u91CD\u53D1");
        return false;
      }
      if (!p.consumed) {
        const data = reply?.ok ? reply.payload : void 0;
        const snapshot = data?.snapshot ?? (data?.snapshotWithoutTree && tree ? { ...data.snapshotWithoutTree, tree } : void 0);
        if (snapshot && data?.stamp && data.stamp.bootId === r.bootId && data.stamp.docEpoch === r.docEpoch && data.stamp.rev === r.rev && data.stamp.treeRev === r.treeRev && snapshot.currentId === r.nodeId) {
          game.adoptSnapshot({ ...data, snapshot });
        }
        if (!this.covers(game, r)) {
          const read = await this.transport.call({ requestId: `${p.id}/state/${++this.readSeq}`, type: "snapshot" });
          if (read.ok && !this.closed) game.adoptSnapshot(read.payload);
        }
      }
      const consume = (actual) => {
        if (this.closed || actual !== r || !Object.isFrozen(r) || r.requestId !== p.id || !this.covers(game, r)) return false;
        p.consumed = true;
        return true;
      };
      let ack = await this.transport.confirmNavigation(r, consume);
      if (!this.closed && ack.error?.code === "ACK_UNKNOWN") ack = await this.transport.confirmNavigation(r, consume);
      if (!this.closed && p.consumed && (ack.ok || ack.error?.code === "RETIRED")) {
        this.pending = void 0;
        return this.target(game, r);
      }
      if (!this.closed) this.report("\u5BFC\u822A\u786E\u8BA4\u672A\u5B8C\u6210\uFF1B\u4FDD\u7559\u539F\u56DE\u6267\uFF0C\u4E0B\u4E00\u6B21\u64CD\u4F5C\u5148\u67E5\u8BE2\u6216\u786E\u8BA4");
      return false;
    }
    async navigate(game, node) {
      if (this.closed || this.busy) return false;
      this.busy = true;
      try {
        if (this.recoverySync) {
          await this.syncAfterRecovery(game);
          return false;
        }
        if (this.pending) {
          if (this.grant?.bootId !== game.stamp?.bootId) {
            this.pending = void 0;
            await this.release();
            this.report("\u5BBF\u4E3B\u5DF2\u91CD\u542F\uFF0C\u65E7\u5BFC\u822A\u7ED3\u679C\u672A\u77E5\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9");
            return false;
          }
          this.lastUse = Date.now();
          await this.settle(game, this.pending);
          return false;
        }
        const before = game.stamp;
        const ready = await this.open(game);
        if (this.closed) return false;
        const s = game.stamp;
        if (ready === void 0 && !before && !s) return void 0;
        if (!before || !s || s.bootId !== before.bootId || s.docEpoch !== before.docEpoch || s.treeRev !== before.treeRev) return false;
        if (ready !== true) return ready;
        if (!this.grant || this.grant.bootId !== s.bootId || !Number.isSafeInteger(s.treeRev) || !Number.isSafeInteger(s.rev)) return false;
        const tree = game.getSnapshot().tree;
        const p = { id: this.grant.prefix + ++this.seq, payload: {
          nodeId: node,
          bootId: s.bootId,
          docEpoch: s.docEpoch,
          knownTreeRev: s.treeRev,
          expectedTreeRev: s.treeRev,
          expectedRev: s.rev,
          evalFence: 1,
          fromNode: game.current.id
        } };
        this.pending = p;
        this.lastUse = Date.now();
        const reply = await this.transport.call({ requestId: p.id, type: "navigate", payload: p.payload });
        if (this.closed) return false;
        if (!reply.ok && !reply.navigationReceipt && REJECTED.has(reply.error?.code ?? "")) {
          this.pending = void 0;
          await this.release();
          this.report(reply.error?.message ?? "\u5BFC\u822A\u88AB\u62D2\u7EDD");
          return false;
        }
        return await this.settle(game, p, reply, tree);
      } catch (e) {
        if (!this.closed) this.report(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        this.busy = false;
      }
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.transport.close?.();
      const g = this.grant;
      if (g) void this.seal(g);
    }
  };

  // packages/board-ui/src/geometry.ts
  var CELL = 32;
  var MARGIN = 30;
  var px = (i) => MARGIN + i * CELL;
  var boardPixels = (size) => ({
    w: (size.w - 1) * CELL + 2 * MARGIN,
    h: (size.h - 1) * CELL + 2 * MARGIN
  });
  var escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  function starPoints(size) {
    if (size.w === 9 && size.h === 9) return [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 6 }, { x: 6, y: 6 }];
    const table = { 19: [3, 9, 15], 13: [3, 6, 9] };
    const pts = size.w === size.h ? table[size.w] ?? [] : [];
    return pts.flatMap((x) => pts.map((y) => ({ x, y })));
  }

  // packages/core/src/types.ts
  var opposite = (c) => c === "B" ? "W" : "B";
  var samePoint = (a, b) => a === b || !!a && !!b && a.x === b.x && a.y === b.y;
  function defaultInfo(partial = {}) {
    return {
      size: { w: 19, h: 19 },
      komi: 7.5,
      handicap: 0,
      rules: "chinese",
      playerBlack: "",
      playerWhite: "",
      rankBlack: "",
      rankWhite: "",
      result: "",
      date: "",
      event: "",
      name: "",
      extra: {},
      ...partial
    };
  }

  // packages/core/src/coords.ts
  var SGF_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  var GTP_COLUMNS = "ABCDEFGHJKLMNOPQRSTUVWXYZ";
  function inBounds(p, size) {
    return Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < size.w && p.y < size.h;
  }
  function pointToSgf(p) {
    return p ? SGF_ALPHABET[p.x] + SGF_ALPHABET[p.y] : "";
  }
  function sgfToPoint(s, size) {
    if (s === "") return null;
    if (s.length !== 2) return void 0;
    if (s === "tt" && size.w <= 19 && size.h <= 19) return null;
    const p = { x: SGF_ALPHABET.indexOf(s[0]), y: SGF_ALPHABET.indexOf(s[1]) };
    return inBounds(p, size) ? p : void 0;
  }
  function pointToGtp(p, size) {
    return p ? `${GTP_COLUMNS[p.x]}${size.h - p.y}` : "pass";
  }
  function expandPointList(values, size) {
    const out = [];
    for (const v of values) {
      const [a, b] = v.split(":");
      const p1 = sgfToPoint(a ?? "", size);
      if (!p1) continue;
      const p2 = b === void 0 ? void 0 : sgfToPoint(b, size);
      if (!p2) {
        out.push(p1);
        continue;
      }
      for (let y = Math.min(p1.y, p2.y); y <= Math.max(p1.y, p2.y); y++)
        for (let x = Math.min(p1.x, p2.x); x <= Math.max(p1.x, p2.x); x++) out.push({ x, y });
    }
    return out;
  }

  // packages/core/src/rules.ts
  var EMPTY = 0;
  var BLACK = 1;
  var WHITE = 2;
  var code = (c) => c === "B" ? BLACK : WHITE;
  function emptyPosition(size, next = "B") {
    const n = size.w * size.h;
    return {
      w: size.w,
      h: size.h,
      cells: new Uint8Array(n),
      order: new Uint16Array(n),
      ko: -1,
      captures: { B: 0, W: 0 },
      moveNumber: 0,
      last: null,
      next
    };
  }
  function clonePosition(p) {
    return { ...p, cells: p.cells.slice(), order: p.order.slice(), captures: { ...p.captures } };
  }
  function neighbors(pos, i) {
    const x = i % pos.w, y = i / pos.w | 0, out = [];
    if (x > 0) out.push(i - 1);
    if (x < pos.w - 1) out.push(i + 1);
    if (y > 0) out.push(i - pos.w);
    if (y < pos.h - 1) out.push(i + pos.w);
    return out;
  }
  function groupAt(pos, start) {
    const color = pos.cells[start];
    const stones = [start], seen = new Set(stones), libs = /* @__PURE__ */ new Set();
    for (let k = 0; k < stones.length; k++) {
      for (const n of neighbors(pos, stones[k])) {
        const c = pos.cells[n];
        if (c === EMPTY) libs.add(n);
        else if (c === color && !seen.has(n)) {
          seen.add(n);
          stones.push(n);
        }
      }
    }
    return { stones, liberties: [...libs] };
  }
  function playMove(pos, move, opts = {}) {
    const next = clonePosition(pos);
    next.moveNumber = pos.moveNumber + 1;
    next.last = move;
    next.next = opposite(move.color);
    next.ko = -1;
    if (!move.point) return { ok: true, pos: next, captured: 0 };
    const { x, y } = move.point;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= pos.w || y >= pos.h)
      return { ok: false, reason: "out-of-bounds" };
    const i = y * pos.w + x;
    if (!opts.force) {
      if (pos.cells[i] !== EMPTY) return { ok: false, reason: "occupied" };
      if (i === pos.ko && move.color === pos.next) return { ok: false, reason: "ko" };
    }
    const foe = code(opposite(move.color));
    next.cells[i] = code(move.color);
    next.order[i] = next.moveNumber;
    const captured = [];
    const checked = /* @__PURE__ */ new Set();
    for (const n of neighbors(next, i)) {
      if (next.cells[n] !== foe || checked.has(n)) continue;
      const g = groupAt(next, n);
      g.stones.forEach((s) => checked.add(s));
      if (g.liberties.length === 0) captured.push(...g.stones);
    }
    for (const s of captured) {
      next.cells[s] = EMPTY;
      next.order[s] = 0;
    }
    next.captures[move.color] += captured.length;
    const own = groupAt(next, i);
    if (own.liberties.length === 0) {
      if (!opts.force) return { ok: false, reason: "suicide" };
      for (const s of own.stones) {
        next.cells[s] = EMPTY;
        next.order[s] = 0;
      }
    } else if (captured.length === 1 && own.stones.length === 1 && own.liberties.length === 1) {
      next.ko = captured[0];
    }
    return { ok: true, pos: next, captured: captured.length };
  }
  function applySetup(pos, setup) {
    const next = clonePosition(pos);
    const put = (pts, v) => {
      for (const p of pts) {
        if (p.x < 0 || p.y < 0 || p.x >= pos.w || p.y >= pos.h) continue;
        next.cells[p.y * pos.w + p.x] = v;
        next.order[p.y * pos.w + p.x] = 0;
      }
    };
    put(setup.B, BLACK);
    put(setup.W, WHITE);
    put(setup.E, EMPTY);
    next.ko = -1;
    return next;
  }
  function handicapPoints(size, n) {
    if (size.w !== size.h || n < 2 || size.w < 7) return [];
    const s = size.w, off = s >= 13 ? 3 : 2, lo = off, hi = s - 1 - off, mid = (s - 1) / 2;
    const odd = s % 2 === 1;
    const max = odd ? s >= 13 ? 9 : 5 : 4;
    if (n > max) return [];
    const P = (x, y) => ({ x, y });
    const corners = [P(hi, lo), P(lo, hi), P(hi, hi), P(lo, lo)];
    const pts = corners.slice(0, Math.min(n, 4));
    if (n >= 6) pts.push(P(lo, mid), P(hi, mid));
    if (n >= 8) pts.push(P(mid, lo), P(mid, hi));
    if (odd && (n === 5 || n === 7 || n === 9)) pts.push(P(mid, mid));
    return pts;
  }
  function positionGrid(pos) {
    const g = [];
    for (let y = 0; y < pos.h; y++) {
      const row = [];
      for (let x = 0; x < pos.w; x++) {
        const c = pos.cells[y * pos.w + x];
        row.push(c === BLACK ? "B" : c === WHITE ? "W" : null);
      }
      g.push(row);
    }
    return g;
  }
  function positionStones(pos) {
    const out = [];
    for (let i = 0; i < pos.cells.length; i++) {
      const c = pos.cells[i];
      if (c !== EMPTY) out.push({ color: c === BLACK ? "B" : "W", point: { x: i % pos.w, y: i / pos.w | 0 } });
    }
    return out;
  }
  function playFailureMessage(reason) {
    switch (reason) {
      case "occupied":
        return "\u8BE5\u4EA4\u53C9\u70B9\u5DF2\u6709\u68CB\u5B50";
      case "ko":
        return "\u6253\u52AB\u7981\u7740\uFF08\u4E0D\u80FD\u7ACB\u5373\u63D0\u56DE\uFF09";
      case "superko":
        return "\u5168\u5C40\u540C\u5F62\u518D\u73B0\uFF08\u4E2D\u56FD\u89C4\u5219 2002 \u7981\u6B62\uFF09";
      case "suicide":
        return "\u81EA\u6740\u624B\uFF08\u843D\u5B50\u540E\u5DF1\u65B9\u68CB\u4E32\u65E0\u6C14\uFF09";
      case "out-of-bounds":
        return "\u5750\u6807\u8D8A\u754C";
    }
  }
  var SUPPORTED_GO_RULES = [
    { rules: { scoring: "area", ko: "positional", suicide: false, komi: 0 }, kataGo: "chinese" },
    { rules: { scoring: "territory", ko: "simple", suicide: false, komi: 0 }, kataGo: "japanese" },
    { rules: { scoring: "area", ko: "positional", suicide: true, komi: 0 }, kataGo: "tromp-taylor" }
  ];
  var keyOf = (r) => `${r.scoring}/${r.ko}/${r.suicide}`;
  var RULE_MAP = new Map(SUPPORTED_GO_RULES.map((entry) => [keyOf(entry.rules), entry.kataGo]));
  function matchExplicitRule(rawRu) {
    const key = rawRu.trim().toLowerCase().replace(/[\s_（）()]+/g, "");
    if (!key) return null;
    if (key === "cn" || key === "chinese" || key === "zh" || key === "zhongguo" || key === "\u4E2D\u56FD" || key === "\u4E2D\u56FD\u89C4\u5219" || key === "\u4E2D\u56FD\u56F4\u68CB\u89C4\u5219" || key === "\u4E2D\u56FD\u89C4\u52192002" || key === "chinese2002") {
      return { engineRules: "chinese", displayRule: "chinese" };
    }
    if (key === "jp" || key === "japanese" || key === "nihon" || key === "\u65E5\u672C" || key === "\u65E5\u672C\u89C4\u5219" || key === "\u65E5\u97E9" || key === "\u65E5\u97E9\u89C4\u5219") {
      return { engineRules: "japanese", displayRule: "japanese" };
    }
    if (key === "kr" || key === "korean" || key === "hanguk" || key === "\u97E9\u56FD" || key === "\u97E9\u56FD\u89C4\u5219") {
      return { engineRules: "japanese", displayRule: "korean" };
    }
    if (key === "tt" || key === "tromptaylor" || key === "tromp-taylor") {
      return { engineRules: "tromp-taylor", displayRule: "tromp-taylor" };
    }
    return null;
  }
  function resolveGameRules(params) {
    const rawRules = params.rawRules?.trim() ?? "";
    const handicap = Number.isFinite(params.handicap) && params.handicap >= 2 ? Math.floor(params.handicap) : 0;
    const hasExplicitKomi = params.hasExplicitKomi && params.komi !== void 0 && Number.isFinite(params.komi);
    const explicitKomi = hasExplicitKomi ? params.komi : void 0;
    const warnings = [];
    const matched = rawRules ? matchExplicitRule(rawRules) : null;
    if (rawRules && !matched) {
      warnings.push(`\u672A\u80FD\u8BC6\u522B\u89C4\u5219\u300C${rawRules}\u300D\uFF0C\u5DF2\u6309\u68CB\u8C31\u53C2\u6570\u81EA\u52A8\u63A8\u65AD`);
    }
    const nextColor = params.playerToMove ?? params.firstMoveColor ?? (handicap >= 2 ? "W" : "B");
    const isSen = handicap === 0 && explicitKomi === 0 && nextColor === "B";
    const handicapKind = handicap >= 2 ? "handicap" : isSen ? "sen" : "none";
    let engineRules;
    let displayRule;
    let source;
    if (matched) {
      engineRules = matched.engineRules;
      displayRule = matched.displayRule;
      source = "ru";
    } else if (handicap >= 2) {
      engineRules = "chinese";
      displayRule = "chinese";
      source = "handicap";
    } else if (isSen) {
      engineRules = "chinese";
      displayRule = "chinese";
      source = "sen";
    } else if (explicitKomi !== void 0) {
      if (explicitKomi === 7.5) {
        engineRules = "chinese";
        displayRule = "chinese";
      } else {
        engineRules = "japanese";
        displayRule = "japanese";
      }
      source = "km";
    } else {
      engineRules = "chinese";
      displayRule = "chinese";
      source = "fallback";
      warnings.push("\u672A\u80FD\u4ECE\u68CB\u8C31\u5224\u65AD\u89C4\u5219\uFF0C\u5DF2\u4F7F\u7528\u4E2D\u56FD\u9ED8\u8BA4");
    }
    const defaultKomi = handicap >= 2 ? 0 : engineRules === "japanese" ? 6.5 : 7.5;
    const komi = explicitKomi !== void 0 ? explicitKomi : defaultKomi;
    return {
      engineRules,
      komi,
      resolution: {
        source,
        displayRule,
        ...rawRules ? { rawRules } : {},
        hasExplicitKomi,
        handicapKind,
        ...warnings.length ? { warnings } : {}
      }
    };
  }

  // packages/core/src/sgf.ts
  var SgfParseError = class extends Error {
    constructor(message, offset) {
      super(`${message} (offset ${offset})`);
      __publicField(this, "offset");
      this.name = "SgfParseError";
      this.offset = offset;
    }
  };
  var isAlpha = (c) => !!c && (c >= "A" && c <= "Z" || c >= "a" && c <= "z");
  var isSpace = (c) => c === " " || c === "\n" || c === "\r" || c === "	" || c === "\f";
  function parseSgfCollection(text) {
    var _a;
    const src = text.charCodeAt(0) === 65279 ? text.slice(1) : text;
    const n = src.length;
    const roots = [];
    const stack = [];
    let i = 0;
    const closeFrame = () => {
      const f = stack.pop();
      if (stack.length === 0 && f.head) roots.push(f.head);
    };
    while (i < n) {
      const ch = src[i];
      if (ch === "(") {
        stack.push({ head: null, tail: null, anchor: stack.length ? stack[stack.length - 1].tail : null });
        i++;
      } else if (ch === ")") {
        if (stack.length) closeFrame();
        i++;
      } else if (ch === ";") {
        i++;
        if (stack.length === 0) stack.push({ head: null, tail: null, anchor: null });
        const node = { props: {}, children: [] };
        for (; ; ) {
          while (i < n && isSpace(src[i])) i++;
          const c = src[i];
          if (c === void 0 || c === ";" || c === "(" || c === ")") break;
          if (!isAlpha(c)) {
            i++;
            continue;
          }
          let j = i;
          while (j < n && isAlpha(src[j])) j++;
          const id = src.slice(i, j).replace(/[a-z]/g, "");
          i = j;
          const values = [];
          for (; ; ) {
            let k = i;
            while (k < n && isSpace(src[k])) k++;
            if (src[k] !== "[") break;
            i = k + 1;
            let v = "";
            for (; ; ) {
              if (i >= n) throw new SgfParseError("unterminated property value", i);
              const d = src[i];
              if (d === "\\") {
                const e = src[i + 1];
                if (e === void 0) throw new SgfParseError("dangling escape", i);
                if (e === "\n") i += 2;
                else if (e === "\r") i += src[i + 2] === "\n" ? 3 : 2;
                else {
                  v += e;
                  i += 2;
                }
                continue;
              }
              if (d === "]") {
                i++;
                break;
              }
              v += d;
              i++;
            }
            values.push(v);
          }
          if (id) ((_a = node.props)[id] ?? (_a[id] = [])).push(...values);
        }
        const f = stack[stack.length - 1];
        if (f.tail) f.tail.children.push(node);
        else if (f.anchor) f.anchor.children.push(node);
        f.tail = node;
        if (!f.head) f.head = node;
      } else i++;
    }
    while (stack.length) closeFrame();
    if (roots.length === 0) throw new SgfParseError("no game tree found", 0);
    return roots;
  }
  var escapeValue = (v) => v.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
  function propsToString(props) {
    let s = "";
    for (const [k, vs] of Object.entries(props)) {
      if (vs.length) s += k + vs.map((v) => `[${escapeValue(v)}]`).join("");
    }
    return s;
  }
  function serializeRaw(root) {
    const chain = (start) => {
      let out = "";
      let node = start;
      let first = true;
      for (; ; ) {
        out += ";" + propsToString(node.props);
        if (first) {
          out += "\n";
          first = false;
        }
        if (node.children.length === 1) {
          node = node.children[0];
          continue;
        }
        for (const c of node.children) out += "(" + chain(c) + ")";
        return out;
      }
    };
    return "(" + chain(root) + ")\n";
  }

  // packages/core/src/game-tree.ts
  var GameNode = class {
    constructor(id) {
      __publicField(this, "id");
      __publicField(this, "parent", null);
      __publicField(this, "children", []);
      __publicField(this, "move", null);
      __publicField(this, "setup", null);
      /** SGF PL：指定下一手轮到谁 */
      __publicField(this, "playerToMove", null);
      __publicField(this, "comment", "");
      __publicField(this, "name", "");
      __publicField(this, "markers", []);
      /** 未识别属性原样保留 */
      __publicField(this, "extra", {});
      /** 解析阶段即非法的着法（坐标越界等）；原始属性保留在 extra 中，绝不替换成 pass */
      __publicField(this, "invalidMove");
      /** 该节点或祖先含非法着法：局面不可信，禁止用于分析 */
      __publicField(this, "untrustedReason");
      this.id = id;
    }
  };
  var SgfIllegalMoveError = class extends Error {
    constructor(record) {
      super(`\u7B2C ${record.moveNumber} \u624B ${record.color}${record.raw ? `[${record.raw}]` : ""} \u975E\u6CD5\uFF1A${record.message}`);
      __publicField(this, "record");
      this.name = "SgfIllegalMoveError";
      this.record = record;
    }
    get moveNumber() {
      return this.record.moveNumber;
    }
    get reason() {
      return this.record.reason;
    }
    get nodeId() {
      return this.record.nodeId;
    }
  };
  var SgfUntrustedPositionError = class extends Error {
    constructor(nodeId, untrustedReason) {
      super(`\u8282\u70B9 ${nodeId} \u6240\u5728\u5206\u652F\u542B\u975E\u6CD5\u7740\u6CD5\uFF08${untrustedReason}\uFF09\uFF0C\u4E0D\u80FD\u4F5C\u4E3A\u53EF\u4FE1\u5C40\u9762\u5206\u6790`);
      __publicField(this, "nodeId");
      __publicField(this, "untrustedReason");
      this.name = "SgfUntrustedPositionError";
      this.nodeId = nodeId;
      this.untrustedReason = untrustedReason;
    }
  };
  var ROOT_KEYS = /* @__PURE__ */ new Set(["GM", "FF", "CA", "SZ", "KM", "HA", "RU", "PB", "PW", "BR", "WR", "RE", "DT", "EV", "GN", "AP", "ST"]);
  var NODE_KEYS = /* @__PURE__ */ new Set(["B", "W", "AB", "AW", "AE", "PL", "C", "N", "TR", "SQ", "CR", "MA", "LB"]);
  var MARK_KINDS = ["TR", "SQ", "CR", "MA"];
  function parseInfo(props, warnings, firstChildProps) {
    const info = defaultInfo();
    const first = (k) => props[k]?.[0]?.trim() ?? "";
    const sz = first("SZ");
    if (sz) {
      const m = /^(\d+)(?::(\d+))?$/.exec(sz);
      const w = m ? Number(m[1]) : NaN, h = m ? Number(m[2] ?? m[1]) : NaN;
      if (!m || w < 1 || h < 1 || w > 52 || h > 52) throw new SgfParseError(`invalid SZ[${sz}]`, 0);
      info.size = { w, h };
    }
    const ha = Number(first("HA"));
    info.handicap = Number.isFinite(ha) && ha > 0 ? Math.floor(ha) : 0;
    const rawRu = first("RU");
    const km = first("KM");
    const kmNum = Number(km);
    const hasExplicitKomi = km !== "" && Number.isFinite(kmNum) && kmNum >= -100 && kmNum <= 100;
    if (km !== "" && Number.isFinite(kmNum) && !hasExplicitKomi) warnings.push(`ignored out-of-range KM[${km}]`);
    if (km !== "" && !Number.isFinite(Number(km))) warnings.push(`ignored invalid KM[${km}]`);
    const plRaw = first("PL");
    const pl = plRaw === "B" || plRaw === "W" ? plRaw : null;
    const firstMoveColor = props.B ? "B" : props.W ? "W" : firstChildProps?.B ? "B" : firstChildProps?.W ? "W" : void 0;
    const detected = resolveGameRules({
      rawRules: rawRu,
      komi: hasExplicitKomi ? kmNum : void 0,
      hasExplicitKomi,
      handicap: info.handicap,
      firstMoveColor,
      playerToMove: pl
    });
    info.komi = detected.komi;
    info.rules = rawRu || detected.engineRules;
    info.ruleResolution = detected.resolution;
    info.playerBlack = first("PB");
    info.playerWhite = first("PW");
    info.rankBlack = first("BR");
    info.rankWhite = first("WR");
    info.result = first("RE");
    info.date = first("DT");
    info.event = first("EV");
    info.name = first("GN");
    for (const [k, v] of Object.entries(props)) {
      if (!ROOT_KEYS.has(k) && !NODE_KEYS.has(k)) info.extra[k] = v;
    }
    return info;
  }
  function fillNode(node, props, info, warnings, isRoot) {
    const size = info.size;
    for (const color of ["B", "W"]) {
      const v = props[color]?.[0];
      if (v === void 0 || node.move) continue;
      const point = sgfToPoint(v, size);
      if (point === void 0) {
        node.invalidMove = { color, raw: v, reason: "invalid-coordinate", message: `\u5750\u6807 ${v} \u8D85\u51FA ${size.w}x${size.h} \u68CB\u76D8` };
        node.extra[color] = [v];
        warnings.push(`invalid ${color}[${v}]: kept as-is and marked untrusted`);
      } else {
        node.move = { color, point };
      }
    }
    const setup = {
      B: expandPointList(props.AB ?? [], size),
      W: expandPointList(props.AW ?? [], size),
      E: expandPointList(props.AE ?? [], size)
    };
    if (setup.B.length || setup.W.length || setup.E.length) node.setup = setup;
    const pl = props.PL?.[0];
    if (pl === "B" || pl === "W") node.playerToMove = pl;
    node.comment = (props.C ?? []).join("\n");
    node.name = props.N?.[0] ?? "";
    for (const kind of MARK_KINDS)
      for (const point of expandPointList(props[kind] ?? [], size)) node.markers.push({ kind, point });
    for (const lb of props.LB ?? []) {
      const at = lb.indexOf(":");
      if (at < 0) continue;
      const point = sgfToPoint(lb.slice(0, at), size);
      if (point) node.markers.push({ kind: "LB", point, label: lb.slice(at + 1) });
    }
    for (const [k, v] of Object.entries(props)) {
      if (NODE_KEYS.has(k) || isRoot && ROOT_KEYS.has(k)) continue;
      if (isRoot && k in info.extra) continue;
      node.extra[k] = v;
    }
    if (props.B && props.W) node.extra.W = props.W;
  }
  function build(rawRoot, startId = 0) {
    const warnings = [];
    const info = parseInfo(rawRoot.props, warnings, rawRoot.children[0]?.props);
    let counter = startId;
    const mk = () => new GameNode(`n${counter++}`);
    const root = mk();
    fillNode(root, rawRoot.props, info, warnings, true);
    let attachTo = root;
    if (root.move) {
      const first = mk();
      first.move = root.move;
      root.move = null;
      first.parent = root;
      root.children.push(first);
      attachTo = first;
    }
    if (info.handicap >= 2 && !root.setup?.B.length && !root.setup?.W.length) {
      const pts = handicapPoints(info.size, info.handicap);
      if (pts.length) {
        root.setup = { B: pts, W: [], E: [] };
        warnings.push(`HA[${info.handicap}] without AB: placed standard handicap stones`);
        if (info.ruleResolution) {
          const cnMsg = `\u8BA9 ${info.handicap} \u5B50\u672A\u63D0\u4F9B AB \u6446\u5B50\uFF0C\u5DF2\u6309\u6807\u51C6\u661F\u4F4D\u8865\u5168`;
          info.ruleResolution = { ...info.ruleResolution, warnings: [...info.ruleResolution.warnings ?? [], cnMsg] };
        }
      }
    } else if (info.handicap >= 2 && root.setup?.B.length && root.setup.B.length !== info.handicap) {
      const mismatchMsg = `HA[${info.handicap}] \u4E0E AB(${root.setup.B.length} \u5B50) \u6570\u91CF\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u6309\u68CB\u8C31\u5B9E\u9645 AB \u6446\u5B50\u52A0\u8F7D`;
      warnings.push(mismatchMsg);
      if (info.ruleResolution) {
        info.ruleResolution = { ...info.ruleResolution, warnings: [...info.ruleResolution.warnings ?? [], mismatchMsg] };
      }
    }
    const stack = [[rawRoot.children, attachTo]];
    while (stack.length) {
      const [rawChildren, parent] = stack.pop();
      for (const rc of rawChildren) {
        const node = mk();
        fillNode(node, rc.props, info, warnings, false);
        node.parent = parent;
        parent.children.push(node);
        stack.push([rc.children, node]);
      }
    }
    return { root, info, warnings, nextId: counter };
  }
  function parseSgf(text, startId = 0) {
    return build(parseSgfCollection(text)[0], startId);
  }
  function nodeProps(node, info) {
    const p = {};
    const size = info.size;
    if (node.move) p[node.move.color] = [pointToSgf(node.move.point)];
    if (node.playerToMove) p.PL = [node.playerToMove];
    if (node.setup) {
      if (node.setup.B.length) p.AB = node.setup.B.map(pointToSgf);
      if (node.setup.W.length) p.AW = node.setup.W.map(pointToSgf);
      if (node.setup.E.length) p.AE = node.setup.E.map(pointToSgf);
    }
    if (node.name) p.N = [node.name];
    if (node.comment) p.C = [node.comment];
    for (const kind of MARK_KINDS) {
      const pts = node.markers.filter((m) => m.kind === kind && m.point.x < size.w && m.point.y < size.h);
      if (pts.length) p[kind] = pts.map((m) => pointToSgf(m.point));
    }
    const lbs = node.markers.filter((m) => m.kind === "LB");
    if (lbs.length) p.LB = lbs.map((m) => `${pointToSgf(m.point)}:${m.label ?? ""}`);
    for (const [k, v] of Object.entries(node.extra)) p[k] = v;
    return p;
  }
  function toRaw(root, info) {
    const rootProps = {
      GM: ["1"],
      FF: ["4"],
      CA: ["UTF-8"],
      AP: ["dsh-go:0.1"],
      SZ: [info.size.w === info.size.h ? String(info.size.w) : `${info.size.w}:${info.size.h}`],
      KM: [String(info.komi)]
    };
    if (info.handicap > 0) rootProps.HA = [String(info.handicap)];
    const exportRules = info.ruleResolution?.displayRule === "korean" && info.rules.trim().toLowerCase() === "japanese" ? info.ruleResolution.rawRules || "Korean" : info.rules;
    const text = [
      ["RU", exportRules],
      ["PB", info.playerBlack],
      ["BR", info.rankBlack],
      ["PW", info.playerWhite],
      ["WR", info.rankWhite],
      ["DT", info.date],
      ["EV", info.event],
      ["GN", info.name],
      ["RE", info.result]
    ];
    for (const [k, v] of text) if (v) rootProps[k] = [v];
    Object.assign(rootProps, info.extra, nodeProps(root, info));
    const rawRoot = { props: rootProps, children: [] };
    const stack = [[root, rawRoot]];
    while (stack.length) {
      const [g, r] = stack.pop();
      for (const c of g.children) {
        const rc = { props: nodeProps(c, info), children: [] };
        r.children.push(rc);
        stack.push([c, rc]);
      }
    }
    return rawRoot;
  }
  function treeToSgf(root, info) {
    return serializeRaw(toRaw(root, info));
  }
  function validateSgfTree(parsed, mode = "lenient") {
    const invalid = [];
    let rootPos = emptyPosition(parsed.info.size, parsed.info.handicap >= 2 ? "W" : "B");
    if (parsed.root.setup) rootPos = applySetup(rootPos, parsed.root.setup);
    if (parsed.root.playerToMove && parsed.root.playerToMove !== rootPos.next) {
      rootPos = { ...rootPos, next: parsed.root.playerToMove };
    }
    const makeRecord = (node, moveNumber, color, reason, message, raw) => {
      const record = { nodeId: node.id, moveNumber, color, reason, message };
      if (raw !== void 0) record.raw = raw;
      return record;
    };
    const fail2 = (record) => {
      throw new SgfIllegalMoveError(record);
    };
    const visit = (node, pos, parentUntrusted) => {
      for (const child of node.children) {
        if (parentUntrusted !== void 0) {
          child.untrustedReason = parentUntrusted;
          visit(child, pos, parentUntrusted);
          continue;
        }
        let next = pos;
        if (child.setup) next = applySetup(next, child.setup);
        if (child.playerToMove && child.playerToMove !== next.next) next = { ...next, next: child.playerToMove };
        if (child.invalidMove) {
          const record = makeRecord(child, next.moveNumber + 1, child.invalidMove.color, "invalid-coordinate", child.invalidMove.message, child.invalidMove.raw);
          if (mode === "strict") fail2(record);
          invalid.push(record);
          child.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
          visit(child, next, child.untrustedReason);
          continue;
        }
        if (!child.move) {
          visit(child, next);
          continue;
        }
        if (child.move.color !== next.next) {
          const record = makeRecord(child, next.moveNumber + 1, child.move.color, "wrong-turn", `\u8F6E\u5230 ${next.next} \u8D70\uFF0CSGF \u8BB0\u4E3A ${child.move.color}`);
          if (mode === "strict") fail2(record);
          invalid.push(record);
          child.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
          visit(child, next, child.untrustedReason);
          continue;
        }
        const result = playMove(next, child.move);
        if (!result.ok) {
          const record = makeRecord(child, next.moveNumber + 1, child.move.color, result.reason, playFailureMessage(result.reason));
          if (mode === "strict") fail2(record);
          invalid.push(record);
          child.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
          visit(child, next, child.untrustedReason);
          continue;
        }
        visit(child, result.pos);
      }
    };
    if (parsed.root.invalidMove) {
      const record = makeRecord(parsed.root, 1, parsed.root.invalidMove.color, "invalid-coordinate", parsed.root.invalidMove.message, parsed.root.invalidMove.raw);
      if (mode === "strict") fail2(record);
      invalid.push(record);
      parsed.root.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
      visit(parsed.root, rootPos, parsed.root.untrustedReason);
      return invalid;
    }
    visit(parsed.root, rootPos);
    return invalid;
  }

  // packages/core/src/eval-cache.ts
  var EvalCache = class {
    constructor() {
      __publicField(this, "map", /* @__PURE__ */ new Map());
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      __publicField(this, "_version", 0);
      __publicField(this, "revisions", /* @__PURE__ */ new Map());
      // Save the independent evidence displaced by automatic analysis, if any.
      __publicField(this, "automatic", /* @__PURE__ */ new Map());
    }
    revisionOf(id) {
      return this.revisions.get(id) ?? 0;
    }
    /** Finish all removals before publishing either the Game or cache change. */
    invalidateForEdit(ids, commit) {
      const before = this.map.size;
      if (ids) {
        for (const id of ids) {
          this.automatic.delete(id);
          this.map.delete(id);
          this.revisions.delete(id);
        }
      } else {
        this.automatic.clear();
        this.map.clear();
        this.revisions.clear();
      }
      const changed = this.map.size !== before;
      if (changed) this._version++;
      commit();
      if (changed) for (const l of [...this.listeners]) l(true);
    }
    invalidateAutomatic() {
      if (!this.automatic.size) return;
      for (const [id, prior] of this.automatic) {
        if (prior) this.map.set(id, prior);
        else this.map.delete(id);
        this.revisions.set(id, this._version + 1);
      }
      this.automatic.clear();
      this.emit();
    }
    get version() {
      return this._version;
    }
    get(nodeId) {
      return this.map.get(nodeId);
    }
    has(nodeId) {
      return this.map.has(nodeId);
    }
    get size() {
      return this.map.size;
    }
    set(nodeId, ev, opts = {}) {
      const old = this.map.get(nodeId);
      if (old && !opts.force) {
        if (old.isFinal && !ev.isFinal) return false;
        if (ev.visits < old.visits && (old.isFinal || !ev.isFinal)) return false;
      }
      if (opts.automatic) {
        if (!this.automatic.has(nodeId)) this.automatic.set(nodeId, old);
      } else this.automatic.delete(nodeId);
      this.revisions.set(nodeId, this._version + 1);
      this.map.set(nodeId, ev);
      this.emit(true);
      return true;
    }
    /**
     * 版本感知写入：只有当 isStillValid() 为真（棋局分析配置版本未变、节点仍存在）
     * 时才写入缓存，用于防止过期分析结果污染缓存（整改手册任务 2）。
     */
    setIf(nodeId, ev, isStillValid) {
      if (!isStillValid()) return false;
      return this.set(nodeId, ev);
    }
    delete(nodeId) {
      if (this.map.delete(nodeId)) {
        this.automatic.delete(nodeId);
        this.revisions.set(nodeId, this._version + 1);
        this.emit();
      }
    }
    clear() {
      if (this.map.size) {
        this.map.clear();
        this.revisions.clear();
        this.automatic.clear();
        this.emit();
      }
    }
    entries() {
      return this.map.entries();
    }
    subscribe(fn) {
      this.listeners.add(fn);
      return () => {
        this.listeners.delete(fn);
      };
    }
    emit(put = false) {
      this._version++;
      for (const l of [...this.listeners]) l(void 0, put);
    }
  };

  // packages/core/src/game.ts
  var sameMove = (a, b) => !!a && a.color === b.color && samePoint(a.point, b.point);
  var _cursor, _records, _notices;
  var _Game = class _Game {
    constructor(parsed, options = {}) {
      /** 每手 KataGo 评估缓存（引擎无关的 Evaluation） */
      __publicField(this, "evalCache", new EvalCache());
      __publicField(this, "warnings", []);
      __publicField(this, "_invalidMoves", []);
      __publicField(this, "_info");
      /** 导入时 SGF 自带的棋局信息（贴目/规则），供 UI 对比“棋谱原始值 vs 当前生效值” */
      __publicField(this, "_sourceInfo");
      __publicField(this, "_root");
      // Only navigation uses the atomic publication path. Other edits retain their
      // existing current/version updates. Both read the same private root.
      __privateAdd(this, _cursor);
      __privateAdd(this, _records, /* @__PURE__ */ new Map());
      __privateAdd(this, _notices, /* @__PURE__ */ new Map());
      __publicField(this, "nodes", /* @__PURE__ */ new Map());
      __publicField(this, "positions", /* @__PURE__ */ new Map());
      __publicField(this, "idCounter");
      /** 分析配置版本：只在会影响分析结果的编辑后递增；普通导航与缓存更新不变 */
      __publicField(this, "_analysisRevision", 0);
      __publicField(this, "structureVersion", 0);
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      __publicField(this, "snap", null);
      __publicField(this, "snapPosition");
      __publicField(this, "snapStructure", -1);
      __publicField(this, "treeView", null);
      const invalidMoves = validateSgfTree(parsed, options.mode ?? "lenient");
      this._info = parsed.info;
      this._sourceInfo = { ...parsed.info, extra: { ...parsed.info.extra } };
      this._root = parsed.root;
      __privateSet(this, _cursor, { current: parsed.root, version: 0, fence: 0, serial: 0 });
      this.idCounter = parsed.nextId;
      this.warnings = parsed.warnings;
      const stack = [parsed.root];
      while (stack.length) {
        const n = stack.pop();
        this.nodes.set(n.id, n);
        stack.push(...n.children);
      }
      this.evalCache.subscribe((edit, put) => {
        if (!edit) this.bump(false, put);
      });
      this._invalidMoves = invalidMoves;
      if (invalidMoves.length) {
        this.warnings.push(...invalidMoves.map((m) => `\u7B2C ${m.moveNumber} \u624B ${m.color} \u975E\u6CD5\uFF08${m.message}\uFF09\uFF0C\u8BE5\u5206\u652F\u4E0D\u53EF\u4FE1`));
      }
    }
    get _current() {
      return __privateGet(this, _cursor).current;
    }
    set _current(node) {
      __privateGet(this, _cursor).current = node;
    }
    get _version() {
      return __privateGet(this, _cursor).version;
    }
    set _version(version) {
      __privateGet(this, _cursor).version = version;
    }
    /** 新棋盘；handicap>=2 时自动摆放标准让子并由白先行 */
    static create(opts = {}) {
      const size = opts.size ?? { w: 19, h: 19 };
      const handicap = opts.handicap && opts.handicap >= 2 ? opts.handicap : 0;
      const info = defaultInfo({ size, handicap, rules: opts.rules ?? "chinese", komi: opts.komi ?? (handicap ? 0 : /^japanese$/i.test(opts.rules ?? "chinese") ? 6.5 : 7.5) });
      const root = new GameNode("n0");
      if (handicap) root.setup = { B: handicapPoints(size, handicap), W: [], E: [] };
      return new _Game({ root, info, warnings: [], nextId: 1 });
    }
    static fromSgf(text, options = {}) {
      return new _Game(parseSgf(text), options);
    }
    /**
     * 就地载入另一份 SGF：Game 对象身份不变，已订阅的 UI、教练工具、实时分析控制器都继续有效。
     * 解析失败会抛错且不改动当前状态。节点 id 在整个 Game 生命周期内不重复，
     * 因此载入前发出、之后才返回的旧分析结果不可能误写进新棋谱。
     */
    loadSgf(text, options = {}) {
      const parsed = parseSgf(text, this.idCounter);
      const invalidMoves = validateSgfTree(parsed, options.mode ?? "lenient");
      this._info = parsed.info;
      this._sourceInfo = { ...parsed.info, extra: { ...parsed.info.extra } };
      this._root = parsed.root;
      this._current = parsed.root;
      this.idCounter = parsed.nextId;
      this.warnings = [...parsed.warnings, ...invalidMoves.map((m) => `\u7B2C ${m.moveNumber} \u624B ${m.color} \u975E\u6CD5\uFF08${m.message}\uFF09\uFF0C\u8BE5\u5206\u652F\u4E0D\u53EF\u4FE1`)];
      this._invalidMoves = invalidMoves;
      this.nodes.clear();
      const stack = [parsed.root];
      while (stack.length) {
        const n = stack.pop();
        this.nodes.set(n.id, n);
        stack.push(...n.children);
      }
      this.positions.clear();
      this.treeView = null;
      this.commitEdit();
    }
    /* ───────── 订阅 ───────── */
    subscribe(fn) {
      this.listeners.add(fn);
      return () => {
        this.listeners.delete(fn);
      };
    }
    commitEdit(removed) {
      this.evalCache.invalidateForEdit(removed, () => {
        this._analysisRevision++;
        this.bump(true);
      });
    }
    // Every mutation except a successful evaluation put closes the preceding interval.
    get navigationFence() {
      return __privateGet(this, _cursor).fence;
    }
    bump(structural, put = false) {
      this._version++;
      if (!put) __privateGet(this, _cursor).fence = this._version;
      if (structural) this.structureVersion++;
      for (const l of [...this.listeners]) l();
    }
    /* ───────── 基本访问 ───────── */
    get info() {
      return this._info;
    }
    /** 导入时 SGF 自带的棋局信息（之后 setInfo 不影响它）；用于 UI 显示原始贴目/规则 */
    get sourceInfo() {
      return { ...this._sourceInfo, extra: { ...this._sourceInfo.extra } };
    }
    get root() {
      return this._root;
    }
    get current() {
      return this._current;
    }
    /** Generation of the immutable tree view, local to this Game. */
    get treeRevision() {
      return this.structureVersion;
    }
    get version() {
      return this._version;
    }
    /** 分析配置版本（整改手册任务 2）：用于丢弃过期分析结果 */
    get analysisRevision() {
      return this._analysisRevision;
    }
    /** 导入时发现的非法着法（只读副本） */
    get invalidMoves() {
      return this._invalidMoves.map((m) => ({ ...m }));
    }
    getNode(id) {
      return this.nodes.get(id);
    }
    pathTo(node) {
      const out = [];
      for (let n = node; n; n = n.parent) out.push(n);
      return out.reverse();
    }
    /** root → node → 沿首个子节点走到底 */
    lineThrough(node = this._current) {
      const out = this.pathTo(node);
      for (let n = node.children[0]; n; n = n.children[0]) out.push(n);
      return out;
    }
    /** 中国规则 2002：禁止全局同形再现（board + next player）。 */
    samePosition(a, b) {
      if (a.next !== b.next || a.w !== b.w || a.h !== b.h) return false;
      for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== b.cells[i]) return false;
      return true;
    }
    chineseSuperko() {
      return /^(?:cn|chinese)$/i.test(this._info.rules.trim());
    }
    repeatedPosition(pos) {
      if (!this.chineseSuperko()) return false;
      return this.pathTo(this._current).some((n) => this.samePosition(this.positionAt(n), pos));
    }
    positionAt(node) {
      const chain = [];
      let base;
      for (let n = node; n; n = n.parent) {
        const c = this.positions.get(n.id);
        if (c) {
          base = c;
          break;
        }
        chain.push(n);
      }
      let pos = base;
      for (let k = chain.length - 1; k >= 0; k--) {
        pos = this.advance(pos, chain[k]);
        this.positions.set(chain[k].id, pos);
      }
      return pos;
    }
    advance(prev, nd) {
      let p;
      if (!prev) {
        p = emptyPosition(this._info.size, this._info.handicap >= 2 ? "W" : "B");
      } else p = prev;
      if (nd.untrustedReason !== void 0) return p;
      if (nd.setup) p = applySetup(p, nd.setup);
      if (nd.playerToMove && nd.playerToMove !== p.next) p = { ...p, next: nd.playerToMove };
      if (nd.move) {
        const r = playMove(p, nd.move);
        if (r.ok) p = r.pos;
      }
      return p;
    }
    moveNumberOf(node) {
      return this.positionAt(node).moveNumber;
    }
    /* ───────── 导航 ───────── */
    navigationReceipt(key) {
      const entry = __privateGet(this, _records).get(key);
      return entry && entry.serial <= __privateGet(this, _cursor).serial ? entry.receipt : void 0;
    }
    navigationPending(key) {
      return __privateGet(this, _notices).has(key);
    }
    // A pending notification pins its record even after consumer confirmation.
    retireNavigation(key, binding) {
      if (this.navigationPending(key) || this.navigationReceipt(key)?.binding !== binding) return false;
      return __privateGet(this, _records).delete(key);
    }
    get navigationUsage() {
      return { receipts: __privateGet(this, _records).size, pending: __privateGet(this, _notices).size };
    }
    // Prepare immutable values and listener intent without changing the game.
    prepareNavigation(key, command) {
      const current = this.nodes.get(command.nodeId);
      if (!current || __privateGet(this, _records).has(key)) throw Error("Invalid navigation");
      const changed = current !== this._current;
      const version = this._version + Number(changed);
      const serial = __privateGet(this, _cursor).serial + 1;
      const receipt = Object.freeze({
        ...command,
        treeRev: this.structureVersion,
        rev: version,
        ok: true,
        status: "COMMITTED"
      });
      const waiting = new Set(changed ? this.listeners : []);
      return {
        cursor: { current, version, serial, fence: changed ? version : __privateGet(this, _cursor).fence },
        entry: { serial, receipt },
        notice: { serial, waiting, delivering: false }
      };
    }
    commitNavigation(key, command, limits) {
      if (__privateGet(this, _records).size >= limits.receipts || __privateGet(this, _notices).size >= limits.pending) return;
      const { cursor, entry, notice } = this.prepareNavigation(key, command);
      try {
        __privateGet(this, _records).set(key, entry);
        if (notice.waiting.size) __privateGet(this, _notices).set(key, notice);
      } catch (error) {
        __privateGet(this, _records).delete(key);
        __privateGet(this, _notices).delete(key);
        throw error;
      }
      __privateSet(this, _cursor, cursor);
      this.deliverNavigation(key);
      return entry.receipt;
    }
    // Game subscriptions invalidate the view, not replay old moves. Only retry
    // failed invalidations. Never restore the cursor captured by an old command.
    deliverNavigation(key) {
      const intent = __privateGet(this, _notices).get(key);
      if (!intent || intent.serial > __privateGet(this, _cursor).serial || intent.delivering) return;
      intent.delivering = true;
      try {
        for (const listener of intent.waiting) {
          try {
            if (this.listeners.has(listener)) listener();
            intent.waiting.delete(listener);
          } catch {
          }
        }
        if (!intent.waiting.size) __privateGet(this, _notices).delete(key);
      } finally {
        intent.delivering = false;
      }
    }
    retryNavigationNotifications() {
      for (const key of [...__privateGet(this, _notices).keys()]) this.deliverNavigation(key);
    }
    selectNode(id) {
      const n = this.nodes.get(id);
      if (!n) return false;
      if (n !== this._current) {
        this._current = n;
        this.bump(false);
      }
      return true;
    }
    goToStart() {
      this.selectNode(this._root.id);
    }
    goToEnd() {
      const l = this.lineThrough();
      this.selectNode(l[l.length - 1].id);
    }
    next(variation = 0) {
      const c = this._current.children[variation];
      return c ? this.selectNode(c.id) : false;
    }
    prev() {
      return this._current.parent ? this.selectNode(this._current.parent.id) : false;
    }
    /** 跳到当前主线上的第 n 手（0 = 开局；超出则到末尾） */
    goToMove(n) {
      const line = this.lineThrough();
      let target = line[line.length - 1];
      if (n <= 0) target = line[0];
      else for (const node of line) if (this.moveNumberOf(node) >= n) {
        target = node;
        break;
      }
      this.selectNode(target.id);
      return target;
    }
    /* ───────── 编辑 ───────── */
    attach(parent, init) {
      const node = new GameNode(`n${this.idCounter++}`);
      node.move = init.move ?? null;
      node.comment = init.comment ?? "";
      node.name = init.name ?? "";
      node.parent = parent;
      parent.children.push(node);
      this.nodes.set(node.id, node);
      return node;
    }
    /** 在当前节点落子：已有同样的子节点则直接进入；否则校验规则后创建新分支 */
    play(point, color) {
      const pos = this.positionAt(this._current);
      const move = { color: color ?? pos.next, point };
      const existing = this._current.children.find((c) => sameMove(c.move, move));
      if (existing) {
        this.selectNode(existing.id);
        return { ok: true, node: existing, created: false };
      }
      const r = playMove(pos, move);
      if (!r.ok) return r;
      if (move.point && this.repeatedPosition(r.pos)) return { ok: false, reason: "superko" };
      const node = this.attach(this._current, { move });
      this.positions.set(node.id, r.pos);
      this._current = node;
      this._analysisRevision++;
      this.bump(true);
      return { ok: true, node, created: true };
    }
    /**
     * 原子地把一串着法写成从 fromId 出发的新分支（前缀相同的着法复用已有节点）。
     * 任何一手非法则整体不生效，并返回出错的下标。
     */
    addBranch(fromId, moves, opts = {}) {
      const from = this.nodes.get(fromId);
      if (!from) return { ok: false, index: -1, reason: "no-such-node" };
      if (!moves.length) return { ok: false, index: 0, reason: "empty" };
      let pos = this.positionAt(from);
      let cursor = from;
      const plan = [];
      const seen = new Set(this.pathTo(from).map((n) => `${this.positionAt(n).next}:${this.positionAt(n).cells.join("")}`));
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const existing = cursor?.children.find((c) => sameMove(c.move, move));
        if (existing) {
          pos = this.positionAt(existing);
          plan.push({ move, pos, existing });
          seen.add(`${pos.next}:${pos.cells.join("")}`);
          cursor = existing;
          continue;
        }
        cursor = void 0;
        const r = playMove(pos, move);
        if (!r.ok) return { ok: false, index: i, reason: r.reason };
        pos = r.pos;
        const key = `${pos.next}:${pos.cells.join("")}`;
        if (move.point && this.chineseSuperko() && seen.has(key)) return { ok: false, index: i, reason: "superko" };
        seen.add(key);
        plan.push({ move, pos });
      }
      const nodes = [];
      let parent = from, reused = 0, annotated = false;
      for (const step of plan) {
        if (step.existing) {
          parent = step.existing;
          reused++;
          nodes.push(parent);
          continue;
        }
        const node = this.attach(parent, { move: step.move });
        if (!annotated) {
          node.comment = opts.comment ?? "";
          node.name = opts.name ?? "";
          annotated = true;
        }
        this.positions.set(node.id, step.pos);
        parent = node;
        nodes.push(node);
      }
      if (opts.select !== false) this._current = parent;
      if (nodes.length > reused) this._analysisRevision++;
      this.bump(true);
      return { ok: true, nodes, reused, first: nodes[0], last: parent };
    }
    deleteNode(id) {
      const n = this.nodes.get(id);
      if (!n || !n.parent) return false;
      const removed = [];
      const stack = [n];
      while (stack.length) {
        const x = stack.pop();
        removed.push(x);
        stack.push(...x.children);
      }
      const removedIds = new Set(removed.map((x) => x.id));
      if (removedIds.has(this._current.id)) this._current = n.parent;
      n.parent.children = n.parent.children.filter((c) => c !== n);
      for (const x of removed) {
        this.nodes.delete(x.id);
        this.positions.delete(x.id);
      }
      this.commitEdit([...removedIds]);
      return true;
    }
    /** 把该节点所在分支提升为其父节点的第一变化（主线） */
    promoteVariation(id) {
      const n = this.nodes.get(id);
      const p = n?.parent;
      if (!n || !p || p.children[0] === n) return false;
      p.children = [n, ...p.children.filter((c) => c !== n)];
      this.bump(true);
      return true;
    }
    /** 重命名分支节点（SGF N 属性）；名称会随 SGF 往返保存。 */
    setName(id, name) {
      const n = this.nodes.get(id);
      if (n) {
        n.name = name;
        this.bump(true);
      }
    }
    setComment(id, text) {
      const n = this.nodes.get(id);
      if (n) {
        n.comment = text;
        this.bump(true);
      }
    }
    setMarkers(id, markers) {
      const n = this.nodes.get(id);
      if (n) {
        n.markers = markers;
        this.bump(false);
      }
    }
    setSetup(id, setup) {
      const n = this.nodes.get(id);
      if (!n) return;
      n.setup = setup;
      this.positions.clear();
      this.commitEdit();
    }
    /** 修改贴目/规则/棋手信息。贴目或规则变化会清空评估缓存（旧评估已不适用）。 */
    setInfo(patch) {
      const rulesChanged = patch.komi !== void 0 && patch.komi !== this._info.komi || patch.rules !== void 0 && patch.rules !== this._info.rules;
      const nextInfo = { ...this._info, ...patch };
      if (patch.ruleResolution === void 0 && this._info.ruleResolution) {
        let nextResolution = { ...this._info.ruleResolution };
        if (patch.rules !== void 0 && patch.rules !== this._info.rules) {
          const lower = patch.rules.trim().toLowerCase();
          const displayRule = lower === "japanese" ? "japanese" : lower === "tromp-taylor" ? "tromp-taylor" : "chinese";
          nextResolution = { ...nextResolution, source: "ru", displayRule };
          delete nextResolution.rawRules;
        }
        if (patch.komi !== void 0 && nextResolution.handicapKind === "sen" && patch.komi !== 0) {
          nextResolution.handicapKind = "none";
        }
        nextInfo.ruleResolution = nextResolution;
      }
      this._info = nextInfo;
      if (rulesChanged) this.commitEdit();
      else this.bump(true);
    }
    toSgf() {
      return treeToSgf(this._root, this._info);
    }
    /* ───────── 给引擎的局面描述 ───────── */
    /** 以 node 为终点导出局面：起点取路径上最后一个含摆子/PL 的节点（通常是根）。 */
    exportPosition(node = this._current) {
      const path = this.pathTo(node);
      const untrusted = path.find((n) => n.untrustedReason !== void 0);
      if (untrusted) throw new SgfUntrustedPositionError(untrusted.id, untrusted.untrustedReason);
      let start = 0;
      for (let i = path.length - 1; i > 0; i--) if (path[i].setup || path[i].playerToMove) {
        start = i;
        break;
      }
      const startPos = this.positionAt(path[start]);
      const moves = [];
      const nodeIds = [path[start].id];
      for (let i = start + 1; i < path.length; i++) {
        const mv = path[i].move;
        if (mv) {
          moves.push(mv);
          nodeIds.push(path[i].id);
        }
      }
      return {
        size: this._info.size,
        komi: this._info.komi,
        rules: this._info.rules,
        initialStones: positionStones(startPos),
        initialPlayer: startPos.next,
        moves,
        nodeIds
      };
    }
    /** 整条当前主线（用于整盘复盘） */
    exportLine() {
      const line = this.lineThrough();
      return this.exportPosition(line[line.length - 1]);
    }
    /* ───────── 快照 ───────── */
    getSnapshot() {
      if (this.snap && this.snap.version === this._version) return this.snap;
      const pos = this.positionAt(this._current);
      const previous = this.snapStructure === this.structureVersion ? this.snap : null;
      const samePosition = previous && pos === this.snapPosition ? previous : null;
      const moveOrder = samePosition?.moveOrder ?? [];
      if (!samePosition) for (let y = 0; y < pos.h; y++) {
        const row = [];
        for (let x = 0; x < pos.w; x++) row.push(pos.order[y * pos.w + x]);
        moveOrder.push(row);
      }
      const koPoint = pos.ko >= 0 ? { x: pos.ko % pos.w, y: pos.ko / pos.w | 0 } : null;
      this.snap = {
        version: this._version,
        info: this._info,
        size: this._info.size,
        board: samePosition?.board ?? positionGrid(pos),
        moveOrder,
        lastMove: pos.last,
        moveNumber: pos.moveNumber,
        nextPlayer: pos.next,
        captures: { ...pos.captures },
        koPoint,
        currentId: this._current.id,
        path: this.pathTo(this._current).map((n) => n.id),
        line: this.lineThrough().map((n, i) => {
          const prev = previous?.line[i];
          const evaluation = this.evalCache.get(n.id);
          const evaluationRev = evaluation ? this.evalCache.revisionOf(n.id) : void 0;
          if (prev?.id === n.id && prev.evaluation === evaluation && prev.evaluationRev === evaluationRev) return prev;
          return {
            id: n.id,
            move: n.move,
            moveNumber: this.moveNumberOf(n),
            evaluation,
            ...evaluation ? { evaluationRev } : {},
            invalid: this.hasInvalidMove(n),
            ...n.untrustedReason !== void 0 ? { untrustedReason: n.untrustedReason } : {}
          };
        }),
        tree: this.buildTreeView(),
        comment: this._current.comment,
        markers: this._current.markers,
        variations: this._current.children.map((c) => ({
          id: c.id,
          move: c.move,
          ...c.name ? { name: c.name } : {}
        })),
        evaluation: this.evalCache.get(this._current.id),
        invalidMoves: this._invalidMoves.map((m) => ({ ...m })),
        trusted: this.pathTo(this._current).every((n) => n.untrustedReason === void 0)
      };
      this.snapPosition = pos;
      this.snapStructure = this.structureVersion;
      return this.snap;
    }
    hasInvalidMove(node) {
      return node.invalidMove !== void 0 || this._invalidMoves.some((m) => m.nodeId === node.id);
    }
    buildTreeView() {
      if (this.treeView && this.treeView.v === this.structureVersion) return this.treeView.view;
      const make = (n) => ({
        id: n.id,
        move: n.move,
        moveNumber: this.moveNumberOf(n),
        hasComment: n.comment !== "",
        ...n.name ? { name: n.name } : {},
        invalid: this.hasInvalidMove(n),
        ...n.untrustedReason !== void 0 ? { untrustedReason: n.untrustedReason } : {},
        children: []
      });
      const rootView = make(this._root);
      const stack = [[this._root, rootView]];
      while (stack.length) {
        const [n, v] = stack.pop();
        for (const c of n.children) {
          const cv = make(c);
          v.children.push(cv);
          stack.push([c, cv]);
        }
      }
      this.treeView = { v: this.structureVersion, view: rootView };
      return rootView;
    }
  };
  _cursor = new WeakMap();
  _records = new WeakMap();
  _notices = new WeakMap();
  var Game = _Game;

  // packages/board-ui/src/heat.ts
  var RANK_COLORS = ["#2aa7c9", "#2fa36b", "#8bd17c", "#7f8ea3", "#7f8ea3", "#7f8ea3"];
  var RANK_LABELS = ["\u4E00\u9009", "\u4E8C\u9009", "\u4E09\u9009", "\u56DB\u9009", "\u4E94\u9009", "\u516D\u9009"];
  function candidateViews(cands, toPlay, size, perspective = "black") {
    if (!cands.length) return [];
    const s = toPlay === "B" ? 1 : -1;
    const maxVisits = Math.max(1, ...cands.map((c) => c.visits));
    const best = cands[0];
    const out = [];
    cands.forEach((c, index) => {
      if (!c.move) return;
      const loss = Math.max(0, s * best.scoreLead - s * c.scoreLead);
      const wr = perspective === "black" ? c.winrate : toPlay === "B" ? c.winrate : 1 - c.winrate;
      const lead = perspective === "black" ? c.scoreLead : s * c.scoreLead;
      out.push({
        index,
        gtp: pointToGtp(c.move, size),
        x: c.move.x,
        y: c.move.y,
        scale: Math.sqrt(c.visits / maxVisits),
        fill: RANK_COLORS[Math.min(index, RANK_COLORS.length - 1)],
        rankLabel: RANK_LABELS[Math.min(index, RANK_LABELS.length - 1)],
        winrateText: (wr * 100).toFixed(wr >= 0.995 || wr <= 5e-3 ? 0 : 1).replace(/\.0$/, ""),
        scoreText: `${lead >= 0 ? "+" : "\u2212"}${Math.abs(lead).toFixed(1)}`,
        isBest: index === 0,
        showLabel: index < 6 && c.visits >= maxVisits * 0.03,
        loss
      });
    });
    return out;
  }

  // packages/board-ui/src/coords.ts
  var GTP_COLUMNS_UI = "ABCDEFGHJKLMNOPQRSTUVWXYZ";

  // packages/board-ui/src/render-board.ts
  var R = CELL * 0.47;
  var isPvActive = (s) => Boolean(s.previewPv?.length) || s.pvIndex !== null && s.pvIndex !== void 0;
  function stoneShapes(s) {
    let out = "";
    const pvActive = isPvActive(s);
    const maxOrder = Math.max(0, ...s.moveOrder.flat());
    for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
      const st = s.board[y][x];
      if (!st) continue;
      const isDead = !!s.deadStones?.[y]?.[x];
      out += `<circle class="gb-stone gb-${st === "B" ? "b" : "w"}${isDead ? " gb-dead" : ""}" cx="${px(x)}" cy="${px(y)}" r="${R}" fill="url(#${s.uid}-${st === "B" ? "b" : "w"})"${isDead ? ' opacity="0.52"' : ""}/>`;
      const n = s.moveOrder[y][x];
      const show = !pvActive && (s.showMoveNumbers === "all" || s.showMoveNumbers === "last" && n > 0 && n > maxOrder - s.lastN);
      if (show && n > 0) out += `<text class="gb-num ${st === "B" ? "on-b" : "on-w"}" x="${px(x)}" y="${px(y)}" style="fill:${st === "B" ? "#fff" : "#111"};font-size:13px;font-weight:600;text-anchor:middle">${n}</text>`;
    }
    return out;
  }
  function previewPvShapes(s) {
    if (!s.previewPv?.length) return "";
    let out = "";
    s.previewPv.forEach((m, i) => {
      if (s.board[m.point.y]?.[m.point.x]) return;
      out += `<circle class="gb-pvstone gb-${m.color === "B" ? "b" : "w"}" cx="${px(m.point.x)}" cy="${px(m.point.y)}" r="${R}" fill="url(#${s.uid}-${m.color === "B" ? "b" : "w"})" opacity="0.9"/><text class="gb-num ${m.color === "B" ? "on-b" : "on-w"}" x="${px(m.point.x)}" y="${px(m.point.y)}" style="fill:${m.color === "B" ? "#fff" : "#111"};font-size:13px;font-weight:600;text-anchor:middle">${m.n ?? i + 1}</text>`;
    });
    return out;
  }
  function markerShapes(s) {
    let out = "";
    const pvActive = isPvActive(s);
    const last = s.lastMove?.point;
    if (!pvActive && last && s.board[last.y]?.[last.x] && s.showMoveNumbers !== "all")
      out += `<circle class="gb-last ${s.lastMove.color === "B" ? "on-b" : "on-w"}" cx="${px(last.x)}" cy="${px(last.y)}" r="${CELL * 0.22}" style="fill:none;stroke:${s.lastMove.color === "B" ? "#fff" : "#111"};stroke-width:2"/>`;
    if (s.koPoint) out += `<rect class="gb-ko" x="${px(s.koPoint.x) - 6}" y="${px(s.koPoint.y) - 6}" width="12" height="12"/>`;
    if (!pvActive && last && s.qualityColor) out += `<circle class="gb-quality" cx="${px(last.x)}" cy="${px(last.y)}" r="${CELL * 0.44}" fill="none" stroke="${s.qualityColor}" stroke-width="3" pointer-events="none"/>`;
    for (const m of s.markers) {
      if (m.point.x >= s.size.w || m.point.y >= s.size.h) continue;
      const cx = px(m.point.x), cy = px(m.point.y);
      const st = s.board[m.point.y][m.point.x];
      const cls = `gb-mk ${st === "B" ? "on-b" : st === "W" ? "on-w" : "on-empty"}`;
      const a = CELL * 0.28;
      switch (m.kind) {
        case "TR":
          out += `<path class="${cls}" d="M${cx} ${cy - a} L${cx + a} ${cy + a * 0.8} L${cx - a} ${cy + a * 0.8}Z"/>`;
          break;
        case "SQ":
          out += `<rect class="${cls}" x="${cx - a * 0.8}" y="${cy - a * 0.8}" width="${a * 1.6}" height="${a * 1.6}"/>`;
          break;
        case "CR":
          out += `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${a * 0.9}"/>`;
          break;
        case "MA":
          out += `<path class="${cls}" d="M${cx - a} ${cy - a}L${cx + a} ${cy + a}M${cx + a} ${cy - a}L${cx - a} ${cy + a}"/>`;
          break;
        case "LB":
          out += `<text class="gb-label ${st === "B" ? "on-b" : st === "W" ? "on-w" : "on-empty"}" x="${cx}" y="${cy}">${escapeXml((m.label ?? "").slice(0, 3))}</text>`;
          break;
      }
    }
    return out;
  }
  function ownershipShapes(s) {
    if (!s.ownership) return "";
    let out = "";
    for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
      if (s.board[y]?.[x]) continue;
      const o = s.ownership[y * s.size.w + x] ?? 0;
      if (Math.abs(o) < 0.22) continue;
      const half = CELL * 0.19 * Math.min(1, Math.abs(o) + 0.25);
      const stroke = o > 0 ? "rgba(255,255,255,0.28)" : "rgba(17,17,17,0.35)";
      out += `<rect class="gb-own ${o > 0 ? "own-b" : "own-w"}" x="${px(x) - half}" y="${px(y) - half}" width="${half * 2}" height="${half * 2}" style="fill:${o > 0 ? "#111" : "#fff"};stroke:${stroke};stroke-width:0.8;opacity:${(0.45 + 0.45 * Math.abs(o)).toFixed(2)}"/>`;
    }
    return out;
  }
  function deadStoneShapes(s) {
    if (!s.deadStones) return "";
    let out = "";
    const half = CELL * 0.18;
    for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
      if (!s.deadStones[y]?.[x]) continue;
      const st = s.board[y]?.[x];
      if (!st) continue;
      const fill = st === "B" ? "#ffffff" : "#111111";
      const stroke = st === "B" ? "#111111" : "#ffffff";
      out += `<rect class="gb-dead-mark" x="${px(x) - half}" y="${px(y) - half}" width="${half * 2}" height="${half * 2}" fill="${fill}" stroke="${stroke}" stroke-width="1" pointer-events="none"/>`;
    }
    return out;
  }
  function candidateShapes(s) {
    let out = "";
    for (const v of candidateViews(s.candidates, s.candidatesToPlay, s.size, s.perspective)) {
      if (s.board[v.y][v.x]) continue;
      const r = CELL * (0.3 + 0.18 * v.scale);
      out += `<g class="gb-cand" data-cand="${v.index}" data-x="${v.x}" data-y="${v.y}"><circle cx="${px(v.x)}" cy="${px(v.y)}" r="${r.toFixed(1)}" fill="${v.fill}" ${v.isBest ? 'class="best"' : ""}/>` + (v.showLabel ? `<text class="gb-wr" x="${px(v.x)}" y="${px(v.y) - 3}" style="fill:#fff;font-size:11px;font-weight:700;text-anchor:middle">${v.winrateText}</text><text class="gb-sc" x="${px(v.x)}" y="${px(v.y) + 8}" style="fill:#fff;font-size:9px;font-weight:600;text-anchor:middle">${v.scoreText}</text>` : "") + `<title>${escapeXml(`${v.rankLabel} ${v.gtp}  \u80DC\u7387${v.winrateText}%  \u76EE\u5DEE${v.scoreText}  \u635F\u5931${v.loss.toFixed(1)}\u76EE`)}</title></g>`;
    }
    return out;
  }
  function renderPvOverlay(s, candidateIndex) {
    if (candidateIndex === null) return "";
    const c = s.candidates[candidateIndex];
    if (!c) return "";
    let color = s.candidatesToPlay;
    let out = "";
    c.pv.forEach((p, i) => {
      if (p && p.x < s.size.w && p.y < s.size.h) {
        out += `<circle class="gb-pvstone gb-${color === "B" ? "b" : "w"}" cx="${px(p.x)}" cy="${px(p.y)}" r="${R}" fill="url(#${s.uid}-${color === "B" ? "b" : "w"})"/><text class="gb-num ${color === "B" ? "on-b" : "on-w"}" x="${px(p.x)}" y="${px(p.y)}">${i + 1}</text>`;
      }
      color = color === "B" ? "W" : "B";
    });
    return out;
  }
  function hitShapes(s) {
    if (!s.interactive) return "";
    const ghost = s.nextPlayer === "B" ? "b" : "w";
    let hits = "";
    for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
      if (s.board[y][x]) continue;
      hits += `<g class="gb-pt" data-x="${x}" data-y="${y}"><rect x="${px(x) - CELL / 2}" y="${px(y) - CELL / 2}" width="${CELL}" height="${CELL}"/><circle class="gb-ghost gb-${ghost}" cx="${px(x)}" cy="${px(y)}" r="${R}"/></g>`;
    }
    return hits;
  }
  function renderBoardSvg(s) {
    const { w, h } = boardPixels(s.size);
    const x1 = px(s.size.w - 1), y1 = px(s.size.h - 1);
    let grid = "";
    for (let i = 0; i < s.size.w; i++) grid += `M${px(i)} ${px(0)}V${y1}`;
    for (let j = 0; j < s.size.h; j++) grid += `M${px(0)} ${px(j)}H${x1}`;
    const stars = starPoints(s.size).map((p) => `<circle class="gb-star" cx="${px(p.x)}" cy="${px(p.y)}" r="2.6" style="fill:#6b4f1d"/>`).join("");
    let coords = "";
    if (s.showCoords) {
      for (let i = 0; i < s.size.w; i++) coords += `<text x="${px(i)}" y="${MARGIN - 14}" style="fill:#6b4f1d;font-size:11px;text-anchor:middle">${GTP_COLUMNS_UI[i]}</text><text x="${px(i)}" y="${y1 + 20}" fill="#6b4f1d" font-size="11" text-anchor="middle">${GTP_COLUMNS_UI[i]}</text>`;
      for (let j = 0; j < s.size.h; j++) coords += `<text x="${MARGIN - 16}" y="${px(j)}" fill="#6b4f1d" font-size="11" text-anchor="middle">${s.size.h - j}</text><text x="${x1 + 17}" y="${px(j)}" fill="#6b4f1d" font-size="11" text-anchor="middle">${s.size.h - j}</text>`;
    }
    const hits = hitShapes(s);
    return `<svg class="gb" viewBox="0 0 ${w} ${h}" role="img" aria-label="${s.size.w}\xD7${s.size.h} \u56F4\u68CB\u68CB\u76D8" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="${s.uid}-b" cx="35%" cy="32%" r="75%"><stop offset="0" stop-color="#5b606c"/><stop offset="1" stop-color="#0c0e13"/></radialGradient><radialGradient id="${s.uid}-w" cx="35%" cy="32%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cdd2da"/></radialGradient></defs><rect class="gb-wood" width="${w}" height="${h}" rx="6" style="fill:#dcb35c"/><path class="gb-grid" d="${grid}" style="stroke:#6b4f1d;stroke-width:1;fill:none"/>${stars}<g class="gb-coords">${coords}</g><g class="gb-layer-own">${ownershipShapes(s)}</g><g class="gb-layer-hit">${hits}</g><g class="gb-layer-stones">${stoneShapes(s)}</g><g class="gb-layer-cand"${s.dimCandidates ? ' opacity="0.45"' : ""}>${!isPvActive(s) ? candidateShapes(s) : ""}</g><g class="gb-layer-marks">${markerShapes(s)}${deadStoneShapes(s)}</g><g class="gb-layer-preview">${previewPvShapes(s)}</g><g class="gb-slot-pv" data-slot="pv">${s.pvIndex !== null && s.pvIndex !== void 0 ? renderPvOverlay(s, s.pvIndex) : ""}</g></svg>`;
  }

  // packages/board-ui/src/render-chart.ts
  var LAYOUT = { w: 640, h: 190, l: 38, r: 38, t: 14, b: 22 };
  var plotH = LAYOUT.h - LAYOUT.t - LAYOUT.b;

  // packages/board-ui/src/modes.ts
  var MODES = ["review", "research", "kifu"];
  var MODE_LABELS = { review: "\u590D\u76D8\u6A21\u5F0F", research: "\u7814\u7A76\u6A21\u5F0F", kifu: "\u6253\u8C31\u6A21\u5F0F" };
  var MODE_BEHAVIOR = {
    review: { showCandidates: true, allowPlay: false, autoAnalyze: true, showChart: true, showReviewPanel: true, allowBranchEdit: false, hideAiUntilGuess: false, defaultOwnership: false, defaultMoveNumbers: "last" },
    research: { showCandidates: true, allowPlay: true, autoAnalyze: true, showChart: true, showReviewPanel: false, allowBranchEdit: true, hideAiUntilGuess: false, defaultOwnership: true, defaultMoveNumbers: "last" },
    kifu: { showCandidates: false, allowPlay: true, autoAnalyze: false, showChart: false, showReviewPanel: false, allowBranchEdit: false, hideAiUntilGuess: true, defaultOwnership: false, defaultMoveNumbers: "all" }
  };

  // packages/board-ui/src/settings-panel.ts
  var RULES_OPTIONS = [
    { value: "chinese", label: "\u4E2D\u56FD\u89C4\u5219\uFF082002\uFF09", note: "2002 \u6570\u5B50\u6CD5\uFF0C\u8D34 3\xBE \u5B50\uFF087.5 \u76EE\uFF09" },
    { value: "japanese", label: "\u65E5\u672C\u89C4\u5219", note: "\u65E5\u97E9\u6570\u76EE\u6CD5\uFF08\u7A7A\u5730 + \u63D0\u5B50 + \u6B7B\u5B50\uFF0C\u4E0D\u8BA1\u516C\u6C14\uFF09\uFF0C\u5E38\u89C1 6.5 \u76EE" },
    { value: "tromp-taylor", label: "Tromp-Taylor", note: "\u903B\u8F91\u5B9A\u4E49\u89C4\u5219\uFF0C\u5141\u8BB8\u81EA\u6740" }
  ];
  var SETTINGS_PRESETS = [
    { id: "chinese", label: "\u4E2D\u56FD 2002 \xB7 7.5 \u76EE", komi: 7.5, rules: "chinese" },
    { id: "japanese", label: "\u65E5\u97E9 6.5 \u76EE", komi: 6.5, rules: "japanese" },
    { id: "handicap", label: "\u8BA9\u5B50 0 \u76EE", komi: 0, rules: "chinese" }
  ];
  function canonicalRule(value) {
    const key = value.trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (key === "cn" || key === "chinese") return "chinese";
    if (key === "jp" || key === "japanese") return "japanese";
    if (key === "tt" || key === "tromptaylor" || key === "tromp-taylor") return "tromp-taylor";
    return value;
  }
  function rulesLabel(value) {
    const canonical = canonicalRule(value);
    return RULES_OPTIONS.find((option) => option.value === canonical)?.label ?? `\u672A\u77E5\u89C4\u5219\uFF08${value}\uFF09`;
  }
  function displayRulesLabel(info) {
    if (info.ruleResolution?.displayRule === "korean") return "\u97E9\u56FD\u89C4\u5219";
    return rulesLabel(info.rules);
  }
  function nextKomiOnRuleSwitch(opts) {
    if (opts.manualKomi) return opts.currentKomiDraft;
    const def = defaultKomiForRules(opts.nextRules);
    return def !== void 0 ? formatKomi(def) : opts.currentKomiDraft;
  }
  function defaultKomiForRules(rules) {
    const canonical = canonicalRule(rules);
    if (canonical === "chinese") return 7.5;
    if (canonical === "japanese") return 6.5;
    return void 0;
  }
  function formatKomi(komi) {
    if (!Number.isFinite(komi)) return "\u2014";
    return String(Math.round(komi * 100) / 100);
  }
  function parseKomi(raw) {
    const text = raw.trim();
    if (text === "") return { ok: false, error: "\u8D34\u76EE\u4E0D\u80FD\u4E3A\u7A7A" };
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return { ok: false, error: "\u8D34\u76EE\u5FC5\u987B\u662F\u6570\u5B57\uFF08\u652F\u6301\u5C0F\u6570\u4E0E\u8D1F\u8D34\u76EE\uFF09" };
    const value = Number(text);
    if (!Number.isFinite(value)) return { ok: false, error: "\u8D34\u76EE\u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57\uFF08\u4E0D\u80FD\u662F NaN / Infinity\uFF09" };
    if (value < -100 || value > 100) return { ok: false, error: "\u8D34\u76EE\u5FC5\u987B\u5728 -100 \u5230 100 \u4E4B\u95F4" };
    return { ok: true, value };
  }

  // packages/board-ui/src/remote-game.ts
  function complete(s) {
    if (!s?.tree || !s.path?.length || !s.line?.length || s.currentId !== s.path.at(-1)) return false;
    let n = s.tree;
    for (let i = 0; i < s.line.length; i++) {
      const id = s.line[i].id;
      if (i) {
        const child = n.children?.find((x) => x.id === id);
        if (!child) return false;
        n = child;
      }
      if (n.id !== id || i < s.path.length && s.path[i] !== id) return false;
    }
    return s.path.length <= s.line.length && s.line[s.path.length - 1].moveNumber === s.moveNumber;
  }
  var RemoteGame = class _RemoteGame {
    constructor(snapshot, revision, rpc, options = {}, stamp) {
      this.rpc = rpc;
      this.options = options;
      __publicField(this, "disposed", false);
      __publicField(this, "refreshing");
      __publicField(this, "snapshotState");
      __publicField(this, "revisionState", 0);
      __publicField(this, "navSeq", 0);
      __publicField(this, "sourceInfoState");
      __publicField(this, "stampState");
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      __publicField(this, "unsubscribe");
      this.snapshotState = snapshot;
      this.revisionState = revision;
      this.stampState = stamp;
      this.unsubscribe = rpc.subscribe((event) => {
        if (event.type !== "snapshot") return;
        const payload = event.payload;
        if (payload && !this.adoptSnapshot(payload) && this.accepts(payload.stamp) && !this.disposed) {
          void this.refresh().then((p) => this.adoptSnapshot(p)).catch((e) => this.options.onError?.(e));
        }
      });
    }
    /** A new connection establishes bootId. Within it, document and revision only advance. */
    accepts(stamp) {
      const current = this.stampState;
      if (!current) return true;
      if (!stamp || stamp.bootId !== current.bootId) return false;
      return stamp.docEpoch > current.docEpoch || stamp.docEpoch === current.docEpoch && stamp.rev > current.rev;
    }
    navigation(nodeId) {
      const stamp = this.stampState;
      return stamp ? { nodeId, bootId: stamp.bootId, docEpoch: stamp.docEpoch } : { nodeId };
    }
    invalidateNavigation() {
      this.navSeq++;
    }
    get stamp() {
      return this.stampState;
    }
    /** 连接宿主并拉取完整状态（断线重连也走这里）。 */
    static async connect(rpc, options = {}) {
      let sync = await rpc.call("sync", { sinceSeq: 0 });
      if (!complete(sync.snapshot)) sync = await rpc.call("sync", { sinceSeq: 0 });
      if (!complete(sync.snapshot)) throw Error("\u68CB\u8C31\u6811\u4E0D\u5B8C\u6574");
      const game = new _RemoteGame(sync.snapshot, sync.analysisRevision ?? 0, rpc, options, sync.stamp);
      if (sync.sourceInfo) game.sourceInfoState = sync.sourceInfo;
      return game;
    }
    /** Only the transport handshake may establish a different boot. */
    resync(p) {
      if (this.disposed || !complete(p.snapshot) || this.stampState && !p.stamp) throw Error("\u65E0\u6548\u540C\u6B65");
      const prev = this.stampState;
      if (prev && p.stamp?.bootId === prev.bootId && (p.stamp.docEpoch < prev.docEpoch || p.stamp.docEpoch === prev.docEpoch && p.stamp.rev < prev.rev)) {
        throw Error("\u8FC7\u671F\u540C\u6B65");
      }
      this.invalidateNavigation();
      this.snapshotState = p.snapshot;
      this.sourceInfoState = p.sourceInfo;
      this.stampState = p.stamp;
      this.revisionState = p.analysisRevision ?? 0;
      this.notify();
    }
    refresh() {
      return this.refreshing ?? (this.refreshing = this.rpc.call("snapshot").finally(() => {
        this.refreshing = void 0;
      }));
    }
    get info() {
      return this.snapshotState.info;
    }
    get analysisRevision() {
      return this.revisionState;
    }
    get sourceInfo() {
      return this.sourceInfoState;
    }
    get root() {
      return { id: this.snapshotState.path[0] ?? this.snapshotState.currentId };
    }
    get current() {
      return {
        id: this.snapshotState.currentId,
        children: this.snapshotState.variations.map((v) => ({ id: v.id, move: v.move }))
      };
    }
    getSnapshot() {
      return this.snapshotState;
    }
    eventTreeBase() {
      const base = this.stampState;
      const { tree, version } = this.snapshotState;
      if (this.disposed || !tree || !base?.bootId || base.rev !== version || !Number.isSafeInteger(base.docEpoch) || base.treeRev === void 0 || !Number.isSafeInteger(base.treeRev)) return void 0;
      return {
        bootId: base.bootId,
        docEpoch: base.docEpoch,
        treeRev: base.treeRev,
        expand(value) {
          const { treeRef, ...p } = value;
          const stamp = p.stamp;
          if (treeRef !== 1 || stamp?.bootId !== base.bootId || stamp.docEpoch !== base.docEpoch || stamp.treeRev !== base.treeRev || !Number.isSafeInteger(stamp.rev) || stamp.rev !== p.snapshot?.version) return void 0;
          const snapshot = { ...p.snapshot, tree };
          return complete(snapshot) ? { ...p, snapshot } : void 0;
        }
      };
    }
    subscribe(listener) {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    }
    selectNode(nodeId) {
      this.fire("navigate", { nodeId });
      return true;
    }
    /** Events and completed RPCs use the same monotonic fence. */
    adoptSnapshot(payload) {
      if (this.disposed || !this.accepts(payload.stamp) || !complete(payload?.snapshot)) return false;
      if (payload.stamp && payload.stamp.docEpoch !== this.stampState?.docEpoch) {
        this.invalidateNavigation();
        this.sourceInfoState = void 0;
      }
      this.snapshotState = payload.snapshot;
      if (typeof payload.analysisRevision === "number") this.revisionState = payload.analysisRevision;
      if (payload.stamp) this.stampState = payload.stamp;
      this.notify();
      return true;
    }
    /**
     * 导航并采用宿主返回的快照。
     * selectNode 是 fire-and-forget：快照事件若因版本栅栏/乱序被丢弃，界面会停在旧手数。
     * 这里用 navigate 的权威响应直接落快照，保证棋盘和手数同步。
     */
    async navigateTo(nodeId) {
      const seq = ++this.navSeq;
      try {
        if (this.disposed) return false;
        if (this.options.reliableNavigate) {
          const result = await this.options.reliableNavigate(this, nodeId);
          if (result !== void 0) return result;
          if (seq !== this.navSeq || this.disposed) return false;
        }
        const base = this.stampState;
        const tree = this.snapshotState.tree;
        const payload = await this.rpc.call("navigate", {
          ...this.navigation(nodeId),
          ...base?.treeRev !== void 0 ? { knownTreeRev: base.treeRev } : {}
        });
        if (seq !== this.navSeq) return false;
        if (payload?.snapshotWithoutTree && tree && base?.treeRev !== void 0 && payload.stamp?.bootId === base.bootId && payload.stamp.docEpoch === base.docEpoch && payload.stamp.treeRev === base.treeRev) {
          const snapshot = { ...payload.snapshotWithoutTree, tree };
          if (snapshot.currentId === nodeId && complete(snapshot) && payload.stamp.rev === snapshot.version)
            return this.finishNavigation({ ...payload, snapshot }, nodeId);
        }
        if (payload.snapshot?.currentId === nodeId && complete(payload.snapshot))
          return this.finishNavigation({ ...payload, snapshot: payload.snapshot }, nodeId);
        const current = await this.refresh();
        if (seq !== this.navSeq || !complete(current.snapshot)) return false;
        const ok = this.finishNavigation(current, nodeId);
        return ok && this.current.id === nodeId && base?.docEpoch === current.stamp?.docEpoch;
      } catch (error) {
        this.options.onError?.(error);
        return false;
      }
    }
    finishNavigation(payload, nodeId) {
      if (this.adoptSnapshot(payload)) return true;
      const at = this.stampState;
      return !!at && at.bootId === payload.stamp?.bootId && at.docEpoch === payload.stamp.docEpoch && at.rev === payload.stamp.rev && this.current.id === nodeId;
    }
    next(variation = 0) {
      const child = this.snapshotState.variations[variation];
      if (!child) return false;
      this.fire("navigate", { nodeId: child.id });
      return true;
    }
    prev() {
      const path = this.snapshotState.path;
      const parent = path.length >= 2 ? path[path.length - 2] : void 0;
      if (!parent) return false;
      this.fire("navigate", { nodeId: parent });
      return true;
    }
    goToStart() {
      const first = this.snapshotState.path[0];
      if (first) this.fire("navigate", { nodeId: first });
    }
    goToEnd() {
      const last = this.snapshotState.line[this.snapshotState.line.length - 1];
      if (last) this.fire("navigate", { nodeId: last.id });
    }
    /** 乐观返回；实际落子由宿主校验，失败经 onError 通知，随后以宿主快照为准。 */
    play(point, color) {
      this.fire("play", color === void 0 ? { point } : { point, color });
      return { ok: true, created: true, node: { id: this.snapshotState.currentId } };
    }
    /** 贴目/规则改动由宿主权威执行；快照会随事件回来 */
    setInfo(patch) {
      this.fire("setInfo", patch);
    }
    setName(nodeId, name) {
      this.fire("setName", { nodeId, name });
      return true;
    }
    deleteNode(nodeId) {
      this.fire("deleteNode", { nodeId });
      return true;
    }
    toSgf() {
      return "";
    }
    dispose() {
      this.disposed = true;
      this.invalidateNavigation();
      this.unsubscribe();
      this.listeners.clear();
    }
    fire(type, payload) {
      if (type === "navigate") {
        if (this.options.reliableNavigate) {
          void this.navigateTo(payload.nodeId);
          return;
        }
        payload = this.navigation(payload.nodeId);
      }
      void this.rpc.call(type, payload).catch((error) => this.options.onError?.(error));
    }
    notify() {
      for (const listener of [...this.listeners]) {
        try {
          listener();
        } catch {
        }
      }
    }
  };

  // packages/board-ui/src/move-quality.ts
  function classifyMoveLoss(loss) {
    const l = Math.max(0, loss);
    if (l < 0.5) return { kind: "best", label: "\u597D\u624B", color: "#2fa36b", loss: l };
    if (l < 1.5) return { kind: "vulgar", label: "\u4FD7\u624B", color: "#d4a017", loss: l };
    if (l < 3) return { kind: "doubtful", label: "\u7591\u95EE\u624B", color: "#a9662a", loss: l };
    return { kind: "blunder", label: "\u6076\u624B", color: "#d23b2f", loss: l };
  }
  function moverLead(evaluation, color) {
    return color === "B" ? evaluation.scoreLead : -evaluation.scoreLead;
  }
  function classifyPlayedMove(parent, child, mover) {
    if (!parent || !child) return void 0;
    const bestBlack = parent.candidates[0]?.scoreLead ?? parent.scoreLead;
    const best = mover === "B" ? bestBlack : -bestBlack;
    const played = moverLead(child, mover);
    return classifyMoveLoss(best - played);
  }

  // packages/board-ui/src/trunk.ts
  function trunkNodes(snapshot) {
    const out = [];
    let node = snapshot.tree;
    while (node) {
      out.push(node);
      node = node.children[0];
    }
    return out;
  }
  function trunkNodeIds(snapshot) {
    return new Set(trunkNodes(snapshot).map((n) => n.id));
  }
  function isOnTrunk(snapshot, nodeId = snapshot.path[snapshot.path.length - 1]) {
    return trunkNodeIds(snapshot).has(nodeId ?? "");
  }
  function nearestTrunkNode(snapshot, nodeId = snapshot.path[snapshot.path.length - 1]) {
    const trunk = trunkNodeIds(snapshot);
    for (let i = snapshot.path.length - 1; i >= 0; i--) {
      const id = snapshot.path[i];
      if (trunk.has(id)) return id;
    }
    return nodeId ? snapshot.path[0] : void 0;
  }
  function branchLength(node) {
    let length = 1;
    let cur = node.children[0];
    while (cur) {
      length++;
      cur = cur.children[0];
    }
    return length;
  }
  function listBranches(snapshot) {
    const out = [];
    for (const anchor of trunkNodes(snapshot)) {
      for (const child of anchor.children.slice(1)) {
        out.push({
          anchorId: anchor.id,
          anchorMoveNumber: anchor.moveNumber,
          nodeId: child.id,
          move: child.move,
          moveNumber: child.moveNumber,
          length: branchLength(child),
          ...child.name ? { name: child.name } : {}
        });
      }
    }
    return out;
  }
  function isBranchRoute(snapshot, nodeId) {
    return !isOnTrunk(snapshot, nodeId);
  }

  // packages/board-ui/src/territory.ts
  var DIRS = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 }
  ];
  function assessTerritory(params) {
    const { size, board, ownership, rules, komi, captures } = params;
    const { w, h } = size;
    const deadStones = Array.from({ length: h }, () => Array(w).fill(false));
    const visited = Array.from({ length: h }, () => Array(w).fill(false));
    const owner = Array.from({ length: h }, () => Array(w).fill(null));
    let deadBlack = 0;
    let deadWhite = 0;
    let blackLivingStones = 0;
    let whiteLivingStones = 0;
    const stoneCount = board.reduce((n, row) => n + row.filter(Boolean).length, 0);
    if (stoneCount === 0) {
      const r2 = rules.toLowerCase();
      const scoringMode2 = r2 === "japanese" || r2 === "korean" ? "territory" : "area";
      return {
        deadStones,
        owner,
        blackTerritory: 0,
        whiteTerritory: 0,
        deadBlack: 0,
        deadWhite: 0,
        blackLivingStones: 0,
        whiteLivingStones: 0,
        neutralPoints: 0,
        blackPrisoners: captures.B,
        whitePrisoners: captures.W,
        blackScore: 0,
        whiteScore: 0,
        lead: -komi,
        scoringMode: scoringMode2
      };
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const color = board[y]?.[x];
        if (!color || visited[y][x]) continue;
        const group = [];
        const stack = [{ x, y }];
        visited[y][x] = true;
        let sumOwn = 0;
        while (stack.length > 0) {
          const cur = stack.pop();
          group.push(cur);
          sumOwn += ownership[cur.y * w + cur.x] ?? 0;
          for (const d of DIRS) {
            const nx = cur.x + d.x;
            const ny = cur.y + d.y;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            if (!visited[ny][nx] && board[ny]?.[nx] === color) {
              visited[ny][nx] = true;
              stack.push({ x: nx, y: ny });
            }
          }
        }
        const avgOwn = sumOwn / Math.max(1, group.length);
        const isDead = color === "B" && avgOwn < -0.32 || color === "W" && avgOwn > 0.32;
        if (isDead) {
          for (const pt of group) {
            deadStones[pt.y][pt.x] = true;
            owner[pt.y][pt.x] = color === "B" ? "W" : "B";
          }
          if (color === "B") deadBlack += group.length;
          else deadWhite += group.length;
        } else {
          if (color === "B") blackLivingStones += group.length;
          else whiteLivingStones += group.length;
        }
      }
    }
    let blackTerritory = deadWhite;
    let whiteTerritory = deadBlack;
    let neutralPoints = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (board[y]?.[x]) continue;
        const o = ownership[y * w + x] ?? 0;
        if (o > 0.25) {
          owner[y][x] = "B";
          blackTerritory++;
        } else if (o < -0.25) {
          owner[y][x] = "W";
          whiteTerritory++;
        } else if (blackLivingStones > 0 && whiteLivingStones > 0) {
          neutralPoints++;
        }
      }
    }
    const r = rules.toLowerCase();
    const scoringMode = r === "japanese" || r === "korean" ? "territory" : "area";
    const blackPrisoners = captures.B + deadWhite;
    const whitePrisoners = captures.W + deadBlack;
    let blackScore = 0;
    let whiteScore = 0;
    if (scoringMode === "area") {
      blackScore = blackLivingStones + blackTerritory + neutralPoints / 2;
      whiteScore = whiteLivingStones + whiteTerritory + neutralPoints / 2;
    } else {
      blackScore = blackTerritory + blackPrisoners;
      whiteScore = whiteTerritory + whitePrisoners;
    }
    const lead = blackScore - whiteScore - komi;
    return {
      deadStones,
      owner,
      blackTerritory,
      whiteTerritory,
      deadBlack,
      deadWhite,
      blackLivingStones,
      whiteLivingStones,
      neutralPoints,
      blackPrisoners,
      whitePrisoners,
      blackScore,
      whiteScore,
      lead,
      scoringMode
    };
  }

  // packages/board-ui/src/evaluation-guard.ts
  var known = (r) => r !== null && r !== void 0;
  function relation(stored, current) {
    if (!known(stored) || !known(current)) return "unknown";
    if (stored === current) return "same";
    if (typeof stored === "number" && typeof current === "number") return stored < current ? "older" : "newer";
    return "older";
  }
  function checkEvaluation(stored, current) {
    if (!stored) return "none";
    const a = stored.identity;
    if (a.gameEpoch !== current.gameEpoch) return "other-game";
    if (a.nodeId !== current.nodeId) return "other-node";
    return relation(a.analysisRevision, current.analysisRevision) === "older" ? "stale-revision" : "fresh";
  }
  function pickEvaluation(stored, current) {
    const validity = checkEvaluation(stored, current);
    const show = validity === "fresh" || validity === "stale-revision";
    return { validity, evaluation: show ? stored.evaluation : null, dim: validity === "stale-revision" };
  }
  function shouldAcceptEvaluation(incoming, current) {
    if (incoming.gameEpoch !== current.gameEpoch || incoming.nodeId !== current.nodeId) return false;
    return relation(incoming.analysisRevision, current.analysisRevision) !== "older";
  }

  // packages/board-ui/src/analysis-status.ts
  var ENGINE_TEXT = {
    stopped: "\u5F15\u64CE\u672A\u8FDE\u63A5",
    starting: "\u5F15\u64CE\u6B63\u5728\u542F\u52A8\u2026",
    ready: "\u5F15\u64CE\u5DF2\u8FDE\u63A5",
    restarting: "\u5F15\u64CE\u6B63\u5728\u91CD\u542F\u2026",
    stopping: "\u5F15\u64CE\u6B63\u5728\u505C\u6B62\u2026",
    failed: "\u5F15\u64CE\u542F\u52A8\u5931\u8D25"
  };
  function deriveAnalysisStatus(i) {
    const ready = i.engineState === "ready";
    const hasData = i.validity === "fresh" || i.validity === "stale-revision";
    const view = (status, message, over = {}) => ({ status, message, showCandidates: false, dim: false, canRequest: ready, busy: i.requestInFlight, ...over });
    if (i.aiHidden) return view("hidden", "\u6B64\u6A21\u5F0F\u4E0D\u663E\u793A AI \u5019\u9009\u4E0E\u80DC\u7387\uFF08\u9632\u5267\u900F\uFF09", { canRequest: false, busy: false });
    const cancelled = i.lastError?.code === "CANCELLED" || i.lastError?.code === "SUPERSEDED";
    if (i.lastError && !cancelled && i.validity !== "fresh")
      return view("failed", `\u5206\u6790\u5931\u8D25\uFF1A${i.lastError.message}`, { showCandidates: hasData, dim: hasData });
    if (!hasData && !ready)
      return view("unavailable", `${ENGINE_TEXT[i.engineState]}${i.engineState === "failed" && i.engineError ? `\uFF1A${i.engineError}` : ""}`, { canRequest: false });
    if (i.validity === "stale-revision")
      return view("stale", "\u8BBE\u7F6E\u5DF2\u66F4\u6539\uFF0C\u5F53\u524D\u5019\u9009\u5DF2\u8FC7\u671F\uFF0C\u9700\u91CD\u65B0\u5206\u6790", { showCandidates: true, dim: true });
    if (i.validity === "fresh") {
      return i.isFinal === false ? view("partial", `\u641C\u7D22\u4E2D\u2026 ${i.visits ?? 0} visits`, { showCandidates: true }) : view("final", `${i.visits ?? 0} visits \xB7 \u5B8C\u6210`, { showCandidates: true });
    }
    if (i.requestInFlight) return view("analyzing", "\u6B63\u5728\u5206\u6790\u2026");
    if (i.trusted === false) return view("untrusted", "\u8BE5\u68CB\u8C31\u6765\u6E90\u672A\u88AB\u4FE1\u4EFB\uFF0C\u5DF2\u8DF3\u8FC7\u81EA\u52A8\u5206\u6790\uFF1B\u53EF\u624B\u52A8\u70B9\u300C\u5206\u6790\u5F53\u524D\u300D");
    return view("none", i.autoAnalyze ? "\u7B49\u5F85\u5206\u6790\u7ED3\u679C\u2026" : "\u81EA\u52A8\u5206\u6790\u5DF2\u5173\u95ED\uFF0C\u8BF7\u70B9\u300C\u5206\u6790\u5F53\u524D\u300D");
  }

  // packages/board-ui/src/pv-preview.ts
  var GTP_COLUMNS2 = "ABCDEFGHJKLMNOPQRSTUVWXYZ";
  function parseGtp(token, size) {
    const t = String(token).trim().toUpperCase();
    if (t === "PASS") return null;
    const m = /^([A-HJ-Z])(\d{1,2})$/.exec(t);
    if (!m) return void 0;
    const p = { x: GTP_COLUMNS2.indexOf(m[1]), y: size.h - Number(m[2]) };
    return p.x >= 0 && p.x < size.w && p.y >= 0 && p.y < size.h ? p : void 0;
  }
  function buildPvPreview(pv, opts) {
    const out = { steps: [], drawable: [], uncertain: false, truncated: false };
    if (!pv?.length) return out;
    let color = opts.toPlay;
    let board = opts.board;
    const usedInPv = /* @__PURE__ */ new Set();
    const limit = Math.min(pv.length, opts.maxSteps ?? 30);
    for (let i = 0; i < limit; i++) {
      const gtp = String(pv[i]);
      const point = parseGtp(gtp, opts.size);
      const step = { index: i + 1, color, gtp, point: point ?? null, kind: "stone", captured: [] };
      if (point === void 0) {
        step.kind = "invalid";
        out.steps.push(step);
        out.truncated = true;
        break;
      }
      if (point === null) {
        step.kind = "pass";
      } else if (opts.simulate) {
        const r = opts.simulate(board, { color, point });
        if (!r) {
          step.kind = "illegal";
          out.steps.push(step);
          out.truncated = true;
          break;
        }
        board = r.board;
        step.captured = r.captured;
      } else if (board[point.y]?.[point.x]) {
        step.kind = "occupied";
        out.uncertain = true;
      } else if (usedInPv.has(`${point.x},${point.y}`)) {
        step.kind = "repeat";
        out.uncertain = true;
      }
      if (point) usedInPv.add(`${point.x},${point.y}`);
      out.steps.push(step);
      color = color === "B" ? "W" : "B";
    }
    if (pv.length > limit) out.truncated = true;
    out.drawable = out.steps.filter((s) => s.kind === "stone");
    return out;
  }

  // packages/board-ui/src/task-store.ts
  var IDLE = Object.freeze({
    key: "",
    requestId: 0,
    status: "idle",
    progress: null,
    result: null,
    resultAt: null,
    error: null,
    startedAt: null
  });
  var TaskStore = class {
    constructor(opts = {}) {
      __publicField(this, "entries", /* @__PURE__ */ new Map());
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      __publicField(this, "nextId", 1);
      __publicField(this, "maxEntries");
      __publicField(this, "now");
      __publicField(this, "subscribe", (fn) => {
        this.listeners.add(fn);
        return () => {
          this.listeners.delete(fn);
        };
      });
      this.maxEntries = opts.maxEntries ?? 20;
      this.now = opts.now ?? Date.now;
    }
    /** 状态对象在变化前保持同一引用，可直接用于 useSyncExternalStore 的 getSnapshot */
    getState(key) {
      return this.entries.get(key)?.state ?? IDLE;
    }
    /** 永不 reject：结果通过返回的状态判断 */
    start(key, run, opts = {}) {
      const existing = this.entries.get(key);
      if (existing && !opts.force) {
        if (existing.state.status === "running") return existing.promise;
        if (existing.state.status === "success") return Promise.resolve(existing.state);
      }
      if (existing?.state.status === "running") existing.controller.abort();
      const requestId = this.nextId++;
      const controller = new AbortController();
      const prev = existing?.state;
      const entry = {
        controller,
        state: { key, requestId, status: "running", progress: null, result: prev?.result ?? null, resultAt: prev?.resultAt ?? null, error: null, startedAt: this.now() },
        promise: void 0
      };
      this.entries.delete(key);
      this.entries.set(key, entry);
      const current = () => {
        const e = this.entries.get(key);
        return !!e && e.state.requestId === requestId && e.state.status === "running";
      };
      const ctx = { signal: controller.signal, requestId, report: (p) => {
        if (current()) this.patch(key, { progress: { ...p } });
      } };
      entry.promise = (async () => {
        try {
          const result = await run(ctx);
          if (current()) this.patch(key, { status: "success", result, resultAt: this.now(), progress: null, error: null });
        } catch (e) {
          if (current()) {
            const err = e;
            this.patch(key, { status: "error", progress: null, error: { code: err?.code, message: err?.message ?? String(e) } });
          }
        }
        if (entry.state.status === "running") return { ...entry.state, status: "cancelled", progress: null };
        return entry.state;
      })();
      this.evict();
      this.emit();
      return entry.promise;
    }
    /** 取消：立即切到 cancelled（保留上次成功结果），并通知 runner 的 AbortSignal */
    cancel(key) {
      const e = this.entries.get(key);
      if (!e || e.state.status !== "running") return false;
      e.controller.abort();
      this.patch(key, { status: "cancelled", progress: null });
      return true;
    }
    /** 丢弃满足条件的任务（例如棋局世代变化后丢弃旧棋局的全部报告），运行中的先取消 */
    dropWhere(pred) {
      let n = 0;
      for (const [key, e] of [...this.entries]) {
        if (!pred(key, e.state)) continue;
        if (e.state.status === "running") e.controller.abort();
        this.entries.delete(key);
        n++;
      }
      if (n) this.emit();
      return n;
    }
    patch(key, change) {
      const e = this.entries.get(key);
      if (!e) return;
      e.state = { ...e.state, ...change };
      this.evict();
      this.emit();
    }
    evict() {
      while (this.entries.size > this.maxEntries) {
        const victim = [...this.entries].find(([, e]) => e.state.status !== "running");
        if (!victim) return;
        this.entries.delete(victim[0]);
      }
    }
    emit() {
      for (const l of [...this.listeners]) l();
    }
  };

  // plugin-ui/src/settings.ts
  var UI_MODE_KEY = "gosoul.uiMode";
  function diag(stage, detail = "") {
    try {
      void fetch("/api/go-katago/diag", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stage: `settings:${stage}`, detail: typeof detail === "string" ? detail : JSON.stringify(detail) })
      }).catch(() => {
      });
    } catch {
    }
  }
  function createSettingsPage(deps) {
    const { React, h } = deps;
    class Boundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error };
      }
      componentDidCatch(error) {
        diag("render-error", error.message);
      }
      render() {
        if (this.state.error) return deps.h("pre", { style: { padding: 12, whiteSpace: "pre-wrap", color: "#ffb4a8" } }, `\u68CB\u9B42\u8BBE\u7F6E\u9875\u6E32\u67D3\u5931\u8D25\uFF1A${this.state.error.message}`);
        return this.props.children;
      }
    }
    function SettingsPage(owner) {
      const [engine, setEngine] = React.useState(null);
      const [deploy, setDeploy] = React.useState(null);
      const [entries, setEntries] = React.useState([]);
      const [error, setError] = React.useState("");
      const [busy, setBusy] = React.useState("");
      const [mode, setModeState] = React.useState(() => {
        try {
          return localStorage.getItem(UI_MODE_KEY) === "desktop" ? "desktop" : "mobile";
        } catch {
          return "mobile";
        }
      });
      const rpcRef = React.useRef(null);
      React.useEffect(() => {
        diag("mounted");
        return () => diag("unmounted");
      }, []);
      const call = async (type, payload) => {
        try {
          return await rpcRef.current.call(type, payload);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
          return void 0;
        }
      };
      const refresh = async () => {
        const [eng, dep, lib] = await Promise.all([
          call("engineStatus"),
          call("deployStatus"),
          call("libraryList")
        ]);
        if (eng) setEngine(eng);
        if (dep) setDeploy(dep);
        if (lib) setEntries(lib.entries);
      };
      React.useEffect(() => {
        const transport = createHttpTransport({ endpoint: "/api/gosoul/rpc", pollMs: 500 });
        let seq = 0;
        const rpc = {
          async call(type, payload) {
            const response = await transport.call({ requestId: `settings-${Date.now().toString(36)}-${++seq}`, type, payload });
            if (!response.ok) throw new Error(response.error?.message ?? `RPC ${type} \u5931\u8D25`);
            return response.payload;
          },
          subscribe: transport.subscribe
        };
        rpcRef.current = rpc;
        const off = rpc.subscribe((event) => {
          if (event.type === "engineStatus") setEngine(event.payload);
        });
        void refresh();
        return () => {
          off();
          transport.close?.();
        };
      }, []);
      const setMode = (next) => {
        setModeState(next);
        try {
          localStorage.setItem(UI_MODE_KEY, next);
          window.dispatchEvent(new CustomEvent("gosoul-ui-mode", { detail: next }));
        } catch {
        }
      };
      const install = async () => {
        setBusy("install");
        setError("");
        try {
          const result = await call("deployInstall");
          if (result) setDeploy(result);
          await refresh();
        } finally {
          setBusy("");
        }
      };
      const openWorkbench = () => {
        try {
          owner?.close?.();
        } catch {
        }
        setTimeout(() => {
          try {
            deps.onOpenWorkbench();
            diag("open-workbench", "ok");
          } catch (e) {
            diag("open-workbench-fail", e instanceof Error ? e.message : String(e));
          }
        }, 80);
      };
      const loadEntry = async (id) => {
        setBusy(`load:${id}`);
        setError("");
        try {
          const result = await call("libraryOpen", { id, restore: "start" });
          if (result) {
            diag("library-load", { ok: true, startMove: 0, sgfHash: result.sgfHash });
            openWorkbench();
          }
        } finally {
          setBusy("");
        }
      };
      const removeEntry = async (id) => {
        setBusy(`del:${id}`);
        try {
          await call("libraryDelete", { id });
          setEntries((list) => list.filter((e) => e.id !== id));
        } finally {
          setBusy("");
        }
      };
      const card = { background: "var(--dsw-alias-bg-layer-2, #13293d)", border: "1px solid var(--dsw-alias-border-l1, #2b4b63)", borderRadius: 10, padding: "12px 14px", marginBottom: 12 };
      const btn = { minHeight: 38, padding: "0 12px", borderRadius: 7, border: "1px solid var(--dsw-alias-border-l1, #2b4b63)", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 13 };
      const primary = { ...btn, borderColor: "#e8c479", color: "#e8c479", fontWeight: 600 };
      const deployLabel = {
        NOT_INSTALLED: "\u672A\u5B89\u88C5",
        INSTALLING: "\u5B89\u88C5\u4E2D",
        INSTALLED: "\u5DF2\u5B89\u88C5",
        REPAIR_REQUIRED: "\u9700\u8981\u4FEE\u590D",
        FAILED: "\u5B89\u88C5\u5931\u8D25"
      };
      const deployColor = {
        NOT_INSTALLED: "#9aa4b2",
        INSTALLING: "#d4a017",
        INSTALLED: "#22a06b",
        REPAIR_REQUIRED: "#d4a017",
        FAILED: "#dc3b30"
      };
      return h(
        "div",
        { style: { padding: "14px 14px 24px", minHeight: 320, borderRadius: 12, background: "#0f172a", color: "#e6edf3", fontSize: 14 } },
        h("h3", { style: { margin: "0 0 4px" } }, "\u68CB\u9B42 GoSoul"),
        h("p", { style: { margin: "0 0 14px", opacity: 0.6, fontSize: 12 } }, "\u5F15\u64CE\u3001\u4EA4\u4E92\u754C\u9762\u4E0E\u68CB\u8C31\u5E93"),
        error ? h("div", { style: { ...card, borderColor: "#dc3b30", color: "#ffb4a8" } }, error) : null,
        h(
          "section",
          { style: card },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
            h("strong", null, "KataGo \u8FDE\u63A5"),
            h("i", { style: { width: 9, height: 9, borderRadius: 5, background: engine?.state === "ready" ? "#22a06b" : engine?.state === "failed" ? "#dc3b30" : "#9aa4b2" } }),
            h("span", { style: { fontSize: 12, opacity: 0.7 } }, engine ? engine.state === "ready" ? "\u5DF2\u8FDE\u63A5" : engine.state === "failed" ? "\u542F\u52A8\u5931\u8D25" : engine.state : "\u672A\u8FDE\u63A5")
          ),
          h(
            "div",
            { style: { fontSize: 12, opacity: 0.65, lineHeight: 1.7 } },
            h("div", null, `\u7248\u672C\uFF1A${engine?.version ?? "\u672A\u77E5"} \xB7 \u6A21\u578B\uFF1A${engine?.model ?? "\u672A\u77E5"} \xB7 \u540E\u7AEF\uFF1A${engine?.backend ?? "\u672A\u77E5"}`),
            engine?.error ? h("div", { style: { color: "#ffb4a8" } }, engine.error) : null
          ),
          h(
            "div",
            { style: { display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" } },
            h("button", { type: "button", style: primary, onClick: () => void refresh() }, "\u5237\u65B0\u72B6\u6001"),
            h("button", { type: "button", style: btn, onClick: openWorkbench }, "\u6253\u5F00\u4EA4\u4E92\u754C\u9762")
          )
        ),
        h(
          "section",
          { style: card },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
            h("strong", null, "\u5F15\u64CE\u90E8\u7F72"),
            h("span", { style: { fontSize: 12, color: deployColor[deploy?.status ?? "NOT_INSTALLED"] ?? "#9aa4b2" } }, deployLabel[deploy?.status ?? "NOT_INSTALLED"] ?? deploy?.status ?? "\u672A\u68C0\u67E5")
          ),
          h(
            "div",
            { style: { fontSize: 12, opacity: 0.65, lineHeight: 1.7 } },
            h("div", null, deploy?.message ?? "\u5C1A\u672A\u68C0\u67E5"),
            deploy?.version ? h("div", null, `\u7248\u672C\uFF1A${deploy.version}`) : null,
            deploy?.installDir ? h("div", { style: { wordBreak: "break-all" } }, `\u76EE\u5F55\uFF1A${deploy.installDir}`) : null,
            deploy?.error ? h("div", { style: { color: "#ffb4a8" } }, deploy.error) : null
          ),
          h(
            "div",
            { style: { display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" } },
            h(
              "button",
              { type: "button", style: primary, disabled: busy === "install" || deploy?.status === "INSTALLED" || deploy?.status === "INSTALLING", onClick: () => void install() },
              busy === "install" ? "\u6B63\u5728\u5B89\u88C5\u2026" : deploy?.status === "REPAIR_REQUIRED" ? "\u4FEE\u590D\u5F15\u64CE" : deploy?.status === "INSTALLED" ? "\u5DF2\u5B89\u88C5" : "\u4E00\u952E\u5B89\u88C5\u5F15\u64CE"
            ),
            h("button", { type: "button", style: btn, onClick: () => void refresh() }, "\u68C0\u67E5\u66F4\u65B0 / \u91CD\u65B0\u68C0\u6D4B")
          )
        ),
        h(
          "section",
          { style: card },
          h("strong", null, "\u4EA4\u4E92\u754C\u9762\u6A21\u5F0F"),
          h(
            "div",
            { style: { display: "flex", gap: 8, marginTop: 10 } },
            h("button", { type: "button", style: mode === "mobile" ? primary : btn, onClick: () => setMode("mobile") }, "\u79FB\u52A8\u7AEF"),
            h("button", { type: "button", style: mode === "desktop" ? primary : btn, onClick: () => setMode("desktop") }, "\u7535\u8111\u7AEF")
          ),
          h("p", { style: { fontSize: 11, opacity: 0.55, margin: "8px 0 0" } }, "\u5207\u6362\u540E\u6253\u5F00\u300C\u68CB\u9B42\u300D\u5DE5\u4F5C\u53F0\u751F\u6548\uFF1B\u7535\u8111\u7AEF\u4F1A\u52A0\u5BBD\u5E03\u5C40\u3002")
        ),
        h(
          "section",
          { style: card },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h("strong", null, "\u68CB\u8C31\u5E93"),
            h("span", { style: { fontSize: 12, opacity: 0.6 } }, `${entries.length} \u5C40`),
            h("span", { style: { flex: 1 } }),
            h("button", { type: "button", style: btn, onClick: () => void refresh() }, "\u5237\u65B0")
          ),
          entries.length === 0 ? h("p", { style: { fontSize: 12, opacity: 0.55, margin: "10px 0 0" } }, "\u8FD8\u6CA1\u6709\u4FDD\u5B58\u7684\u68CB\u8C31\u3002\u5728\u68CB\u9B42\u5DE5\u4F5C\u53F0\u70B9\u300C\u4FDD\u5B58\u68CB\u8C31\u300D\u5373\u53EF\u5165\u5E93\u3002") : h(
            "div",
            { style: { marginTop: 10, display: "flex", flexDirection: "column", gap: 6 } },
            ...entries.map((e) => h(
              "div",
              { key: e.id, style: { display: "flex", alignItems: "center", gap: 8, padding: "7px 8px", border: "1px solid var(--dsw-alias-border-l1, #2b4b63)", borderRadius: 7 } },
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h("div", { style: { fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, e.name),
                h("div", { style: { fontSize: 11, opacity: 0.55 } }, `${e.source} \xB7 ${e.moveCount} \u624B \xB7 ${e.black || "\u9ED1"} vs ${e.white || "\u767D"}`)
              ),
              h("button", { type: "button", style: btn, disabled: busy === `load:${e.id}`, onClick: () => void loadEntry(e.id) }, "\u6253\u5F00"),
              h("button", { type: "button", style: btn, disabled: busy === `del:${e.id}`, onClick: () => void removeEntry(e.id) }, "\u5220\u9664")
            ))
          )
        )
      );
    }
    return function SettingsPageSafe(owner) {
      return h(Boundary, null, h(SettingsPage, { close: owner?.close }));
    };
  }

  // plugin-ui/src/ui-theme.ts
  var THEME_TOKENS = {
    bgPanel: "rgba(13, 21, 32, 0.78)",
    bgCard: "rgba(9, 15, 24, 0.56)",
    bgNav: "rgba(10, 16, 26, 0.90)",
    border: "1px solid rgba(148, 163, 184, 0.20)",
    borderSubtle: "1px solid rgba(148, 163, 184, 0.13)",
    textPrimary: "#e6edf3",
    textSecondary: "rgba(230, 237, 243, 0.65)",
    accent: "#10b981",
    accentBright: "#34d399",
    accentBg: "rgba(16, 185, 129, 0.16)",
    wood: "#dcb35c",
    grid: "#6b4f1d"
  };
  var glassCard = {
    background: THEME_TOKENS.bgPanel,
    backdropFilter: "blur(12px)",
    border: THEME_TOKENS.border,
    borderRadius: 12,
    padding: 12
  };
  var subCard = {
    background: THEME_TOKENS.bgCard,
    border: THEME_TOKENS.borderSubtle,
    borderRadius: 9,
    padding: 10
  };
  var miniButton = {
    minWidth: 38,
    minHeight: 38,
    padding: "0 10px",
    borderRadius: 8,
    border: "1px solid rgba(148, 163, 184, 0.25)",
    background: "rgba(13, 21, 32, 0.72)",
    color: "inherit",
    cursor: "pointer",
    fontSize: 12
  };
  var primaryButton = {
    ...miniButton,
    borderColor: THEME_TOKENS.accent,
    background: THEME_TOKENS.accentBg,
    color: THEME_TOKENS.accentBright,
    fontWeight: 600
  };
  var ENGINE_LABEL = {
    stopped: "\u672A\u8FDE\u63A5",
    starting: "\u6B63\u5728\u542F\u52A8",
    ready: "\u5DF2\u8FDE\u63A5",
    restarting: "\u6B63\u5728\u91CD\u542F",
    stopping: "\u6B63\u5728\u505C\u6B62",
    failed: "\u542F\u52A8\u5931\u8D25"
  };
  var ENGINE_TONE = {
    stopped: "#9aa4b2",
    starting: "#d4a017",
    ready: "#10b981",
    restarting: "#d4a017",
    stopping: "#9aa4b2",
    failed: "#dc3b30"
  };

  // plugin-ui/src/review-report-panel.ts
  var PHASE_TABS = [
    { id: "all", label: "\u5168\u76D8" },
    { id: "opening", label: "\u5E03\u5C40" },
    { id: "middlegame", label: "\u4E2D\u76D8" },
    { id: "endgame", label: "\u5B98\u5B50" }
  ];
  var QUALITY_BUCKETS = [
    { key: "best", label: "\u6700\u4F73", color: "#10b981" },
    { key: "good", label: "\u597D\u624B", color: "#2dd4bf" },
    { key: "normal", label: "\u4E00\u822C", color: "#94a3b8" },
    { key: "inaccuracy", label: "\u6B20\u4F73", color: "#f59e0b" },
    { key: "mistake", label: "\u5931\u8BEF", color: "#f97316" },
    { key: "blunder", label: "\u6076\u624B", color: "#ef4444" }
  ];
  var TIER_MAP = {
    best: { text: "\u6700\u4F73", color: "#10b981" },
    good: { text: "\u597D\u624B", color: "#2dd4bf" },
    normal: { text: "\u4E00\u822C", color: "#94a3b8" },
    inaccuracy: { text: "\u6B20\u4F73", color: "#f59e0b" },
    mistake: { text: "\u5931\u8BEF", color: "#f97316" },
    blunder: { text: "\u6076\u624B", color: "#ef4444" },
    uncertain: { text: "\u4E0D\u786E\u5B9A", color: "#cbd5e1" }
  };
  function renderWinrateSvg(h, timeline, currentTurn) {
    if (timeline.length === 0) {
      return h("div", { style: { fontSize: 12, opacity: 0.65, padding: "16px 0", textAlign: "center" } }, "\u6682\u65E0\u8D70\u52BF\u6570\u636E");
    }
    const W = 320;
    const H = 110;
    const padX = 10;
    const padY = 10;
    const iw = W - padX * 2;
    const ih = H - padY * 2;
    const n = Math.max(1, timeline.length - 1);
    const blackPts = timeline.map((pt, i) => {
      const x = padX + i / n * iw;
      const y = padY + (1 - pt.blackWinrate) * ih;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const whitePts = timeline.map((pt, i) => {
      const x = padX + i / n * iw;
      const y = padY + pt.blackWinrate * ih;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const curIdx = currentTurn !== void 0 ? timeline.findIndex((t) => t.turn === currentTurn) : -1;
    const curX = curIdx >= 0 ? padX + curIdx / n * iw : null;
    return h(
      "svg",
      { viewBox: `0 0 ${W} ${H}`, style: { width: "100%", height: "auto", display: "block" } },
      h("line", { x1: padX, y1: padY + ih * 0.5, x2: W - padX, y2: padY + ih * 0.5, stroke: "rgba(148,163,184,0.22)", strokeDasharray: "3 3" }),
      h("polyline", { fill: "none", stroke: "#ef4444", strokeWidth: 1.8, points: blackPts }),
      h("polyline", { fill: "none", stroke: "#38bdf8", strokeWidth: 1.5, opacity: 0.85, points: whitePts }),
      curX !== null ? h("line", { x1: curX, y1: padY, x2: curX, y2: H - padY, stroke: "#10b981", strokeWidth: 1.4, strokeDasharray: "2 2" }) : null
    );
  }
  function ReviewReportPanel(props) {
    const { React, h, result, currentRevision, currentTurn, loading, progressText, error, phase } = props;
    const [evalSide, setEvalSide] = React.useState("black");
    const header = h(
      "div",
      { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
      h("button", {
        type: "button",
        onClick: props.onGenerate,
        disabled: loading,
        style: props.primaryButtonStyle
      }, loading ? "\u751F\u6210\u4E2D\u2026" : result ? "\u91CD\u65B0\u751F\u6210\u62A5\u544A" : "\u751F\u6210\u590D\u76D8\u62A5\u544A"),
      props.onFullScanAndReport ? h("button", {
        type: "button",
        onClick: props.onFullScanAndReport,
        disabled: loading,
        style: props.buttonStyle
      }, "\u5168\u76D8\u626B\u63CF\u5E76\u751F\u6210") : null,
      loading ? h("button", { type: "button", onClick: props.onCancel, style: props.buttonStyle }, "\u53D6\u6D88") : null,
      progressText ? h("span", { style: { fontSize: 12, opacity: 0.78 } }, progressText) : null
    );
    if (!result) {
      return h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: 10, paddingTop: 10 } },
        header,
        error ? h("div", { style: { fontSize: 12, color: "#ffb4a8" } }, error) : null,
        h(
          "div",
          { style: { ...glassCard, fontSize: 13, opacity: 0.82, lineHeight: 1.55 } },
          loading ? "\u6B63\u5728\u5206\u6790\u4E0E\u6C47\u603B\u68CB\u5C40\u8BC4\u4F30\uFF0C\u8BF7\u7A0D\u5019\u2026" : "\u8FD8\u6CA1\u6709\u751F\u6210\u590D\u76D8\u62A5\u544A\u3002\u82E5\u5F53\u524D\u68CB\u8C31\u5C1A\u672A\u5168\u76D8\u5206\u6790\uFF0C\u5EFA\u8BAE\u70B9\u51FB\u300C\u5168\u76D8\u626B\u63CF\u5E76\u751F\u6210\u300D\uFF1B\u82E5\u5DF2\u6709\u8DB3\u591F\u7F13\u5B58\u53EF\u76F4\u63A5\u70B9\u300C\u751F\u6210\u590D\u76D8\u62A5\u544A\u300D\u3002"
        )
      );
    }
    const { report, payload, analysisRevision } = result;
    const stale = props.evidenceStale || analysisRevision !== currentRevision;
    const phaseData = report.byPhase[phase] ?? report.byPhase.all;
    const activeMetrics = evalSide === "black" ? phaseData.black : phaseData.white;
    const activeStrength = evalSide === "black" ? payload.strengthDisplay.black : payload.strengthDisplay.white;
    const visibleBlunders = phaseData.blunders.filter((b) => !b.suppressed).slice(0, 6);
    const blackValid = Math.max(1, phaseData.black.validMoves);
    const whiteValid = Math.max(1, phaseData.white.validMoves);
    const evaluatedTotal = report.byPhase.all.black.validMoves + report.byPhase.all.white.validMoves;
    const totalMoves = report.provenance.totalMoves;
    const caveats = [];
    if (totalMoves === 0) {
      caveats.push("\u5F53\u524D\u68CB\u8C31\u6682\u65E0\u7740\u6CD5\u3002");
    } else if (evaluatedTotal < totalMoves) {
      caveats.push(`\u5F53\u524D\u4EC5 ${evaluatedTotal}/${totalMoves} \u624B\u5177\u5907\u6709\u6548\u8BC4\u4F30\uFF08\u5176\u4F59\u624B\u6570\u672A\u8FDB\u7F13\u5B58\u6216\u7F3A\u5C11\u6839\u5C40\u9762\u5206\u6790\uFF09\uFF1B\u53EF\u70B9\u51FB\u300C\u5168\u76D8\u626B\u63CF\u5E76\u751F\u6210\u300D\u8865\u9F50\u6574\u76D8\u7EDF\u8BA1\u3002`);
    }
    if (report.provenance.movesNeedingAllowMoves.length > 0) {
      caveats.push(`\u7B2C ${report.provenance.movesNeedingAllowMoves.slice(0, 12).join("\u3001")}${report.provenance.movesNeedingAllowMoves.length > 12 ? "\u2026" : ""} \u624B\u7F3A\u5C11\u5B9A\u5411\u8865\u7B97\uFF0C\u7ED3\u679C\u6807\u6CE8\u4E3A\u4E0D\u786E\u5B9A\u3002`);
    }
    if (!report.provenance.sameRootEnforced) caveats.push("\u90E8\u5206\u624B\u6570\u672A\u901A\u8FC7\u540C\u6839\u6821\u9A8C\uFF0C\u635F\u5931\u6307\u6807\u4EC5\u4F9B\u53C2\u8003\u3002");
    caveats.push("\u68CB\u529B\u4F30\u8BA1\u672A\u7ECF\u6B63\u5F0F\u5BF9\u5C40\u5E93\u56DE\u5F52\u524D\u7EDF\u4E00\u663E\u793A\u300C\u5B9E\u9A8C/\u672A\u6821\u51C6\u300D\u3002");
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 10, paddingTop: 10 } },
      header,
      error ? h("div", { style: { fontSize: 12, color: "#ffb4a8" } }, error) : null,
      stale ? h(
        "div",
        { style: { padding: "8px 10px", borderRadius: 8, background: "rgba(245,158,11,0.16)", border: "1px solid rgba(245,158,11,0.45)", color: "#fde68a", fontSize: 12 } },
        "\u68CB\u5C40\u6216\u89C4\u5219\u5DF2\u66F4\u6539\uFF0C\u5F53\u524D\u62A5\u544A\u57FA\u4E8E\u65E7\u7248\u672C\uFF0C\u5EFA\u8BAE\u91CD\u65B0\u751F\u6210\u3002"
      ) : null,
      totalMoves > 0 && evaluatedTotal < Math.max(2, Math.floor(totalMoves * 0.5)) ? h(
        "div",
        { style: { padding: "8px 10px", borderRadius: 8, background: "rgba(56,189,248,0.14)", border: "1px solid rgba(56,189,248,0.38)", color: "#bae6fd", fontSize: 12 } },
        `\u63D0\u793A\uFF1A\u6574\u76D8\u5171 ${totalMoves} \u624B\uFF0C\u5F53\u524D\u4EC5 ${evaluatedTotal} \u624B\u6709\u7F13\u5B58\u8BC4\u4F30\uFF0C\u6240\u4EE5\u90E8\u5206\u9636\u6BB5\u663E\u793A 0%\u3002\u70B9\u51FB\u4E0A\u65B9\u300C\u5168\u76D8\u626B\u63CF\u5E76\u751F\u6210\u300D\u5373\u53EF\u5F97\u5230\u5B8C\u6574\u66F2\u7EBF\u4E0E\u5404\u9636\u6BB5\u7EDF\u8BA1\u3002`
      ) : null,
      // 阶段切片 + 黑/白双方对称棋局测评 KPI 四格
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 } },
          h("span", { style: { fontSize: 13, fontWeight: 600 } }, `\u68CB\u5C40\u6D4B\u8BC4 \xB7 ${report.rules} \xB7 \u8D34\u76EE ${report.komi}`),
          h(
            "div",
            { style: { display: "flex", gap: 4 } },
            ...PHASE_TABS.map((t) => h("button", {
              key: t.id,
              type: "button",
              onClick: () => props.onPhaseChange(t.id),
              style: {
                padding: "3px 8px",
                fontSize: 11,
                borderRadius: 6,
                cursor: "pointer",
                border: phase === t.id ? `1px solid ${THEME_TOKENS.accent}` : "1px solid rgba(148,163,184,0.24)",
                background: phase === t.id ? THEME_TOKENS.accentBg : "transparent",
                color: phase === t.id ? THEME_TOKENS.accentBright : "inherit"
              }
            }, t.label))
          )
        ),
        // 黑方 / 白方视角切换
        h(
          "div",
          { style: { display: "flex", gap: 6, marginBottom: 8 } },
          ...["black", "white"].map((s) => h("button", {
            key: s,
            type: "button",
            onClick: () => setEvalSide(s),
            style: {
              padding: "4px 10px",
              fontSize: 12,
              borderRadius: 6,
              cursor: "pointer",
              border: evalSide === s ? `1px solid ${THEME_TOKENS.accent}` : "1px solid rgba(148,163,184,0.22)",
              background: evalSide === s ? THEME_TOKENS.accentBg : "rgba(2,6,23,0.35)",
              color: evalSide === s ? THEME_TOKENS.accentBright : "inherit",
              fontWeight: evalSide === s ? 600 : 400
            }
          }, s === "black" ? `\u9ED1\u65B9\uFF08${phaseData.black.validMoves}\u624B\uFF09` : `\u767D\u65B9\uFF08${phaseData.white.validMoves}\u624B\uFF09`))
        ),
        h(
          "div",
          { style: { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 } },
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 13, fontWeight: 700, color: THEME_TOKENS.accentBright } }, activeStrength.rankRange),
            h("div", { style: { fontSize: 10, color: "#fbbf24", marginTop: 2 } }, activeStrength.badge)
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${(activeMetrics.agreement.top1Rate * 100).toFixed(1)}%`),
            h("div", { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, `${evalSide === "black" ? "\u9ED1" : "\u767D"}\u4E00\u9009\u543B\u5408`)
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700, color: "#38bdf8" } }, `${(activeMetrics.avgDifficulty.complexityC * 100).toFixed(1)}%`),
            h("div", { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, "\u590D\u6742\u5EA6(\u672A\u6821\u51C6)")
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${(activeMetrics.agreement.goodRate * 100).toFixed(1)}%`),
            h("div", { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, `${evalSide === "black" ? "\u9ED1" : "\u767D"}\u597D\u624B\u7387`)
          )
        ),
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.78, marginTop: 8, flexWrap: "wrap", gap: 6 } },
          h("span", null, `\u9ED1\uFF1A\u635F\u76EE ${phaseData.black.avgScoreLoss.toFixed(2)} \xB7 \u6076\u624B ${phaseData.black.qualityDistribution.blunder} \xB7 ${payload.strengthDisplay.black.rankRange}`),
          h("span", null, `\u767D\uFF1A\u635F\u76EE ${phaseData.white.avgScoreLoss.toFixed(2)} \xB7 \u6076\u624B ${phaseData.white.qualityDistribution.blunder} \xB7 ${payload.strengthDisplay.white.rankRange}`)
        )
      ),
      // 胜率走势图
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 } },
          h("strong", { style: { fontSize: 13 } }, "\u80DC\u7387\u8D70\u52BF"),
          h(
            "span",
            { style: { fontSize: 11, opacity: 0.75 } },
            h("span", { style: { color: "#ef4444", marginRight: 8 } }, "\u9ED1\u80DC\u7387"),
            h("span", { style: { color: "#38bdf8" } }, "\u767D\u80DC\u7387")
          )
        ),
        renderWinrateSvg(h, report.timeline, currentTurn)
      ),
      // 问题手 + 黑/白双方对称着手质量横向条形分布
      h(
        "div",
        { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 } },
        h(
          "div",
          { style: glassCard },
          h("strong", { style: { fontSize: 13, display: "block", marginBottom: 6 } }, `\u95EE\u9898\u624B\uFF08${visibleBlunders.length}\uFF09`),
          visibleBlunders.length === 0 ? h("div", { style: { fontSize: 12, opacity: 0.65 } }, "\u5F53\u524D\u9636\u6BB5\u6682\u65E0\u663E\u8457\u5931\u8BEF\u3002") : h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 5 } },
            ...visibleBlunders.map((b) => {
              const meta = TIER_MAP[b.tier] ?? TIER_MAP.uncertain;
              return h(
                "button",
                {
                  key: `${b.nodeId}-${b.turn}`,
                  type: "button",
                  onClick: () => props.onJumpToTurn(b.turn),
                  style: {
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    width: "100%",
                    minHeight: 34,
                    padding: "4px 8px",
                    borderRadius: 7,
                    cursor: "pointer",
                    textAlign: "left",
                    background: "rgba(2,6,23,0.45)",
                    border: `1px solid ${meta.color}`,
                    color: "inherit",
                    fontSize: 11
                  }
                },
                h("span", null, `\u7B2C ${b.turn} \u624B \xB7 ${b.color === "B" ? "\u9ED1" : "\u767D"} \xB7 `, h("b", { style: { color: meta.color } }, meta.text)),
                h("span", { style: { opacity: 0.85 } }, `-${b.scoreLoss.toFixed(1)}\u76EE \u203A`)
              );
            })
          )
        ),
        h(
          "div",
          { style: glassCard },
          h(
            "div",
            { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 } },
            h("strong", { style: { fontSize: 13 } }, "\u7740\u624B\u8D28\u91CF\u5206\u5E03\uFF08\u9ED1\u767D\u5BF9\u7167\uFF09"),
            h("span", { style: { fontSize: 10, opacity: 0.72 } }, "\u4E0A\u9ED1 / \u4E0B\u767D")
          ),
          h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 6 } },
            ...QUALITY_BUCKETS.map((b) => {
              const bCount = phaseData.black.qualityDistribution[b.key] ?? 0;
              const wCount = phaseData.white.qualityDistribution[b.key] ?? 0;
              const bPct = phaseData.black.validMoves > 0 ? bCount / blackValid * 100 : 0;
              const wPct = phaseData.white.validMoves > 0 ? wCount / whiteValid * 100 : 0;
              return h(
                "div",
                { key: b.key, style: { display: "grid", gridTemplateColumns: "32px 1fr 64px", gap: 6, alignItems: "center", fontSize: 11 } },
                h("span", { style: { color: b.color, fontWeight: 600 } }, b.label),
                h(
                  "div",
                  { style: { display: "flex", flexDirection: "column", gap: 2 } },
                  h(
                    "div",
                    { title: `\u9ED1 ${b.label}: ${bCount}`, style: { height: 5, borderRadius: 3, background: "rgba(148,163,184,0.16)", overflow: "hidden" } },
                    h("div", { style: { width: `${Math.min(100, Math.round(bPct))}%`, height: "100%", background: b.color, borderRadius: 3 } })
                  ),
                  h(
                    "div",
                    { title: `\u767D ${b.label}: ${wCount}`, style: { height: 5, borderRadius: 3, background: "rgba(148,163,184,0.12)", overflow: "hidden" } },
                    h("div", { style: { width: `${Math.min(100, Math.round(wPct))}%`, height: "100%", background: b.color, opacity: 0.55, borderRadius: 3 } })
                  )
                ),
                h("span", { style: { textAlign: "right", fontSize: 10, opacity: 0.85 } }, `${bPct.toFixed(0)}% / ${wPct.toFixed(0)}%`)
              );
            })
          )
        )
      ),
      // 限制说明
      h(
        "div",
        { style: { ...glassCard, fontSize: 11, opacity: 0.78, lineHeight: 1.5 } },
        ...caveats.map((c, i) => h("div", { key: i }, `\u2022 ${c}`))
      )
    );
  }

  // plugin-ui/src/home-page.ts
  function HomePage(props) {
    const { h, snap, displayPlayers, engine, deployStatus, recentReport, libraryCount } = props;
    const engineState = engine?.state ?? "stopped";
    const blackName = displayPlayers?.black || snap?.info.playerBlack || "\u9ED1\u65B9";
    const whiteName = displayPlayers?.white || snap?.info.playerWhite || "\u767D\u65B9";
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 12 } },
      // 1. 继续上次 / 当前棋局卡片
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
          h("strong", { style: { fontSize: 15 } }, "\u5F53\u524D\u68CB\u5C40"),
          h("span", { style: { fontSize: 11, opacity: 0.7 } }, snap ? `${snap.size.w}\xD7${snap.size.h} \xB7 ${rulesLabel(snap.info.rules)} \xB7 \u8D34\u76EE ${snap.info.komi}` : "\u672A\u8FDE\u63A5")
        ),
        snap ? h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" } },
          h(
            "div",
            { style: { fontSize: 13, lineHeight: 1.5 } },
            h("div", { style: { fontWeight: 600 } }, `${blackName} vs ${whiteName}`),
            h("div", { style: { fontSize: 12, opacity: 0.72 } }, `\u5F53\u524D\u7B2C ${snap.moveNumber} \u624B \xB7 \u4E3B\u7EBF\u5171 ${Math.max(0, snap.line.length - 1)} \u624B`)
          ),
          h("button", { type: "button", style: primaryButton, onClick: props.onGoReview }, "\u7EE7\u7EED\u590D\u76D8 / \u7814\u7A76")
        ) : h("div", { style: { fontSize: 13, opacity: 0.7 } }, "\u6B63\u5728\u540C\u6B65\u5F53\u524D\u68CB\u5C40\u2026")
      ),
      // 2. 快速开始（精简：导入 SGF 统一归口到「棋谱库」）
      h(
        "div",
        { style: glassCard },
        h("strong", { style: { fontSize: 14, display: "block", marginBottom: 8 } }, "\u5FEB\u901F\u5F00\u59CB"),
        h(
          "div",
          { style: { display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 } },
          h("button", { type: "button", style: miniButton, onClick: props.onNewGame }, "\u65B0\u5EFA\u68CB\u5C40"),
          h("button", { type: "button", style: miniButton, onClick: props.onGoLibrary }, `\u68CB\u8C31\u5E93 (${libraryCount})`)
        )
      ),
      // 3. 引擎与部署状态卡
      h(
        "div",
        { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 } },
        h(
          "div",
          { style: glassCard },
          h(
            "div",
            { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 } },
            h("strong", { style: { fontSize: 14 } }, "KataGo \u5F15\u64CE"),
            h(
              "span",
              { style: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 } },
              h("i", { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
              ENGINE_LABEL[engineState]
            )
          ),
          h(
            "div",
            { style: { fontSize: 12, opacity: 0.72, marginBottom: 8 } },
            `${engine?.model ? `\u6A21\u578B\uFF1A${engine.model}` : "\u672A\u68C0\u6D4B\u5230\u6A21\u578B\u6807\u7B7E"}${deployStatus ? ` \xB7 \u90E8\u7F72\uFF1A${deployStatus.status}` : ""}`
          ),
          h("button", { type: "button", style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onGoMine }, "\u7BA1\u7406\u5F15\u64CE\u4E0E\u4E00\u952E\u90E8\u7F72")
        ),
        // 4. 最近报告卡
        h(
          "div",
          { style: glassCard },
          h(
            "div",
            { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 } },
            h("strong", { style: { fontSize: 14 } }, "\u6700\u8FD1\u590D\u76D8\u62A5\u544A"),
            recentReport ? h("span", { style: { fontSize: 10, padding: "2px 6px", borderRadius: 99, background: "rgba(245,158,11,0.18)", color: "#fbbf24" } }, recentReport.payload.strengthDisplay.black.badge) : null
          ),
          recentReport ? h(
            "div",
            { style: { fontSize: 12, opacity: 0.82, marginBottom: 8 } },
            `\u9ED1\u65B9 ${recentReport.payload.strengthDisplay.black.rankRange} \xB7 \u767D\u65B9 ${recentReport.payload.strengthDisplay.white.rankRange}`
          ) : h("div", { style: { fontSize: 12, opacity: 0.68, marginBottom: 8 } }, "\u8FD8\u6CA1\u6709\u751F\u6210\u590D\u76D8\u62A5\u544A\uFF0C\u53EF\u5728\u590D\u76D8\u9875\u4E00\u952E\u751F\u6210\u3002"),
          h("button", { type: "button", style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onGoReview }, "\u67E5\u770B\u5DE5\u4F5C\u53F0")
        )
      ),
      // 5. 成长与训练说明（不做假曲线/假题库）
      h(
        "div",
        { style: glassCard },
        h("strong", { style: { fontSize: 14, display: "block", marginBottom: 6 } }, "\u6210\u957F\u8D8B\u52BF\u4E0E\u4E13\u9879\u8BAD\u7EC3"),
        h(
          "div",
          { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 } },
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 12, fontWeight: 600, marginBottom: 3 } }, "\u6210\u957F\u66F2\u7EBF"),
            h("div", { style: { fontSize: 12, opacity: 0.68 } }, "\u6682\u65E0\u5386\u53F2\u8D8B\u52BF\u6570\u636E\uFF1B\u68CB\u9B42\u4E0D\u4F1A\u7ED8\u5236\u865A\u6784\u7684\u6BB5\u4F4D\u6210\u957F\u66F2\u7EBF\u3002")
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 12, fontWeight: 600, marginBottom: 3 } }, "\u6B7B\u6D3B\u9898\u8BAD\u7EC3\uFF08MakaGO \u81EA\u9002\u5E94\u5F15\u64CE\uFF09"),
            h("div", { style: { fontSize: 12, opacity: 0.72, marginBottom: 6 } }, "\u652F\u6301 30k\u20139d \u81EA\u9002\u5E94\u5347\u964D\u7EA7\u3001\u9519\u9898\u95F4\u9694\u91CD\u590D\u4E0E SGF \u9898\u96C6\u5BFC\u5165\u3002"),
            h("button", { type: "button", style: { ...miniButton, minHeight: 32, fontSize: 12 }, onClick: props.onGoTsumego }, "\u8FDB\u5165\u6B7B\u6D3B\u8BAD\u7EC3")
          )
        )
      )
    );
  }

  // plugin-ui/src/library-page.ts
  function LibraryPage(props) {
    const { React, h, entries, aliases, busyId, query, sourceFilter, sortBy } = props;
    const [editingId, setEditingId] = React.useState(null);
    const [nameDraft, setNameDraft] = React.useState("");
    const [urlPanelOpen, setUrlPanelOpen] = React.useState(false);
    const [urlDraft, setUrlDraft] = React.useState("");
    const [urlNameDraft, setUrlNameDraft] = React.useState("");
    const [urlBusy, setUrlBusy] = React.useState(false);
    const [urlNotice, setUrlNotice] = React.useState("");
    const urlAttemptRef = React.useRef(0);
    const currentImportIdRef = React.useRef("");
    const q = query.trim().toLowerCase();
    const displayName = (item) => (aliases[item.id] ?? item.name).trim() || item.name;
    const filtered = entries.filter((e) => sourceFilter === "all" || e.source === sourceFilter).filter((e) => {
      if (!q) return true;
      const dn = displayName(e).toLowerCase();
      return dn.includes(q) || e.name.toLowerCase().includes(q) || e.black.toLowerCase().includes(q) || e.white.toLowerCase().includes(q);
    }).slice().sort((a, b) => sortBy === "moves" ? b.moveCount - a.moveCount : b.createdAt.localeCompare(a.createdAt));
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 10 } },
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 } },
          h("strong", { style: { fontSize: 15 } }, `\u68CB\u8C31\u5E93\uFF08${filtered.length}/${entries.length}\uFF09`),
          h(
            "div",
            { style: { display: "flex", gap: 6 } },
            h("button", { type: "button", style: { ...primaryButton, minHeight: 36, fontSize: 12 }, onClick: props.onImportClick }, "\u5BFC\u5165 SGF"),
            props.onImportUrl ? h("button", { type: "button", style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: () => setUrlPanelOpen((v) => !v) }, "\u94FE\u63A5\u5BFC\u5165") : null,
            h("button", { type: "button", style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onRefresh }, "\u5237\u65B0")
          )
        ),
        urlPanelOpen && props.onImportUrl ? h(
          "div",
          { style: { ...subCard, marginBottom: 8, display: "flex", flexDirection: "column", gap: 6 } },
          h("div", { style: { fontSize: 12, fontWeight: 600 } }, "\u68CB\u8C31\u94FE\u63A5\u5BFC\u5165\uFF08OGS / \u91CE\u72D0 chessid \u5DF2\u63A5\u5165\uFF1B\u5176\u4ED6\u683C\u5F0F\u5B9E\u9A8C\u6027\uFF09"),
          h("input", {
            value: urlDraft,
            placeholder: "\u7C98\u8D34\u91CE\u72D0\u5206\u4EAB\u94FE\u63A5\uFF08\u5982 https://h5.foxwq.com/yehunewshare/?chessid=...\uFF09",
            onChange: (e) => setUrlDraft(e.target.value),
            style: { minHeight: 36, borderRadius: 7, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 9px", fontSize: 12 }
          }),
          h(
            "div",
            { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            h("input", {
              value: urlNameDraft,
              placeholder: "\u53EF\u9009\uFF1A\u81EA\u5B9A\u4E49\u68CB\u8C31\u6635\u79F0",
              onChange: (e) => setUrlNameDraft(e.target.value),
              style: { flex: "1 1 140px", minHeight: 34, borderRadius: 7, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 9px", fontSize: 12 }
            }),
            h("button", {
              type: "button",
              disabled: urlBusy || !urlDraft.trim(),
              style: { ...primaryButton, minHeight: 34, fontSize: 12 },
              onClick: async () => {
                const attempt = ++urlAttemptRef.current;
                const importId = `kifu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                currentImportIdRef.current = importId;
                setUrlNotice("");
                setUrlBusy(true);
                try {
                  await props.onImportUrl(urlDraft.trim(), urlNameDraft.trim() || void 0, importId);
                  if (urlAttemptRef.current !== attempt) return;
                  setUrlDraft("");
                  setUrlNameDraft("");
                  setUrlPanelOpen(false);
                } catch (e) {
                  if (urlAttemptRef.current === attempt) setUrlNotice(`\u5BFC\u5165\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
                } finally {
                  if (urlAttemptRef.current === attempt) setUrlBusy(false);
                  currentImportIdRef.current = "";
                }
              }
            }, urlBusy ? "\u62C9\u53D6\u8F6C\u6362\u4E2D\uFF08\u4E0A\u9650 5MB\uFF09\u2026" : "\u8F6C\u6362\u5E76\u5B58\u5165"),
            urlBusy ? h("button", {
              type: "button",
              style: { ...miniButton, minHeight: 34, fontSize: 12 },
              onClick: () => {
                const importId = currentImportIdRef.current;
                urlAttemptRef.current++;
                setUrlBusy(false);
                setUrlNotice("\u5DF2\u8BF7\u6C42\u53D6\u6D88\uFF1B\u82E5\u5BBF\u4E3B\u5DF2\u5B8C\u6210\u5165\u5E93\uFF0C\u8BF7\u5237\u65B0\u5217\u8868\u786E\u8BA4\u3002");
                if (importId && props.onCancelImport) void props.onCancelImport(importId).catch(() => {
                });
              }
            }, "\u53D6\u6D88") : null
          ),
          urlNotice ? h("div", { style: { fontSize: 11, color: "#fde68a" } }, urlNotice) : null
        ) : null,
        h(
          "div",
          { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
          h("input", {
            value: query,
            placeholder: "\u641C\u7D22\u68CB\u8C31\u6635\u79F0\u6216\u9ED1\u767D\u68CB\u624B\u2026",
            onChange: (e) => props.onQueryChange(e.target.value),
            style: { flex: "1 1 180px", minHeight: 38, borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.45)", color: "inherit", padding: "0 10px", fontSize: 13 }
          }),
          h(
            "select",
            {
              value: sourceFilter,
              onChange: (e) => props.onSourceFilterChange(e.target.value),
              style: { minHeight: 38, borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 12 }
            },
            h("option", { value: "all" }, "\u5168\u90E8\u6765\u6E90"),
            h("option", { value: "review" }, "\u590D\u76D8"),
            h("option", { value: "study" }, "\u6253\u8C31"),
            h("option", { value: "import" }, "\u5BFC\u5165")
          ),
          h(
            "select",
            {
              value: sortBy,
              onChange: (e) => props.onSortByChange(e.target.value),
              style: { minHeight: 38, borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 12 }
            },
            h("option", { value: "recent" }, "\u6309\u6700\u8FD1\u4FDD\u5B58"),
            h("option", { value: "moves" }, "\u6309\u624B\u6570")
          )
        ),
        filtered.length === 0 ? h(
          "div",
          { style: { ...subCard, marginTop: 10, fontSize: 13, opacity: 0.72, lineHeight: 1.5 } },
          entries.length === 0 ? "\u6682\u65E0\u4FDD\u5B58\u7684\u68CB\u8C31\uFF0C\u8BF7\u70B9\u51FB\u4E0A\u65B9\u300C\u5BFC\u5165 SGF\u300D\u6216\u5728\u300C\u590D\u76D8\u300D\u9875\u4FDD\u5B58\u4E00\u5C40\u3002" : "\u6CA1\u6709\u7B26\u5408\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u7684\u68CB\u8C31\u3002"
        ) : h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 8, marginTop: 10 } },
          ...filtered.map((item) => {
            const title = displayName(item);
            const isEditing = editingId === item.id;
            return h(
              "div",
              {
                key: item.id,
                style: { ...subCard, display: "flex", flexDirection: "column", gap: 8 }
              },
              h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: 8 } },
                h(
                  "div",
                  { style: { flex: 1, minWidth: 0 } },
                  h("div", { style: { fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, title),
                  h(
                    "div",
                    { style: { fontSize: 11, opacity: 0.68, marginTop: 2 } },
                    `${item.source === "study" ? "\u6253\u8C31" : item.source === "import" ? "\u5BFC\u5165" : "\u590D\u76D8"} \xB7 ${item.moveCount} \u624B${typeof item.mainlineCount === "number" ? `\uFF08\u4E3B\u7EBF ${item.mainlineCount}\uFF09` : ""} \xB7 ${item.createdAt.slice(0, 10)}`
                  )
                ),
                h("button", {
                  type: "button",
                  disabled: busyId === item.id,
                  style: { ...primaryButton, minHeight: 34, padding: "0 10px", fontSize: 12 },
                  onClick: () => props.onOpen(item.id, title)
                }, busyId === item.id ? "\u8F7D\u5165\u4E2D\u2026" : "\u6253\u5F00"),
                h("button", {
                  type: "button",
                  disabled: busyId === item.id,
                  style: { ...miniButton, minHeight: 34, padding: "0 9px", fontSize: 12 },
                  onClick: () => {
                    setEditingId(isEditing ? null : item.id);
                    setNameDraft(title);
                  }
                }, "\u6539\u540D"),
                h("button", {
                  type: "button",
                  disabled: busyId === item.id,
                  style: { ...miniButton, minHeight: 34, padding: "0 9px", fontSize: 12, color: "#fca5a5" },
                  onClick: () => props.onDelete(item.id, title)
                }, "\u5220\u9664")
              ),
              isEditing ? h(
                "div",
                { style: { display: "flex", gap: 6, alignItems: "center" } },
                h("input", {
                  value: nameDraft,
                  placeholder: "\u8F93\u5165\u81EA\u5B9A\u4E49\u68CB\u8C31\u6635\u79F0\u2026",
                  onChange: (e) => setNameDraft(e.target.value),
                  style: { flex: 1, minHeight: 34, borderRadius: 7, border: `1px solid ${THEME_TOKENS.accent}`, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 12 }
                }),
                h("button", {
                  type: "button",
                  style: { ...primaryButton, minHeight: 34, padding: "0 10px", fontSize: 12 },
                  onClick: () => {
                    const clean = nameDraft.trim();
                    if (clean) props.onRename(item.id, clean);
                    setEditingId(null);
                  }
                }, "\u786E\u5B9A"),
                h("button", {
                  type: "button",
                  style: { ...miniButton, minHeight: 34, padding: "0 9px", fontSize: 12 },
                  onClick: () => setEditingId(null)
                }, "\u53D6\u6D88")
              ) : null
            );
          })
        )
      )
    );
  }

  // plugin-ui/src/mine-page.ts
  function MinePage(props) {
    const { React, h, engine, deploy, deployBusy, uiMode, komiDraft, rulesDraft, manualKomi, dirty } = props;
    const engineState = engine?.state ?? "stopped";
    const [llmProvider, setLlmProvider] = React.useState("none");
    const [llmBase, setLlmBase] = React.useState("");
    const [llmModel, setLlmModel] = React.useState("");
    const [llmKey, setLlmKey] = React.useState("");
    const [llmStatus, setLlmStatus] = React.useState("");
    const [llmBusy, setLlmBusy] = React.useState(false);
    const refreshLlm = async () => {
      try {
        const res = await props.onLlmCall("commentaryLlmConfig", { action: "get" });
        const c = res.config;
        if (!c) return;
        setLlmProvider(c.provider ?? "none");
        setLlmBase(c.baseUrl ?? "");
        setLlmModel(c.model ?? "");
        setLlmStatus(c.enabled ? `\u5DF2\u542F\u7528 \xB7 Key ${c.hasKey ? "\u5DF2\u4FDD\u5B58" : "\u672A\u4FDD\u5B58"}` : "\u672A\u542F\u7528\uFF08\u65E0\u5916\u53D1\uFF09");
      } catch (e) {
        setLlmStatus(e instanceof Error ? e.message : String(e));
      }
    };
    React.useEffect(() => {
      void refreshLlm();
    }, []);
    const saveLlm = async () => {
      setLlmBusy(true);
      setLlmStatus("\u4FDD\u5B58\u4E2D\u2026");
      try {
        await props.onLlmCall("commentaryLlmConfig", {
          action: "set",
          provider: llmProvider === "none" ? "none" : llmProvider,
          ...llmBase ? { baseUrl: llmBase } : {},
          ...llmModel ? { model: llmModel } : {},
          ...llmKey ? { apiKey: llmKey } : {}
        });
        setLlmKey("");
        await refreshLlm();
        setLlmStatus("\u5DF2\u4FDD\u5B58\u5230 ~/.gosoul/llm.json");
      } catch (e) {
        setLlmStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLlmBusy(false);
      }
    };
    const testLlm = async () => {
      setLlmBusy(true);
      setLlmStatus("\u6D4B\u8BD5\u4E2D\u2026");
      try {
        const res = await props.onLlmCall("commentaryLlmConfig", { action: "test" });
        setLlmStatus(res.result?.ok ? `\u8FDE\u63A5\u6210\u529F \xB7 ${res.result.provider ?? ""}` : `\u5931\u8D25\uFF1A${res.result?.message ?? "\u672A\u77E5"}`);
      } catch (e) {
        setLlmStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLlmBusy(false);
      }
    };
    const disableLlm = async () => {
      setLlmBusy(true);
      try {
        await props.onLlmCall("commentaryLlmConfig", { action: "set", provider: "none" });
        setLlmProvider("none");
        setLlmKey("");
        setLlmStatus("\u5DF2\u5173\u95ED\u5916\u53D1");
      } catch (e) {
        setLlmStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLlmBusy(false);
      }
    };
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 12 } },
      // 1. 引擎状态与启停
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
          h("strong", { style: { fontSize: 14 } }, "KataGo \u5F15\u64CE\u63A7\u5236"),
          h(
            "span",
            { style: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 } },
            h("i", { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
            ENGINE_LABEL[engineState]
          )
        ),
        h(
          "div",
          { style: { fontSize: 12, opacity: 0.75, marginBottom: 8, lineHeight: 1.45 } },
          `\u7248\u672C\uFF1A${engine?.version || "\u672A\u77E5"} \xB7 \u6A21\u578B\uFF1A${engine?.model || "\u672A\u6807\u6CE8"} \xB7 \u540E\u7AEF\uFF1A${engine?.backend || "\u672A\u6807\u6CE8"}`
        ),
        h(
          "div",
          { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          h("button", { type: "button", style: primaryButton, onClick: () => props.onEngineAction("engineStart"), disabled: engineState !== "stopped" && engineState !== "failed" }, "\u542F\u52A8\u5F15\u64CE"),
          h("button", { type: "button", style: miniButton, onClick: () => props.onEngineAction("engineStop"), disabled: engineState !== "ready" && engineState !== "starting" }, "\u505C\u6B62"),
          h("button", { type: "button", style: miniButton, onClick: () => props.onEngineAction("engineRestart") }, "\u91CD\u542F")
        ),
        engine?.error ? h("div", { style: { marginTop: 8, fontSize: 12, color: "#ffb4a8" } }, engine.error) : null
      ),
      // 2. 一键部署与修复
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 } },
          h("strong", { style: { fontSize: 14 } }, "\u4E00\u952E\u90E8\u7F72\u4E0E\u73AF\u5883\u4FEE\u590D"),
          h("span", { style: { fontSize: 12, opacity: 0.78 } }, deploy?.status ?? "\u672A\u77E5")
        ),
        h("div", { style: { fontSize: 12, opacity: 0.75, marginBottom: 8 } }, deploy?.message ?? "\u70B9\u51FB\u5237\u65B0\u68C0\u6D4B\u672C\u5730 KataGo \u8FD0\u884C\u73AF\u5883\u3002"),
        h(
          "div",
          { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          h("button", { type: "button", style: primaryButton, disabled: deployBusy, onClick: props.onDeployInstall }, deployBusy ? "\u90E8\u7F72\u4E2D\u2026" : "\u4E00\u952E\u5B89\u88C5 / \u4FEE\u590D"),
          h("button", { type: "button", style: miniButton, disabled: deployBusy, onClick: props.onRefreshDeploy }, "\u5237\u65B0\u72B6\u6001")
        ),
        deploy?.error ? h("div", { style: { marginTop: 8, fontSize: 12, color: "#ffb4a8" } }, deploy.error) : null
      ),
      // 3. 棋局规则与贴目
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
          h("strong", { style: { fontSize: 14 } }, "\u5F53\u524D\u68CB\u5C40\u89C4\u5219\u4E0E\u8D34\u76EE"),
          manualKomi ? h("span", { style: { fontSize: 10, padding: "2px 6px", borderRadius: 999, background: "rgba(56,189,248,0.18)", color: "#7dd3fc" } }, "\u624B\u52A8\u8D34\u76EE") : null
        ),
        h(
          "div",
          { style: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 } },
          ...SETTINGS_PRESETS.map((preset) => {
            const active = rulesDraft === preset.rules && Number(komiDraft) === preset.komi;
            return h("button", {
              key: preset.id,
              type: "button",
              style: active ? primaryButton : miniButton,
              onClick: () => {
                if (props.onPresetSelect) props.onPresetSelect(preset);
                else {
                  props.onKomiChange(String(preset.komi));
                  props.onRulesChange(preset.rules);
                }
              }
            }, preset.label);
          })
        ),
        h(
          "div",
          { style: { display: "flex", gap: 6, alignItems: "center", marginBottom: 8 } },
          h("button", { type: "button", style: miniButton, onClick: () => props.onKomiChange(String((Number(komiDraft) || 0) - 0.5)) }, "\u22120.5"),
          h("input", {
            value: komiDraft,
            inputMode: "decimal",
            onChange: (e) => props.onKomiChange(e.target.value),
            style: { width: 92, minHeight: 40, borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.45)", color: "inherit", textAlign: "center" }
          }),
          h("button", { type: "button", style: miniButton, onClick: () => props.onKomiChange(String((Number(komiDraft) || 0) + 0.5)) }, "+0.5")
        ),
        h("select", {
          value: rulesDraft,
          onChange: (e) => props.onRulesChange(e.target.value),
          style: { width: "100%", minHeight: 42, borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 10px", marginBottom: 6 }
        }, ...RULES_OPTIONS.map((r) => h("option", { key: r.value, value: r.value }, r.label))),
        (() => {
          const note = RULES_OPTIONS.find((r) => r.value === rulesDraft)?.note;
          return note ? h("div", { style: { fontSize: 11, opacity: 0.72, marginBottom: 8 } }, note) : null;
        })(),
        h(
          "div",
          { style: { display: "flex", gap: 8 } },
          h("button", { type: "button", style: primaryButton, disabled: !dirty, onClick: props.onApplyRules }, "\u5E94\u7528\u8BBE\u7F6E"),
          h("button", { type: "button", style: miniButton, onClick: props.onResetRules }, "\u8FD8\u539F")
        )
      ),
      // 4. 界面布局
      h(
        "div",
        { style: glassCard },
        h("strong", { style: { fontSize: 14, display: "block", marginBottom: 8 } }, "\u754C\u9762\u5E03\u5C40\u6A21\u5F0F"),
        h(
          "div",
          { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          h("button", { type: "button", style: uiMode === "mobile" ? primaryButton : miniButton, onClick: () => props.onUiModeChange("mobile") }, "\u79FB\u52A8\u5355\u680F"),
          h("button", { type: "button", style: uiMode === "desktop" ? primaryButton : miniButton, onClick: () => props.onUiModeChange("desktop") }, "\u684C\u9762\u53CC\u680F")
        )
      ),
      // 5. AI 讲解 LLM 配置
      h(
        "div",
        { style: glassCard },
        h("strong", { style: { fontSize: 14, display: "block", marginBottom: 8 } }, "AI \u8BB2\u89E3 \xB7 LLM \u914D\u7F6E"),
        h(
          "div",
          { style: { fontSize: 11, opacity: 0.72, marginBottom: 8, lineHeight: 1.5 } },
          "Key \u53EA\u4FDD\u5B58\u5728\u5BBF\u4E3B\u7684 ~/.gosoul/llm.json\uFF1B\u4E0D\u5199\u5165\u4ED3\u5E93\u3001\u4E0D\u8FD4\u56DE\u524D\u7AEF\u3002\u65E0\u914D\u7F6E\u65F6\u53EA\u663E\u793A\u786E\u5B9A\u6027\u4E8B\u5B9E\u4E0E PV\u3002"
        ),
        h(
          "div",
          { style: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 6, marginBottom: 8 } },
          h(
            "select",
            { value: llmProvider, onChange: (e) => setLlmProvider(e.target.value), style: { minHeight: 36, borderRadius: 7, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit" } },
            h("option", { value: "none" }, "\u5173\u95ED\u5916\u53D1"),
            h("option", { value: "openai" }, "OpenAI \u517C\u5BB9 / DeepSeek / \u672C\u5730"),
            h("option", { value: "anthropic" }, "Anthropic Claude"),
            h("option", { value: "gemini" }, "Google Gemini")
          ),
          h("input", { value: llmBase, placeholder: "Base URL\uFF08OpenAI \u517C\u5BB9\uFF09", onChange: (e) => setLlmBase(e.target.value), style: { minHeight: 36, borderRadius: 7, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 11 } }),
          h("input", { value: llmModel, placeholder: "Model", onChange: (e) => setLlmModel(e.target.value), style: { minHeight: 36, borderRadius: 7, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 11 } }),
          h("input", { value: llmKey, placeholder: "API Key\uFF08\u5DF2\u4FDD\u5B58\u53EF\u7559\u7A7A\uFF09", type: "password", onChange: (e) => setLlmKey(e.target.value), style: { minHeight: 36, borderRadius: 7, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 11 } })
        ),
        h(
          "div",
          { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
          h("button", { type: "button", style: primaryButton, disabled: llmBusy, onClick: () => void saveLlm() }, "\u4FDD\u5B58"),
          h("button", { type: "button", style: miniButton, disabled: llmBusy, onClick: () => void testLlm() }, "\u6D4B\u8BD5\u8FDE\u63A5"),
          h("button", { type: "button", style: miniButton, disabled: llmBusy, onClick: () => void disableLlm() }, "\u5173\u95ED\u5916\u53D1")
        ),
        llmStatus ? h("div", { style: { marginTop: 6, fontSize: 11, opacity: 0.72 } }, llmStatus) : null
      ),
      // 6. 实验性说明
      h(
        "div",
        { style: { ...glassCard, fontSize: 12, opacity: 0.72, lineHeight: 1.55 } },
        h("strong", { style: { display: "block", marginBottom: 4, fontSize: 13 } }, "\u5173\u4E8E\u4E0E\u5B9E\u9A8C\u6027\u8BF4\u660E"),
        h("div", null, "\u2022 \u68CB\u529B\u4F30\u8BA1\u5F53\u524D\u6807\u8BB0\u4E3A\u300C\u5B9E\u9A8C/\u672A\u6821\u51C6\u300D\uFF0C\u5728\u771F\u5B9E\u5BF9\u5C40\u5E93\u6B63\u5F0F\u56DE\u5F52\u524D\u4EC5\u4F5C\u53C2\u8003\u3002"),
        h("div", null, "\u2022 Human SL \u4EBA\u7C7B\u7B56\u7565\u6A21\u578B\u5165\u53E3\u5DF2\u9690\u85CF\uFF0C\u5F85\u6743\u91CD\u4E0E\u771F\u673A\u63A8\u7406\u9A8C\u8BC1\u901A\u8FC7\u540E\u5F00\u653E\u3002"),
        h("div", null, "\u2022 \u68CB\u9B42 GoSoul \u4E3A\u5F00\u6E90\u56F4\u68CB\u5206\u6790\u5DE5\u4F5C\u53F0\uFF0C\u6240\u6709\u5206\u6790\u5747\u6765\u81EA\u672C\u5730 KataGo \u5F15\u64CE\u3002")
      )
    );
  }

  // packages/tsumego/src/types.ts
  function rankToIndex(rank) {
    const clamped = Math.max(-30, Math.min(9, Math.round(rank)));
    return clamped < 0 ? clamped + 30 : clamped + 29;
  }
  function indexToRank(index) {
    const i = Math.max(0, Math.min(38, Math.round(index)));
    return i <= 29 ? i - 30 : i - 29;
  }
  function formatRank(rank) {
    const r = rank === 0 ? -1 : Math.max(-30, Math.min(9, Math.round(rank)));
    return r < 0 ? `${Math.abs(r)}k` : `${r}d`;
  }
  function parseRankLabel(raw, fallback = -10) {
    if (!raw) return fallback;
    const s = raw.trim().toLowerCase();
    const kMatch = s.match(/(\d+)\s*(k|kyu|级)/i);
    if (kMatch) {
      const n = Math.max(1, Math.min(30, Number(kMatch[1])));
      return -n;
    }
    const dMatch = s.match(/(\d+)\s*(d|dan|p|段)/i);
    if (dMatch) {
      const n = Math.max(1, Math.min(9, Number(dMatch[1])));
      return n;
    }
    return fallback;
  }

  // packages/tsumego/src/sgf-tsumego.ts
  var CORRECT_RE = /\b(right|correct|solved)\b|正解|正确|过关/i;
  var WRONG_RE = /\b(wrong|fail|failed|incorrect)\b|失败|错误|不对/i;
  function parseSize(raw) {
    if (!raw) return { w: 19, h: 19 };
    const parts = raw.split(":");
    const w = Math.max(5, Math.min(19, Number(parts[0]) || 19));
    const h = Math.max(5, Math.min(19, Number(parts[1] ?? parts[0]) || w));
    return { w, h };
  }
  function buildTree(raw, size, seqRef, allPoints) {
    const id = `tn-${++seqRef.n}`;
    let move = null;
    if (raw.props.B?.[0] !== void 0) {
      const pt = sgfToPoint(raw.props.B[0], size);
      if (pt !== void 0) {
        move = { color: "B", point: pt };
        if (pt) allPoints.push(pt);
      }
    } else if (raw.props.W?.[0] !== void 0) {
      const pt = sgfToPoint(raw.props.W[0], size);
      if (pt !== void 0) {
        move = { color: "W", point: pt };
        if (pt) allPoints.push(pt);
      }
    }
    const comment = (raw.props.C ?? []).join("\n").trim();
    const children = raw.children.map((c) => buildTree(c, size, seqRef, allPoints));
    const explicitWrong = WRONG_RE.test(comment) || !!raw.props.WV || !!raw.props.BM;
    const explicitCorrect = !explicitWrong && (CORRECT_RE.test(comment) || !!raw.props.TE || !!raw.props.IT);
    const hasCorrectChild = children.some((c) => c.isCorrect);
    const isTerminalSuccess = explicitCorrect && children.length === 0;
    const isCorrect = !explicitWrong && (explicitCorrect || hasCorrectChild);
    const isWrong = explicitWrong || children.length === 0 && !explicitCorrect && comment.length > 0 && WRONG_RE.test(comment);
    return {
      id,
      move,
      comment,
      isCorrect,
      isTerminalSuccess,
      isWrong,
      children
    };
  }
  function ensureFallbackMainline(root) {
    const anyCorrect = (n) => n.isCorrect || n.children.some(anyCorrect);
    if (anyCorrect(root)) return;
    let cur = root;
    while (cur) {
      if (!cur.isWrong) cur.isCorrect = true;
      if (cur.children.length === 0) {
        if (!cur.isWrong) cur.isTerminalSuccess = true;
        break;
      }
      cur = cur.children[0];
    }
  }
  function findFirstHint(node, size) {
    const first = node.children.find((c) => c.isCorrect && c.move?.point);
    if (!first?.move?.point) return void 0;
    const cols = "ABCDEFGHJKLMNOPQRST";
    return `${cols[first.move.point.x] ?? ""}${size.h - first.move.point.y}`;
  }
  function computeViewport(points, size) {
    if (points.length === 0) return { minX: 0, maxX: size.w - 1, minY: 0, maxY: size.h - 1 };
    let minX = size.w - 1, maxX = 0, minY = size.h - 1, maxY = 0;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return {
      minX: Math.max(0, minX - 2),
      maxX: Math.min(size.w - 1, maxX + 2),
      minY: Math.max(0, minY - 2),
      maxY: Math.min(size.h - 1, maxY + 2)
    };
  }
  function parseTsumegoSgfCollection(sgfText, meta) {
    const roots = parseSgfCollection(sgfText);
    return roots.map((raw, idx) => {
      const size = parseSize(raw.props.SZ?.[0]);
      const setupB = expandPointList(raw.props.AB ?? [], size);
      const setupW = expandPointList(raw.props.AW ?? [], size);
      const allPoints = [...setupB, ...setupW];
      const root = buildTree(raw, size, { n: 0 }, allPoints);
      ensureFallbackMainline(root);
      const firstChildColor = root.children[0]?.move?.color;
      const plRaw = raw.props.PL?.[0]?.toUpperCase();
      const toPlay = plRaw === "W" ? "W" : plRaw === "B" ? "B" : firstChildColor ?? "B";
      const rankRaw = raw.props.RK?.[0] ?? raw.props.BR?.[0] ?? raw.props.GN?.[0];
      const rank = parseRankLabel(rankRaw, meta.defaultRank ?? -10);
      const title = (raw.props.GN?.[0] ?? raw.props.EV?.[0] ?? `\u6B7B\u6D3B\u9898 #${idx + 1}`).trim();
      const firstMove = root.children.find((c) => c.isCorrect)?.move?.point;
      const cols = "ABCDEFGHJKLMNOPQRST";
      const hint = firstMove ? `${cols[firstMove.x] ?? "?"}${size.h - firstMove.y}` : findFirstHint(root, size);
      return {
        id: `${meta.idPrefix ?? meta.collectionId}-${idx + 1}`,
        collectionId: meta.collectionId,
        title,
        rank,
        rankLabel: formatRank(rank),
        category: meta.category ?? "life_death",
        boardSize: size,
        toPlay,
        setup: { B: setupB, W: setupW },
        viewport: computeViewport(allPoints, size),
        root,
        hint
      };
    });
  }
  function parseMakaGoManifest(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || !Array.isArray(parsed.collections)) {
      throw new Error("\u65E0\u6548\u7684 MakaGO \u9898\u5E93\u7D22\u5F15\u683C\u5F0F\uFF1A\u7F3A\u5C11 collections \u6570\u7EC4");
    }
    return parsed.collections.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? "",
      category: c.category ?? "life_death",
      rankRange: [parseRankLabel(c.minRank, -20), parseRankLabel(c.maxRank, 5)],
      totalCount: Math.max(0, Number(c.count) || 0),
      sourceFormat: "makago-sgf",
      shardPath: c.shardPath
    }));
  }

  // packages/tsumego/src/adaptive.ts
  function createInitialTrainingProfile(initialRank = -12) {
    const idx = rankToIndex(initialRank);
    return {
      rating: idx * 100,
      currentRank: indexToRank(idx),
      streak: 0,
      bestStreak: 0,
      attempts: 0,
      solved: 0,
      perCollection: {},
      dueReviewIds: [],
      solvedIds: [],
      history: []
    };
  }
  function recordAttempt(profile, problem, outcome, elapsedMs, now = Date.now()) {
    const problemScore = rankToIndex(problem.rank) * 100;
    const expected = 1 / (1 + Math.pow(10, (problemScore - profile.rating) / 400));
    const kFactor = profile.attempts < 20 ? 64 : 40;
    let actual = 0;
    if (outcome === "solved_first_try") actual = elapsedMs > 0 && elapsedMs < 2e4 ? 1.05 : 1;
    else if (outcome === "solved_with_retry") actual = 0.55;
    else if (outcome === "failed") actual = 0;
    else actual = expected;
    const delta = outcome === "skipped" ? 0 : Math.round(kFactor * (actual - expected));
    let nextRating = Math.max(0, Math.min(3800, profile.rating + delta));
    const nextStreak = outcome === "solved_first_try" ? profile.streak + 1 : outcome === "solved_with_retry" ? profile.streak : 0;
    if (outcome === "solved_first_try" && nextStreak > 0 && nextStreak % 3 === 0) {
      nextRating = Math.min(3800, nextRating + 45);
    } else if (outcome === "failed" && profile.history.slice(-1)[0]?.outcome === "failed") {
      nextRating = Math.max(0, nextRating - 40);
    }
    const nextRank = indexToRank(Math.round(nextRating / 100));
    const prevCol = profile.perCollection[problem.collectionId] ?? { attempted: 0, solved: 0 };
    const isSolved = outcome === "solved_first_try" || outcome === "solved_with_retry";
    const solvedSet = new Set(profile.solvedIds);
    const dueSet = new Set(profile.dueReviewIds);
    if (isSolved) {
      solvedSet.add(problem.id);
      dueSet.delete(problem.id);
    } else if (outcome === "failed") {
      dueSet.add(problem.id);
    }
    return {
      rating: nextRating,
      currentRank: nextRank,
      streak: nextStreak,
      bestStreak: Math.max(profile.bestStreak, nextStreak),
      attempts: profile.attempts + (outcome === "skipped" ? 0 : 1),
      solved: profile.solved + (isSolved ? 1 : 0),
      perCollection: {
        ...profile.perCollection,
        [problem.collectionId]: {
          attempted: prevCol.attempted + (outcome === "skipped" ? 0 : 1),
          solved: prevCol.solved + (isSolved ? 1 : 0)
        }
      },
      dueReviewIds: [...dueSet],
      solvedIds: [...solvedSet],
      history: [
        ...profile.history.slice(-199),
        {
          problemId: problem.id,
          collectionId: problem.collectionId,
          rank: problem.rank,
          outcome,
          elapsedMs,
          at: now
        }
      ]
    };
  }
  function selectNextProblem(problems, profile, filter = {}) {
    const pool = problems.filter((p) => {
      if (filter.collectionId && filter.collectionId !== "all" && p.collectionId !== filter.collectionId) return false;
      if (filter.category && p.category !== filter.category) return false;
      return true;
    });
    if (pool.length === 0) return null;
    const lastId = profile.history[profile.history.length - 1]?.problemId;
    const recentIds = new Set(profile.history.slice(-5).map((h) => h.problemId));
    const solvedSet = new Set(profile.solvedIds);
    if ((filter.preferDueReview ?? true) && profile.dueReviewIds.length > 0 && profile.attempts % 4 === 3) {
      const due = pool.find((p) => profile.dueReviewIds.includes(p.id) && p.id !== lastId);
      if (due) return due;
    }
    const targetIdx = rankToIndex(filter.targetRank ?? profile.currentRank);
    const scoreCandidate = (p) => {
      const dist = Math.abs(rankToIndex(p.rank) - targetIdx);
      const solvedPenalty = solvedSet.has(p.id) ? 100 : 0;
      const recentPenalty = recentIds.has(p.id) ? 40 : 0;
      const samePenalty = p.id === lastId ? 200 : 0;
      return dist * 10 + solvedPenalty + recentPenalty + samePenalty;
    };
    let best = pool[0];
    let bestScore = scoreCandidate(best);
    for (let i = 1; i < pool.length; i++) {
      const cand = pool[i];
      const sc = scoreCandidate(cand);
      if (sc < bestScore) {
        best = cand;
        bestScore = sc;
      }
    }
    return best;
  }

  // packages/tsumego/src/session.ts
  var TsumegoSession = class {
    constructor(problem, now = Date.now()) {
      __publicField(this, "problem");
      __publicField(this, "game");
      __publicField(this, "nodeStack");
      __publicField(this, "status", "playing");
      __publicField(this, "attemptsOnCurrent", 0);
      __publicField(this, "startedAt");
      __publicField(this, "lastComment", "");
      this.problem = problem;
      this.startedAt = now;
      this.game = this.buildInitialGame(problem);
      this.nodeStack = [problem.root];
      this.lastComment = problem.root.comment || `${problem.toPlay === "B" ? "\u9ED1\u5148" : "\u767D\u5148"} \xB7 ${problem.rankLabel}`;
    }
    buildInitialGame(problem) {
      const cols = "abcdefghijklmnopqrs";
      const toSgf = (p) => `${cols[p.x] ?? "a"}${cols[p.y] ?? "a"}`;
      const ab = problem.setup.B.map((p) => `[${toSgf(p)}]`).join("");
      const aw = problem.setup.W.map((p) => `[${toSgf(p)}]`).join("");
      const sgf = `(;GM[1]FF[4]SZ[${problem.boardSize.w}]PL[${problem.toPlay}]${ab ? `AB${ab}` : ""}${aw ? `AW${aw}` : ""})`;
      return Game.fromSgf(sgf, { mode: "lenient" });
    }
    getSnapshot() {
      return this.game.getSnapshot();
    }
    getStatus() {
      return this.status;
    }
    getComment() {
      return this.lastComment;
    }
    getAttempts() {
      return this.attemptsOnCurrent;
    }
    getElapsedMs(now = Date.now()) {
      return Math.max(0, now - this.startedAt);
    }
    getHintPoint() {
      const cur = this.nodeStack[this.nodeStack.length - 1];
      const best = cur.children.find((c) => c.isCorrect && c.move?.point);
      return best?.move?.point ?? null;
    }
    retry(now = Date.now()) {
      this.game = this.buildInitialGame(this.problem);
      this.nodeStack = [this.problem.root];
      this.status = "playing";
      this.attemptsOnCurrent++;
      this.startedAt = now;
      this.lastComment = this.problem.root.comment || "\u5DF2\u91CD\u7F6E\uFF0C\u8BF7\u91CD\u65B0\u601D\u8003";
    }
    playMove(point) {
      if (this.status !== "playing") {
        return { accepted: false, reason: "\u672C\u9898\u5DF2\u7ED3\u675F\uFF0C\u8BF7\u70B9\u91CD\u505A\u6216\u4E0B\u4E00\u9898", status: this.status, comment: this.lastComment };
      }
      const outcome = this.game.play(point);
      if (!outcome.ok) {
        return {
          accepted: false,
          reason: outcome.reason === "occupied" ? "\u8BE5\u5904\u5DF2\u6709\u5B50" : outcome.reason === "ko" ? "\u6253\u52AB\u7981\u7740" : "\u975E\u6CD5\u843D\u5B50",
          status: this.status,
          comment: this.lastComment
        };
      }
      const curNode = this.nodeStack[this.nodeStack.length - 1];
      const playerColor = this.problem.toPlay;
      const matched = curNode.children.find(
        (c) => c.move && c.move.color === playerColor && samePoint(c.move.point, point)
      );
      if (!matched) {
        this.status = "wrong";
        this.attemptsOnCurrent++;
        this.lastComment = "\u672A\u5728\u6B63\u89E3\u53D8\u5316\u4E2D\uFF08\u9519\u7740\uFF09\uFF0C\u53EF\u70B9\u51FB\u91CD\u505A\u518D\u8BD5\u3002";
        return {
          accepted: true,
          status: "wrong",
          comment: this.lastComment,
          outcome: "failed"
        };
      }
      this.nodeStack.push(matched);
      if (matched.isWrong && matched.children.length === 0) {
        this.status = "wrong";
        this.attemptsOnCurrent++;
        this.lastComment = matched.comment || "\u8BE5\u53D8\u5316\u5931\u8D25\uFF0C\u8BF7\u91CD\u505A\u3002";
        return { accepted: true, status: "wrong", comment: this.lastComment, outcome: "failed" };
      }
      if (matched.isTerminalSuccess || matched.isCorrect && matched.children.length === 0) {
        this.status = "solved";
        const attOutcome = this.attemptsOnCurrent === 0 ? "solved_first_try" : "solved_with_retry";
        this.lastComment = matched.comment || "\u6B63\u89E3\uFF01\u505A\u9898\u6210\u529F\u3002";
        return { accepted: true, status: "solved", comment: this.lastComment, outcome: attOutcome };
      }
      const oppColor = opposite(playerColor);
      const reply = matched.children.find((c) => c.move && c.move.color === oppColor) ?? matched.children[0];
      if (!reply || !reply.move?.point) {
        this.status = matched.isCorrect ? "solved" : "wrong";
        this.lastComment = matched.comment || (this.status === "solved" ? "\u6B63\u89E3\uFF01" : "\u53D8\u5316\u5931\u8D25");
        return {
          accepted: true,
          status: this.status,
          comment: this.lastComment,
          outcome: this.status === "solved" ? this.attemptsOnCurrent === 0 ? "solved_first_try" : "solved_with_retry" : "failed"
        };
      }
      this.game.play(reply.move.point);
      this.nodeStack.push(reply);
      if (reply.isWrong || !reply.isCorrect) {
        if (reply.children.length === 0) {
          this.status = "wrong";
          this.attemptsOnCurrent++;
          this.lastComment = reply.comment || "\u5BF9\u624B\u53CD\u51FB\u6210\u7ACB\uFF0C\u672C\u9898\u5931\u8D25\u3002";
          return {
            accepted: true,
            status: "wrong",
            comment: this.lastComment,
            opponentMove: reply.move.point,
            outcome: "failed"
          };
        }
      }
      if (reply.isTerminalSuccess || reply.isCorrect && reply.children.length === 0) {
        this.status = "solved";
        const attOutcome = this.attemptsOnCurrent === 0 ? "solved_first_try" : "solved_with_retry";
        this.lastComment = reply.comment || "\u6B63\u89E3\uFF01\u505A\u9898\u6210\u529F\u3002";
        return {
          accepted: true,
          status: "solved",
          comment: this.lastComment,
          opponentMove: reply.move.point,
          outcome: attOutcome
        };
      }
      this.lastComment = reply.comment || matched.comment || "\u8BF7\u7EE7\u7EED\u5BFB\u627E\u4E0B\u4E00\u624B";
      return {
        accepted: true,
        status: "playing",
        comment: this.lastComment,
        opponentMove: reply.move.point
      };
    }
  };

  // packages/tsumego/src/builtin-pack.ts
  var BUILTIN_COLLECTIONS = [
    {
      id: "builtin-basics",
      name: "\u6B7B\u6D3B\u57FA\u7840\u7CBE\u9009\uFF0814k\u20136k\uFF09",
      description: "\u5305\u542B\u76F4\u4E09\u70B9\u773C\u3001\u66F2\u56DB\u70B9\u6740\u3001\u8FB9\u8DEF\u5012\u6251\u3001\u5200\u628A\u4E94\u3001\u677F\u516D\u70B9\u6740\u3002",
      category: "life_death",
      rankRange: [-14, -6],
      totalCount: 5,
      sourceFormat: "builtin-sgf"
    },
    {
      id: "builtin-intermediate",
      name: "\u4E2D\u9AD8\u7EA7\u624B\u7B4B\u4E0E\u653B\u6740\uFF084k\u20133d\uFF09",
      description: "\u6DB5\u76D6\u5927\u732A\u5634\u3001\u4E8C\u8DEF\u6258\u6740\u3001\u4E8C\u8DEF\u6273\u70B9\u7834\u773C\u3001\u8FB9\u89D2\u805A\u6740\u4E0E\u6885\u82B1\u4E94\u70B9\u6740\u3002",
      category: "tesuji",
      rankRange: [-4, 3],
      totalCount: 5,
      sourceFormat: "builtin-sgf"
    },
    {
      id: "makago-catalog-placeholder",
      name: "MakaGO \u5B8C\u6574\u79BB\u7EBF\u9898\u5E93\uFF08\u5F85\u5BFC\u5165 26,000+ \u9898\uFF09",
      description: "\u652F\u6301\u5BFC\u5165 MakaGO \u5BFC\u51FA\u7684 SGF \u5408\u96C6\u6216 collections.json \u5206\u7247\u7D22\u5F15\uFF0C\u6309\u7EA7\u522B\u4E0E\u9898\u96C6\u81EA\u9002\u5E94\u51FA\u9898\u3002",
      category: "classic",
      rankRange: [-30, 9],
      totalCount: 26e3,
      sourceFormat: "makago-sgf",
      shardPath: "makago/collections.json"
    }
  ];
  var BASICS_SGF = `
(;GM[1]FF[4]SZ[19]GN[\u5165\u95E8\xB7\u76F4\u4E09\u70B9\u773C\u6740\u767D]RK[14k]PL[B]
AB[ac][bc][cc][dc][ec][fc][fb][fa]AW[aa][ab][bb][cb][db][eb][ea]
C[\u9ED1\u5148\u6740\u767D]
(;B[ca]C[RIGHT \u76F4\u4E09\u70B9\u4E2D\u773C\uFF0C\u767D\u51C0\u6B7B\uFF08\u6B63\u89E3\uFF09])
(;B[ba]C[WRONG \u88AB\u767D\u70B9\u4E2D\u773C\u505A\u51FA\u4E24\u773C\uFF08\u5931\u8D25\uFF09])
(;B[da]C[WRONG \u88AB\u767D\u70B9\u4E2D\u773C\u505A\u51FA\u4E24\u773C\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u5165\u95E8\xB7\u66F2\u56DB\u70B9\u6740]RK[12k]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cc][bc][ac][bb][cb]
C[\u9ED1\u5148\u6740\u767D]
(;B[ba]C[RIGHT \u66F2\u56DB\u70B9\u6740\u6025\u6240\uFF0C\u767D\u4EC5\u4E00\u5047\u773C\uFF08\u6B63\u89E3\uFF09])
(;B[ca]C[WRONG \u88AB\u767D\u53CD\u6253\u6210\u6D3B\u5F62\uFF08\u5931\u8D25\uFF09])
(;B[ab]C[WRONG \u88AB\u767D\u505A\u6210\u4E24\u773C\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u521D\u7EA7\xB7\u8FB9\u8DEF\u5012\u6251]RK[10k]PL[B]
AB[ac][bc][cc][dc][db][da]AW[ab][bb][cb][ca]
C[\u9ED1\u5148\u5403\u767D\u56DB\u5B50]
(;B[ba];W[aa];B[ba]C[RIGHT \u6251\u5165\u540E\u53CD\u63D0\u6210\u5012\u6251\uFF08\u6B63\u89E3\uFF09])
(;B[aa];W[ba]C[WRONG \u767D\u8FDE\u56DE\u6210\u6D3B\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u521D\u7EA7\xB7\u5200\u628A\u4E94\u70B9\u6740]RK[8k]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cc][bc][ac]
C[\u9ED1\u5148\u6740\u767D]
(;B[ba]
  (;W[aa];B[ab]C[RIGHT \u70B9\u6740\u805A\u56DB\u7834\u773C\uFF08\u6B63\u89E3\uFF09])
  (;W[ab];B[aa]C[RIGHT \u767D\u6210\u805A\u56DB\u51C0\u6B7B\uFF08\u6B63\u89E3\uFF09]))
(;B[ca];W[ba]C[WRONG \u767D\u505A\u6D3B\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u4E2D\u7EA7\xB7\u8FB9\u8DEF\u677F\u516D\u70B9\u6740]RK[6k]PL[B]
AB[na][nb][nc][nd][od][pd][qd][rd][sd]AW[oa][ob][oc][pc][qc][rc][sc][sb][sa]
C[\u9ED1\u5148\u6740\u767D\uFF08\u65E0\u5916\u6C14\u677F\u516D\uFF09]
(;B[qb]
  (;W[pb];B[rb]C[RIGHT \u677F\u516D\u70B9\u4E2D\u773C\uFF0C\u767D\u51C0\u6B7B\uFF08\u6B63\u89E3\uFF09])
  (;W[qa];B[pb]C[RIGHT \u767D\u7834\u773C\u4E0D\u6210\uFF08\u6B63\u89E3\uFF09]))
(;B[pb];W[qb]C[WRONG \u767D\u505A\u6210\u4E24\u773C\uFF08\u5931\u8D25\uFF09]))
`;
  var INTERMEDIATE_SGF = `
(;GM[1]FF[4]SZ[19]GN[\u8FDB\u9636\xB7\u5927\u732A\u5634\u70B9\u6740]RK[4k]PL[B]
AB[oa][ob][oc][od][pd][qd][rd][sd]AW[pa][pb][pc][qc][rc][sc][rb][sb]
C[\u9ED1\u5148\u6740\u767D]
(;B[qb]
  (;W[qa];B[ra]C[RIGHT \u70B9\u5165\u5927\u732A\u5634\u6025\u6240\uFF08\u6B63\u89E3\uFF09])
  (;W[ra];B[qa]C[RIGHT \u767D\u7834\u773C\u5931\u8D25\uFF08\u6B63\u89E3\uFF09]))
(;B[ra];W[qb]C[WRONG \u767D\u51C0\u6D3B\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u8FDB\u9636\xB7\u4E8C\u8DEF\u6258\u6740]RK[2k]PL[B]
AB[na][nb][nc][nd][od][pd][qd][rd][sd]AW[ob][oc][pc][qc][rc][sc][ra][sb]
C[\u9ED1\u5148\u6740\u767D]
(;B[qb];W[qa];B[pb]C[RIGHT \u6258\u6740\u7834\u773C\uFF08\u6B63\u89E3\uFF09])
(;B[qa];W[qb]C[WRONG \u767D\u505A\u6D3B\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u9AD8\u7EA7\xB7\u4E8C\u8DEF\u6273\u70B9\u7834\u773C]RK[1k]PL[B]
AB[nc][nd][od][pd][qd][rd][sd][oa]AW[ob][oc][pc][qc][rc][sc]
C[\u9ED1\u5148\u7834\u773C]
(;B[pb];W[qa];B[pa]C[RIGHT \u6273\u70B9\u7834\u773C\uFF08\u6B63\u89E3\uFF09])
(;B[pa];W[pb]C[WRONG \u767D\u56E2\u6210\u6D3B\u5F62\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u9AD8\u6BB5\xB7\u8FB9\u89D2\u805A\u6740]RK[1d]PL[B]
AB[na][nb][nc][nd][od][pd][qd][rd][sd]AW[oa][ob][oc][pc][qc][rc][sc][ra][sb]
C[\u9ED1\u5148\u51C0\u6740]
(;B[qb];W[pb];B[qa]C[RIGHT \u805A\u6740\u7834\u773C\uFF08\u6B63\u89E3\uFF09])
(;B[pb];W[qb]C[WRONG \u767D\u6D3B\u68CB\uFF08\u5931\u8D25\uFF09]))

(;GM[1]FF[4]SZ[19]GN[\u9AD8\u6BB5\xB7\u6885\u82B1\u4E94\u70B9\u6740]RK[3d]PL[B]
AB[fa][fb][fc][fd][ed][dd][cd][bd][ad]AW[ea][eb][ec][dc][cc][bc][ac][aa]
C[\u9ED1\u5148\u6740\u767D]
(;B[cb];W[ba];B[ca]C[RIGHT \u70B9\u6740\u6885\u82B1\u4E94\u4E2D\u773C\uFF08\u6B63\u89E3\uFF09])
(;B[ba];W[cb]C[WRONG \u767D\u505A\u6D3B\uFF08\u5931\u8D25\uFF09]))
`;
  function loadBuiltinTsumegoProblems() {
    return [
      ...parseTsumegoSgfCollection(BASICS_SGF, {
        idPrefix: "b1",
        collectionId: "builtin-basics",
        category: "life_death",
        defaultRank: -10
      }),
      ...parseTsumegoSgfCollection(INTERMEDIATE_SGF, {
        idPrefix: "b2",
        collectionId: "builtin-intermediate",
        category: "tesuji",
        defaultRank: -2
      })
    ];
  }

  // plugin-ui/src/tsumego-page.ts
  var PROFILE_KEY = "gosoul.tsumegoProfile";
  var IMPORTED_PACKS_KEY = "gosoul.tsumegoImportedPacks";
  var MANIFEST_KEY = "gosoul.tsumegoManifest";
  function loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
    }
    return createInitialTrainingProfile(-12);
  }
  function saveProfile(p) {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    } catch {
    }
  }
  function loadStoredPacks() {
    try {
      const raw = localStorage.getItem(IMPORTED_PACKS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
    }
    return [];
  }
  function saveStoredPacks(packs) {
    try {
      localStorage.setItem(IMPORTED_PACKS_KEY, JSON.stringify(packs));
      return true;
    } catch {
      return false;
    }
  }
  function loadStoredManifest() {
    try {
      const raw = localStorage.getItem(MANIFEST_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
    }
    return null;
  }
  function saveStoredManifest(m) {
    try {
      if (m) localStorage.setItem(MANIFEST_KEY, JSON.stringify(m));
      else localStorage.removeItem(MANIFEST_KEY);
    } catch {
    }
  }
  function buildAllProblems(packs) {
    const base = loadBuiltinTsumegoProblems();
    for (const pk of packs) {
      try {
        const parsed = parseTsumegoSgfCollection(pk.sgfText, {
          idPrefix: pk.id,
          collectionId: pk.collectionId
        });
        base.push(...parsed);
      } catch {
      }
    }
    return base;
  }
  function TsumegoPage(props) {
    const { React, h, callRpc } = props;
    const [storedPacks, setStoredPacks] = React.useState(loadStoredPacks);
    const [problems, setProblems] = React.useState(() => buildAllProblems(loadStoredPacks()));
    const [manifestState, setManifestState] = React.useState(loadStoredManifest);
    const [importTab, setImportTab] = React.useState("none");
    const [manifestUrlDraft, setManifestUrlDraft] = React.useState("");
    const [releaseManifestDraft, setReleaseManifestDraft] = React.useState("");
    const [installedPacks, setInstalledPacks] = React.useState([]);
    const [installBusy, setInstallBusy] = React.useState(false);
    const [loadingShardId, setLoadingShardId] = React.useState("");
    const [pendingLocalColId, setPendingLocalColId] = React.useState("user-imported");
    const [collectionId, setCollectionId] = React.useState("all");
    const [profile, setProfile] = React.useState(loadProfile);
    const [session, setSession] = React.useState(() => {
      const initProblems = buildAllProblems(loadStoredPacks());
      const initProfile = loadProfile();
      const first = selectNextProblem(initProblems, initProfile) ?? initProblems[0];
      return new TsumegoSession(first);
    });
    const [, setTick] = React.useState(0);
    const [hintPt, setHintPt] = React.useState(null);
    const [importMsg, setImportMsg] = React.useState("");
    const sgfInputRef = React.useRef(null);
    const manifestInputRef = React.useRef(null);
    const rerender = () => setTick((t) => t + 1);
    const refreshInstalledPacks = React.useCallback(async () => {
      if (!callRpc) return;
      try {
        const res = await callRpc("tsumegoPackList");
        if (Array.isArray(res?.packs)) setInstalledPacks(res.packs);
      } catch {
      }
    }, [callRpc]);
    React.useEffect(() => {
      void refreshInstalledPacks();
    }, [refreshInstalledPacks]);
    const loadNext = (nextProfile, nextProblems = problems, colId = collectionId) => {
      const next = selectNextProblem(nextProblems, nextProfile, { collectionId: colId }) ?? nextProblems[0];
      if (next) {
        setSession(new TsumegoSession(next));
        setHintPt(null);
        rerender();
      }
    };
    const persistAndLoadSgf = (name, sgfText, targetCollectionId) => {
      const packId = `pk-${Date.now().toString(36)}`;
      const parsed = parseTsumegoSgfCollection(sgfText, {
        idPrefix: packId,
        collectionId: targetCollectionId,
        defaultRank: profile.currentRank
      });
      if (parsed.length === 0) {
        setImportMsg("\u672A\u5728\u6587\u4EF6\u4E2D\u8BC6\u522B\u5230\u6709\u6548\u6B7B\u6D3B\u9898");
        return;
      }
      const nextPack = {
        id: packId,
        name,
        collectionId: targetCollectionId,
        sgfText,
        count: parsed.length,
        importedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const nextPacks = [...storedPacks.filter((p) => p.collectionId !== targetCollectionId || targetCollectionId === "user-imported"), nextPack];
      setStoredPacks(nextPacks);
      const persisted = saveStoredPacks(nextPacks);
      const merged = buildAllProblems(nextPacks);
      setProblems(merged);
      setCollectionId(targetCollectionId);
      setImportMsg(persisted ? `\u5DF2\u8F7D\u5165\u5E76\u6301\u4E45\u5316 ${parsed.length} \u9053\u6B7B\u6D3B\u9898\uFF08${name}\uFF09` : `\u5DF2\u8F7D\u5165 ${parsed.length} \u9053\u6B7B\u6D3B\u9898\uFF08\u672C\u5730\u5B58\u50A8\u7A7A\u95F4\u4E0D\u8DB3\uFF0C\u5237\u65B0\u540E\u4F1A\u4E22\u5931\uFF09`);
      loadNext(profile, merged, targetCollectionId);
    };
    const handlePlay = (event) => {
      const target = event.target.closest?.("[data-x]");
      if (!target) return;
      const pt = { x: Number(target.dataset.x), y: Number(target.dataset.y) };
      const res = session.playMove(pt);
      if (!res.accepted) {
        setImportMsg(res.reason || "\u975E\u6CD5\u843D\u5B50");
        return;
      }
      setImportMsg("");
      setHintPt(null);
      if (res.outcome) {
        const updated = recordAttempt(profile, session.problem, res.outcome, session.getElapsedMs());
        setProfile(updated);
        saveProfile(updated);
      }
      rerender();
    };
    const handleImportPack = async (file, targetColId = "user-imported") => {
      try {
        const text = await file.text();
        persistAndLoadSgf(file.name, text, targetColId);
      } catch (e) {
        setImportMsg(`\u5BFC\u5165\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      }
    };
    const handleLoadManifestText = (jsonText, baseUrl) => {
      try {
        const cols = parseMakaGoManifest(jsonText);
        const next = { baseUrl, collections: cols };
        setManifestState(next);
        saveStoredManifest(next);
        setImportMsg(`\u5DF2\u8F7D\u5165 MakaGO \u9898\u96C6\u7D22\u5F15\uFF08\u5171 ${cols.length} \u4E2A\u9898\u96C6\uFF09`);
      } catch (e) {
        setImportMsg(`\u7D22\u5F15\u89E3\u6790\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      }
    };
    const handleFetchManifestUrl = async () => {
      const url = manifestUrlDraft.trim();
      if (!url) return;
      try {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const text = await resp.text();
        const base = url.replace(/[^/]*$/, "");
        handleLoadManifestText(text, base);
      } catch (e) {
        setImportMsg(`\u62C9\u53D6 collections.json \u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      }
    };
    const handleLoadShard = async (col) => {
      if (manifestState?.baseUrl && col.shardPath) {
        setLoadingShardId(col.id);
        try {
          const shardUrl = new URL(col.shardPath, manifestState.baseUrl).toString();
          const resp = await fetch(shardUrl);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const sgfText = await resp.text();
          persistAndLoadSgf(col.name, sgfText, col.id);
        } catch (e) {
          setImportMsg(`\u5206\u7247\u52A0\u8F7D\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
        } finally {
          setLoadingShardId("");
        }
        return;
      }
      setPendingLocalColId(col.id);
      sgfInputRef.current?.click();
    };
    const handleReleaseInstall = async () => {
      if (!callRpc) {
        setImportMsg("\u5F53\u524D\u672A\u8FDE\u63A5\u5BBF\u4E3B RPC\uFF0C\u65E0\u6CD5\u8C03\u7528\u9898\u5E93\u5B89\u88C5\u5668");
        return;
      }
      const raw = releaseManifestDraft.trim();
      if (!raw) {
        setImportMsg("\u8BF7\u5148\u7C98\u8D34 TsumegoPackManifest JSON \u6E05\u5355");
        return;
      }
      setInstallBusy(true);
      try {
        const res = await callRpc("tsumegoPackInstall", {
          manifestJson: raw,
          allowUnverified: false
        });
        setImportMsg(`\u9898\u5E93 ${res.instance.id}\uFF08${res.instance.problemCount} \u9898\uFF09${res.reused ? "\u5DF2\u590D\u7528\u672C\u5730\u7F13\u5B58" : "\u4E0B\u8F7D\u6821\u9A8C\u5E76\u5B89\u88C5\u5B8C\u6210"}`);
        await refreshInstalledPacks();
      } catch (e) {
        setImportMsg(`\u4E0B\u8F7D\u5B89\u88C5\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setInstallBusy(false);
      }
    };
    const handleLoadInstalledPack = async (packId) => {
      if (!callRpc) return;
      setLoadingShardId(packId);
      try {
        const res = await callRpc("tsumegoPackLoad", { id: packId });
        persistAndLoadSgf(res.name || res.id, res.sgfText, `installed-${res.id}`);
      } catch (e) {
        setImportMsg(`\u8F7D\u5165\u5DF2\u5B89\u88C5\u9898\u5E93\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setLoadingShardId("");
      }
    };
    const clearImported = () => {
      setStoredPacks([]);
      saveStoredPacks([]);
      const base = buildAllProblems([]);
      setProblems(base);
      setCollectionId("all");
      setImportMsg("\u5DF2\u6E05\u7A7A\u672C\u5730\u5BFC\u5165\u9898\u96C6\uFF0C\u4FDD\u7559\u5185\u7F6E\u793A\u4F8B\u9898\u3002");
      loadNext(profile, base, "all");
    };
    const snap = session.getSnapshot();
    const status = session.getStatus();
    const statusColor = status === "solved" ? THEME_TOKENS.accentBright : status === "wrong" ? "#fca5a5" : "inherit";
    const boardState = {
      size: snap.size,
      board: snap.board,
      moveOrder: snap.moveOrder,
      lastMove: snap.lastMove,
      koPoint: snap.koPoint,
      nextPlayer: snap.nextPlayer,
      markers: hintPt ? [...snap.markers, { kind: "TR", point: hintPt }] : snap.markers,
      candidates: [],
      candidatesToPlay: snap.nextPlayer,
      showMoveNumbers: "all",
      lastN: 8,
      showCoords: true,
      perspective: "black",
      interactive: status === "playing",
      uid: "gosoul-tsumego-board"
    };
    const boardSvg = renderBoardSvg(boardState).replace(/<rect class="gb-wood"[^>]*\/>/, "");
    const importedCollections = Array.from(new Map(storedPacks.map((p) => [p.collectionId, p.name])).entries());
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 10 } },
      h("input", {
        ref: sgfInputRef,
        type: "file",
        accept: ".sgf,text/plain",
        style: { display: "none" },
        onChange: (e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportPack(f, pendingLocalColId);
          setPendingLocalColId("user-imported");
          e.target.value = "";
        }
      }),
      h("input", {
        ref: manifestInputRef,
        type: "file",
        accept: ".json,application/json",
        style: { display: "none" },
        onChange: (e) => {
          const f = e.target.files?.[0];
          if (f) void f.text().then((t) => handleLoadManifestText(t, ""));
          e.target.value = "";
        }
      }),
      // 1. 自适应训练状态卡 + 三合一导入/下载面板
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 8 } },
          h("strong", { style: { fontSize: 15 } }, "\u6B7B\u6D3B\u9898\u8BAD\u7EC3\uFF08MakaGO \u81EA\u9002\u5E94\u5F15\u64CE\uFF09"),
          h(
            "div",
            { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            h("button", {
              type: "button",
              style: importTab === "sgf" ? primaryButton : { ...miniButton, minHeight: 34, fontSize: 12 },
              onClick: () => {
                setPendingLocalColId("user-imported");
                sgfInputRef.current?.click();
              }
            }, "\u672C\u5730 SGF"),
            h("button", {
              type: "button",
              style: importTab === "manifest" ? primaryButton : { ...miniButton, minHeight: 34, fontSize: 12 },
              onClick: () => setImportTab((t) => t === "manifest" ? "none" : "manifest")
            }, "collections.json"),
            h("button", {
              type: "button",
              style: importTab === "release" ? primaryButton : { ...miniButton, minHeight: 34, fontSize: 12 },
              onClick: () => setImportTab((t) => t === "release" ? "none" : "release")
            }, "Release \u4E0B\u8F7D"),
            storedPacks.length > 0 ? h("button", { type: "button", style: { ...miniButton, minHeight: 34, fontSize: 12, color: "#fca5a5" }, onClick: clearImported }, "\u6E05\u7A7A\u5BFC\u5165") : null
          )
        ),
        h(
          "div",
          { style: { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 8 } },
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, formatRank(profile.currentRank)),
            h("div", { style: { fontSize: 10, opacity: 0.72 } }, "\u5F53\u524D\u63A8\u8350\u7EA7\u522B")
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${profile.streak}`),
            h("div", { style: { fontSize: 10, opacity: 0.72 } }, `\u8FDE\u80DC\uFF08\u6700\u9AD8 ${profile.bestStreak}\uFF09`)
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700 } }, `${profile.solved}/${profile.attempts}`),
            h("div", { style: { fontSize: 10, opacity: 0.72 } }, "\u5DF2\u89E3 / \u603B\u4F5C\u7B54")
          ),
          h(
            "div",
            { style: subCard },
            h("div", { style: { fontSize: 14, fontWeight: 700, color: "#fbbf24" } }, `${profile.dueReviewIds.length}`),
            h("div", { style: { fontSize: 10, opacity: 0.72 } }, "\u5F85\u590D\u4E60\u9519\u9898")
          )
        ),
        h(
          "select",
          {
            value: collectionId,
            onChange: (e) => {
              const nextCol = e.target.value;
              setCollectionId(nextCol);
              loadNext(profile, problems, nextCol);
            },
            style: { width: "100%", minHeight: 38, borderRadius: 8, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 10px", fontSize: 12 }
          },
          h("option", { value: "all" }, `\u5168\u90E8\u53EF\u7528\u9898\u5E93\uFF08\u5F53\u524D\u5DF2\u8F7D\u5165 ${problems.length} \u9898\uFF1B\u542B 10 \u9053\u57FA\u7840\u5403\u5B50/\u624B\u7B4B\u793A\u4F8B\uFF09`),
          ...BUILTIN_COLLECTIONS.filter((c) => c.sourceFormat !== "makago-sgf").map((c) => h("option", { key: c.id, value: c.id }, `${c.name}`)),
          ...importedCollections.map(([id, name]) => h("option", { key: id, value: id }, `\u5DF2\u8F7D\u5165\uFF1A${name}`))
        ),
        // collections.json 分片面板
        importTab === "manifest" ? h(
          "div",
          { style: { ...subCard, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { style: { fontSize: 12, fontWeight: 600 } }, "MakaGO 2.6 \u4E07\u9898\u5206\u7247\u7D22\u5F15\uFF08collections.json\uFF09"),
          h(
            "div",
            { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            h("input", {
              value: manifestUrlDraft,
              placeholder: "\u7C98\u8D34 collections.json \u5730\u5740\uFF08\u6216\u9009\u672C\u5730\u6587\u4EF6\uFF09\u2026",
              onChange: (e) => setManifestUrlDraft(e.target.value),
              style: { flex: "1 1 180px", minHeight: 34, borderRadius: 7, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 12 }
            }),
            h("button", { type: "button", style: { ...primaryButton, minHeight: 34, fontSize: 12 }, onClick: () => void handleFetchManifestUrl() }, "\u62C9\u53D6\u7D22\u5F15"),
            h("button", { type: "button", style: { ...miniButton, minHeight: 34, fontSize: 12 }, onClick: () => manifestInputRef.current?.click() }, "\u672C\u5730 JSON")
          ),
          manifestState ? h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" } },
            ...manifestState.collections.map((c) => h(
              "div",
              {
                key: c.id,
                style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "5px 8px", borderRadius: 6, background: "rgba(2,6,23,0.45)", fontSize: 11 }
              },
              h(
                "div",
                null,
                h("div", { style: { fontWeight: 600 } }, c.name),
                h("div", { style: { opacity: 0.7 } }, `${formatRank(c.rankRange[0])}\u2013${formatRank(c.rankRange[1])} \xB7 ${c.totalCount} \u9898`)
              ),
              h("button", {
                type: "button",
                disabled: loadingShardId === c.id,
                style: { ...miniButton, minHeight: 30, fontSize: 11 },
                onClick: () => void handleLoadShard(c)
              }, loadingShardId === c.id ? "\u52A0\u8F7D\u4E2D\u2026" : manifestState.baseUrl && c.shardPath ? "\u4E0B\u8F7D\u5206\u7247" : "\u9009 SGF \u8F7D\u5165")
            ))
          ) : h("div", { style: { fontSize: 11, opacity: 0.7 } }, "\u8F7D\u5165 collections.json \u540E\u53EF\u6309\u9898\u96C6\u4E0E\u7EA7\u522B\u6309\u9700\u52A0\u8F7D MakaGO \u5206\u7247\u3002")
        ) : null,
        // 从 Release / 镜像一键下载（接 installTsumegoPack）
        importTab === "release" ? h(
          "div",
          { style: { ...subCard, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 } },
          h(
            "div",
            { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
            h("span", { style: { fontSize: 12, fontWeight: 600 } }, "\u4ECE Release / \u955C\u50CF\u4E00\u952E\u4E0B\u8F7D\u9898\u5E93\u5305\uFF08SHA-256 \u6821\u9A8C\uFF09"),
            h("button", { type: "button", style: { ...miniButton, minHeight: 28, fontSize: 11 }, onClick: () => void refreshInstalledPacks() }, "\u5237\u65B0\u5DF2\u5B89\u88C5")
          ),
          h("textarea", {
            value: releaseManifestDraft,
            rows: 4,
            placeholder: '\u7C98\u8D34 TsumegoPackManifest JSON\uFF08\u542B kind:"tsumego-pack", url, sha256, size, problemCount\uFF09\u2026',
            onChange: (e) => setReleaseManifestDraft(e.target.value),
            style: { width: "100%", boxSizing: "border-box", borderRadius: 7, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: 8, fontSize: 11, fontFamily: "monospace" }
          }),
          h("button", {
            type: "button",
            disabled: installBusy,
            style: { ...primaryButton, minHeight: 36, fontSize: 12 },
            onClick: () => void handleReleaseInstall()
          }, installBusy ? "\u4E0B\u8F7D\u6821\u9A8C\u5B89\u88C5\u4E2D\u2026" : "\u4E00\u952E\u4E0B\u8F7D\u5E76\u5B89\u88C5\u9898\u5E93\u5305"),
          installedPacks.length > 0 ? h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 6, marginTop: 4 } },
            h("div", { style: { fontSize: 11, opacity: 0.78 } }, `\u5DF2\u5B89\u88C5\u79BB\u7EBF\u9898\u5E93\uFF08${installedPacks.length}\uFF09`),
            ...installedPacks.map((pk) => h(
              "div",
              {
                key: pk.id,
                style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, background: "rgba(2,6,23,0.45)", fontSize: 11 }
              },
              h(
                "div",
                null,
                h("div", { style: { fontWeight: 600 } }, `${pk.id} \xB7 v${pk.version}`),
                h("div", { style: { opacity: 0.7 } }, `${pk.rankRange?.[0] ?? "30k"}\u2013${pk.rankRange?.[1] ?? "9d"} \xB7 ${pk.problemCount} \u9898`)
              ),
              h("button", {
                type: "button",
                disabled: loadingShardId === pk.id,
                style: { ...primaryButton, minHeight: 30, padding: "0 10px", fontSize: 11 },
                onClick: () => void handleLoadInstalledPack(pk.id)
              }, loadingShardId === pk.id ? "\u8F7D\u5165\u4E2D\u2026" : "\u8F7D\u5165\u505A\u9898")
            ))
          ) : h("div", { style: { fontSize: 11, opacity: 0.65 } }, "\u6682\u65E0\u901A\u8FC7 Release \u5B89\u88C5\u5668\u4E0B\u8F7D\u7684\u79BB\u7EBF\u9898\u5E93\u3002")
        ) : null
      ),
      importMsg ? h("div", { style: { padding: "7px 10px", borderRadius: 8, background: "rgba(245,158,11,0.14)", border: "1px solid rgba(245,158,11,0.35)", fontSize: 12, color: "#fde68a" } }, importMsg) : null,
      // 2. 当前题目信息 + 棋盘
      h(
        "div",
        { style: glassCard },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" } },
          h(
            "div",
            null,
            h("strong", { style: { fontSize: 14 } }, session.problem.title),
            h("div", { style: { fontSize: 11, opacity: 0.72 } }, `${session.problem.rankLabel} \xB7 ${session.problem.toPlay === "B" ? "\u9ED1\u5148" : "\u767D\u5148"}`)
          ),
          h(
            "span",
            { style: { fontSize: 12, fontWeight: 600, color: statusColor } },
            status === "solved" ? "\u2713 \u6B63\u89E3\u8FC7\u5173" : status === "wrong" ? "\u2715 \u9519\u7740\uFF08\u8BF7\u91CD\u505A\uFF09" : "\u8BF7\u70B9\u51FB\u68CB\u76D8\u4F5C\u7B54"
          )
        ),
        h("div", {
          className: "gosoul-board",
          onClick: handlePlay,
          style: { width: "100%", maxWidth: 540, margin: "0 auto", background: "#d8b46a", borderRadius: 8, padding: 6, boxSizing: "border-box" },
          dangerouslySetInnerHTML: { __html: boardSvg }
        }),
        h("div", { style: { marginTop: 8, fontSize: 12, color: statusColor, minHeight: 20 } }, session.getComment()),
        h(
          "div",
          { style: { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 } },
          h("button", { type: "button", style: miniButton, onClick: () => {
            session.retry();
            setHintPt(null);
            rerender();
          } }, "\u91CD\u505A\u672C\u9898"),
          h("button", {
            type: "button",
            style: miniButton,
            onClick: () => {
              const pt = session.getHintPoint();
              if (pt) setHintPt(pt);
              else setImportMsg("\u5F53\u524D\u8282\u70B9\u6682\u65E0\u63D0\u793A");
            }
          }, "\u63D0\u793A\u4E00\u624B"),
          h("button", { type: "button", style: primaryButton, onClick: () => loadNext(profile) }, "\u4E0B\u4E00\u9898\uFF08\u81EA\u9002\u5E94\uFF09")
        )
      )
    );
  }

  // plugin-ui/src/commentary-panel.ts
  var gameTaskStore = new TaskStore();
  var reports = new TaskStore();
  var keys = /* @__PURE__ */ new WeakMap();
  function canonicalReport(report) {
    const hit = keys.get(report);
    if (hit !== void 0) return hit;
    const normalize = (value) => {
      if (!value || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(normalize);
      const result = Object.hasOwn(value, "__proto__") ? /* @__PURE__ */ Object.create(null) : {};
      for (const name of Object.keys(value).sort()) {
        if (name !== "evaluatedAt" && name !== "analyzedAt")
          result[name] = normalize(value[name]);
      }
      return result;
    };
    const key = JSON.stringify(normalize(report));
    keys.set(report, key);
    return key;
  }
  var explanationKey = (scope, report) => scope + ":" + canonicalReport(report);
  function CommentaryPanel(props) {
    const { React, report } = props;
    const target = report?.targetNodeId ?? props.lastNodeId ?? props.currentNodeId;
    const scope = JSON.stringify([props.bootId, props.docEpoch, target, props.explanationContext]);
    const prepared = React.useSyncExternalStore(reports.subscribe, () => reports.getState(scope));
    const content = report?.report ?? prepared.result?.report;
    const gameKey = React.useMemo(() => content ? explanationKey(scope, content) : scope, [scope, content]);
    return props.h(CommentaryBody, { ...props, scope, gameKey, key: gameKey });
  }
  function CommentaryBody(props) {
    const { React, h, report, onCall, onJumpToTurn } = props;
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState("");
    const [single, setSingle] = React.useState(null);
    const [game, setGame] = React.useState(null);
    const [question, setQuestion] = React.useState("");
    const [answer, setAnswer] = React.useState("");
    const [pvMode, setPvMode] = React.useState("actual");
    const [title, setTitle] = React.useState("");
    const [gameNote, setGameNote] = React.useState("");
    const [depth, setDepth] = React.useState("amateur_dan");
    const seq = React.useRef(0);
    const { gameKey, scope } = props;
    const gameTask = React.useSyncExternalStore(gameTaskStore.subscribe, () => gameTaskStore.getState(gameKey));
    React.useEffect(() => {
      if (gameTask.status === "running") {
        setLoading(true);
        setGameNote("");
        setTitle("\u5206\u6790\u5168\u5C40\u95EE\u9898\u624B \xB7 \u4EFB\u52A1\u8FDB\u884C\u4E2D\u2026");
      } else if (gameTask.status === "success" && gameTask.result) {
        setGame(gameTask.result);
        const { moves, totalCount = 0, evaluatedCount = 0 } = gameTask.result;
        if (!moves.length) {
          setGameNote(totalCount > 0 && evaluatedCount < Math.max(2, Math.floor(totalCount * 0.5)) ? `\u5F53\u524D\u4EC5 ${evaluatedCount}/${totalCount} \u624B\u5177\u5907\u6709\u6548\u8BC4\u4F30\uFF0C\u8BF7\u5148\u524D\u5F80\u300C\u590D\u76D8\u62A5\u544A\u300D\u6267\u884C\u300C\u5168\u76D8\u626B\u63CF\u5E76\u751F\u6210\u300D\u3002` : "\u672C\u5C40\u672A\u53D1\u73B0\u660E\u663E\u95EE\u9898\u624B\uFF08\u6076\u624B / \u4FD7\u624B / \u7591\u95EE\u624B\uFF09\u3002");
        }
        setTitle(`\u5206\u6790\u5168\u5C40\u95EE\u9898\u624B \xB7 ${gameTask.result.moves.length} \u624B`);
        setLoading(false);
      } else if (gameTask.status === "error" && gameTask.error) {
        setError(gameTask.error.message);
        setLoading(false);
      }
    }, [gameTask]);
    React.useEffect(() => () => props.onPreviewPv?.(null), []);
    const start = () => {
      const n = ++seq.current;
      setLoading(true);
      setError("");
      return n;
    };
    const finish = (n) => {
      if (seq.current !== n) return false;
      setLoading(false);
      return true;
    };
    const explainCurrent = async () => {
      const n = start();
      try {
        const res = await onCall("commentaryExplainMove", {
          nodeId: props.currentNodeId,
          ...props.docEpoch !== void 0 ? { docEpoch: props.docEpoch } : {},
          depth
        });
        if (!finish(n)) return;
        setSingle(res);
        setAnswer("");
        setPvMode("actual");
        props.onPreviewPv?.(null);
        setTitle(`\u5F53\u524D\u624B \xB7 \u7B2C ${res.task.evidence.moveNumber} \u624B`);
      } catch (e) {
        if (!finish(n)) return;
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    const explainGame = async () => {
      const n = start();
      setGameNote("");
      setTitle("\u5206\u6790\u5168\u5C40\u95EE\u9898\u624B \xB7 \u6B63\u5728\u51C6\u5907\u590D\u76D8\u62A5\u544A\u2026");
      try {
        let targetReport = report?.report;
        const previous = reports.getState(scope);
        const evidence = props.analysisKey;
        const stale = game && (game.revision !== props.currentRevision || game.evidence !== evidence) || report?.analysisKey !== void 0 && report.analysisKey !== evidence;
        if (!targetReport || stale) {
          const prepared = await reports.start(scope, async () => {
            const targetNodeId = report?.targetNodeId ?? props.lastNodeId ?? props.currentNodeId;
            const payload = await onCall("reviewReport", { targetNodeId });
            if (!payload?.report) throw new Error("\u6CA1\u6709\u751F\u6210\u53EF\u7528\u7684\u590D\u76D8\u62A5\u544A");
            if (payload.analysisKey !== void 0 && payload.analysisKey !== evidence) throw Error("\u8BC4\u4F30\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5");
            return { report: payload.report, evidence };
          }, { force: previous.status !== "running" && (!!stale || previous.result?.evidence !== evidence) });
          if (prepared.status === "cancelled" || seq.current !== n) return;
          if (prepared.status !== "success" || !prepared.result) throw new Error(prepared.error?.message ?? "\u590D\u76D8\u62A5\u544A\u4E0D\u53EF\u7528");
          if (prepared.result.evidence !== evidence) throw Error("\u8BC4\u4F30\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u91CD\u8BD5");
          targetReport = prepared.result.report;
        }
        const source = targetReport;
        const target = report?.targetNodeId ?? props.lastNodeId ?? props.currentNodeId;
        const taskKey = explanationKey(scope, source);
        const prior = gameTaskStore.getState(taskKey);
        const refresh = prior.status === "success" && (prior.result?.revision !== props.currentRevision || prior.result?.evidence !== evidence);
        const state = await gameTaskStore.start(taskKey, async () => {
          const evaluatedCount = source.byPhase.all.black.validMoves + source.byPhase.all.white.validMoves;
          const totalCount = source.provenance.totalMoves;
          const result = await onCall("commentaryExplainGame", {
            report: source,
            ...props.docEpoch !== void 0 ? { docEpoch: props.docEpoch } : {},
            maxKeyMoves: 8,
            analysisKey: evidence,
            targetNodeId: target,
            bootId: props.bootId
          });
          return { ...result, revision: props.currentRevision, evidence, evaluatedCount, totalCount };
        }, { force: refresh });
        if (!finish(n)) return;
        if (state.status === "success" && state.result) {
          setGame(state.result);
          setSingle(null);
          setPvMode("actual");
          props.onPreviewPv?.(null);
          setTitle(`\u5206\u6790\u5168\u5C40\u95EE\u9898\u624B \xB7 ${state.result.moves.length} \u624B`);
        } else if (state.status === "error") {
          setError(state.error?.message ?? "\u5206\u6790\u5168\u5C40\u95EE\u9898\u624B\u5931\u8D25");
        }
      } catch (e) {
        if (!finish(n)) return;
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    const cancel = () => {
      seq.current++;
      if (!report) reports.cancel(scope);
      gameTaskStore.cancel(gameKey);
      setLoading(false);
      setError("\u5DF2\u53D6\u6D88\u5F53\u524D\u7B49\u5F85");
    };
    const ask = async () => {
      if (!single || !question.trim()) return;
      const n = start();
      try {
        const res = await onCall("commentaryFollowUp", {
          nodeId: single.task.evidence.nodeId,
          analysisRevision: single.task.evidence.analysisRevision,
          ...single.task.evidence.docEpoch !== void 0 ? { docEpoch: single.task.evidence.docEpoch } : {},
          priorSummary: [...single.task.facts, ...single.result ? [single.result.explanation.observation] : []].join("\n"),
          question: question.trim()
        });
        if (!finish(n)) return;
        setAnswer(res.answer);
      } catch (e) {
        if (!finish(n)) return;
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    const apply = async () => {
      if (!single) return;
      const gtp = single.result?.recommendedMove ?? single.task.evidence.recommendedMoveGtp;
      if (!gtp) {
        setError("\u5F53\u524D\u8BB2\u89E3\u6CA1\u6709\u53EF\u5199\u5165\u7684\u63A8\u8350\u7740\u6CD5\u3002");
        return;
      }
      if (typeof window !== "undefined" && !window.confirm(`\u628A ${gtp} \u7684 AI \u53D8\u5316\u5199\u5165\u5F53\u524D\u5206\u652F\u6301\u7EED\u8BA8\u8BBA\uFF1F`)) return;
      const n = start();
      try {
        await onCall("commentaryApplyPv", {
          nodeId: single.task.evidence.nodeId,
          candidateGtp: gtp,
          analysisRevision: single.task.evidence.analysisRevision,
          ...single.task.evidence.docEpoch !== void 0 ? { docEpoch: single.task.evidence.docEpoch } : {}
        });
        if (finish(n)) setError("\u5DF2\u5199\u5165\u53D8\u5316\u6811\u3002");
      } catch (e) {
        if (!finish(n)) return;
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    const renderEvidence = (item) => {
      const ev = item.task.evidence;
      const recommended = item.result?.recommendedMove ?? ev.recommendedMoveGtp ?? void 0;
      const cand = (recommended ? ev.candidates.find((c) => c.gtp === recommended) : void 0) ?? ev.candidates[0];
      const beforeCand = (recommended ? ev.before?.candidates.find((c) => c.gtp === recommended) : void 0) ?? ev.before?.candidates[0];
      const fallbackPv = cand?.pv?.length ? cand.pv : beforeCand?.pv?.length ? beforeCand.pv : recommended ? [recommended] : [];
      const pv = pvMode === "ai" ? fallbackPv : [];
      return h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: 6 } },
        h(
          "div",
          { style: { display: "flex", gap: 6, flexWrap: "wrap", fontSize: 11, opacity: 0.8 } },
          h("span", null, `\u7B2C ${ev.moveNumber} \u624B \xB7 ${ev.player === "B" ? "\u9ED1" : "\u767D"} ${ev.actualMoveGtp}`),
          h("span", null, `\u7F6E\u4FE1\u5EA6 ${item.task.confidence}`),
          h("span", null, `\u8BC1\u636E ${item.validation.valid ? "\u901A\u8FC7" : "\u672A\u901A\u8FC7"}`),
          item.error ? h("span", { style: { color: "#fbbf24" } }, item.error) : null
        ),
        h(
          "div",
          { style: { fontSize: 12, lineHeight: 1.6, whiteSpace: "pre-wrap" } },
          (item.result ? [
            `\u89C2\u5BDF\uFF1A${item.result.explanation.observation}`,
            `\u68CB\u7406\uFF1A${item.result.explanation.reasoning}`,
            `\u53E6\u9009\uFF1A${item.result.explanation.alternative}`,
            `\u8981\u70B9\uFF1A${item.result.explanation.teachingPoint}`
          ] : item.task.facts).join("\n")
        ),
        item.task.inferences.length > 0 ? h("div", { style: { fontSize: 11, opacity: 0.78 } }, `\u63A8\u8BBA\uFF1A${item.task.inferences.join(" ")}`) : null,
        item.task.limitations.length > 0 ? h("div", { style: { fontSize: 10, opacity: 0.6 } }, `\u5C40\u9650\uFF1A${item.task.limitations.join(" ")}`) : null,
        (() => {
          const hasPreviewPv = fallbackPv.length > 0;
          const canApplyPv = Boolean(recommended && cand?.pv?.length);
          return h(
            "div",
            { style: { display: "flex", gap: 5, flexWrap: "wrap" } },
            h("button", { type: "button", style: miniButton, onClick: () => onJumpToTurn(ev.moveNumber) }, "\u8DF3\u5230\u8FD9\u624B"),
            h("button", {
              type: "button",
              style: miniButton,
              disabled: !hasPreviewPv,
              title: hasPreviewPv ? void 0 : "\u5F53\u524D\u8BC1\u636E\u6CA1\u6709\u53EF\u7528\u53D8\u5316\u56FE",
              onClick: () => {
                const next = pvMode === "actual" ? "ai" : "actual";
                setPvMode(next);
                props.onPreviewPv?.(next === "ai" ? fallbackPv.length ? fallbackPv : null : null);
              }
            }, pvMode === "ai" ? "\u770B\u5B9E\u6218" : "\u770B AI \u53D8\u5316"),
            pvMode === "ai" ? h("span", { style: { fontSize: 11, opacity: 0.8 } }, pv.length ? pv.join(" \u2192 ") : "\u5F53\u524D\u8BC1\u636E\u6CA1\u6709 PV") : null,
            h("button", {
              type: "button",
              style: primaryButton,
              disabled: !canApplyPv,
              title: canApplyPv ? void 0 : "\u5F53\u524D\u8BC1\u636E\u6CA1\u6709\u53EF\u5199\u5165\u7684\u63A8\u8350\u7740\u6CD5 PV",
              onClick: () => void apply()
            }, "\u5199\u5165\u53D8\u5316\u6811")
          );
        })()
      );
    };
    const SEVERITY_META = {
      BEST: { label: "\u597D\u624B", color: "#10b981" },
      INACCURACY: { label: "\u7591\u95EE\u624B", color: "#f97316" },
      MISTAKE: { label: "\u4FD7\u624B", color: "#eab308" },
      BLUNDER: { label: "\u6076\u624B", color: "#ef4444" },
      INFO: { label: "\u4FE1\u606F", color: "#94a3b8" }
    };
    const renderCompact = (item, idx) => {
      const ev = item.task.evidence;
      const side = ev.player === "B" ? "\u9ED1\u65B9" : "\u767D\u65B9";
      const meta = SEVERITY_META[item.task.severity] ?? { label: item.task.severity, color: "#cbd5e1" };
      return h(
        "button",
        {
          key: `${ev.nodeId}-${idx}`,
          type: "button",
          onClick: () => {
            setSingle(item);
            setAnswer("");
            setPvMode("actual");
            props.onPreviewPv?.(null);
            setTitle(`\u7B2C ${ev.moveNumber} \u624B`);
            onJumpToTurn(ev.moveNumber);
          },
          style: {
            textAlign: "left",
            padding: "7px 8px",
            borderRadius: 7,
            border: `1px solid ${THEME_TOKENS.border}`,
            borderLeft: `3px solid ${meta.color}`,
            background: "rgba(2,6,23,0.35)",
            color: "inherit",
            cursor: "pointer",
            fontSize: 11
          }
        },
        h("span", null, `${side}\uFF1A\u7B2C ${ev.moveNumber} \u624B\uFF0C\u57FA\u4E8E KataGo \u7B97\u6CD5\u6807\u8BB0\u4E3A`),
        h("span", { style: { color: meta.color, fontWeight: 700 } }, meta.label)
      );
    };
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 8 } },
      h(
        "div",
        { style: { ...glassCard, padding: 9, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" } },
        h("button", { type: "button", style: primaryButton, disabled: loading, onClick: () => void explainCurrent() }, loading ? "\u53D6\u8BC1\u4E2D\u2026" : "\u8BB2\u89E3\u5F53\u524D\u624B"),
        h("button", { type: "button", style: miniButton, disabled: loading, onClick: () => void explainGame() }, "\u67E5\u770B\u5168\u5C40\u95EE\u9898\u624B"),
        loading ? h("button", { type: "button", style: miniButton, onClick: cancel }, "\u53D6\u6D88") : null,
        h("span", { style: { flex: 1 } }),
        h(
          "select",
          { value: depth, onChange: (e) => setDepth(e.target.value), style: { minHeight: 30, borderRadius: 6, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.5)", color: "inherit", fontSize: 11 } },
          h("option", { value: "beginner" }, "\u5165\u95E8\u8BB2\u89E3"),
          h("option", { value: "amateur_dan" }, "\u4E1A\u4F59\u6BB5\u4F4D"),
          h("option", { value: "advanced" }, "\u9AD8\u6C34\u5E73\u68CB\u7406")
        ),
        h("span", { style: { fontSize: 10, opacity: 0.55 } }, "\u5F02\u6B65 \xB7 \u4E0D\u963B\u585E\u5206\u6790")
      ),
      title ? h("div", { style: { fontSize: 12, color: THEME_TOKENS.accent, fontWeight: 600 } }, title) : null,
      game && (game.evidence !== props.analysisKey || game.revision !== props.currentRevision) ? h("div", { style: { fontSize: 11, color: "#fde68a", opacity: 0.85 } }, `\u57FA\u4E8E\u65E7\u5206\u6790\uFF08\u8BC4\u4F30\u8BC1\u636E\u5DF2\u66F4\u65B0\uFF09\uFF0C\u7ED3\u679C\u4EC5\u4F9B\u53C2\u8003`) : null,
      loading && props.progress ? h("div", { style: { fontSize: 11, opacity: 0.75 } }, props.progress) : null,
      error ? h("div", { style: { fontSize: 12, color: error.startsWith("\u5DF2") ? "#86efac" : "#fca5a5" } }, error) : null,
      game && game.moves.length > 0 ? h(
        "div",
        { style: { ...glassCard, padding: 8 } },
        h("div", { style: { fontSize: 11, opacity: 0.7, marginBottom: 5 } }, "\u5206\u6790\u5168\u5C40\u95EE\u9898\u624B"),
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 4, maxHeight: 180, overflowY: "auto" } },
          ...game.moves.map((m, i) => renderCompact(m, i))
        )
      ) : null,
      game && game.moves.length === 0 && gameNote ? h("div", { style: { ...glassCard, padding: 8, fontSize: 12, opacity: 0.8 } }, gameNote) : null,
      single ? h("div", { style: { ...glassCard, padding: 9 } }, renderEvidence(single)) : null,
      single ? h(
        "div",
        { style: { ...glassCard, padding: 9, display: "flex", flexDirection: "column", gap: 6 } },
        h("div", { style: { fontSize: 11, opacity: 0.7 } }, "\u8FFD\u95EE\uFF08\u53EA\u57FA\u4E8E\u5F53\u524D\u8BC1\u636E\uFF09"),
        h(
          "div",
          { style: { display: "flex", gap: 6 } },
          h("input", {
            value: question,
            placeholder: "\u4F8B\u5982\uFF1A\u8FD9\u624B\u4E3A\u4EC0\u4E48\u4E0D\u8D70\u4E00\u9009\uFF1F",
            onChange: (e) => setQuestion(e.target.value),
            onKeyDown: (e) => {
              if (e.key === "Enter") void ask();
            },
            style: { flex: 1, minHeight: 34, borderRadius: 7, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.45)", color: "inherit", padding: "0 8px", fontSize: 12 }
          }),
          h("button", { type: "button", style: miniButton, disabled: loading || !question.trim(), onClick: () => void ask() }, "\u8FFD\u95EE")
        ),
        answer ? h("div", { style: { fontSize: 12, opacity: 0.9, whiteSpace: "pre-wrap" } }, answer) : null
      ) : null,
      !single && !game ? h(
        "div",
        { style: { fontSize: 12, opacity: 0.65, lineHeight: 1.6 } },
        "\u5148\u8DD1\u5F53\u524D\u624B\u6216\u67E5\u770B\u5168\u5C40\u95EE\u9898\u624B\u3002\u65E0 LLM \u914D\u7F6E\u65F6\u4E5F\u4F1A\u663E\u793A\u771F\u5B9E\u8BC1\u636E\u4E0E\u786E\u5B9A\u6027 facts/PV\uFF1B\u4E0D\u4F1A\u4F2A\u9020\u80DC\u7387\u6216\u76EE\u5DEE\u3002"
      ) : null
    );
  }

  // plugin-ui/src/client.ts
  var PANEL_ID = "gosoul";
  var API = "/api/gosoul/rpc";
  var DIAG = "/api/go-katago/diag";
  function diag2(stage, detail = "") {
    try {
      void fetch(DIAG, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stage: `ui:${stage}`,
          detail: typeof detail === "string" ? detail : JSON.stringify(detail),
          ua: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 100) : ""
        })
      }).catch(() => {
      });
    } catch {
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("error", (event) => diag2("window-error", String(event.message || event.error || "")));
    window.addEventListener("unhandledrejection", (event) => diag2("unhandled-rejection", String(event.reason || "")));
  }
  if (typeof window !== "undefined" && window.__ModuleLoader__) {
    window.__ModuleLoader__.load({
      id: "dsh-gosoul-ui",
      factory(require2) {
        const React = require2("react");
        const h = React.createElement;
        function SidebarIcon(props) {
          const s = Math.max(14, props.size || 18);
          return h(
            "svg",
            { width: s, height: s, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true },
            h("rect", { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5, stroke: "currentColor", strokeWidth: 1.1, opacity: 0.55 }),
            h("path", { d: "M7 7.5H17M7 12H17M7 16.5H17M7.5 7V17M12 7V17M16.5 7V17", stroke: "currentColor", strokeWidth: 0.55, opacity: 0.5, strokeLinecap: "round" }),
            h("circle", { cx: 15.2, cy: 8.4, r: 2.3, fill: "currentColor" }),
            h("circle", { cx: 9.2, cy: 14.8, r: 2.3, fill: "none", stroke: "currentColor", strokeWidth: 1.1 }),
            h("path", { d: "M17.6 15.2c1.2 0 1.9-.9 2.3-1.8", stroke: "#7fd3ff", strokeWidth: 1, strokeLinecap: "round" }),
            h("circle", { cx: 20.1, cy: 13.2, r: 0.8, fill: "#bfefff" })
          );
        }
        function stoneDot(color) {
          return h("span", {
            style: {
              display: "inline-block",
              width: 10,
              height: 10,
              borderRadius: "50%",
              flex: "0 0 10px",
              background: color === "B" ? "#111" : "#fff",
              border: color === "B" ? "1px solid #6b7280" : "1px solid #cbd5e1",
              boxShadow: "inset 0 0 2px rgba(0,0,0,0.35)"
            }
          });
        }
        const normalizeRuleKey = (r) => (r ?? "").trim().toLowerCase();
        function boardState(snap, mode, evaluation, uid, quality, pvIndex, showTerritory, territory, previewPv, staleEval) {
          const behavior = MODE_BEHAVIOR[mode];
          const candidates = behavior.showCandidates && evaluation ? evaluation.candidates.slice(0, 8) : [];
          return {
            size: snap.size,
            board: snap.board,
            moveOrder: snap.moveOrder,
            lastMove: snap.lastMove,
            koPoint: snap.koPoint,
            nextPlayer: snap.nextPlayer,
            markers: snap.markers,
            ...previewPv?.length ? (() => {
              const preview = buildPvPreview(previewPv, { size: snap.size, board: snap.board, toPlay: evaluation?.toPlay ?? snap.nextPlayer });
              return { previewPv: preview.drawable.map((step) => ({ point: step.point, color: step.color, n: step.index })) };
            })() : {},
            candidates,
            candidatesToPlay: evaluation?.toPlay ?? snap.nextPlayer,
            ...staleEval ? { dimCandidates: true } : {},
            ...showTerritory && evaluation?.ownership ? { ownership: evaluation.ownership, ...territory ? { deadStones: territory.deadStones } : {} } : {},
            showMoveNumbers: behavior.defaultMoveNumbers,
            lastN: 8,
            showCoords: true,
            perspective: "black",
            interactive: behavior.allowPlay && snap.trusted,
            uid,
            ...quality && quality.kind !== "best" ? { qualityColor: quality.color } : {},
            ...pvIndex !== null && pvIndex !== void 0 && evaluation ? { pvIndex } : {}
          };
        }
        const fmtPct = (v) => `${(v * 100).toFixed(1)}%`;
        const fmtLead = (v) => `${v >= 0 ? "\u9ED1" : "\u767D"}+${Math.abs(v).toFixed(1)}`;
        function splitMatchTitle(title) {
          const clean = title.replace(/\.sgf$/i, "").trim();
          const m = clean.match(/^(.+?)\s*(?:vs\.?|VS\.?|对|[-—])\s*(.+)$/);
          return m ? { black: m[1].trim(), white: m[2].trim() } : {};
        }
        function resolvePlayers(info, meta) {
          let black = (meta?.black || info.playerBlack || info.extra?.PB?.[0] || info.extra?.BT?.[0] || "").trim();
          let white = (meta?.white || info.playerWhite || info.extra?.PW?.[0] || info.extra?.WT?.[0] || "").trim();
          if ((!black || !white) && info.name) {
            const parsed = splitMatchTitle(info.name);
            if (!black && parsed.black) black = parsed.black;
            if (!white && parsed.white) white = parsed.white;
          }
          if (!black && meta?.fallbackBlack) black = meta.fallbackBlack;
          if (!white && meta?.fallbackWhite) white = meta.fallbackWhite;
          return { black: black || "\u9ED1\u65B9", white: white || "\u767D\u65B9" };
        }
        function formatRankAndCaptures(rawRank, captures) {
          const r = (rawRank ?? "").trim();
          const validRank = r && !/^(0|-|\?|unknown)$/i.test(r) ? r : "";
          return validRank ? `${validRank} \xB7 \u63D0 ${captures} \u5B50` : `\u63D0 ${captures} \u5B50`;
        }
        function formatSgfResult(rawResult, totalMoves) {
          const raw = (rawResult ?? "").trim();
          if (!raw) return totalMoves > 0 ? "\u5BF9\u5C40\u7ED3\u679C\u672A\u6807" : "\u8FDB\u884C\u4E2D";
          if (/^B\+R(esign)?$/i.test(raw)) return "\u9ED1\u4E2D\u76D8\u80DC";
          if (/^W\+R(esign)?$/i.test(raw)) return "\u767D\u4E2D\u76D8\u80DC";
          if (/^B\+T(ime)?$/i.test(raw)) return "\u9ED1\u8D85\u65F6\u80DC";
          if (/^W\+T(ime)?$/i.test(raw)) return "\u767D\u8D85\u65F6\u80DC";
          if (/^B\+F(orfeit)?$/i.test(raw)) return "\u9ED1\u80DC\uFF08\u5F03\u6743\uFF09";
          if (/^W\+F(orfeit)?$/i.test(raw)) return "\u767D\u80DC\uFF08\u5F03\u6743\uFF09";
          const bPts = raw.match(/^B\+([0-9]+(?:\.[0-9]+)?)$/i);
          if (bPts) return `\u9ED1\u80DC ${bPts[1]} \u76EE`;
          const wPts = raw.match(/^W\+([0-9]+(?:\.[0-9]+)?)$/i);
          if (wPts) return `\u767D\u80DC ${wPts[1]} \u76EE`;
          if (/^(0|Draw|Jigo)$/i.test(raw)) return "\u548C\u68CB";
          return raw;
        }
        function boardHtmlForUi(state) {
          return renderBoardSvg(state).replace(/<rect class="gb-wood"[^>]*\/>/, "");
        }
        function subTabBtn(id, label, current, set) {
          return h("button", {
            type: "button",
            onClick: () => set(id),
            style: {
              flex: 1,
              minHeight: 42,
              padding: "0 8px",
              border: 0,
              background: "transparent",
              color: current === id ? THEME_TOKENS.accent : "inherit",
              borderBottom: current === id ? `2px solid ${THEME_TOKENS.accent}` : "2px solid transparent",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: current === id ? 600 : 400
            }
          }, label);
        }
        const NAV_ITEMS = [
          { id: "home", label: "\u9996\u9875" },
          { id: "library", label: "\u68CB\u8C31\u5E93" },
          { id: "review", label: "\u590D\u76D8" },
          { id: "tsumego", label: "\u6B7B\u6D3B" },
          { id: "mine", label: "\u6211\u7684" }
        ];
        function Workbench(props) {
          const [page, setPage] = React.useState("review");
          const [snap, setSnap] = React.useState(null);
          const [dragTurn, setDragTurn] = React.useState(null);
          const [storedEval, setStoredEval] = React.useState(null);
          const [analysisRevision, setAnalysisRevision] = React.useState(0);
          const [docEpoch, setDocEpoch] = React.useState(0);
          const [engine, setEngine] = React.useState();
          const [deploy, setDeploy] = React.useState(null);
          const [deployBusy, setDeployBusy] = React.useState(false);
          const [mode, setMode] = React.useState("review");
          const [reviewTab, setReviewTab] = React.useState("analysis");
          const updateEngine = (next) => {
            setEngine((prev) => prev && (prev.autoVersion ?? 0) > (next.autoVersion ?? 0) ? { ...next, autoVersion: prev.autoVersion, autoAnalyze: prev.autoAnalyze } : next);
          };
          const auto = engine?.autoAnalyze === true;
          const [changingAuto, setChangingAuto] = React.useState(false);
          const [error, setError] = React.useState("");
          const [message, setMessage] = React.useState("");
          const [komiDraft, setKomiDraft] = React.useState("7.5");
          const [rulesDraft, setRulesDraft] = React.useState("chinese");
          const [manualKomiDraft, setManualKomiDraft] = React.useState(false);
          const [dirty, setDirty] = React.useState(false);
          const [pvIndex, setPvIndex] = React.useState(null);
          const [previewPv, setPreviewPv] = React.useState(null);
          React.useEffect(() => () => setPreviewPv(null), []);
          const [showTerritory, setShowTerritory] = React.useState(false);
          const resetAnalysisState = () => {
            setStoredEval(null);
            setPvIndex(null);
          };
          const [matchMeta, setMatchMeta] = React.useState({});
          const [editingMatch, setEditingMatch] = React.useState(false);
          const [editingRules, setEditingRules] = React.useState(false);
          const [editBlack, setEditBlack] = React.useState("");
          const [editWhite, setEditWhite] = React.useState("");
          const [editResult, setEditResult] = React.useState("");
          const [savePromptOpen, setSavePromptOpen] = React.useState(false);
          const [saveNameDraft, setSaveNameDraft] = React.useState("");
          const [libAliases, setLibAliases] = React.useState(() => {
            try {
              const raw = localStorage.getItem("gosoul.libAliases");
              return raw ? JSON.parse(raw) : {};
            } catch {
              return {};
            }
          });
          const [reportResult, setReportResult] = React.useState(null);
          const [reportLoading, setReportLoading] = React.useState(false);
          const [reportProgress, setReportProgress] = React.useState("");
          const [reportError, setReportError] = React.useState("");
          const [reportPhase, setReportPhase] = React.useState("all");
          const reportReqIdRef = React.useRef(null);
          const [libEntries, setLibEntries] = React.useState([]);
          const [libBusy, setLibBusy] = React.useState("");
          const [libQuery, setLibQuery] = React.useState("");
          const [libSource, setLibSource] = React.useState("all");
          const [libSort, setLibSort] = React.useState("recent");
          const [uiMode, setUiMode] = React.useState(() => {
            try {
              const saved = localStorage.getItem("gosoul.uiMode");
              if (saved === "desktop" || saved === "mobile") return saved;
            } catch {
            }
            return typeof window !== "undefined" && window.innerWidth >= 900 && window.innerHeight >= 600 ? "desktop" : "mobile";
          });
          const [wideViewport, setWideViewport] = React.useState(() => typeof window !== "undefined" ? window.innerWidth >= 900 && window.innerHeight >= 600 : false);
          const gameRef = React.useRef(null);
          const fileRef = React.useRef(null);
          const rpcRef = React.useRef(null);
          const requestedRef = React.useRef("");
          const replacementId = React.useRef(0);
          const reportId = React.useRef(0);
          const navigation = React.useMemo(() => new LatestNavigation(() => gameRef.current, setDragTurn, setMessage), []);
          const cancelNavigation = () => navigation.cancel();
          const flushJump = () => navigation.release();
          const dirtyRef = React.useRef(false);
          dirtyRef.current = dirty;
          React.useEffect(() => {
            const onResize = () => setWideViewport(window.innerWidth >= 900 && window.innerHeight >= 600);
            const onMode = (event) => setUiMode(event.detail === "desktop" ? "desktop" : "mobile");
            window.addEventListener("resize", onResize);
            window.addEventListener("gosoul-ui-mode", onMode);
            return () => {
              window.removeEventListener("resize", onResize);
              window.removeEventListener("gosoul-ui-mode", onMode);
            };
          }, []);
          React.useEffect(() => {
            let disposed = false;
            let offSnapshot;
            const reliable = new ReliableNavigation({
              endpoint: API,
              pollMs: 220,
              startAfterSync: true,
              eventTree: () => gameRef.current?.eventTreeBase(),
              onResync: (raw) => {
                const game = gameRef.current;
                if (disposed || !game) throw Error("\u68CB\u5C40\u672A\u8FDE\u63A5");
                const data = raw;
                cancelNavigation();
                game.resync(data);
                replacementId.current++;
                setEngine(data.engine);
                setMessage("\u5DF2\u91CD\u65B0\u540C\u6B65\u68CB\u5C40");
              },
              onSyncError: () => setMessage("\u68CB\u5C40\u672A\u540C\u6B65\uFF0C\u6B63\u5728\u91CD\u8BD5")
            }, "/api/gosoul/navigation", (text) => {
              if (!disposed) {
                setError(text);
                diag2("navigation-error", text);
              }
            });
            const transport = reliable.transport;
            const closePage = (event) => {
              if (!event.persisted) reliable.close();
            };
            window.addEventListener("pagehide", closePage);
            let seq = 0;
            const rpc = {
              async call(type, payload) {
                const requestId = `ui-${Date.now().toString(36)}-${++seq}`;
                const response = await transport.call({
                  requestId,
                  type,
                  payload: type === "sync" ? { sinceSeq: 0, boardOnly: true } : payload
                });
                if (!response.ok) throw new Error(response.error?.message ?? `RPC ${type} \u5931\u8D25`);
                if (type === "sync" && !disposed) {
                  const status = response.payload.engine;
                  if (status) updateEngine(status);
                }
                return response.payload;
              },
              subscribe: transport.subscribe
            };
            rpcRef.current = rpc;
            const offEvents = rpc.subscribe((event) => {
              const stamp = gameRef.current?.stamp;
              if (disposed || stamp && event.bootId && event.bootId !== stamp.bootId) return;
              if (stamp && event.type !== "engineStatus" && event.docEpoch !== void 0 && event.docEpoch !== stamp.docEpoch) return;
              if (event.type === "engineStatus") updateEngine(event.payload);
              else if (event.type === "evaluation") {
                const ev = event.payload;
                const game = gameRef.current;
                if (!game) return;
                const liveStamp = game.stamp;
                const incomingId = {
                  gameEpoch: ev.docEpoch ?? liveStamp?.docEpoch ?? 0,
                  nodeId: ev.nodeId,
                  analysisRevision: ev.analysisRevision
                };
                const currentId = {
                  gameEpoch: liveStamp?.docEpoch ?? 0,
                  nodeId: game.getSnapshot().currentId,
                  analysisRevision: game.analysisRevision
                };
                if (!shouldAcceptEvaluation(incomingId, currentId)) return;
                setStoredEval({ identity: incomingId, evaluation: ev.evaluation });
              } else if (event.type === "reviewProgress") {
                const p = event.payload;
                const phaseName = p.phase === "supplement" ? "\u5B9A\u5411\u8865\u7B97" : p.phase === "done" ? "\u5B8C\u6210" : "\u626B\u63CF\u8BC4\u4F30";
                setReportProgress(`${phaseName}${typeof p.done === "number" && typeof p.total === "number" ? ` ${p.done}/${p.total}` : ""}`);
              }
            });
            diag2("panel-open");
            RemoteGame.connect(rpc, {
              onError: (e) => diag2("rpc-error", String(e)),
              reliableNavigate: (game, node) => reliable.navigate(game, node)
            }).then((game) => {
              if (disposed) {
                game.dispose();
                return;
              }
              gameRef.current = game;
              const syncSnapEval = (nextSnap, rev, epoch) => {
                if (!nextSnap.evaluation) {
                  setStoredEval(null);
                  return;
                }
                const metaMismatch = Math.abs(nextSnap.evaluation.metadata.komi - nextSnap.info.komi) > 1e-9 || normalizeRuleKey(nextSnap.evaluation.metadata.rules) !== normalizeRuleKey(nextSnap.info.rules);
                setStoredEval({
                  identity: {
                    gameEpoch: epoch,
                    nodeId: nextSnap.currentId,
                    analysisRevision: metaMismatch ? Math.max(0, rev - 1) : rev
                  },
                  evaluation: nextSnap.evaluation
                });
              };
              const s = game.getSnapshot();
              const initEpoch = game.stamp?.docEpoch ?? 0;
              setSnap(s);
              setDocEpoch(initEpoch);
              setAnalysisRevision(game.analysisRevision);
              syncSnapEval(s, game.analysisRevision, initEpoch);
              setKomiDraft(String(s.info.komi));
              setRulesDraft(s.info.rules);
              setManualKomiDraft(Boolean(s.info.ruleResolution?.manualKomi));
              let activeEpoch = initEpoch;
              let activeTree = game.stamp?.treeRev;
              let activeBoot = game.stamp?.bootId;
              offSnapshot = game.subscribe(() => {
                const next = game.getSnapshot();
                const nextEpoch = game.stamp?.docEpoch ?? 0;
                if (activeTree !== game.stamp?.treeRev) {
                  activeTree = game.stamp?.treeRev;
                  cancelNavigation();
                }
                if (activeEpoch !== nextEpoch || activeBoot !== game.stamp?.bootId) {
                  activeBoot = game.stamp?.bootId;
                  activeEpoch = nextEpoch;
                  cancelNavigation();
                  reportId.current++;
                  reportReqIdRef.current = null;
                  setReportLoading(false);
                  setReportProgress("");
                  setReportError("");
                  setReportResult(null);
                  requestedRef.current = "";
                  setMatchMeta({});
                  setPreviewPv(null);
                  setEditingMatch(false);
                  setEditingRules(false);
                  setSavePromptOpen(false);
                  setMessage("");
                  dirtyRef.current = false;
                  setDirty(false);
                }
                setSnap(next);
                setDocEpoch(nextEpoch);
                setAnalysisRevision(game.analysisRevision);
                syncSnapEval(next, game.analysisRevision, nextEpoch);
                setPvIndex(null);
                if (!dirtyRef.current) {
                  setKomiDraft(String(next.info.komi));
                  setRulesDraft(next.info.rules);
                  setManualKomiDraft(Boolean(next.info.ruleResolution?.manualKomi));
                }
              });
              void rpc.call("deployStatus").then(setDeploy).catch(() => {
              });
              void rpc.call("libraryList").then((r) => setLibEntries(r.entries)).catch(() => {
              });
              diag2("panel-sync-ok");
              try {
                if (localStorage.getItem("gosoul.pendingSgf")) {
                  localStorage.removeItem("gosoul.pendingSgf");
                  diag2("pending-discarded");
                }
              } catch {
              }
            }).catch((e) => {
              const text = e instanceof Error ? e.message : String(e);
              setError(text);
              diag2("panel-sync-fail", text);
            });
            return () => {
              disposed = true;
              navigation.cancel(true);
              reportId.current++;
              replacementId.current++;
              offEvents();
              offSnapshot?.();
              gameRef.current?.dispose();
              gameRef.current = null;
              rpcRef.current = null;
              window.removeEventListener("pagehide", closePage);
              reliable.close();
            };
          }, []);
          const previousNodeIdRef = React.useRef(null);
          React.useEffect(() => {
            const id = snap?.currentId ?? null;
            if (previousNodeIdRef.current !== null && id !== previousNodeIdRef.current) {
              setPvIndex(null);
              setPreviewPv(null);
            }
            previousNodeIdRef.current = id;
          }, [snap?.currentId]);
          const call = async (type, payload) => {
            try {
              setMessage("");
              return await rpcRef.current.call(type, payload);
            } catch (e) {
              setMessage(e instanceof Error ? e.message : String(e));
              return void 0;
            }
          };
          const changeAuto = async (enabled) => {
            if (changingAuto || !engine) return;
            setChangingAuto(true);
            try {
              const result = await call("setAutoAnalyze", { enabled });
              if (result) {
                requestedRef.current = "";
                setEngine((prev) => prev && (prev.autoVersion ?? 0) <= (result.autoVersion ?? 0) ? { ...prev, autoAnalyze: result.enabled, autoVersion: result.autoVersion } : prev);
              }
            } finally {
              setChangingAuto(false);
            }
          };
          const navigate = (kind) => {
            const game = gameRef.current;
            if (!game || !snap) return;
            const target = kind === "prev" ? snap.path.length >= 2 ? snap.path[snap.path.length - 2] : void 0 : kind === "start" ? snap.path[0] : kind === "end" ? snap.line[snap.line.length - 1]?.id : snap.variations[0]?.id;
            if (target) navigation.select(target);
          };
          const jumpToTurn = (turn2) => navigation.jump(turn2);
          React.useEffect(() => {
            if (page !== "review") navigation.cancel();
            const release = () => {
              if (navigation.dragging) navigation.release();
            };
            window.addEventListener("blur", release);
            window.addEventListener("pointerup", release);
            window.addEventListener("pointercancel", cancelNavigation);
            return () => {
              window.removeEventListener("blur", release);
              window.removeEventListener("pointerup", release);
              window.removeEventListener("pointercancel", cancelNavigation);
            };
          }, [page, navigation]);
          React.useEffect(() => {
            if (page !== "review") return;
            const onKey = (event) => {
              const target = event.target;
              if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
              if (event.metaKey || event.ctrlKey || event.altKey) return;
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                navigate("prev");
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                navigate("next");
              } else if (event.key === "Home") {
                event.preventDefault();
                navigate("start");
              } else if (event.key === "End") {
                event.preventDefault();
                navigate("end");
              }
            };
            window.addEventListener("keydown", onKey);
            return () => window.removeEventListener("keydown", onKey);
          }, [page, snap?.currentId]);
          const promoteVariation = async (nodeId) => {
            const result = await call("promoteVariation", { nodeId });
            if (result) {
              setMessage("\u5DF2\u5C06\u8BE5\u5206\u652F\u8BBE\u4E3A\u4E3B\u7EBF");
              setPvIndex(null);
            }
          };
          const returnToTrunk = () => {
            if (!snap || !gameRef.current) return;
            const target = nearestTrunkNode(snap);
            if (target) navigation.select(target);
            setMessage("\u5DF2\u56DE\u5230\u4E3B\u5E72");
          };
          const playAt = (event) => {
            if (!snap || !MODE_BEHAVIOR[mode].allowPlay) return;
            const target = event.target.closest?.("[data-x]");
            if (!target) return;
            const point = { x: Number(target.dataset.x), y: Number(target.dataset.y) };
            gameRef.current?.play(point);
          };
          const analyzeNow = () => {
            if (!snap) return;
            void call("requestAnalysis", { nodeId: snap.currentId, reason: "manual", mode }).then((res) => {
              if (res?.queued) requestedRef.current = `${docEpoch}:${snap.currentId}:${analysisRevision}:${mode}:fresh`;
            });
          };
          const generateReport = async () => {
            if (!snap || !rpcRef.current || reportLoading) return;
            const id = ++reportId.current;
            setReportLoading(true);
            setReportError("");
            setReportProgress("\u51C6\u5907\u751F\u6210\u2026");
            try {
              const res = await rpcRef.current.call("reviewReport", { targetNodeId: snap.currentId });
              if (id !== reportId.current) return;
              reportReqIdRef.current = res.requestId;
              setReportResult({ ...res, targetNodeId: snap.currentId });
              setReportProgress("\u5DF2\u751F\u6210");
            } catch (e) {
              if (id !== reportId.current) return;
              setReportError(e instanceof Error ? e.message : String(e));
              setReportProgress("");
            } finally {
              if (id === reportId.current) setReportLoading(false);
            }
          };
          const fullScanAndReport = async () => {
            if (!snap || !rpcRef.current || reportLoading) return;
            const id = ++reportId.current;
            setReportLoading(true);
            setReportError("");
            setReportProgress("\u6B63\u5728\u53D6\u6D88\u65E7\u626B\u63CF\u5E76\u542F\u52A8\u5168\u76D8\u626B\u63CF\u2026");
            try {
              await rpcRef.current.call("cancelAll").catch(() => {
              });
              if (id !== reportId.current) return;
              await rpcRef.current.call("cancelReviewReport", reportReqIdRef.current ? { targetRequestId: reportReqIdRef.current } : {}).catch(() => {
              });
              if (id !== reportId.current) return;
              await rpcRef.current.call("review", {});
              if (id !== reportId.current) return;
              setReportProgress("\u6B63\u5728\u6C47\u603B\u590D\u76D8\u62A5\u544A\u2026");
              const res = await rpcRef.current.call("reviewReport", { targetNodeId: snap.currentId });
              if (id !== reportId.current) return;
              reportReqIdRef.current = res.requestId;
              setReportResult({ ...res, targetNodeId: snap.currentId });
              setReportProgress("\u5168\u76D8\u626B\u63CF\u5E76\u751F\u6210\u5B8C\u6210");
            } catch (e) {
              if (id !== reportId.current) return;
              setReportError(e instanceof Error ? e.message : String(e));
              setReportProgress("");
            } finally {
              if (id === reportId.current) setReportLoading(false);
            }
          };
          const cancelReport = async () => {
            if (!rpcRef.current) return;
            try {
              await rpcRef.current.call("cancelAll").catch(() => {
              });
              await rpcRef.current.call("cancelReviewReport", reportReqIdRef.current ? { targetRequestId: reportReqIdRef.current } : {});
              setReportProgress("\u5DF2\u53D6\u6D88");
            } catch (e) {
              setReportError(e instanceof Error ? e.message : String(e));
            }
          };
          const engineAction = (action) => {
            void call(action).then((status) => {
              if (status) updateEngine(status);
            });
          };
          const refreshDeploy = async () => {
            const d = await call("deployStatus");
            if (d) setDeploy(d);
          };
          const installDeploy = async () => {
            setDeployBusy(true);
            const d = await call("deployInstall");
            setDeployBusy(false);
            if (d) {
              setDeploy(d);
              setMessage(d.message);
            }
          };
          const beginReplacement = () => {
            cancelNavigation();
            setLibBusy("");
            return ++replacementId.current;
          };
          const replace = async (id, type, payload) => {
            const game = gameRef.current;
            const rpc = rpcRef.current;
            if (!game || !rpc || id !== replacementId.current) return;
            try {
              const result = await rpc.call(type, payload);
              if (game !== gameRef.current || id !== replacementId.current) return;
              game.adoptSnapshot(result);
              const current = game.stamp;
              if (current && (current.bootId !== result.stamp?.bootId || current.docEpoch !== result.stamp.docEpoch)) return;
              if (current && current.rev !== result.stamp.rev) {
                if (current.rev > result.stamp.rev) setPage("review");
                return;
              }
              return result;
            } catch (error2) {
              if (id !== replacementId.current) return;
              setMessage(error2 instanceof Error ? error2.message : String(error2));
              let latest = await rpc.call("snapshot").catch(() => void 0);
              for (const ms of [25, 50, 100, 250, 500]) {
                if (!latest?.replacing || id !== replacementId.current) break;
                await new Promise((resolve) => setTimeout(resolve, ms));
                latest = await rpc.call("snapshot").catch(() => void 0);
              }
              if (latest?.replacing && id === replacementId.current) setMessage("\u5207\u6362\u4ECD\u5728\u8FDB\u884C\uFF0C\u68CB\u5C40\u672A\u540C\u6B65");
              if (latest && id === replacementId.current) game.adoptSnapshot(latest);
            } finally {
              if (id === replacementId.current) setLibBusy("");
            }
          };
          const newGame = async () => {
            if (!snap) return;
            if (typeof window !== "undefined" && !window.confirm("\u65B0\u5EFA\u7A7A\u68CB\u5C40\u4F1A\u6E05\u7A7A\u5F53\u524D\u53D8\u5316\u6811\uFF0C\u786E\u5B9A\uFF1F")) return;
            const blank = "(;GM[1]FF[4]CA[UTF-8]AP[dsh-go:0.1]SZ[19]KM[7.5]RU[chinese])";
            const result = await replace(beginReplacement(), "loadSgf", { sgf: blank });
            if (result) {
              requestedRef.current = "";
              setReportResult(null);
              setMatchMeta({});
              setEditingMatch(false);
              setSavePromptOpen(false);
              resetAnalysisState();
              setKomiDraft("7.5");
              setRulesDraft("chinese");
              setDirty(false);
              setMessage("\u5DF2\u65B0\u5EFA\u7A7A\u68CB\u5C40");
              setPage("review");
            }
          };
          const importSgf = async (file) => {
            if (file.size > 5 * 1024 * 1024) {
              setMessage("SGF \u8D85\u8FC7 5MB");
              return;
            }
            try {
              const id = beginReplacement();
              const text = await file.text();
              const result = await replace(id, "loadSgf", { sgf: text, mode: "lenient", defaultRules: "chinese" });
              if (result) {
                const title = file.name.replace(/\.sgf$/i, "").trim();
                const parsed = splitMatchTitle(title);
                setMatchMeta({ fallbackBlack: parsed.black, fallbackWhite: parsed.white, title });
                setEditingMatch(false);
                setSavePromptOpen(false);
                requestedRef.current = "";
                setReportResult(null);
                resetAnalysisState();
                setMessage(`\u5DF2\u5BFC\u5165 ${file.name}`);
                setPage("review");
              }
            } catch (e) {
              setMessage(`\u5BFC\u5165\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
            }
          };
          const exportSgfFile = async () => {
            const exported = await call("exportSgf");
            if (!exported?.sgf) return;
            const base = `${snap?.info.playerBlack || "\u9ED1"}-${snap?.info.playerWhite || "\u767D"}-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}`;
            const name = `${base.replace(/[\\/:*?"<>|]/g, "_")}.sgf`;
            try {
              const blob = new Blob([exported.sgf], { type: "application/x-go-sgf;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = name;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1e3);
              setMessage(`\u5DF2\u5BFC\u51FA ${name}`);
            } catch {
              try {
                await navigator.clipboard.writeText(exported.sgf);
                setMessage("\u4E0B\u8F7D\u4E0D\u53EF\u7528\uFF0CSGF \u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F");
              } catch {
                setMessage("\u5BFC\u51FA\u5931\u8D25");
              }
            }
          };
          const importLibraryUrl = async (url, customName, importId) => {
            const res = await call("libraryImportUrl", { url, name: customName, importId });
            if (res?.entry) {
              setMessage(`\u5DF2\u4ECE ${res.platform} \u8F6C\u6362\u5E76\u5B58\u5165\u300C${res.entry.name}\u300D`);
              await refreshLibrary();
            }
          };
          const cancelLibraryImport = async (importId) => {
            await call("libraryImportCancel", { importId });
          };
          const refreshLibrary = async () => {
            const res = await call("libraryList");
            if (res) setLibEntries(res.entries);
          };
          const saveToLibrary = async (customName) => {
            if (!snap || !rpcRef.current) return;
            const exported = await call("exportSgf");
            if (!exported?.sgf) return;
            const curPlayers = resolvePlayers(snap.info, matchMeta);
            const fallbackName = matchMeta.title || `${curPlayers.black} vs ${curPlayers.white}`;
            const name = (customName ?? fallbackName).trim() || fallbackName;
            const byId = new Map(snap.line.map((entry2) => [entry2.id, entry2]));
            const cursorPath = snap.path.slice(1).map((id) => byId.get(id)?.move).filter((move) => !!move).map((move) => ({ color: move.color, point: move.point }));
            const entry = await call("librarySave", { name, sgf: exported.sgf, source: mode === "kifu" ? "study" : "review", cursorNodeId: snap.currentId, cursorPath, cursorMoveNumber: snap.path.length - 1 });
            if (entry) {
              setSavePromptOpen(false);
              setMessage(`\u5DF2\u4FDD\u5B58\u300C${name}\u300D\u5230\u68CB\u8C31\u5E93`);
              void refreshLibrary();
            }
          };
          const renameLibraryEntry = (id, nextName) => {
            setLibAliases((prev) => {
              const next = { ...prev, [id]: nextName };
              try {
                localStorage.setItem("gosoul.libAliases", JSON.stringify(next));
              } catch {
              }
              return next;
            });
            setMessage(`\u5DF2\u5C06\u68CB\u8C31\u91CD\u547D\u540D\u4E3A\u300C${nextName}\u300D`);
          };
          const openFromLibrary = async (id, title) => {
            const intent = beginReplacement();
            setLibBusy(id);
            setMessage(`\u6B63\u5728\u6253\u5F00\u300C${title}\u300D\u2026`);
            const res = await replace(intent, "libraryOpen", { id, restore: "start" });
            if (res && intent === replacementId.current) {
              const parsed = splitMatchTitle(title);
              const entry = res.entry;
              setMatchMeta({
                fallbackBlack: entry?.black || parsed.black,
                fallbackWhite: entry?.white || parsed.white,
                title
              });
              setEditingMatch(false);
              setSavePromptOpen(false);
              requestedRef.current = "";
              setReportResult(null);
              resetAnalysisState();
              setMessage(`\u5DF2\u6253\u5F00\u300C${title}\u300D\uFF08\u7B2C ${gameRef.current?.getSnapshot().moveNumber ?? 0} \u624B\u4E3B\u5E72\uFF09`);
              setPage("review");
              setReviewTab("analysis");
            }
          };
          const deleteFromLibrary = async (id, title) => {
            if (typeof window !== "undefined" && !window.confirm(`\u786E\u5B9A\u5220\u9664\u68CB\u8C31\u300C${title}\u300D\uFF1F`)) return;
            setLibBusy(id);
            const res = await call("libraryDelete", { id });
            setLibBusy("");
            if (res) {
              setMessage(`\u5DF2\u5220\u9664\u300C${title}\u300D`);
              void refreshLibrary();
            }
          };
          const applySettings = async (override) => {
            const nextKomiRaw = override?.komi !== void 0 ? String(override.komi) : komiDraft;
            const nextRules = override?.rules ?? rulesDraft;
            const nextManualKomi = override?.manualKomi !== void 0 ? override.manualKomi : manualKomiDraft;
            const parsed = parseKomi(nextKomiRaw);
            if (!parsed.ok) {
              setMessage(parsed.error);
              return;
            }
            if (!RULES_OPTIONS.some((r) => r.value === nextRules)) {
              setMessage("\u4E0D\u652F\u6301\u7684\u89C4\u5219");
              return;
            }
            const result = await call("setInfo", { komi: parsed.value, rules: nextRules, manualKomi: nextManualKomi });
            if (result) {
              setKomiDraft(String(parsed.value));
              setRulesDraft(nextRules);
              setManualKomiDraft(nextManualKomi);
              setDirty(false);
              setEditingRules(false);
              setReportResult(null);
              resetAnalysisState();
              setMessage(`\u5DF2\u5207\u6362\u4E3A ${rulesLabel(nextRules)} \xB7 ${nextManualKomi ? "\u81EA\u5B9A\u4E49\u8D34\u76EE" : "\u8D34"} ${parsed.value} \u76EE`);
              void call("requestAnalysis", { nodeId: snap?.currentId, reason: "settings", mode });
            }
          };
          const switchUiMode = (next) => {
            setUiMode(next);
            try {
              localStorage.setItem("gosoul.uiMode", next);
              window.dispatchEvent(new CustomEvent("gosoul-ui-mode", { detail: next }));
            } catch {
            }
          };
          const currentIdentity = { gameEpoch: docEpoch, nodeId: snap?.currentId ?? "", analysisRevision };
          const picked = snap ? pickEvaluation(storedEval, currentIdentity) : { validity: "none", evaluation: null, dim: false };
          const metadataMismatch = !!picked.evaluation && !!snap && (Math.abs(picked.evaluation.metadata.komi - snap.info.komi) > 1e-9 || normalizeRuleKey(picked.evaluation.metadata.rules) !== normalizeRuleKey(snap.info.rules));
          const effectiveValidity = metadataMismatch ? "stale-revision" : picked.validity;
          const evaluation = picked.evaluation;
          const stale = effectiveValidity === "stale-revision";
          const analysisStatus = deriveAnalysisStatus({
            aiHidden: mode === "kifu",
            engineState: engine?.state ?? "stopped",
            engineError: engine?.error ?? null,
            trusted: snap?.trusted,
            autoAnalyze: auto,
            requestInFlight: Boolean(engine && engine.queue.inFlight + engine.queue.pending > 0),
            validity: effectiveValidity,
            isFinal: evaluation?.isFinal,
            visits: evaluation?.visits
          });
          const showAi = mode !== "kifu";
          const candidateList = showAi && evaluation && analysisStatus.showCandidates ? evaluation.candidates.slice(0, 5) : [];
          const autoPending = React.useRef(false);
          React.useEffect(() => {
            autoPending.current = true;
          }, [docEpoch, snap?.currentId, analysisRevision, auto, changingAuto, mode, engine?.state, page, stale]);
          React.useEffect(() => {
            if (dragTurn !== null || !snap || changingAuto || !auto || mode === "kifu" || page !== "review") return;
            if (!engine || engine.state !== "ready") return;
            const key = `${docEpoch}:${snap.currentId}:${analysisRevision}:${mode}:${stale ? "stale" : "fresh"}`;
            if (!autoPending.current || requestedRef.current === key) return;
            let cancelled = false;
            const dispatch = () => {
              if (cancelled || !rpcRef.current || requestedRef.current === key) return;
              if (navigation.dragging) {
                timer = setTimeout(dispatch, 180);
                return;
              }
              autoPending.current = false;
              void rpcRef.current.call("requestAnalysis", { nodeId: snap.currentId, reason: "navigate", mode }).then((res) => {
                if (!cancelled && res?.queued) requestedRef.current = key;
              }).catch((e) => {
                if (!cancelled) setMessage(`\u5206\u6790\u8BF7\u6C42\u5931\u8D25\uFF1A${e.message}`);
              });
            };
            let timer = setTimeout(dispatch, 180);
            return () => {
              cancelled = true;
              clearTimeout(timer);
            };
          }, [dragTurn, docEpoch, snap?.currentId, analysisRevision, auto, changingAuto, mode, engine?.state, page, stale]);
          const analysisKey = React.useMemo(
            () => snap && (reviewTab === "report" || reviewTab === "commentary") ? JSON.stringify([analysisRevision, snap.line.map((n) => [n.id, n.evaluationRev ?? 0])]) : void 0,
            [snap, reviewTab, analysisRevision]
          );
          const board = React.useMemo(() => {
            if (!snap || page !== "review") return null;
            const i = snap.line.findIndex((entry) => entry.id === snap.currentId);
            const current = snap.line[i];
            const quality2 = current?.move ? classifyPlayedMove(snap.line[i - 1]?.evaluation, current.evaluation, current.move.color) : void 0;
            const territory = showTerritory && evaluation?.ownership ? assessTerritory({
              size: snap.size,
              board: snap.board,
              ownership: evaluation.ownership,
              rules: snap.info.rules,
              komi: snap.info.komi,
              captures: snap.captures
            }) : null;
            const html = boardHtmlForUi(boardState(
              snap,
              mode,
              evaluation ?? void 0,
              "gosoul-main-board",
              quality2,
              pvIndex,
              showTerritory,
              territory,
              previewPv,
              stale
            ));
            return { territory, quality: quality2, markup: { __html: html } };
          }, [snap, page, mode, evaluation, pvIndex, showTerritory, previewPv, stale]);
          const quality = board?.quality;
          const turn = snap?.nextPlayer === "W" ? "\u767D" : "\u9ED1";
          const engineState = engine?.state ?? "stopped";
          const isDesktop = uiMode === "desktop" && wideViewport;
          const hasVariations = !!snap && snap.variations.length > 1;
          const renderAnalysisTab = () => {
            const parts = [
              h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } },
                h("button", { type: "button", onClick: analyzeNow, style: primaryButton, disabled: engineState !== "ready" }, "\u5206\u6790\u5F53\u524D"),
                mode === "review" ? h("button", { type: "button", onClick: () => {
                  setMode("research");
                  setMessage("\u5DF2\u8FDB\u5165\u7814\u7A76\u6A21\u5F0F\uFF1A\u53EF\u5728\u68CB\u76D8\u843D\u5B50\uFF0C\u4E3B\u5E72\u4FDD\u7559");
                }, style: miniButton }, "\u6DF1\u5165\u7814\u7A76") : null,
                h("button", {
                  type: "button",
                  onClick: () => {
                    void call("cancelAnalysis");
                  },
                  style: miniButton,
                  disabled: !(engine && engine.queue.pending + engine.queue.inFlight > 0)
                }, "\u53D6\u6D88"),
                h(
                  "label",
                  { style: { fontSize: 12, opacity: 0.78, display: "inline-flex", gap: 4, alignItems: "center", marginLeft: "auto" } },
                  h("input", { type: "checkbox", checked: auto, disabled: !engine || changingAuto, onChange: (e) => void changeAuto(e.target.checked) }),
                  "\u81EA\u52A8\u5206\u6790"
                )
              )
            ];
            if (!showAi) {
              parts.push(h("div", { style: { ...glassCard, marginTop: 10, fontSize: 13, opacity: 0.78 } }, "\u6253\u8C31\u6A21\u5F0F\uFF1AAI \u5019\u9009\u4E0E\u80DC\u7387\u5DF2\u9690\u85CF\uFF0C\u9632\u6B62\u5267\u900F\u3002"));
            } else if (!evaluation) {
              parts.push(h(
                "div",
                { style: { ...glassCard, marginTop: 10, fontSize: 13, opacity: 0.78 } },
                engineState === "ready" ? "\u6682\u65E0\u5F53\u524D\u5C40\u9762\u8BC4\u4F30\uFF0C\u70B9\u51FB\u300C\u5206\u6790\u5F53\u524D\u300D\u5F00\u59CB\u8BA1\u7B97\u3002" : "\u5F15\u64CE\u672A\u8FDE\u63A5\uFF0C\u8BF7\u524D\u5F80\u300C\u6211\u7684\u300D\u542F\u52A8 KataGo \u5F15\u64CE\u3002"
              ));
            } else {
              const rows = [];
              if (stale) rows.push(h("div", { style: { fontSize: 12, color: "#fde68a", marginBottom: 6 } }, "\u8BBE\u7F6E\u5DF2\u66F4\u6539\uFF0C\u5F85\u91CD\u65B0\u5206\u6790\uFF1B\u65E7\u8BC4\u4F30\u4EC5\u4F5C\u53C2\u8003"));
              rows.push(h(
                "div",
                { style: { display: "flex", gap: 14, flexWrap: "wrap", fontSize: 14, alignItems: "baseline" } },
                h("span", null, "\u9ED1\u80DC\u7387 ", h("b", null, fmtPct(evaluation.winrate))),
                h("span", null, "\u76EE\u5DEE ", h("b", null, fmtLead(evaluation.scoreLead))),
                h("span", { style: { fontSize: 12, opacity: 0.68 } }, `${evaluation.visits} visits \xB7 ${evaluation.isFinal ? "\u5B8C\u6210" : "\u641C\u7D22\u4E2D"}`)
              ));
              if (candidateList.length) {
                rows.push(h(
                  "div",
                  { style: { fontSize: 11, opacity: 0.7, marginTop: 6 } },
                  pvIndex !== null ? `\u5DF2\u663E\u793A\u7B2C ${pvIndex + 1} \u9009\u53D8\u5316\u56FE\uFF08\u518D\u70B9\u4E00\u6B21\u6536\u8D77\uFF0C\u6216\u70B9\u5176\u4ED6\u9009\u70B9\u5207\u6362\uFF09` : "\u70B9\u51FB\u4E0B\u65B9\u9009\u70B9\u67E5\u770B\u5BF9\u5E94\u53D8\u5316\u56FE\uFF0C\u518D\u6B21\u70B9\u51FB\u6536\u8D77"
                ));
                rows.push(h(
                  "div",
                  { style: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 } },
                  ...candidateList.map((c, i) => {
                    const active = pvIndex === i;
                    const cColor = RANK_COLORS[i] ?? "#7f8ea3";
                    return h("button", {
                      key: c.gtp,
                      type: "button",
                      "aria-pressed": active,
                      onClick: () => setPvIndex((cur) => cur === i ? null : i),
                      style: {
                        padding: "6px 9px",
                        borderRadius: 7,
                        cursor: "pointer",
                        fontSize: 12,
                        background: active ? THEME_TOKENS.accentBg : "rgba(2, 6, 23, 0.45)",
                        border: `${active ? "1.5px" : "1px"} solid ${cColor}`,
                        color: cColor,
                        fontWeight: active ? 700 : 500,
                        opacity: stale ? 0.55 : 1
                      }
                    }, `${i === 0 ? "\u4E00\u9009" : i === 1 ? "\u4E8C\u9009" : i === 2 ? "\u4E09\u9009" : `${i + 1}\u9009`} ${c.gtp} \xB7 ${fmtPct(c.winrate)} \xB7 ${fmtLead(c.scoreLead)}`);
                  })
                ));
              }
              parts.push(h("div", { style: { ...glassCard, marginTop: 10 } }, ...rows));
            }
            return h("div", { style: { paddingTop: 10 } }, ...parts);
          };
          const renderNotesTab = () => {
            const branches = snap ? listBranches(snap) : [];
            const near = snap ? snap.line.slice(Math.max(0, snap.moveNumber - 5), Math.min(snap.line.length, snap.moveNumber + 10)) : [];
            return h(
              "div",
              { style: { paddingTop: 10, display: "flex", flexDirection: "column", gap: 10 } },
              h(
                "div",
                { style: glassCard },
                h("strong", { style: { fontSize: 13, display: "block", marginBottom: 6 } }, `\u68CB\u8C31\u6811\uFF08${Math.max(0, (snap?.line.length ?? 1) - 1)} \u624B\uFF09`),
                h(
                  "div",
                  { style: { display: "flex", flexDirection: "column", gap: 3, maxHeight: 220, overflowY: "auto" } },
                  ...near.map((nd) => h("button", {
                    key: nd.id,
                    type: "button",
                    onClick: () => navigation.select(nd.id),
                    style: {
                      textAlign: "left",
                      padding: "4px 7px",
                      borderRadius: 5,
                      fontSize: 11,
                      cursor: "pointer",
                      border: nd.id === snap?.currentId ? `1px solid ${THEME_TOKENS.accent}` : "1px solid transparent",
                      background: nd.id === snap?.currentId ? THEME_TOKENS.accentBg : "rgba(2,6,23,0.35)",
                      color: nd.id === snap?.currentId ? THEME_TOKENS.accentBright : "inherit"
                    }
                  }, nd.moveNumber === 0 ? "\u5F00\u5C40\uFF08\u7B2C 0 \u624B\uFF09" : `\u7B2C ${nd.moveNumber} \u624B \xB7 ${nd.move?.color === "W" ? "\u767D" : "\u9ED1"}`))
                )
              ),
              h(
                "div",
                { style: glassCard },
                h("strong", { style: { fontSize: 13, display: "block", marginBottom: 6 } }, "\u5F53\u524D\u8282\u70B9\u6CE8\u91CA"),
                h("div", { style: { fontSize: 13, opacity: 0.8, lineHeight: 1.5 } }, snap?.comment ? snap.comment : "\u5F53\u524D\u624B\u6682\u65E0\u68CB\u8C31\u6CE8\u91CA\u3002")
              ),
              h(
                "div",
                { style: glassCard },
                h("strong", { style: { fontSize: 13, display: "block", marginBottom: 6 } }, `\u4E3B\u5E72\u4E0E\u5206\u652F\uFF08${branches.length}\uFF09`),
                h(
                  "div",
                  { style: { fontSize: 12, opacity: 0.72, marginBottom: 8 } },
                  branches.length > 0 ? "\u7B2C\u4E00\u5B50\u94FE\u4E3A\u4E3B\u5E72\uFF1B\u70B9\u51FB\u5206\u652F\u8FDB\u5165\uFF0C\u70B9\u51FB\u300C\u4E3B\u7EBF\u300D\u628A\u5B83\u63D0\u5347\u4E3A\u4E3B\u5E72\u3002" : "\u5F53\u524D\u68CB\u8C31\u6CA1\u6709\u5206\u652F\u3002"
                ),
                branches.length > 0 ? h(
                  "div",
                  { style: { display: "flex", flexDirection: "column", gap: 5 } },
                  ...branches.map((b) => h(
                    "div",
                    { key: b.nodeId, style: { display: "flex", gap: 4 } },
                    h("button", {
                      type: "button",
                      onClick: () => navigation.select(b.nodeId),
                      style: { ...miniButton, flex: 1, minHeight: 32, textAlign: "left", fontSize: 11 }
                    }, `${b.name ?? "\u5206\u652F"} \xB7 \u7B2C ${b.anchorMoveNumber} \u624B\u540E \xB7 ${b.move ? pointToGtp(b.move.point, snap.size) : "?"} \xB7 ${b.length} \u624B`),
                    h("button", {
                      type: "button",
                      onClick: () => void promoteVariation(b.nodeId),
                      style: { ...miniButton, minHeight: 32, padding: "0 7px", fontSize: 11 }
                    }, "\u4E3B\u7EBF")
                  ))
                ) : null,
                h("button", { type: "button", style: { ...miniButton, marginTop: 8 }, onClick: returnToTrunk }, "\u56DE\u5230\u6700\u8FD1\u4E3B\u5E72")
              )
            );
          };
          const renderReviewPage = () => {
            if (error) {
              return h("div", { style: { ...glassCard, borderColor: "rgba(224,93,93,0.5)", color: "#ffb4a8", fontSize: 13 } }, `\u8FDE\u63A5\u5BBF\u4E3B\u5931\u8D25\uFF1A${error}`);
            }
            if (!snap) {
              return h("div", { style: { ...glassCard, padding: 24, opacity: 0.75, fontSize: 13 } }, "\u6B63\u5728\u8FDE\u63A5\u68CB\u5C40\u2026");
            }
            const treeNodes = snap.line.slice(Math.max(0, snap.moveNumber - 6), Math.min(snap.line.length, snap.moveNumber + 8));
            const leftTreePanel = isDesktop ? h(
              "div",
              { style: { ...glassCard, display: "flex", flexDirection: "column", gap: 8, maxHeight: 680, overflowY: "auto" } },
              h("strong", { style: { fontSize: 13, color: THEME_TOKENS.accentBright } }, `\u68CB\u8C31\u6811\uFF08${Math.max(0, snap.line.length - 1)} \u624B\uFF09`),
              h(
                "div",
                { style: { display: "flex", flexDirection: "column", gap: 4 } },
                ...treeNodes.map((nd) => {
                  const active = nd.id === snap.currentId;
                  return h("button", {
                    key: nd.id,
                    type: "button",
                    onClick: () => navigation.select(nd.id),
                    style: {
                      textAlign: "left",
                      padding: "5px 8px",
                      borderRadius: 6,
                      fontSize: 12,
                      cursor: "pointer",
                      border: active ? `1px solid ${THEME_TOKENS.accent}` : "1px solid transparent",
                      background: active ? THEME_TOKENS.accentBg : "rgba(2,6,23,0.35)",
                      color: active ? THEME_TOKENS.accentBright : "inherit"
                    }
                  }, nd.moveNumber === 0 ? "\u5F00\u5C40\uFF08\u7B2C 0 \u624B\uFF09" : `\u7B2C ${nd.moveNumber} \u624B \xB7 ${nd.move?.color === "W" ? "\u767D" : "\u9ED1"}`);
                })
              ),
              snap.variations.length > 0 ? h(
                "div",
                { style: { borderTop: THEME_TOKENS.borderSubtle, paddingTop: 8, marginTop: 4 } },
                h("div", { style: { fontSize: 12, opacity: 0.72, marginBottom: 4 } }, "\u540E\u7EED\u5206\u652F"),
                ...snap.variations.map((v, idx) => h(
                  "div",
                  { key: v.id, style: { display: "flex", gap: 4, marginBottom: 4 } },
                  h("button", {
                    type: "button",
                    onClick: () => navigation.select(v.id),
                    style: { ...miniButton, flex: 1, minHeight: 32, textAlign: "left", fontSize: 11 }
                  }, v.name || `\u5206\u652F ${String.fromCharCode(65 + idx)}`),
                  h("button", {
                    type: "button",
                    title: "\u8BBE\u4E3A\u4E3B\u7EBF",
                    onClick: () => void promoteVariation(v.id),
                    style: { ...miniButton, minHeight: 32, padding: "0 7px", fontSize: 11 }
                  }, "\u4E3B\u7EBF")
                ))
              ) : null
            ) : null;
            const players = resolvePlayers(snap.info, matchMeta);
            const totalMoves = Math.max(0, snap.line.length - 1);
            const endedByTwoPasses = snap.line.length >= 2 && snap.line.slice(-2).every((entry) => entry.move !== null && entry.move.point === null);
            const resultText = matchMeta.result || (endedByTwoPasses ? "\u7EC8\u5C40\uFF08\u8FDE\u7EED\u865A\u7740\uFF09" : formatSgfResult(snap.info.result || snap.info.extra?.RE?.[0], totalMoves));
            const ruleTitle = displayRulesLabel(snap.info);
            const resolution = snap.info.ruleResolution;
            const isChineseStd = ruleTitle === "\u4E2D\u56FD\u89C4\u5219\uFF082002\uFF09" && snap.info.komi === 7.5 && snap.info.handicap < 2 && resolution?.handicapKind !== "sen" && !resolution?.manualKomi;
            const handicapOrSen = snap.info.handicap >= 2 ? `\u8BA9 ${snap.info.handicap} \u5B50 \xB7 ${snap.nextPlayer === "W" ? "\u767D\u5148" : "\u9ED1\u5148"}` : resolution?.handicapKind === "sen" ? "\u8BA9\u5148" : "";
            const komiText = resolution?.manualKomi ? `\u81EA\u5B9A\u4E49\u8D34\u76EE \xB7 ${snap.info.komi} \u76EE` : isChineseStd ? `\u8D34 ${snap.info.komi} \u76EE\uFF083\xBE \u5B50\uFF09` : `\u8D34 ${snap.info.komi} \u76EE`;
            const metaSub = [
              ruleTitle,
              handicapOrSen,
              komiText,
              snap.info.date ? snap.info.date.trim() : ""
            ].filter(Boolean).join(" \xB7 ");
            const ruleWarnings = resolution?.warnings ?? [];
            const matchHeader = h(
              "div",
              { style: { ...glassCard, display: "flex", flexDirection: "column", gap: 6, padding: "7px 10px", fontSize: 12 } },
              h(
                "div",
                { style: { display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8 } },
                h(
                  "div",
                  { style: { minWidth: 0 } },
                  h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 } },
                    stoneDot("B"),
                    h("span", { style: { fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, players.black)
                  ),
                  h("div", { style: { fontSize: 10, opacity: 0.72 } }, formatRankAndCaptures(snap.info.rankBlack || snap.info.extra?.BR?.[0], snap.captures.B))
                ),
                h(
                  "div",
                  { style: { textAlign: "center", fontSize: 11, opacity: 0.88 } },
                  h(
                    "div",
                    { style: { fontWeight: 600, color: THEME_TOKENS.accentBright, display: "inline-flex", alignItems: "center", gap: 4 } },
                    resultText,
                    h("button", {
                      type: "button",
                      title: "\u7F16\u8F91\u5BF9\u5C40\u53CC\u65B9\u4E0E\u7ED3\u679C",
                      onClick: () => {
                        setEditBlack(players.black === "\u9ED1\u65B9" ? "" : players.black);
                        setEditWhite(players.white === "\u767D\u65B9" ? "" : players.white);
                        setEditResult(resultText === "\u5BF9\u5C40\u7ED3\u679C\u672A\u6807" || resultText === "\u8FDB\u884C\u4E2D" ? "" : resultText);
                        setEditingRules(false);
                        setEditingMatch((v) => !v);
                      },
                      style: { border: 0, background: "transparent", color: "inherit", opacity: 0.7, cursor: "pointer", fontSize: 11, padding: "0 2px" }
                    }, "\u270E"),
                    h("button", {
                      type: "button",
                      title: "\u5FEB\u901F\u5207\u6362\u56F4\u68CB\u89C4\u5219\u4E0E\u8D34\u76EE",
                      onClick: () => {
                        setEditingMatch(false);
                        setEditingRules((v) => !v);
                      },
                      style: { border: THEME_TOKENS.border, borderRadius: 6, background: editingRules ? "rgba(56,189,248,0.18)" : "transparent", color: "inherit", opacity: 0.85, cursor: "pointer", fontSize: 10, padding: "1px 5px", marginLeft: 2 }
                    }, "\u89C4\u5219")
                  ),
                  h("div", { style: { fontSize: 10, opacity: 0.78 } }, metaSub)
                ),
                h(
                  "div",
                  { style: { textAlign: "right", minWidth: 0 } },
                  h(
                    "div",
                    { style: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, minWidth: 0 } },
                    h("span", { style: { fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, players.white),
                    stoneDot("W")
                  ),
                  h("div", { style: { fontSize: 10, opacity: 0.72 } }, formatRankAndCaptures(snap.info.rankWhite || snap.info.extra?.WR?.[0], snap.captures.W))
                )
              ),
              editingMatch ? h(
                "div",
                { style: { display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 4, borderTop: THEME_TOKENS.borderSubtle } },
                h("input", {
                  value: editBlack,
                  placeholder: "\u9ED1\u65B9\u6635\u79F0",
                  onChange: (e) => setEditBlack(e.target.value),
                  style: { flex: "1 1 85px", minHeight: 32, borderRadius: 6, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 11 }
                }),
                h("input", {
                  value: editWhite,
                  placeholder: "\u767D\u65B9\u6635\u79F0",
                  onChange: (e) => setEditWhite(e.target.value),
                  style: { flex: "1 1 85px", minHeight: 32, borderRadius: 6, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 11 }
                }),
                h("input", {
                  value: editResult,
                  placeholder: "\u7ED3\u679C\uFF08\u5982 \u9ED1\u4E2D\u76D8\u80DC\uFF09",
                  onChange: (e) => setEditResult(e.target.value),
                  style: { flex: "1 1 110px", minHeight: 32, borderRadius: 6, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 8px", fontSize: 11 }
                }),
                h("button", {
                  type: "button",
                  style: { ...primaryButton, minHeight: 32, padding: "0 10px", fontSize: 11 },
                  onClick: () => {
                    setMatchMeta((prev) => ({ ...prev, black: editBlack.trim() || void 0, white: editWhite.trim() || void 0, result: editResult.trim() || void 0 }));
                    setEditingMatch(false);
                  }
                }, "\u786E\u5B9A")
              ) : null,
              ruleWarnings.length > 0 ? h("div", { style: { fontSize: 10, color: "#fde68a", textAlign: "center", opacity: 0.9 } }, ruleWarnings.join("\uFF1B")) : null,
              editingRules ? h(
                "div",
                { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", paddingTop: 4, borderTop: THEME_TOKENS.borderSubtle } },
                ...SETTINGS_PRESETS.map((preset) => {
                  const active = snap.info.rules.trim().toLowerCase() === preset.rules && snap.info.komi === preset.komi && !resolution?.manualKomi;
                  return h("button", {
                    key: preset.id,
                    type: "button",
                    style: { ...active ? primaryButton : miniButton, minHeight: 28, padding: "0 9px", fontSize: 11 },
                    onClick: () => void applySettings({ komi: preset.komi, rules: preset.rules, manualKomi: false })
                  }, preset.label);
                }),
                h("input", {
                  value: komiDraft,
                  inputMode: "decimal",
                  "aria-label": "\u81EA\u5B9A\u4E49\u8D34\u76EE",
                  onChange: (e) => {
                    setKomiDraft(e.target.value);
                    setManualKomiDraft(true);
                    setDirty(true);
                  },
                  style: { width: 58, minHeight: 28, borderRadius: 6, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.55)", color: "inherit", textAlign: "center", fontSize: 11 }
                }),
                h("button", {
                  type: "button",
                  style: { ...primaryButton, minHeight: 28, padding: "0 9px", fontSize: 11 },
                  onClick: () => void applySettings({ manualKomi: true })
                }, "\u5E94\u7528\u8D34\u76EE"),
                h("button", {
                  type: "button",
                  style: { ...miniButton, minHeight: 28, padding: "0 9px", fontSize: 11, marginLeft: "auto" },
                  onClick: () => {
                    setEditingRules(false);
                    setPage("mine");
                  }
                }, "\u5168\u90E8\u8BBE\u7F6E\u2026")
              ) : null
            );
            return h(
              "div",
              {
                style: isDesktop ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 390px", gap: 14, alignItems: "start" } : { display: "flex", flexDirection: "column", gap: 10 }
              },
              // 棋盘主舞台
              h(
                "div",
                { style: { minWidth: 0, display: "flex", flexDirection: "column", gap: 8 } },
                matchHeader,
                h(
                  "div",
                  { style: { display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" } },
                  ...MODES.map((m) => h("button", {
                    key: m,
                    type: "button",
                    onClick: () => {
                      setMode(m);
                      setMessage("");
                    },
                    "aria-pressed": m === mode,
                    style: m === mode ? primaryButton : miniButton
                  }, MODE_LABELS[m])),
                  h("span", { style: { flex: 1 } }),
                  (() => {
                    const pvLen = previewPv?.length ? previewPv.length : pvIndex !== null && evaluation?.candidates[pvIndex]?.pv.length ? evaluation.candidates[pvIndex].pv.length : 0;
                    return h("span", { style: { fontSize: 12, opacity: 0.78 } }, pvLen > 0 ? `\u53D8\u5316\u56FE ${pvLen} \u624B` : `${snap.moveNumber}/${Math.max(0, snap.line.length - 1)} \u624B \xB7 ${turn}\u65B9`);
                  })(),
                  isDesktop ? h("span", { style: { fontSize: 10, opacity: 0.52, marginLeft: 4 }, title: "\u5FEB\u6377\u952E\uFF1A\u5DE6\u53F3\u952E\u7FFB\u8C31\uFF0CHome/End \u9996\u672B\u624B" }, "\u2190/\u2192 \u7FFB\u8C31") : null
                ),
                (() => {
                  const territoryInfo = board?.territory;
                  return h(
                    React.Fragment,
                    null,
                    h("div", {
                      className: "gosoul-board",
                      onClick: playAt,
                      style: { width: "100%", maxWidth: isDesktop ? 720 : 560, margin: "0 auto", background: "#d8b46a", borderRadius: 8, padding: 6, boxSizing: "border-box", boxShadow: "0 8px 24px rgba(0,0,0,0.35)" },
                      dangerouslySetInnerHTML: board?.markup
                    }),
                    showTerritory ? territoryInfo ? h(
                      "div",
                      { style: { ...glassCard, display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 10, padding: "8px 10px", fontSize: 12 } },
                      h(
                        "div",
                        { style: { display: "flex", flexDirection: "column", gap: 3 } },
                        h("div", { style: { display: "flex", alignItems: "center", gap: 6 } }, stoneDot("B"), `${players.black} \xB7 ${territoryInfo.blackScore} \u76EE \xB7 \u6B7B\u767D ${territoryInfo.deadWhite} / \u63D0 ${snap.captures.B}`),
                        h("div", { style: { display: "flex", alignItems: "center", gap: 6 } }, stoneDot("W"), `${players.white} \xB7 ${territoryInfo.whiteScore} \u76EE \xB7 \u6B7B\u9ED1 ${territoryInfo.deadBlack} / \u63D0 ${snap.captures.W}`)
                      ),
                      h(
                        "div",
                        { style: { textAlign: "right" } },
                        h("div", { style: { fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${territoryInfo.lead >= 0 ? "\u9ED1" : "\u767D"}\u9886\u5148 ${Math.abs(territoryInfo.lead).toFixed(1)} \u76EE`),
                        h("div", { style: { fontSize: 10, opacity: 0.72 } }, `${territoryInfo.scoringMode === "area" ? "\u4E2D\u56FD\u6570\u5B50" : "\u65E5\u97E9\u6570\u76EE\uFF08\u7A7A+\u63D0+\u6B7B\uFF0C\u4E0D\u8BA1\u516C\u6C14\uFF09"} \xB7 \u9ED1\u8D34 ${snap.info.komi} \u76EE${territoryInfo.scoringMode === "area" && territoryInfo.neutralPoints ? ` \xB7 \u516C\u6C14 ${territoryInfo.neutralPoints}\uFF08\u5404\u534A\uFF09` : ""}`),
                        h("div", { style: { fontSize: 9, opacity: 0.58, marginTop: 2 } }, "\u57FA\u4E8E\u9886\u5730\u9608\u503C\u542F\u53D1\u5F0F\uFF0C\u975E\u88C1\u5224\u7EC8\u5C40\u6570\u5B50")
                      )
                    ) : h("div", { style: { ...glassCard, padding: "7px 10px", fontSize: 12, color: "#fde68a" } }, "\u5F62\u52BF\u5224\u65AD\u5DF2\u5F00\u542F\uFF1A\u5F53\u524D\u5C40\u9762\u5C1A\u672A\u5206\u6790\uFF0C\u8BF7\u70B9\u51FB\u4E0B\u65B9\u300C\u5206\u6790\u5F53\u524D\u300D\u751F\u6210\u9886\u5730\u4E0E\u6B7B\u5B50\u5224\u5B9A\u3002") : null,
                    h(
                      "div",
                      { style: { ...glassCard, display: "flex", alignItems: "center", gap: 7, padding: "8px 10px" } },
                      h("span", { style: { fontSize: 12, fontWeight: 600, opacity: 0.85, flexShrink: 0 } }, "\u5168\u5C40"),
                      h("input", {
                        type: "range",
                        min: 0,
                        max: totalMoves,
                        value: dragTurn ?? snap.moveNumber,
                        disabled: totalMoves === 0,
                        onPointerDown: () => navigation.begin(),
                        onPointerUp: flushJump,
                        onLostPointerCapture: flushJump,
                        onBlur: () => {
                          if (navigation.dragging) flushJump();
                        },
                        onPointerCancel: cancelNavigation,
                        onChange: (e) => void jumpToTurn(Number(e.target.value)),
                        style: { flex: 1, minWidth: 70, accentColor: THEME_TOKENS.accent, cursor: "pointer" }
                      }),
                      (() => {
                        const pvLen = previewPv?.length ? previewPv.length : pvIndex !== null && evaluation?.candidates[pvIndex]?.pv.length ? evaluation.candidates[pvIndex].pv.length : 0;
                        return h("span", { style: { fontSize: 11, opacity: 0.85, flexShrink: 0, fontVariantNumeric: "tabular-nums" } }, pvLen > 0 ? `\u53D8\u5316 ${pvLen} \u624B` : `\u7B2C${snap.moveNumber}/${totalMoves}\u624B`);
                      })(),
                      h("button", {
                        type: "button",
                        onClick: () => navigate("prev"),
                        disabled: snap.moveNumber <= 0,
                        "aria-label": "\u4E0A\u4E00\u624B",
                        style: { width: 28, height: 28, borderRadius: 14, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.45)", color: THEME_TOKENS.accentBright, cursor: "pointer", flexShrink: 0, fontSize: 15, lineHeight: "26px", padding: 0 }
                      }, "\u2039"),
                      h("button", {
                        type: "button",
                        onClick: () => navigate("next"),
                        disabled: snap.moveNumber >= totalMoves,
                        "aria-label": "\u4E0B\u4E00\u624B",
                        style: { width: 28, height: 28, borderRadius: 14, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.45)", color: THEME_TOKENS.accentBright, cursor: "pointer", flexShrink: 0, fontSize: 15, lineHeight: "26px", padding: 0 }
                      }, "\u203A"),
                      h("button", {
                        type: "button",
                        "aria-pressed": showTerritory,
                        onClick: () => setShowTerritory((v) => !v),
                        style: {
                          minHeight: 28,
                          padding: "0 9px",
                          borderRadius: 7,
                          cursor: "pointer",
                          fontSize: 11,
                          flexShrink: 0,
                          border: showTerritory ? `1px solid ${THEME_TOKENS.accent}` : THEME_TOKENS.border,
                          background: showTerritory ? THEME_TOKENS.accentBg : "rgba(2,6,23,0.45)",
                          color: showTerritory ? THEME_TOKENS.accentBright : "inherit",
                          fontWeight: showTerritory ? 600 : 400
                        }
                      }, "\u5F62\u52BF"),
                      quality ? h("span", { style: { fontSize: 11, color: quality.color, fontWeight: 600, flexShrink: 0 } }, `${quality.label}${quality.kind === "best" ? "" : ` \xB7 -${quality.loss.toFixed(1)}`}`) : null
                    )
                  );
                })(),
                h(
                  "div",
                  { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
                  h("button", { type: "button", onClick: () => void newGame(), style: miniButton }, "\u65B0\u5EFA\u68CB\u5C40"),
                  h("button", { type: "button", onClick: () => void exportSgfFile(), style: miniButton }, "\u5BFC\u51FA SGF"),
                  h("button", {
                    type: "button",
                    onClick: () => {
                      const defaultName = matchMeta.title || `${players.black} vs ${players.white}`;
                      setSaveNameDraft(defaultName);
                      setSavePromptOpen((v) => !v);
                    },
                    style: primaryButton
                  }, "\u4FDD\u5B58\u68CB\u8C31")
                ),
                savePromptOpen ? h(
                  "div",
                  { style: { ...glassCard, display: "flex", gap: 6, alignItems: "center", padding: 8 } },
                  h("input", {
                    value: saveNameDraft,
                    placeholder: "\u8F93\u5165\u81EA\u5B9A\u4E49\u68CB\u8C31\u6635\u79F0\u2026",
                    onChange: (e) => setSaveNameDraft(e.target.value),
                    style: { flex: 1, minHeight: 36, borderRadius: 7, border: `1px solid ${THEME_TOKENS.accent}`, background: "rgba(2,6,23,0.55)", color: "inherit", padding: "0 10px", fontSize: 12 }
                  }),
                  h("button", { type: "button", onClick: () => void saveToLibrary(saveNameDraft), style: { ...primaryButton, minHeight: 36, fontSize: 12 } }, "\u786E\u8BA4\u4FDD\u5B58"),
                  h("button", { type: "button", onClick: () => setSavePromptOpen(false), style: { ...miniButton, minHeight: 36, fontSize: 12 } }, "\u53D6\u6D88")
                ) : null
              ),
              // 右侧 / 下方控制台
              h(
                "div",
                { style: { display: "flex", flexDirection: "column", minWidth: 0, gap: 8 } },
                isDesktop ? h(
                  "div",
                  { style: { ...glassCard, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: 8, fontSize: 11 } },
                  h(
                    "div",
                    null,
                    h("div", { style: { fontSize: 10, opacity: 0.55, marginBottom: 3 } }, "\u89C4\u5219 / \u8D34\u76EE"),
                    h("div", { style: { fontWeight: 600 } }, `${rulesLabel(snap.info.rules)} \xB7 \u8D34 ${snap.info.komi} \u76EE`)
                  ),
                  h(
                    "div",
                    null,
                    h("div", { style: { fontSize: 10, opacity: 0.55, marginBottom: 3 } }, "\u5F15\u64CE\u72B6\u6001"),
                    h("div", { style: { fontWeight: 600 } }, `${ENGINE_LABEL[engineState]}${evaluation ? ` \xB7 ${evaluation.visits} visits` : ""}`)
                  )
                ) : null,
                h(
                  "div",
                  { style: { display: "flex", borderBottom: THEME_TOKENS.border } },
                  subTabBtn("analysis", "\u63A8\u8350", reviewTab, setReviewTab),
                  subTabBtn("report", "\u590D\u76D8\u62A5\u544A", reviewTab, setReviewTab),
                  subTabBtn("notes", "\u7B14\u8BB0\u4E0E\u5206\u652F", reviewTab, setReviewTab),
                  subTabBtn("commentary", "AI \u8BB2\u89E3", reviewTab, setReviewTab)
                ),
                reviewTab === "analysis" ? renderAnalysisTab() : reviewTab === "report" ? h(ReviewReportPanel, {
                  React,
                  h,
                  evidenceStale: !!reportResult?.analysisKey && reportResult.analysisKey !== analysisKey,
                  result: reportResult,
                  currentRevision: analysisRevision,
                  currentTurn: snap.moveNumber,
                  loading: reportLoading,
                  progressText: reportProgress,
                  error: reportError,
                  phase: reportPhase,
                  onPhaseChange: setReportPhase,
                  onGenerate: () => void generateReport(),
                  onFullScanAndReport: () => void fullScanAndReport(),
                  onCancel: () => void cancelReport(),
                  onJumpToTurn: jumpToTurn,
                  buttonStyle: miniButton,
                  primaryButtonStyle: primaryButton
                }) : reviewTab === "notes" ? renderNotesTab() : h(CommentaryPanel, {
                  React,
                  h,
                  currentNodeId: snap.currentId,
                  lastNodeId: snap.line[snap.line.length - 1]?.id ?? snap.currentId,
                  currentTurn: snap.moveNumber,
                  currentRevision: analysisRevision,
                  ...gameRef.current?.stamp?.docEpoch !== void 0 ? { docEpoch: gameRef.current.stamp.docEpoch } : {},
                  bootId: gameRef.current?.stamp?.bootId,
                  analysisKey,
                  explanationContext: JSON.stringify([
                    "game-v1",
                    "zh",
                    8,
                    engine?.explanationGeneration,
                    engine?.model,
                    engine?.backend,
                    engine?.version,
                    engine?.live
                  ]),
                  report: reportResult ? { report: reportResult.report, analysisKey: reportResult.analysisKey, targetNodeId: reportResult.targetNodeId } : null,
                  onCall: (type, payload) => rpcRef.current.call(type, payload),
                  onJumpToTurn: jumpToTurn,
                  onPreviewPv: setPreviewPv,
                  progress: reportProgress
                })
              )
            );
          };
          const renderActivePage = () => {
            if (page === "home") {
              return h(HomePage, {
                h,
                snap,
                displayPlayers: snap ? resolvePlayers(snap.info, matchMeta) : void 0,
                engine,
                deployStatus: deploy,
                recentReport: reportResult ? { payload: reportResult.payload, gameId: reportResult.report.gameId } : null,
                libraryCount: libEntries.length,
                onGoReview: () => setPage("review"),
                onGoLibrary: () => setPage("library"),
                onGoMine: () => setPage("mine"),
                onNewGame: () => void newGame(),
                onGoTsumego: () => setPage("tsumego")
              });
            }
            if (page === "library") {
              return h(LibraryPage, {
                React,
                h,
                entries: libEntries,
                aliases: libAliases,
                busyId: libBusy,
                query: libQuery,
                sourceFilter: libSource,
                sortBy: libSort,
                onQueryChange: setLibQuery,
                onSourceFilterChange: setLibSource,
                onSortByChange: setLibSort,
                onRefresh: () => void refreshLibrary(),
                onImportClick: () => fileRef.current?.click(),
                onImportUrl: importLibraryUrl,
                onCancelImport: cancelLibraryImport,
                onOpen: (id, name) => void openFromLibrary(id, name),
                onRename: renameLibraryEntry,
                onDelete: (id, name) => void deleteFromLibrary(id, name)
              });
            }
            if (page === "mine") {
              return h(MinePage, {
                React,
                h,
                engine,
                deploy,
                deployBusy,
                uiMode,
                komiDraft,
                rulesDraft,
                manualKomi: manualKomiDraft,
                dirty,
                onLlmCall: (type, payload) => rpcRef.current.call(type, payload),
                onKomiChange: (v) => {
                  setKomiDraft(v);
                  setManualKomiDraft(true);
                  setDirty(true);
                },
                onRulesChange: (v) => {
                  setRulesDraft(v);
                  setKomiDraft(nextKomiOnRuleSwitch({ nextRules: v, currentKomiDraft: komiDraft, manualKomi: manualKomiDraft }));
                  setDirty(true);
                },
                onPresetSelect: (preset) => {
                  setKomiDraft(String(preset.komi));
                  setRulesDraft(preset.rules);
                  setManualKomiDraft(false);
                  setDirty(true);
                },
                onApplyRules: () => void applySettings(),
                onResetRules: () => {
                  if (snap) {
                    setKomiDraft(String(snap.info.komi));
                    setRulesDraft(snap.info.rules);
                    setManualKomiDraft(Boolean(snap.info.ruleResolution?.manualKomi));
                  }
                  setDirty(false);
                  setMessage("");
                },
                onEngineAction: engineAction,
                onDeployInstall: () => void installDeploy(),
                onRefreshDeploy: () => void refreshDeploy(),
                onUiModeChange: switchUiMode
              });
            }
            if (page === "tsumego") {
              return h(TsumegoPage, { React, h, callRpc: (type, payload) => rpcRef.current.call(type, payload) });
            }
            return renderReviewPage();
          };
          return h(
            "div",
            {
              className: "gosoul-main",
              style: {
                height: "100%",
                overflowX: "hidden",
                overflowY: "auto",
                boxSizing: "border-box",
                padding: isDesktop ? "14px 16px 24px" : "max(48px, env(safe-area-inset-top, 48px)) 12px 84px",
                background: "transparent",
                color: "var(--dsw-alias-label-primary, #e6edf3)",
                fontFamily: "var(--dsw-font-family, system-ui, sans-serif)"
              }
            },
            h("style", null, ".gosoul-main .gosoul-board svg{width:100%;height:auto;display:block;border-radius:6px}.gosoul-main .gb-wood{fill:#dcb35c}.gosoul-main .gb-grid{stroke:#6b4f1d;stroke-width:1;fill:none}.gosoul-main .gb-star{fill:#6b4f1d}.gosoul-main .gb-coords text{font:11px system-ui,sans-serif;fill:#6b4f1d;text-anchor:middle;dominant-baseline:central}.gosoul-main .gb-num{font:600 13px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}.gosoul-main .gb-num.on-b{fill:#fff}.gosoul-main .gb-num.on-w{fill:#111}.gosoul-main .gb-last{fill:none;stroke-width:2;pointer-events:none}.gosoul-main .gb-last.on-b{stroke:#fff}.gosoul-main .gb-last.on-w{stroke:#111}.gosoul-main .gb-mk{fill:none;stroke-width:2;pointer-events:none}.gosoul-main .gb-mk.on-b{stroke:#fff}.gosoul-main .gb-mk.on-w{stroke:#111}.gosoul-main .gb-cand{cursor:default}.gosoul-main .gb-pt{cursor:pointer}.gosoul-main .gb-pt rect{fill:transparent}.gosoul-main .gb-ghost{opacity:0;pointer-events:none}.gosoul-main .gb-pt:hover .gb-ghost{opacity:.4}.gosoul-main .gb-ghost.gb-b{fill:#111}.gosoul-main .gb-ghost.gb-w{fill:#fff}.gosoul-main .gb-wr{fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:2.2px;font:700 11px system-ui,sans-serif}.gosoul-main .gb-sc{fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:2.2px;font:600 9px system-ui,sans-serif}.gosoul-main .gb-pvstone{opacity:.84;pointer-events:none}"),
            h("input", {
              ref: fileRef,
              type: "file",
              accept: ".sgf,application/x-go-sgf,text/plain",
              style: { display: "none" },
              onChange: (e) => {
                const file = e.target.files?.[0];
                if (file) void importSgf(file);
                e.target.value = "";
              }
            }),
            h(
              "div",
              { style: { maxWidth: isDesktop ? 1240 : 720, margin: "0 auto" } },
              // 顶栏（避让 DSH 顶部挂件 + 引擎状态 + 主干占位 + 关闭 ×）
              h(
                "div",
                { style: { ...glassCard, display: "flex", alignItems: "center", gap: 8, marginBottom: 12, padding: "8px 12px" } },
                h("span", { style: { width: 24, height: 24, display: "inline-flex", color: THEME_TOKENS.accent, flexShrink: 0 } }, h(SidebarIcon, { size: 24 })),
                h(
                  "div",
                  { style: { display: "flex", flexDirection: "column", lineHeight: 1.15 } },
                  h("strong", { style: { fontSize: 15, letterSpacing: ".04em" } }, "\u68CB\u9B42"),
                  h("span", { style: { fontSize: 10, opacity: 0.6 } }, "GoSoul")
                ),
                snap ? h("button", {
                  type: "button",
                  onClick: () => {
                    returnToTrunk();
                    setPage("review");
                  },
                  style: { marginLeft: 6, padding: "3px 8px", borderRadius: 99, fontSize: 11, cursor: "pointer", border: THEME_TOKENS.border, background: "rgba(2,6,23,0.4)", color: "#cbd5e1" }
                }, isBranchRoute(snap) ? "\u7814\u7A76\u4E2D \xB7 \u56DE\u5230\u4E3B\u5E72" : hasVariations ? "\u542B\u5206\u652F \xB7 \u4E3B\u5E72" : "\u4E3B\u5E72") : null,
                h("span", { style: { flex: 1 } }),
                h(
                  "span",
                  { title: engine?.error ?? engineState, style: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, opacity: 0.85 } },
                  h("i", { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
                  ENGINE_LABEL[engineState]
                ),
                h("button", {
                  type: "button",
                  onClick: props.onClose,
                  "aria-label": "\u5173\u95ED\u68CB\u9B42\u5DE5\u4F5C\u53F0",
                  style: { width: 34, height: 34, borderRadius: 17, border: THEME_TOKENS.border, background: "rgba(2,6,23,0.45)", color: "inherit", cursor: "pointer", flexShrink: 0 }
                }, "\xD7")
              ),
              message ? h("div", { style: { marginBottom: 10, padding: "7px 10px", borderRadius: 8, background: "rgba(232,196,121,0.14)", border: "1px solid rgba(232,196,121,0.35)", fontSize: 12, color: "#fde68a" } }, message) : null,
              isDesktop ? h(
                "div",
                { style: { display: "flex", flexDirection: "column", gap: 12 } },
                // 桌面端顶部横向导航
                h(
                  "div",
                  { style: { ...glassCard, display: "flex", alignItems: "center", gap: 6, padding: 6, position: "sticky", top: 10, zIndex: 8 } },
                  ...NAV_ITEMS.map((item) => h("button", {
                    key: item.id,
                    type: "button",
                    onClick: () => setPage(item.id),
                    style: {
                      ...page === item.id ? primaryButton : miniButton,
                      flex: 1,
                      minHeight: 34,
                      textAlign: "center"
                    }
                  }, item.label))
                ),
                h("div", { style: { minWidth: 0 } }, renderActivePage())
              ) : renderActivePage()
            ),
            // 移动端底部 4-Tab 玻璃导航栏
            !isDesktop ? h("div", {
              style: {
                position: "fixed",
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 20,
                display: "grid",
                gridTemplateColumns: "repeat(5, 1fr)",
                gap: 4,
                padding: "6px 10px calc(6px + env(safe-area-inset-bottom, 0px))",
                background: THEME_TOKENS.bgNav,
                backdropFilter: "blur(14px)",
                borderTop: THEME_TOKENS.border
              }
            }, ...NAV_ITEMS.map((item) => h("button", {
              key: item.id,
              type: "button",
              onClick: () => setPage(item.id),
              style: {
                minHeight: 42,
                borderRadius: 8,
                border: 0,
                cursor: "pointer",
                fontSize: 13,
                background: page === item.id ? "rgba(232,196,121,0.18)" : "transparent",
                color: page === item.id ? THEME_TOKENS.accent : "rgba(230,237,243,0.78)",
                fontWeight: page === item.id ? 600 : 400
              }
            }, item.label))) : null
          );
        }
        return {
          inject: ["slots", "layout"],
          apply(ctx) {
            setTimeout(() => {
              try {
                diag2("env", {
                  weLayers: document.querySelectorAll(".we-layer").length,
                  bodyBg: getComputedStyle(document.body).backgroundColor,
                  rootMain: !!document.querySelector(".gosoul-main")
                });
              } catch {
              }
            }, 1500);
            const close = () => {
              try {
                ctx.layout?.selectPanel?.(null);
              } catch {
              }
            };
            try {
              ctx.slots.inject("main", () => {
                const dispose = ctx.slots.register({ name: "main", key: PANEL_ID }, () => h(Workbench, { onClose: close }));
                return dispose;
              });
              const SettingsPage = createSettingsPage({ React, h, onOpenWorkbench: () => ctx.layout?.selectPanel?.(PANEL_ID) });
              ctx.slots.inject("settings.section", () => {
                const dispose = ctx.slots.register({ name: "settings.section", id: "gosoul", order: 60, label: () => "\u68CB\u9B42" }, SettingsPage);
                return dispose;
              });
              ctx.slots.inject("sidebar.panellist", () => {
                const dispose = ctx.slots.register(
                  { name: "sidebar.panellist", id: PANEL_ID, order: 29, label: () => "\u68CB\u9B42" },
                  (props) => h(SidebarIcon, { size: props?.size })
                );
                return dispose;
              });
            } catch (error) {
              diag2("apply-fail", { error: error instanceof Error ? error.message : String(error) });
            }
          }
        };
      }
    });
  }
})();
