"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // packages/go-core/src/types.ts
  var opposite = (c) => c === "B" ? "W" : "B";
  var samePoint = (a, b) => a === b || !!a && !!b && a.x === b.x && a.y === b.y;
  function defaultInfo(partial = {}) {
    return {
      size: { w: 19, h: 19 },
      komi: 6.5,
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

  // packages/go-core/src/coords.ts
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

  // packages/go-core/src/rules.ts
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
      case "suicide":
        return "\u81EA\u6740\u624B\uFF08\u843D\u5B50\u540E\u5DF1\u65B9\u68CB\u4E32\u65E0\u6C14\uFF09";
      case "out-of-bounds":
        return "\u5750\u6807\u8D8A\u754C";
    }
  }
  var SUPPORTED_GO_RULES = [
    { rules: { scoring: "area", ko: "simple", suicide: false, komi: 0 }, kataGo: "chinese" },
    { rules: { scoring: "territory", ko: "simple", suicide: false, komi: 0 }, kataGo: "japanese" },
    { rules: { scoring: "area", ko: "positional", suicide: true, komi: 0 }, kataGo: "tromp-taylor" }
  ];
  var keyOf = (r) => `${r.scoring}/${r.ko}/${r.suicide}`;
  var RULE_MAP = new Map(SUPPORTED_GO_RULES.map((entry) => [keyOf(entry.rules), entry.kataGo]));

  // packages/go-core/src/sgf.ts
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

  // packages/go-core/src/game-tree.ts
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
  function parseInfo(props, warnings) {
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
    const km = first("KM");
    if (km !== "" && Number.isFinite(Number(km))) info.komi = Number(km);
    else info.komi = info.handicap > 0 ? 0.5 : 6.5;
    info.rules = first("RU") || info.rules;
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
    if (km !== "" && !Number.isFinite(Number(km))) warnings.push(`ignored invalid KM[${km}]`);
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
    const info = parseInfo(rawRoot.props, warnings);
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
    const text = [
      ["RU", info.rules],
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
    const fail = (record) => {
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
          if (mode === "strict") fail(record);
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
          if (mode === "strict") fail(record);
          invalid.push(record);
          child.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
          visit(child, next, child.untrustedReason);
          continue;
        }
        const result = playMove(next, child.move);
        if (!result.ok) {
          const record = makeRecord(child, next.moveNumber + 1, child.move.color, result.reason, playFailureMessage(result.reason));
          if (mode === "strict") fail(record);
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
      if (mode === "strict") fail(record);
      invalid.push(record);
      parsed.root.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
      visit(parsed.root, rootPos, parsed.root.untrustedReason);
      return invalid;
    }
    visit(parsed.root, rootPos);
    return invalid;
  }

  // packages/go-core/src/eval-cache.ts
  var EvalCache = class {
    constructor() {
      __publicField(this, "map", /* @__PURE__ */ new Map());
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      __publicField(this, "_version", 0);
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
      this.map.set(nodeId, ev);
      this.emit();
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
      if (this.map.delete(nodeId)) this.emit();
    }
    clear() {
      if (this.map.size) {
        this.map.clear();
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
    emit() {
      this._version++;
      for (const l of [...this.listeners]) l();
    }
  };

  // packages/go-core/src/game.ts
  var sameMove = (a, b) => !!a && a.color === b.color && samePoint(a.point, b.point);
  var Game = class _Game {
    constructor(parsed, options = {}) {
      /** 每手 KataGo 评估缓存（引擎无关的 Evaluation） */
      __publicField(this, "evalCache", new EvalCache());
      __publicField(this, "warnings", []);
      __publicField(this, "_invalidMoves", []);
      __publicField(this, "_info");
      /** 导入时 SGF 自带的棋局信息（贴目/规则），供 UI 对比“棋谱原始值 vs 当前生效值” */
      __publicField(this, "_sourceInfo");
      __publicField(this, "_root");
      __publicField(this, "_current");
      __publicField(this, "nodes", /* @__PURE__ */ new Map());
      __publicField(this, "positions", /* @__PURE__ */ new Map());
      __publicField(this, "idCounter");
      __publicField(this, "_version", 0);
      /** 分析配置版本：只在会影响分析结果的编辑后递增；普通导航与缓存更新不变 */
      __publicField(this, "_analysisRevision", 0);
      __publicField(this, "structureVersion", 0);
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      __publicField(this, "snap", null);
      __publicField(this, "treeView", null);
      const invalidMoves = validateSgfTree(parsed, options.mode ?? "lenient");
      this._info = parsed.info;
      this._sourceInfo = { ...parsed.info, extra: { ...parsed.info.extra } };
      this._root = parsed.root;
      this._current = parsed.root;
      this.idCounter = parsed.nextId;
      this.warnings = parsed.warnings;
      const stack = [parsed.root];
      while (stack.length) {
        const n = stack.pop();
        this.nodes.set(n.id, n);
        stack.push(...n.children);
      }
      this.evalCache.subscribe(() => this.bump(false));
      this._invalidMoves = invalidMoves;
      if (invalidMoves.length) {
        this.warnings.push(...invalidMoves.map((m) => `\u7B2C ${m.moveNumber} \u624B ${m.color} \u975E\u6CD5\uFF08${m.message}\uFF09\uFF0C\u8BE5\u5206\u652F\u4E0D\u53EF\u4FE1`));
      }
    }
    /** 新棋盘；handicap>=2 时自动摆放标准让子并由白先行 */
    static create(opts = {}) {
      const size = opts.size ?? { w: 19, h: 19 };
      const handicap = opts.handicap && opts.handicap >= 2 ? opts.handicap : 0;
      const info = defaultInfo({ size, handicap, rules: opts.rules ?? "chinese", komi: opts.komi ?? (handicap ? 0.5 : 6.5) });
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
      this.evalCache.clear();
      this._analysisRevision++;
      this.bump(true);
    }
    /* ───────── 订阅 ───────── */
    subscribe(fn) {
      this.listeners.add(fn);
      return () => {
        this.listeners.delete(fn);
      };
    }
    bump(structural) {
      this._version++;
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
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const existing = cursor?.children.find((c) => sameMove(c.move, move));
        if (existing) {
          pos = this.positionAt(existing);
          plan.push({ move, pos, existing });
          cursor = existing;
          continue;
        }
        cursor = void 0;
        const r = playMove(pos, move);
        if (!r.ok) return { ok: false, index: i, reason: r.reason };
        pos = r.pos;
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
        this.evalCache.delete(x.id);
      }
      this._analysisRevision++;
      this.bump(true);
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
      this.evalCache.clear();
      this._analysisRevision++;
      this.bump(true);
    }
    /** 修改贴目/规则/棋手信息。贴目或规则变化会清空评估缓存（旧评估已不适用）。 */
    setInfo(patch) {
      const rulesChanged = patch.komi !== void 0 && patch.komi !== this._info.komi || patch.rules !== void 0 && patch.rules !== this._info.rules;
      this._info = { ...this._info, ...patch };
      if (rulesChanged) {
        this.evalCache.clear();
        this._analysisRevision++;
      }
      this.bump(true);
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
      const moveOrder = [];
      for (let y = 0; y < pos.h; y++) {
        const row = [];
        for (let x = 0; x < pos.w; x++) row.push(pos.order[y * pos.w + x]);
        moveOrder.push(row);
      }
      const koPoint = pos.ko >= 0 ? { x: pos.ko % pos.w, y: pos.ko / pos.w | 0 } : null;
      this.snap = {
        version: this._version,
        info: this._info,
        size: this._info.size,
        board: positionGrid(pos),
        moveOrder,
        lastMove: pos.last,
        moveNumber: pos.moveNumber,
        nextPlayer: pos.next,
        captures: { ...pos.captures },
        koPoint,
        currentId: this._current.id,
        path: this.pathTo(this._current).map((n) => n.id),
        line: this.lineThrough().map((n) => ({
          id: n.id,
          move: n.move,
          moveNumber: this.moveNumberOf(n),
          evaluation: this.evalCache.get(n.id),
          invalid: this.hasInvalidMove(n),
          ...n.untrustedReason !== void 0 ? { untrustedReason: n.untrustedReason } : {}
        })),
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

  // packages/go-board-ui/src/geometry.ts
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

  // packages/go-board-ui/src/heat.ts
  var STOPS = [
    [0, [31, 165, 138]],
    // 最佳：翡翠绿
    [1, [128, 176, 64]],
    [2.5, [212, 176, 36]],
    // 小亏：金
    [5, [224, 122, 43]],
    [10, [210, 59, 47]]
    // 大亏：朱红
  ];
  function lossToColor(loss) {
    const l = Math.max(0, loss);
    for (let i = 1; i < STOPS.length; i++) {
      const [x1, c1] = STOPS[i];
      if (l <= x1) {
        const [x0, c0] = STOPS[i - 1];
        const t = (l - x0) / (x1 - x0);
        return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * t)).join(",")})`;
      }
    }
    const last = STOPS[STOPS.length - 1][1];
    return `rgb(${last.join(",")})`;
  }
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
      const lead2 = perspective === "black" ? c.scoreLead : s * c.scoreLead;
      out.push({
        index,
        gtp: pointToGtp(c.move, size),
        x: c.move.x,
        y: c.move.y,
        scale: Math.sqrt(c.visits / maxVisits),
        fill: lossToColor(loss),
        winrateText: (wr * 100).toFixed(wr >= 0.995 || wr <= 5e-3 ? 0 : 1).replace(/\.0$/, ""),
        scoreText: `${lead2 >= 0 ? "+" : "\u2212"}${Math.abs(lead2).toFixed(1)}`,
        isBest: index === 0,
        showLabel: index < 6 && c.visits >= maxVisits * 0.03,
        loss
      });
    });
    return out;
  }

  // packages/go-board-ui/src/coords.ts
  var GTP_COLUMNS_UI = "ABCDEFGHJKLMNOPQRSTUVWXYZ";

  // packages/go-board-ui/src/render-board.ts
  var R = CELL * 0.47;
  function stoneShapes(s) {
    let out = "";
    const maxOrder = Math.max(0, ...s.moveOrder.flat());
    for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
      const st = s.board[y][x];
      if (!st) continue;
      out += `<circle class="gb-stone gb-${st === "B" ? "b" : "w"}" cx="${px(x)}" cy="${px(y)}" r="${R}" fill="url(#${s.uid}-${st === "B" ? "b" : "w"})"/>`;
      const n = s.moveOrder[y][x];
      const show = s.showMoveNumbers === "all" || s.showMoveNumbers === "last" && n > 0 && n > maxOrder - s.lastN;
      if (show && n > 0) out += `<text class="gb-num ${st === "B" ? "on-b" : "on-w"}" x="${px(x)}" y="${px(y)}">${n}</text>`;
    }
    return out;
  }
  function markerShapes(s) {
    let out = "";
    const last = s.lastMove?.point;
    if (last && s.board[last.y]?.[last.x] && s.showMoveNumbers !== "all")
      out += `<circle class="gb-last ${s.lastMove.color === "B" ? "on-b" : "on-w"}" cx="${px(last.x)}" cy="${px(last.y)}" r="${CELL * 0.22}"/>`;
    if (s.koPoint) out += `<rect class="gb-ko" x="${px(s.koPoint.x) - 6}" y="${px(s.koPoint.y) - 6}" width="12" height="12"/>`;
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
      const o = s.ownership[y * s.size.w + x] ?? 0;
      if (Math.abs(o) < 0.15) continue;
      const half = CELL * 0.2 * Math.min(1, Math.abs(o) + 0.2);
      out += `<rect class="gb-own ${o > 0 ? "own-b" : "own-w"}" x="${px(x) - half}" y="${px(y) - half}" width="${half * 2}" height="${half * 2}" opacity="${(0.25 + 0.5 * Math.abs(o)).toFixed(2)}"/>`;
    }
    return out;
  }
  function candidateShapes(s) {
    let out = "";
    for (const v of candidateViews(s.candidates, s.candidatesToPlay, s.size, s.perspective)) {
      if (s.board[v.y][v.x]) continue;
      const r = CELL * (0.3 + 0.18 * v.scale);
      out += `<g class="gb-cand" data-cand="${v.index}" data-x="${v.x}" data-y="${v.y}"><circle cx="${px(v.x)}" cy="${px(v.y)}" r="${r.toFixed(1)}" fill="${v.fill}" ${v.isBest ? 'class="best"' : ""}/>` + (v.showLabel ? `<text class="gb-wr" x="${px(v.x)}" y="${px(v.y) - 3}">${v.winrateText}</text><text class="gb-sc" x="${px(v.x)}" y="${px(v.y) + 8}">${v.scoreText}</text>` : "") + `<title>${escapeXml(`${v.gtp}  \u80DC\u7387${v.winrateText}%  \u76EE\u5DEE${v.scoreText}  \u635F\u5931${v.loss.toFixed(1)}\u76EE`)}</title></g>`;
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
  function renderBoardSvg(s) {
    const { w, h } = boardPixels(s.size);
    const x1 = px(s.size.w - 1), y1 = px(s.size.h - 1);
    let grid = "";
    for (let i = 0; i < s.size.w; i++) grid += `M${px(i)} ${px(0)}V${y1}`;
    for (let j = 0; j < s.size.h; j++) grid += `M${px(0)} ${px(j)}H${x1}`;
    const stars = starPoints(s.size).map((p) => `<circle class="gb-star" cx="${px(p.x)}" cy="${px(p.y)}" r="2.6"/>`).join("");
    let coords = "";
    if (s.showCoords) {
      for (let i = 0; i < s.size.w; i++) coords += `<text x="${px(i)}" y="${MARGIN - 14}">${GTP_COLUMNS_UI[i]}</text><text x="${px(i)}" y="${y1 + 20}">${GTP_COLUMNS_UI[i]}</text>`;
      for (let j = 0; j < s.size.h; j++) coords += `<text x="${MARGIN - 16}" y="${px(j)}">${s.size.h - j}</text><text x="${x1 + 17}" y="${px(j)}">${s.size.h - j}</text>`;
    }
    let hits = "";
    if (s.interactive) {
      const ghost = s.nextPlayer === "B" ? "b" : "w";
      for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
        if (s.board[y][x]) continue;
        hits += `<g class="gb-pt" data-x="${x}" data-y="${y}"><rect x="${px(x) - CELL / 2}" y="${px(y) - CELL / 2}" width="${CELL}" height="${CELL}"/><circle class="gb-ghost gb-${ghost}" cx="${px(x)}" cy="${px(y)}" r="${R}"/></g>`;
      }
    }
    return `<svg class="gb" viewBox="0 0 ${w} ${h}" role="img" aria-label="${s.size.w}\xD7${s.size.h} \u56F4\u68CB\u68CB\u76D8" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="${s.uid}-b" cx="35%" cy="32%" r="75%"><stop offset="0" stop-color="#5b606c"/><stop offset="1" stop-color="#0c0e13"/></radialGradient><radialGradient id="${s.uid}-w" cx="35%" cy="32%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cdd2da"/></radialGradient></defs><rect class="gb-wood" width="${w}" height="${h}" rx="6"/><path class="gb-grid" d="${grid}"/>${stars}<g class="gb-coords">${coords}</g><g class="gb-layer-own">${ownershipShapes(s)}</g><g class="gb-layer-hit">${hits}</g><g class="gb-layer-stones">${stoneShapes(s)}</g><g class="gb-layer-cand">${candidateShapes(s)}</g><g class="gb-layer-marks">${markerShapes(s)}</g><g class="gb-slot-pv" data-slot="pv"></g></svg>`;
  }

  // packages/go-board-ui/src/render-chart.ts
  var LAYOUT = { w: 640, h: 190, l: 38, r: 38, t: 14, b: 22 };
  function chartModel(line, currentId) {
    const points = line.map((e, index) => ({
      index,
      winrate: e.evaluation?.winrate ?? null,
      scoreLead: e.evaluation?.scoreLead ?? null
    }));
    const marks = [];
    for (let i = 1; i < line.length; i++) {
      const a = points[i - 1].scoreLead, b = points[i].scoreLead, mv = line[i].move;
      if (a === null || b === null || !mv) continue;
      const loss = mv.color === "B" ? a - b : b - a;
      if (loss >= 3) marks.push({ index: i, severity: loss >= 6 ? "blunder" : "mistake", color: mv.color, loss });
    }
    const maxAbs = Math.max(0, ...points.map((p) => Math.abs(p.scoreLead ?? 0)));
    const scoreScale = [10, 20, 30, 50, 80, 120].find((s) => maxAbs <= s) ?? Math.ceil(maxAbs / 10) * 10;
    return { points, marks, current: Math.max(0, line.findIndex((e) => e.id === currentId)), scoreScale };
  }
  var chartSize = () => ({ w: LAYOUT.w, h: LAYOUT.h });
  var xAt = (i, n) => LAYOUT.l + (n <= 1 ? 0 : i / (n - 1) * (LAYOUT.w - LAYOUT.l - LAYOUT.r));
  var plotH = LAYOUT.h - LAYOUT.t - LAYOUT.b;
  var yWin = (wr) => LAYOUT.t + (1 - wr) * plotH;
  var yScore = (s, S) => LAYOUT.t + (0.5 - s / (2 * S)) * plotH;
  function xToIndex(xView, n) {
    if (n <= 1) return 0;
    const t = (xView - LAYOUT.l) / (LAYOUT.w - LAYOUT.l - LAYOUT.r);
    return Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
  }
  function pathOf(points, pick, y) {
    let d = "", pen = false;
    for (const p of points) {
      const v = pick(p);
      if (v === null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${xAt(p.index, points.length).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  }
  function renderChartSvg(m) {
    const n = m.points.length;
    const S = m.scoreScale;
    const yc = yWin(0.5);
    const win = pathOf(m.points, (p) => p.winrate, yWin);
    const score = pathOf(m.points, (p) => p.scoreLead, (v) => yScore(Math.max(-S, Math.min(S, v)), S));
    let area = "";
    let run = [];
    const flush = () => {
      if (run.length > 1) {
        area += `M${xAt(run[0].index, n).toFixed(1)} ${yc}` + run.map((p) => `L${xAt(p.index, n).toFixed(1)} ${yWin(p.winrate).toFixed(1)}`).join("") + `L${xAt(run[run.length - 1].index, n).toFixed(1)} ${yc}Z`;
      }
      run = [];
    };
    for (const p of m.points) {
      if (p.winrate === null) flush();
      else run.push(p);
    }
    flush();
    const marks = m.marks.map((k) => {
      const p = m.points[k.index];
      return `<circle class="gc-mark ${k.severity}" cx="${xAt(k.index, n).toFixed(1)}" cy="${yWin(p.winrate ?? 0.5).toFixed(1)}" r="${k.severity === "blunder" ? 4.5 : 3.5}"><title>\u7B2C${k.index}\u624B ${k.color === "B" ? "\u9ED1" : "\u767D"} \u635F\u5931${k.loss.toFixed(1)}\u76EE</title></circle>`;
    }).join("");
    const cx = xAt(m.current, n).toFixed(1);
    const L = LAYOUT;
    return `<svg class="gc" viewBox="0 0 ${L.w} ${L.h}" role="img" aria-label="\u80DC\u7387\u4E0E\u76EE\u5DEE\u66F2\u7EBF\uFF0C\u70B9\u51FB\u8DF3\u8F6C\u5230\u5BF9\u5E94\u624B\u6570" xmlns="http://www.w3.org/2000/svg"><line class="gc-mid" x1="${L.l}" x2="${L.w - L.r}" y1="${yc}" y2="${yc}"/><line class="gc-grid" x1="${L.l}" x2="${L.w - L.r}" y1="${L.t}" y2="${L.t}"/><line class="gc-grid" x1="${L.l}" x2="${L.w - L.r}" y1="${L.h - L.b}" y2="${L.h - L.b}"/><path class="gc-area" d="${area}"/><path class="gc-score" d="${score}"/><path class="gc-win" d="${win}"/>${marks}<line class="gc-cursor" x1="${cx}" x2="${cx}" y1="${L.t}" y2="${L.h - L.b}"/><g class="gc-axis"><text x="${L.l - 6}" y="${L.t + 4}" text-anchor="end">100%</text><text x="${L.l - 6}" y="${yc + 4}" text-anchor="end">50%</text><text x="${L.l - 6}" y="${L.h - L.b}" text-anchor="end">0%</text><text x="${L.w - L.r + 6}" y="${L.t + 4}">+${S}</text><text x="${L.w - L.r + 6}" y="${yc + 4}">0</text><text x="${L.w - L.r + 6}" y="${L.h - L.b}">\u2212${S}</text><text x="${L.l}" y="${L.h - 6}">0</text><text x="${L.w - L.r}" y="${L.h - 6}" text-anchor="end">${Math.max(0, n - 1)}</text></g><rect class="gc-hit" x="${L.l}" y="${L.t}" width="${L.w - L.l - L.r}" height="${plotH}"/></svg>`;
  }

  // packages/go-board-ui/src/modes.ts
  var MODES = ["review", "research", "kifu"];
  var MODE_LABELS = { review: "\u590D\u76D8\u6A21\u5F0F", research: "\u7814\u7A76\u6A21\u5F0F", kifu: "\u6253\u8C31\u6A21\u5F0F" };
  var MODE_BEHAVIOR = {
    review: { showCandidates: true, allowPlay: false, autoAnalyze: true, showChart: true, showReviewPanel: true, allowBranchEdit: false, hideAiUntilGuess: false, defaultOwnership: false, defaultMoveNumbers: "last" },
    research: { showCandidates: true, allowPlay: true, autoAnalyze: true, showChart: true, showReviewPanel: false, allowBranchEdit: true, hideAiUntilGuess: false, defaultOwnership: true, defaultMoveNumbers: "last" },
    kifu: { showCandidates: false, allowPlay: true, autoAnalyze: false, showChart: false, showReviewPanel: false, allowBranchEdit: false, hideAiUntilGuess: true, defaultOwnership: false, defaultMoveNumbers: "all" }
  };
  function gameGuessContext(game2) {
    return {
      get current() {
        return game2.current;
      },
      next: (variation) => game2.next(variation),
      evaluation: () => game2.evalCache.get(game2.current.id)
    };
  }
  var KifuGuessSession = class {
    constructor(board) {
      this.board = board;
      __publicField(this, "stats", { attempts: 0, correct: 0, streak: 0, bestStreak: 0, aiTop3: 0 });
      /** 最近一次猜测的反馈（猜棋前为 null，面板不得提前展示 AI 信息） */
      __publicField(this, "lastResult", null);
    }
    ctx() {
      return typeof this.board.evaluation === "function" ? this.board : gameGuessContext(this.board);
    }
    expected() {
      return this.ctx().current.children[0]?.move ?? null;
    }
    rank(cands, p) {
      const i = cands?.findIndex((c) => samePoint(c.move, p)) ?? -1;
      return i >= 0 ? i + 1 : void 0;
    }
    guess(point) {
      const ctx = this.ctx();
      const actual = this.expected();
      if (!actual) return null;
      const ev = ctx.evaluation();
      const toPlay = actual.color;
      const s = toPlay === "B" ? 1 : -1;
      const correct = samePoint(actual.point, point);
      const guessRank = this.rank(ev?.candidates, point);
      const result = {
        correct,
        actual,
        guess: point,
        guessAiRank: guessRank,
        actualAiRank: this.rank(ev?.candidates, actual.point),
        guessLoss: guessRank && ev ? Math.max(0, s * ev.candidates[0].scoreLead - s * ev.candidates[guessRank - 1].scoreLead) : void 0
      };
      this.lastResult = result;
      const st = this.stats;
      st.attempts++;
      if (guessRank && guessRank <= 3) st.aiTop3++;
      if (correct) {
        st.correct++;
        st.streak++;
        st.bestStreak = Math.max(st.bestStreak, st.streak);
        ctx.next(0);
      } else st.streak = 0;
      return result;
    }
    /** 放弃本手：看答案并前进（不计入连对） */
    reveal() {
      const m = this.expected();
      if (m) {
        this.stats.streak = 0;
        this.ctx().next(0);
      }
      return m;
    }
    reset() {
      this.stats = { attempts: 0, correct: 0, streak: 0, bestStreak: 0, aiTop3: 0 };
      this.lastResult = null;
    }
  };

  // packages/go-board-ui/src/views.ts
  var BoardView = class {
    constructor(el2, cb = {}) {
      this.el = el2;
      this.cb = cb;
      __publicField(this, "state", null);
      __publicField(this, "hover", null);
      __publicField(this, "onClick", (e) => {
        const t = e.target?.closest?.("[data-x]");
        if (t && this.state?.interactive) this.cb.onPlay?.({ x: Number(t.dataset.x), y: Number(t.dataset.y) });
      });
      __publicField(this, "onOver", (e) => {
        const c = e.target?.closest?.("[data-cand]");
        const idx = c ? Number(c.dataset.cand) : null;
        if (idx !== this.hover) {
          this.hover = idx;
          this.applyPv();
          this.cb.onHoverCandidate?.(idx);
        }
      });
      __publicField(this, "onLeave", () => {
        if (this.hover !== null) {
          this.hover = null;
          this.applyPv();
          this.cb.onHoverCandidate?.(null);
        }
      });
      el2.addEventListener("click", this.onClick);
      el2.addEventListener("mouseover", this.onOver);
      el2.addEventListener("mouseleave", this.onLeave);
    }
    update(state) {
      this.state = state;
      if (this.hover !== null && !state.candidates[this.hover]) this.hover = null;
      this.el.innerHTML = renderBoardSvg(state);
      this.applyPv();
    }
    applyPv() {
      const slot = this.el.querySelector('[data-slot="pv"]');
      if (slot && this.state) slot.innerHTML = renderPvOverlay(this.state, this.hover);
    }
    destroy() {
      this.el.removeEventListener("click", this.onClick);
      this.el.removeEventListener("mouseover", this.onOver);
      this.el.removeEventListener("mouseleave", this.onLeave);
      this.el.innerHTML = "";
    }
  };
  var ChartView = class {
    constructor(el2, onSeek) {
      this.el = el2;
      this.onSeek = onSeek;
      __publicField(this, "n", 0);
      __publicField(this, "dragging", false);
      __publicField(this, "lastIndex", -1);
      __publicField(this, "seekAt", (e) => {
        const svg = this.el.querySelector("svg");
        if (!svg || this.n === 0) return;
        const rect = svg.getBoundingClientRect();
        const xView = (e.clientX - rect.left) / Math.max(1, rect.width) * chartSize().w;
        const i = xToIndex(xView, this.n);
        if (i !== this.lastIndex) {
          this.lastIndex = i;
          this.onSeek(i);
        }
      });
      __publicField(this, "down", (e) => {
        if (!e.target.closest?.(".gc-hit")) return;
        this.dragging = true;
        this.lastIndex = -1;
        try {
          this.el.setPointerCapture(e.pointerId);
        } catch {
        }
        this.seekAt(e);
      });
      __publicField(this, "move", (e) => {
        if (this.dragging) this.seekAt(e);
      });
      __publicField(this, "up", () => {
        this.dragging = false;
      });
      el2.addEventListener("pointerdown", this.down);
      el2.addEventListener("pointermove", this.move);
      el2.addEventListener("pointerup", this.up);
      el2.addEventListener("pointercancel", this.up);
    }
    update(model) {
      this.n = model.points.length;
      this.el.innerHTML = renderChartSvg(model);
    }
    destroy() {
      this.el.removeEventListener("pointerdown", this.down);
      this.el.removeEventListener("pointermove", this.move);
      this.el.removeEventListener("pointerup", this.up);
      this.el.removeEventListener("pointercancel", this.up);
      this.el.innerHTML = "";
    }
  };
  function keyMoveListHtml(chips, selected = null) {
    if (!chips.length) return "";
    const list = chips.map((chip, index) => {
      const label = `\u7B2C${chip.moveNumber}\u624B ${chip.color === "B" ? "\u9ED1" : "\u767D"} \u2212${chip.lossScore.toFixed(1)}\u76EE`;
      const rec = chip.recommended ? ` \xB7 \u63A8\u8350${escapeXml(chip.recommended)}` : "";
      return `<button class="gw-btn ${escapeXml(chip.severity)}" data-act="key" data-index="${index}" aria-pressed="${index === selected}">${label}${rec}</button>`;
    }).join("");
    return `<p class="gw-h" style="margin-top:10px">\u5173\u952E\u624B\uFF08\u70B9\u51FB\u5B9A\u4F4D\uFF09</p><div class="gw-keys">${list}</div>`;
  }
  function variationListHtml(chips, allowEdit) {
    if (chips.length === 0) return "";
    const rows = chips.map((chip) => {
      const name = chip.name ? ` <span class="muted">${escapeXml(chip.name)}</span>` : "";
      const edit = allowEdit ? `<button class="gw-btn" data-act="rename-var" data-node="${escapeXml(chip.id)}" aria-label="\u91CD\u547D\u540D\u5206\u652F">\u6539\u540D</button><button class="gw-btn" data-act="delete-var" data-node="${escapeXml(chip.id)}" aria-label="\u5220\u9664\u5206\u652F">\u5220\u9664</button>` : "";
      return `<div class="gw-var-row"><button class="gw-btn" data-act="var" data-node="${escapeXml(chip.id)}">${escapeXml(chip.label)}</button>${name}${edit}</div>`;
    }).join("");
    return `<p class="gw-h" style="margin-top:10px">\u53D8\u5316\u5206\u652F</p><div class="gw-vars">${rows}</div>`;
  }

  // packages/go-board-ui/src/engine-panel.ts
  var ENGINE_STATE_META = {
    stopped: { label: "\u672A\u8FDE\u63A5", tone: "gray", hint: "\u8FDB\u7A0B\u672A\u8FD0\u884C\u6216\u5DF2\u5B8C\u5168\u7EC8\u6B62" },
    starting: { label: "\u6B63\u5728\u542F\u52A8", tone: "blue", hint: "\u542F\u52A8\u6307\u4EE4\u53D1\u9001\u4E2D\uFF0C\u52A0\u8F7D\u6A21\u578B\u6743\u91CD" },
    ready: { label: "\u5DF2\u8FDE\u63A5", tone: "green", hint: "\u7BA1\u9053\u5EFA\u7ACB\u5B8C\u6BD5\uFF0C\u7B49\u5F85/\u5904\u7406\u5206\u6790\u4EFB\u52A1" },
    restarting: { label: "\u6B63\u5728\u91CD\u542F", tone: "blue", hint: "\u7EC8\u6B62\u5F53\u524D\u8FDB\u7A0B\u5E76\u91CD\u65B0\u62C9\u8D77\u65B0\u5B9E\u4F8B" },
    stopping: { label: "\u6B63\u5728\u505C\u6B62", tone: "gray", hint: "\u53D1\u9001\u9000\u51FA\u6307\u4EE4\u4E2D" },
    failed: { label: "\u542F\u52A8\u5931\u8D25", tone: "red", hint: "\u8FDB\u7A0B\u9000\u51FA\u7801\u5F02\u5E38\u6216\u5F15\u64CE\u521D\u59CB\u5316\u5D29\u6E83" }
  };
  var EMPTY_STATUS = { state: "stopped", queue: { pending: 0, inFlight: 0, delayed: 0 }, recentLogs: [] };
  function queueText(queue) {
    const busy = queue.inFlight > 0;
    return `\u6392\u961F ${queue.pending} \xB7 \u8BA1\u7B97\u4E2D ${queue.inFlight}${queue.delayed > 0 ? ` \xB7 \u5EF6\u8FDF ${queue.delayed}` : ""}${busy ? "" : " \xB7 \u7A7A\u95F2"}`;
  }
  function engineView(status) {
    const available = status !== void 0;
    const s = status ?? EMPTY_STATUS;
    const meta = ENGINE_STATE_META[s.state];
    const parts = [];
    if (s.pid !== void 0) parts.push(`PID ${s.pid}`);
    parts.push(queueText(s.queue));
    if (s.version) parts.push(`v${s.version}`);
    if (s.model) parts.push(s.model);
    if (s.backend) parts.push(s.backend);
    const queue = s.queue;
    const busy = queue.pending + queue.inFlight + queue.delayed > 0;
    const ready = s.state === "ready";
    const can = (enabled) => available && enabled;
    return {
      available,
      state: s.state,
      label: meta.label,
      tone: meta.tone,
      hint: meta.hint,
      summary: parts.join(" \xB7 "),
      error: s.error ?? null,
      queueText: queueText(queue),
      autoAnalyze: s.autoAnalyze !== false,
      logs: [...s.recentLogs ?? []].slice(-20).reverse(),
      buttons: {
        start: { enabled: can(s.state === "stopped" || s.state === "failed"), label: s.state === "failed" ? "\u91CD\u8BD5\u542F\u52A8" : "\u542F\u52A8\u5F15\u64CE", loading: s.state === "starting" },
        stop: { enabled: can(ready || s.state === "starting" || s.state === "restarting" || s.state === "failed"), label: "\u505C\u6B62" },
        restart: { enabled: can(ready), label: "\u91CD\u542F" },
        analyze: { enabled: can(ready), label: "\u5206\u6790\u5F53\u524D\u5C40\u9762" },
        cancel: { enabled: can(ready && busy), label: "\u53D6\u6D88\u5F53\u524D\u5206\u6790" }
      }
    };
  }
  function renderEngineHtml(status, opts = {}) {
    const vm = engineView(status);
    const logsOpen = opts.logsOpen === true;
    const btn = (act) => {
      const b = vm.buttons[act];
      return `<button type="button" class="gw-btn" data-act="engine-${act}"${b.enabled ? "" : " disabled"}${b.loading ? ' aria-busy="true"' : ""}>${b.loading ? "\u542F\u52A8\u4E2D\u2026" : escapeXml(b.label)}</button>`;
    };
    const logs = vm.logs.length ? vm.logs.map((entry) => {
      const time = new Date(entry.ts).toLocaleTimeString("zh-CN", { hour12: false });
      return `<li class="gw-log gw-log-${entry.level}"><span class="gw-log-time">${escapeXml(time)}</span><span class="gw-log-text">${escapeXml(entry.text)}</span></li>`;
    }).join("") : '<li class="gw-log gw-log-empty">\u6682\u65E0\u5F15\u64CE\u65E5\u5FD7</li>';
    return `<section class="gw-card gw-engine" data-gw-engine>
    <div class="gw-card-head">
      <span class="gw-card-title">\u5F15\u64CE\u8FDE\u63A5</span>
      <span class="gw-dot" data-tone="${vm.tone}" aria-hidden="true"></span>
      <b class="gw-engine-state">${escapeXml(vm.available ? vm.label : "\u672A\u8FDE\u63A5")}</b>
      <span class="gw-field-hint">${escapeXml(vm.available ? vm.hint : "\u5F53\u524D\u9875\u9762\u6CA1\u6709\u6536\u5230\u5BBF\u4E3B\u72B6\u6001")}</span>
    </div>
    ${vm.error ? `<div class="gw-form-error" role="alert">${escapeXml(vm.error)}</div>` : ""}
    <div class="gw-engine-summary" title="\u5F15\u64CE\u53EA\u8BFB\u6458\u8981">${escapeXml(vm.summary)}</div>
    <div class="gw-engine-actions">
      ${btn("start")}${btn("stop")}${btn("restart")}${btn("analyze")}${btn("cancel")}
    </div>
    <div class="gw-engine-auto">
      <label class="gw-check"><input type="checkbox" data-act="auto-toggle" ${vm.autoAnalyze ? "checked" : ""} /> \u81EA\u52A8\u5206\u6790</label>
      <span class="gw-field-hint">\u5173\u95ED\u540E\u7FFB\u8C31/\u843D\u5B50\u4E0D\u81EA\u52A8\u8BF7\u6C42\uFF1B\u624B\u52A8\u5206\u6790\u4ECD\u53EF\u7528</span>
    </div>
    <details class="gw-logs" data-act="engine-logs" ${logsOpen ? "open" : ""}>
      <summary>\u6700\u8FD1\u5F15\u64CE\u65E5\u5FD7 / \u8BCA\u65AD\uFF08${vm.logs.length}\uFF09</summary>
      <ul class="gw-log-list">${logs}</ul>
    </details>
  </section>`;
  }

  // packages/go-board-ui/src/settings-panel.ts
  var RULES_OPTIONS = [
    { value: "chinese", label: "\u4E2D\u56FD\u89C4\u5219", note: "\u6570\u5B50\u6CD5\uFF0C\u5E38\u89C1 7.5 \u76EE" },
    { value: "japanese", label: "\u65E5\u672C\u89C4\u5219", note: "\u6570\u76EE\u6CD5\uFF0C\u5E38\u89C1 6.5 \u76EE" },
    { value: "tromp-taylor", label: "Tromp-Taylor", note: "\u903B\u8F91\u5B9A\u4E49\u89C4\u5219\uFF0C\u5141\u8BB8\u81EA\u6740" }
  ];
  var SETTINGS_PRESETS = [
    { id: "chinese", label: "\u4E2D\u56FD 7.5 \u76EE", komi: 7.5, rules: "chinese" },
    { id: "japanese", label: "\u65E5\u97E9 6.5 \u76EE", komi: 6.5, rules: "japanese" },
    { id: "handicap", label: "\u8BA9\u5B50 0.5 \u76EE", komi: 0.5, rules: "chinese" }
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
  function rulesSupported(value) {
    return RULES_OPTIONS.some((option) => option.value === canonicalRule(value));
  }
  function formatKomi(komi) {
    if (!Number.isFinite(komi)) return "\u2014";
    return String(Math.round(komi * 100) / 100);
  }
  function createSettingsState(info, sourceInfo) {
    const source = sourceInfo && Number.isFinite(sourceInfo.komi) && typeof sourceInfo.rules === "string" ? { komi: sourceInfo.komi, rules: sourceInfo.rules } : void 0;
    return {
      current: { komi: info.komi, rules: info.rules },
      ...source ? { source } : {},
      draftKomi: formatKomi(info.komi),
      draftRules: canonicalRule(info.rules),
      collapsed: false
    };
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
  function setDraftKomi(state, raw) {
    return { ...state, draftKomi: raw, error: void 0 };
  }
  function setDraftRules(state, rules) {
    return { ...state, draftRules: rules, error: void 0 };
  }
  function stepKomi(state, delta) {
    const parsed = parseKomi(state.draftKomi);
    const base = parsed.ok ? parsed.value : state.current.komi;
    const next = Math.max(-100, Math.min(100, Math.round((base + delta) * 100) / 100));
    return { ...state, draftKomi: formatKomi(next), error: void 0 };
  }
  function applyPreset(state, preset) {
    return { ...state, draftKomi: formatKomi(preset.komi), draftRules: preset.rules, error: void 0 };
  }
  function resetDraft(state) {
    return { ...state, draftKomi: formatKomi(state.current.komi), draftRules: canonicalRule(state.current.rules), error: void 0 };
  }
  function syncCurrent(state, info) {
    const next = { ...state, current: { komi: info.komi, rules: info.rules } };
    const wasClean = state.draftKomi === formatKomi(state.current.komi) && canonicalRule(state.draftRules) === canonicalRule(state.current.rules);
    return wasClean ? { ...next, draftKomi: formatKomi(info.komi), draftRules: canonicalRule(info.rules), error: void 0 } : next;
  }
  function isDirty(state) {
    const parsed = parseKomi(state.draftKomi);
    if (!parsed.ok) return true;
    return parsed.value !== state.current.komi || canonicalRule(state.draftRules) !== canonicalRule(state.current.rules);
  }
  function validateSettings(state) {
    const parsed = parseKomi(state.draftKomi);
    if (!parsed.ok) return parsed.error;
    if (!rulesSupported(state.draftRules)) {
      return `\u89C4\u5219\u300C${state.draftRules}\u300D\u6CA1\u6709\u7CBE\u786E\u6620\u5C04\u5230 KataGo\uFF0C\u4E0D\u80FD\u63D0\u4EA4\uFF08\u8BF7\u4ECE\u4E0B\u62C9\u6846\u9009\u62E9\u652F\u6301\u7684\u89C4\u5219\uFF09`;
    }
    return null;
  }
  function settingsViewModel(state) {
    const parsed = parseKomi(state.draftKomi);
    const dirty = isDirty(state);
    const invalid = validateSettings(state);
    const effectiveText = `\u5F53\u524D\u751F\u6548\uFF1A${rulesLabel(state.current.rules)} \xB7 \u8D34\u76EE ${formatKomi(state.current.komi)}`;
    let sourceText = null;
    if (state.source && (state.source.komi !== state.current.komi || state.source.rules !== state.current.rules)) {
      sourceText = `\u68CB\u8C31\u539F\u59CB\uFF1A${rulesLabel(state.source.rules)} \xB7 \u8D34\u76EE ${formatKomi(state.source.komi)}`;
    }
    let dirtyText = null;
    if (dirty) {
      const changes = [];
      if (parsed.ok && parsed.value !== state.current.komi) {
        changes.push(`\u8D34\u76EE ${formatKomi(state.current.komi)} \u2192 ${formatKomi(parsed.value)}`);
      } else if (!parsed.ok) {
        changes.push(`\u8D34\u76EE ${formatKomi(state.current.komi)} \u2192 ${state.draftKomi || "\uFF08\u7A7A\uFF09"}`);
      }
      if (canonicalRule(state.draftRules) !== canonicalRule(state.current.rules)) {
        changes.push(`\u89C4\u5219 ${rulesLabel(state.current.rules)} \u2192 ${rulesLabel(state.draftRules)}`);
      }
      dirtyText = `\u6709\u672A\u5E94\u7528\u7684\u68CB\u5C40\u8BBE\u7F6E\uFF08${changes.join("\uFF0C")}\uFF1B\u5E94\u7528\u540E\u5C06\u6E05\u7A7A\u65E7\u8BC4\u4F30\uFF09`;
    }
    return {
      effectiveText,
      sourceText,
      dirty,
      dirtyText,
      invalid: parsed.ok ? null : parsed.error,
      canApply: dirty && invalid === null && !state.applying,
      komiValue: state.draftKomi,
      rulesValue: state.draftRules,
      collapsible: true,
      error: state.error ?? null
    };
  }
  function renderSettingsHtml(state) {
    const vm = settingsViewModel(state);
    const expanded = !state.collapsed;
    const presetButtons = SETTINGS_PRESETS.map((preset) => {
      const active = state.draftKomi === formatKomi(preset.komi) && canonicalRule(state.draftRules) === preset.rules;
      return `<button type="button" class="gw-pill" data-act="settings-preset" data-preset="${preset.id}"${active ? ' aria-pressed="true"' : ""} title="${escapeXml(preset.rules)} / ${formatKomi(preset.komi)}">${escapeXml(preset.label)}</button>`;
    }).join("");
    const ruleOptions = RULES_OPTIONS.map(
      (option) => `<option value="${escapeXml(option.value)}"${option.value === canonicalRule(state.draftRules) ? " selected" : ""}>${escapeXml(option.label)} \u2014 ${escapeXml(option.note)}</option>`
    ).join("");
    const unsupported = rulesSupported(state.draftRules) ? "" : `<option value="${escapeXml(state.draftRules)}" selected>\u672A\u77E5\u89C4\u5219\uFF08${escapeXml(state.draftRules)}\uFF09\u2014 \u4E0D\u652F\u6301</option>`;
    const body = expanded ? `
    <div class="gw-presets" role="group" aria-label="\u5FEB\u6377\u9884\u8BBE">${presetButtons}</div>
    <div class="gw-form-row">
      <label class="gw-field-label" for="gw-komi">\u8D34\u76EE</label>
      <div class="gw-stepper">
        <button type="button" class="gw-step" data-act="komi-dec" aria-label="\u8D34\u76EE\u51CF 0.5" ${state.applying ? "disabled" : ""}>\u2212</button>
        <input id="gw-komi" class="gw-input" type="text" inputmode="decimal" data-field="komi"
          value="${escapeXml(vm.komiValue)}" aria-invalid="${vm.invalid ? "true" : "false"}"
          ${vm.invalid ? `aria-describedby="gw-komi-error"` : ""} ${state.applying ? "disabled" : ""} />
        <button type="button" class="gw-step" data-act="komi-inc" aria-label="\u8D34\u76EE\u52A0 0.5" ${state.applying ? "disabled" : ""}>\uFF0B</button>
      </div>
      <span class="gw-field-hint">0.5 \u76EE\u6B65\u8FDB\uFF0C\u53EF\u624B\u52A8\u8F93\u5165 \u2212100 \uFF5E 100</span>
    </div>
    <div class="gw-form-row">
      <label class="gw-field-label" for="gw-rules">\u89C4\u5219</label>
      <select id="gw-rules" class="gw-input gw-select" data-field="rules" ${state.applying ? "disabled" : ""}>
        ${ruleOptions}${unsupported}
      </select>
    </div>
    ${vm.invalid ? `<div class="gw-form-error" id="gw-komi-error" role="alert">${escapeXml(vm.invalid)}</div>` : ""}
    <div class="gw-current">${escapeXml(vm.effectiveText)}</div>
    ${vm.sourceText ? `<div class="gw-source">${escapeXml(vm.sourceText)}</div>` : ""}
    ${vm.dirtyText ? `<div class="gw-dirty" role="status"><span>${escapeXml(vm.dirtyText)}</span>
      <span class="gw-dirty-actions"><button type="button" class="gw-btn" data-act="settings-restore" ${state.applying ? "disabled" : ""}>\u8FD8\u539F</button>
      <button type="button" class="gw-btn gw-primary" data-act="settings-apply" ${vm.canApply ? "" : "disabled"}>${state.applying ? "\u5E94\u7528\u4E2D\u2026" : "\u5E94\u7528\u8BBE\u7F6E"}</button></span></div>` : ""}
    ${vm.error ? `<div class="gw-form-error" role="alert">${escapeXml(vm.error)}</div>` : ""}
  ` : "";
    return `<section class="gw-card gw-settings" data-gw-settings>
    <div class="gw-card-head">
      <span class="gw-card-title">\u68CB\u5C40\u8BBE\u7F6E</span>
      <button type="button" class="gw-icon" data-act="settings-toggle" aria-expanded="${expanded}" aria-label="${expanded ? "\u6536\u8D77\u68CB\u5C40\u8BBE\u7F6E" : "\u5C55\u5F00\u68CB\u5C40\u8BBE\u7F6E"}">${expanded ? "\u25BE" : "\u25B8"}</button>
    </div>
    ${body}
  </section>`;
  }

  // packages/go-board-ui/src/styles.ts
  var STYLES = `
.gw{--gw-bg:#eef1ef;--gw-panel:#fff;--gw-ink:#1b2430;--gw-muted:#5d6a78;--gw-line:#cfd7d4;--gw-accent:#34508f;--gw-accent-ink:#fff;--gw-warn:#d4a017;--gw-bad:#d23b2f;
 --gw-wood:#dcb35c;--gw-wood-line:#6b4f1d;
 display:grid;grid-template-columns:minmax(0,1.15fr) minmax(280px,.85fr);gap:16px;padding:14px;border-radius:12px;box-sizing:border-box;
 background:var(--gw-bg);color:var(--gw-ink);font:14px/1.5 system-ui,-apple-system,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
@media (prefers-color-scheme:dark){.gw{--gw-bg:#12161d;--gw-panel:#1a2029;--gw-ink:#e6eaf0;--gw-muted:#93a0b0;--gw-line:#2b3440;--gw-accent:#8fa8e8;--gw-accent-ink:#0f1522}}
.gw[data-theme=light]{--gw-bg:#eef1ef;--gw-panel:#fff;--gw-ink:#1b2430;--gw-muted:#5d6a78;--gw-line:#cfd7d4;--gw-accent:#34508f;--gw-accent-ink:#fff}
.gw[data-theme=dark]{--gw-bg:#12161d;--gw-panel:#1a2029;--gw-ink:#e6eaf0;--gw-muted:#93a0b0;--gw-line:#2b3440;--gw-accent:#8fa8e8;--gw-accent-ink:#0f1522}
@media (max-width:760px){.gw{grid-template-columns:1fr}}
.gw:focus-visible{outline:2px solid var(--gw-accent);outline-offset:2px}
.gw-left,.gw-right{display:flex;flex-direction:column;gap:10px;min-width:0}
.gw-board svg{display:block;width:100%;height:auto;touch-action:manipulation}
.gw-card{background:var(--gw-panel);border:1px solid var(--gw-line);border-radius:10px;padding:10px 12px}
.gw-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.gw-modes{display:inline-flex;border:1px solid var(--gw-line);border-radius:9px;overflow:hidden;background:var(--gw-panel)}
.gw-modes button{border:0;background:transparent;color:var(--gw-muted);padding:7px 14px;font:inherit;cursor:pointer}
.gw-modes button[aria-selected=true]{background:var(--gw-accent);color:var(--gw-accent-ink);font-weight:600}
.gw-btns{display:inline-flex;gap:4px;flex-wrap:wrap}
.gw button.gw-btn{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:8px;padding:6px 10px;font:inherit;cursor:pointer;min-width:36px}
.gw button.gw-btn[aria-pressed=true]{border-color:var(--gw-accent);color:var(--gw-accent)}
.gw button:focus-visible{outline:2px solid var(--gw-accent);outline-offset:1px}
.gw button:disabled{opacity:.45;cursor:default}
.gw-eval{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline}
.gw-eval .k{color:var(--gw-muted);font-size:12px;margin-right:4px}
.gw-eval b{font-variant-numeric:tabular-nums}
.gw .muted{color:var(--gw-muted)}
.gw-players{font-weight:600}
.gw-comment{white-space:pre-wrap;word-break:break-word;max-height:9em;overflow:auto}
.gw-vars,.gw-keys{display:flex;flex-wrap:wrap;gap:6px}
.gw-keys button.blunder{border-color:var(--gw-bad)}.gw-keys button.mistake{border-color:var(--gw-warn)}
.gw-status{min-height:1.5em;color:var(--gw-muted)}
.gw-h{font-size:12px;color:var(--gw-muted);margin:0 0 6px;font-weight:600}
.gc{display:block;width:100%;height:auto;cursor:crosshair;touch-action:none;user-select:none}
.gc-mid{stroke:var(--gw-line);stroke-dasharray:3 3}.gc-grid{stroke:var(--gw-line)}
.gc-area{fill:var(--gw-accent);opacity:.16}.gc-win{fill:none;stroke:var(--gw-ink);stroke-width:2}
.gc-score{fill:none;stroke:var(--gw-accent);stroke-width:1.6;stroke-dasharray:5 3}
.gc-cursor{stroke:var(--gw-accent);stroke-width:1.5}.gc-hit{fill:transparent}
.gc-mark.mistake{fill:var(--gw-warn)}.gc-mark.blunder{fill:var(--gw-bad)}.gc-axis text{font-size:10px;fill:var(--gw-muted)}
.gb-wood{fill:var(--gw-wood)}.gb-grid{stroke:var(--gw-wood-line);stroke-width:1;fill:none}.gb-star{fill:var(--gw-wood-line)}
.gb-coords text{font:11px system-ui,sans-serif;fill:var(--gw-wood-line);text-anchor:middle;dominant-baseline:central}
.gb-stone{filter:drop-shadow(0 1px 1.3px rgba(0,0,0,.45))}.gb-w{stroke:#9aa0aa;stroke-width:.6}
.gb-num{font:600 13px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.gb-num.on-b,.gb-label.on-b{fill:#fff}.gb-num.on-w,.gb-label.on-w{fill:#111}.gb-label.on-empty{fill:#111}
.gb-label{font:700 12px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.gb-last{fill:none;stroke-width:2;pointer-events:none}.gb-last.on-b{stroke:#fff}.gb-last.on-w{stroke:#111}
.gb-ko{fill:none;stroke:var(--gw-bad);stroke-width:2;pointer-events:none}
.gb-mk{fill:none;stroke-width:2;pointer-events:none;stroke-linecap:round}.gb-mk.on-b{stroke:#fff}.gb-mk.on-w,.gb-mk.on-empty{stroke:#111}
.gb-own{pointer-events:none}.own-b{fill:#111}.own-w{fill:#fff;stroke:#555;stroke-width:.5}
.gb-pt{cursor:pointer}.gb-pt rect{fill:transparent}.gb-ghost{opacity:0;pointer-events:none}.gb-pt:hover .gb-ghost{opacity:.4}
.gb-ghost.gb-b{fill:#111}.gb-ghost.gb-w{fill:#fff}
.gb-cand{cursor:pointer}.gb-cand circle{opacity:.9}.gb-cand circle.best{stroke:#fff;stroke-width:2}
.gb-wr,.gb-sc{fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.5);stroke-width:2.2px}
.gb-wr{font:700 11px system-ui,sans-serif}.gb-sc{font:600 9px system-ui,sans-serif}
.gb-pvstone{opacity:.84;pointer-events:none}
@media (prefers-reduced-motion:no-preference){.gb-ghost{transition:opacity .08s}}

/* \u2500\u2500 \u63A7\u5236\u53F0 / \u8BBE\u7F6E / \u5F15\u64CE\uFF08\u5B9E\u65BD\u4E66 v1.1\uFF09 \u2500\u2500 */
body[data-ds-dark-theme] .gw{--gw-bg:#12161d;--gw-panel:#1a2029;--gw-ink:#e6eaf0;--gw-muted:#93a0b0;--gw-line:#2b3440;--gw-accent:#8fa8e8;--gw-accent-ink:#0f1522}
.gw-right{display:flex;flex-direction:column;min-height:0}
.gw-console{display:flex;flex-direction:column;gap:10px;min-height:0;overflow:auto;overscroll-behavior:contain}
.gw-console-collapsed{grid-template-columns:1fr}
.gw-console-collapsed .gw-console{display:none}
.gw-topbar{position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;
 background:color-mix(in srgb,var(--gw-bg) 92%,transparent);padding:8px 10px;border:1px solid var(--gw-line);border-radius:10px;margin-bottom:10px}
.gw-topbar-summary{color:var(--gw-muted);font-size:12px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gw-topbar-spacer{flex:1}
.gw-check{display:inline-flex;align-items:center;gap:4px;color:var(--gw-muted);font-size:12px;cursor:pointer}
.gw-icon{border:0;background:transparent;color:var(--gw-muted);font:inherit;font-size:16px;line-height:1;padding:4px 6px;border-radius:6px;cursor:pointer}
.gw-icon:hover{background:color-mix(in srgb,var(--gw-ink) 8%,transparent);color:var(--gw-ink)}
.gw-dot{width:9px;height:9px;border-radius:50%;display:inline-block;flex:none;background:#9aa4b2;box-shadow:0 0 0 2px color-mix(in srgb,#9aa4b2 25%,transparent)}
.gw-dot[data-tone=gray]{background:#9aa4b2;box-shadow:0 0 0 2px color-mix(in srgb,#9aa4b2 25%,transparent)}
.gw-dot[data-tone=blue]{background:#3b82f6;box-shadow:0 0 0 2px color-mix(in srgb,#3b82f6 25%,transparent)}
.gw-dot[data-tone=green]{background:#22a06b;box-shadow:0 0 0 2px color-mix(in srgb,#22a06b 25%,transparent)}
.gw-dot[data-tone=red]{background:#dc3b30;box-shadow:0 0 0 2px color-mix(in srgb,#dc3b30 25%,transparent)}
.gw-dot[data-tone=amber]{background:#d4a017;box-shadow:0 0 0 2px color-mix(in srgb,#d4a017 25%,transparent)}
.gw-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.gw-card-title{font-weight:700;font-size:13px}
.gw-form-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}
.gw-field-label{font-size:12px;color:var(--gw-muted);min-width:32px}
.gw-field-hint{font-size:11px;color:var(--gw-muted)}
.gw-stepper{display:inline-flex;align-items:center;border:1px solid var(--gw-line);border-radius:8px;overflow:hidden;background:var(--gw-panel)}
.gw-step{border:0;background:transparent;color:var(--gw-ink);font:inherit;font-size:15px;width:30px;height:30px;cursor:pointer}
.gw-step:hover:not(:disabled){background:color-mix(in srgb,var(--gw-accent) 14%,transparent)}
.gw-input{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:6px;padding:4px 6px;font:inherit;min-width:0}
.gw-stepper .gw-input{width:70px;text-align:center;border:0;border-left:1px solid var(--gw-line);border-right:1px solid var(--gw-line);border-radius:0}
.gw-select{max-width:100%;padding:5px 6px}
.gw-input[aria-invalid=true]{outline:2px solid var(--gw-bad);outline-offset:-1px}
.gw-presets{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}
.gw-pill{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:999px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer}
.gw-pill[aria-pressed=true]{border-color:var(--gw-accent);color:var(--gw-accent);font-weight:600}
.gw-current,.gw-source{font-size:12px;margin-top:2px}
.gw-source{color:var(--gw-warn)}
.gw-dirty{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between;margin-top:8px;padding:7px 9px;border-radius:8px;
 border:1px solid color-mix(in srgb,var(--gw-warn) 55%,var(--gw-line));background:color-mix(in srgb,var(--gw-warn) 12%,transparent);font-size:12px}
.gw-dirty-actions{display:inline-flex;gap:6px;flex-wrap:wrap}
.gw-primary{border-color:var(--gw-accent);color:var(--gw-accent);font-weight:600}
.gw-form-error{margin-top:6px;padding:6px 8px;border-radius:6px;font-size:12px;color:var(--gw-bad);
 background:color-mix(in srgb,var(--gw-bad) 10%,transparent);border:1px solid color-mix(in srgb,var(--gw-bad) 45%,var(--gw-line))}
.gw-engine-state{font-size:13px}
.gw-engine-summary{font-size:12px;color:var(--gw-muted);margin:4px 0 8px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gw-engine-actions{display:flex;flex-wrap:wrap;gap:6px}
.gw-engine-auto{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
.gw-logs{margin-top:8px;border-top:1px dashed var(--gw-line);padding-top:6px;font-size:12px}
.gw-logs summary{cursor:pointer;color:var(--gw-muted)}
.gw-log-list{list-style:none;margin:6px 0 0;padding:0;max-height:12em;overflow:auto;display:flex;flex-direction:column;gap:3px}
.gw-log{display:flex;gap:8px;line-height:1.4}
.gw-log-time{color:var(--gw-muted);font-variant-numeric:tabular-nums;flex:none}
.gw-log-text{word-break:break-word}
.gw-log-warn .gw-log-text{color:var(--gw-warn)}
.gw-log-error .gw-log-text{color:var(--gw-bad)}
.gw-log-empty{color:var(--gw-muted)}
.gw-badge{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--gw-line);color:var(--gw-muted);white-space:nowrap}
.gw-badge[data-tone=done]{border-color:color-mix(in srgb,#22a06b 60%,var(--gw-line));color:#22a06b}
.gw-badge[data-tone=busy]{border-color:color-mix(in srgb,var(--gw-accent) 60%,var(--gw-line));color:var(--gw-accent)}
.gw-badge[data-tone=stale]{border-color:color-mix(in srgb,var(--gw-warn) 60%,var(--gw-line));color:var(--gw-warn)}
.gw-live-empty{font-size:12px;color:var(--gw-muted);padding:2px 0 6px}
.gw-stale-hint{font-size:11px;color:var(--gw-warn);margin-top:4px}
.gw-cand-title{font-size:12px;color:var(--gw-muted);margin:8px 0 2px}
.gw-cand-head,.gw-cand{display:grid;grid-template-columns:3.2em 4em 3.8em 3.6em 1fr;gap:6px;align-items:center;width:100%;text-align:left}
.gw-cand-head{font-size:11px;color:var(--gw-muted);padding:2px 6px}
.gw-cand-head span:not(:first-child){text-align:right}
.gw-cand{grid-template-columns:3.2em 4em 3.8em 3.6em 1fr;border:1px solid transparent;background:transparent;color:var(--gw-ink);font:inherit;font-size:12px;padding:4px 6px;border-radius:6px;cursor:pointer}
.gw-cand span:not(.gw-cand-move){text-align:right;font-variant-numeric:tabular-nums}
.gw-cand:hover,.gw-cand.is-focus{background:color-mix(in srgb,var(--gw-accent) 12%,transparent);border-color:color-mix(in srgb,var(--gw-accent) 45%,var(--gw-line))}
.gw-cand-move{font-weight:700}
.gw-cands{display:flex;flex-direction:column;gap:2px;margin-top:2px}
.gw-adv{margin-top:8px;border-top:1px dashed var(--gw-line);padding-top:6px;font-size:12px}
.gw-adv summary{cursor:pointer;color:var(--gw-muted)}
.gw-adv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px 10px;margin-top:6px}
.gw-adv-grid label{display:flex;flex-direction:column;gap:2px;color:var(--gw-muted)}
.gw-adv-grid .gw-input,.gw-adv-grid input[type=number]{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:6px;padding:3px 5px;font:inherit}
.gw-muted-hint{margin-top:6px;font-size:12px;color:var(--gw-muted)}
@media (max-width:760px){
  .gw{padding:8px;gap:8px}
  .gw-topbar{position:sticky;top:0;padding:6px 8px;margin-bottom:8px}
  .gw-console{max-height:none}
  .gw-cand-head,.gw-cand{grid-template-columns:3.2em 1fr 1fr}
  .gw-cand-head span:nth-child(4),.gw-cand .gw-cand-delta{display:none}
  .gw-cand-head span:nth-child(5),.gw-cand .gw-cand-visits{display:none}
}
`;
  function injectStyles(doc = document) {
    if (doc.querySelector("style[data-gw]")) return;
    const el2 = doc.createElement("style");
    el2.setAttribute("data-gw", "");
    el2.textContent = STYLES;
    doc.head.appendChild(el2);
  }

  // packages/go-board-ui/src/workbench.ts
  var uidCounter = 0;
  var raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (f) => setTimeout(f, 0);
  var REASON = { occupied: "\u8BE5\u70B9\u5DF2\u6709\u68CB\u5B50", suicide: "\u8FD9\u662F\u81EA\u6740\u624B", ko: "\u6253\u52AB\u7981\u7740\uFF0C\u8BF7\u5148\u5728\u522B\u5904\u8D70\u4E00\u624B", "out-of-bounds": "\u8D85\u51FA\u68CB\u76D8" };
  var DEFAULT_LIVE_VIEW = { maxVisits: 300, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 };
  var fmtInt = (n) => n.toLocaleString("zh-CN");
  var fmtScore = (lead2) => Math.abs(lead2) < 0.05 ? "\u5E73\u5206" : `${lead2 > 0 ? "\u9ED1" : "\u767D"}+${Math.abs(lead2).toFixed(1)}`;
  function liveViewModel(input) {
    const { mode, evaluation, lastEval, revision } = input;
    const live = input.live ?? DEFAULT_LIVE_VIEW;
    if (!MODE_BEHAVIOR[mode].showCandidates) {
      return { hidden: true, status: "none", badge: "", winratePct: null, scoreText: null, visitsText: null, queueText: null, hint: null, stale: false };
    }
    const queue = input.queue;
    const queueText2 = queue ? `\u6392\u961F ${queue.pending} \xB7 \u8BA1\u7B97\u4E2D ${queue.inFlight}` : null;
    const engineReady = input.engineState === void 0 || input.engineState === "ready";
    const revisionMismatch = !!evaluation && !engineReady;
    const stale = revisionMismatch || !evaluation && !!lastEval && (lastEval.revision !== revision || !engineReady);
    const data = evaluation ?? (stale ? lastEval?.evaluation : void 0);
    if (!data) {
      return {
        hidden: false,
        status: "none",
        badge: "\u6682\u65E0\u8BC4\u4F30",
        winratePct: null,
        scoreText: null,
        visitsText: null,
        queueText: queueText2,
        hint: engineReady ? "\u70B9\u300C\u5206\u6790\u5F53\u524D\u5C40\u9762\u300D\u6216\u7FFB\u8C31\u81EA\u52A8\u5206\u6790" : "\u5F15\u64CE\u672A\u8FDE\u63A5\uFF0C\u5148\u542F\u52A8\u5F15\u64CE",
        stale: false
      };
    }
    const final = data.isFinal === true;
    return {
      hidden: false,
      status: stale ? "stale" : final ? "final" : "searching",
      badge: stale ? "\u65E7\u6570\u636E / \u5F85\u66F4\u65B0" : final ? "\u5DF2\u5B8C\u6210" : "\u641C\u7D22\u4E2D\u2026",
      winratePct: `${(data.winrate * 100).toFixed(1)}%`,
      scoreText: fmtScore(data.scoreLead),
      visitsText: `${fmtInt(data.visits)} / ${fmtInt(live.maxVisits)}`,
      queueText: queueText2,
      hint: stale ? "\u89C4\u5219/\u5F15\u64CE\u5DF2\u53D8\uFF0C\u7B49\u5F85\u65B0\u7ED3\u679C\u8986\u76D6\uFF1B\u65E7\u8BC4\u4F30\u53EA\u4F5C\u53C2\u8003" : null,
      stale
    };
  }
  var GoWorkbench = class {
    constructor(opts) {
      this.opts = opts;
      __publicField(this, "game");
      __publicField(this, "mode");
      __publicField(this, "showOwnership");
      __publicField(this, "numbers");
      __publicField(this, "perspective", "black");
      __publicField(this, "message", "");
      __publicField(this, "lastRequested", "");
      __publicField(this, "scheduled", false);
      __publicField(this, "destroyed", false);
      __publicField(this, "guess");
      __publicField(this, "reviewMoves", []);
      __publicField(this, "selectedKey", null);
      __publicField(this, "focusCandidate", null);
      __publicField(this, "engineStatus");
      __publicField(this, "autoAnalyze", true);
      __publicField(this, "settings");
      __publicField(this, "infoSig", "");
      __publicField(this, "sourceSig", "");
      __publicField(this, "lastEval");
      __publicField(this, "engineRendered");
      __publicField(this, "engineLogsOpen", false);
      __publicField(this, "liveAdvancedOpen", false);
      __publicField(this, "consoleCollapsed", false);
      __publicField(this, "uid", `gw${++uidCounter}`);
      __publicField(this, "root");
      __publicField(this, "boardView");
      __publicField(this, "chartView");
      __publicField(this, "unsubscribe");
      __publicField(this, "unsubscribeEngine");
      __publicField(this, "el");
      /* ───────── 事件 ───────── */
      __publicField(this, "onClick", (e) => {
        const t = e.target.closest("button[data-act]");
        if (!t || t.hasAttribute("disabled")) return;
        const act = t.dataset.act;
        const g = this.game;
        switch (act) {
          case "mode":
            this.setMode(t.dataset.mode);
            break;
          case "first":
            g.goToStart();
            break;
          case "prev":
            g.prev();
            break;
          case "next":
            g.next();
            break;
          case "last":
            g.goToEnd();
            break;
          case "numbers":
            this.numbers = this.numbers === "off" ? "last" : this.numbers === "last" ? "all" : "off";
            this.schedule();
            break;
          case "ownership":
            this.showOwnership = !this.showOwnership;
            this.schedule();
            break;
          case "perspective":
            this.perspective = this.perspective === "black" ? "mover" : "black";
            this.schedule();
            break;
          case "review":
            this.opts.host?.requestReview?.();
            this.setMessage("\u5DF2\u8BF7\u6C42\u6574\u76D8\u590D\u76D8\u2026");
            break;
          case "var":
            g.selectNode(t.dataset.node);
            break;
          case "seek": {
            const en = g.getSnapshot().line[Number(t.dataset.index)];
            if (en) g.selectNode(en.id);
            break;
          }
          case "reveal": {
            const m = this.guess.reveal();
            this.setMessage(m ? `\u7B54\u6848\uFF1A${pointToGtp(m.point, g.info.size)}` : "\u5DF2\u7ECF\u662F\u6700\u540E\u4E00\u624B");
            break;
          }
          case "reset-guess":
            this.guess.reset();
            this.setMessage("\u7EDF\u8BA1\u5DF2\u6E05\u96F6");
            break;
          case "key": {
            const index = Number(t.dataset.index);
            const chip = this.reviewChips(g.getSnapshot())[index];
            if (!chip) break;
            this.selectedKey = index;
            const entry = g.getSnapshot().line.find((e2) => e2.moveNumber === chip.moveNumber);
            if (entry) g.selectNode(entry.id);
            this.schedule();
            break;
          }
          case "cand":
            this.focusCandidate = Number(t.dataset.index);
            this.renderLive();
            this.updateBoard();
            break;
          case "cand-prev":
          case "cand-next": {
            const n = g.getSnapshot().evaluation?.candidates.length ?? 0;
            if (n === 0) break;
            const current = this.focusCandidate ?? 0;
            this.focusCandidate = act === "cand-next" ? (current + 1) % n : (current - 1 + n) % n;
            this.renderLive();
            this.updateBoard();
            break;
          }
          case "analyze":
          case "analyze-current":
            this.requestManualAnalysis();
            break;
          case "cancel-analysis":
          case "engine-cancel":
            this.opts.host?.cancelAnalysis?.();
            this.setMessage("\u5DF2\u53D6\u6D88\u5F53\u524D\u5206\u6790");
            break;
          case "rename-var": {
            const nodeId = t.dataset.node;
            const view = this.root.ownerDocument.defaultView;
            const promptFn = view?.prompt ?? (typeof globalThis.prompt === "function" ? globalThis.prompt : null);
            if (!promptFn) {
              this.setMessage("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u91CD\u547D\u540D\u8F93\u5165");
              break;
            }
            const name = promptFn.call(view ?? globalThis, "\u5206\u652F\u540D\u79F0", "");
            if (name !== null) g.setName?.(nodeId, name.trim());
            break;
          }
          case "delete-var": {
            const nodeId = t.dataset.node;
            if (g.deleteNode && g.deleteNode(nodeId) === false) this.setMessage("\u4E0D\u80FD\u5220\u9664\u5F53\u524D\u4E3B\u7EBF\u4E0A\u7684\u5206\u652F");
            break;
          }
          /* ── 棋局设置 ── */
          case "settings-toggle":
            this.settings = { ...this.settings, collapsed: !this.settings.collapsed };
            this.renderSettings();
            break;
          case "settings-preset": {
            const preset = SETTINGS_PRESETS.find((p) => p.id === t.dataset.preset);
            if (preset) {
              this.settings = applyPreset(this.settings, preset);
              this.renderSettings();
            }
            break;
          }
          case "komi-dec":
            this.settings = stepKomi(this.settings, -0.5);
            this.renderSettings();
            break;
          case "komi-inc":
            this.settings = stepKomi(this.settings, 0.5);
            this.renderSettings();
            break;
          case "settings-restore":
            this.settings = resetDraft(this.settings);
            this.renderSettings();
            break;
          case "settings-apply":
            void this.applySettings();
            break;
          /* ── 引擎 ── */
          case "engine-start":
            this.runEngine("start");
            break;
          case "engine-stop":
            this.runEngine("stop");
            break;
          case "engine-restart":
            this.runEngine("restart");
            break;
          case "engine-analyze":
            this.requestManualAnalysis();
            break;
          case "console-toggle":
            this.consoleCollapsed = !this.consoleCollapsed;
            this.applyConsoleState();
            break;
        }
      });
      __publicField(this, "onInput", (e) => {
        const t = e.target;
        if (t.dataset?.field === "komi") this.settings = setDraftKomi(this.settings, t.value);
      });
      __publicField(this, "onChange", (e) => {
        const t = e.target;
        if (t.dataset?.field === "komi") {
          this.settings = setDraftKomi(this.settings, t.value);
          this.renderSettings();
          return;
        }
        if (t.dataset?.field === "rules") {
          this.settings = setDraftRules(this.settings, t.value);
          this.renderSettings();
          return;
        }
        if (t.dataset?.act === "auto-toggle" || t.dataset?.act === "auto") {
          this.setAutoAnalyze(t.checked);
          return;
        }
        const live = t.dataset?.live;
        if (live) this.applyLiveOption(live, t);
      });
      __publicField(this, "onToggle", (e) => {
        const t = e.target;
        if (t.classList?.contains("gw-logs")) this.engineLogsOpen = t.open;
        if (t.classList?.contains("gw-adv")) this.liveAdvancedOpen = t.open;
      });
      __publicField(this, "onHover", (e) => {
        const t = e.target.closest("[data-cand]");
        if (!t) return;
        const index = Number(t.dataset.cand);
        if (Number.isFinite(index) && index !== this.focusCandidate) {
          this.focusCandidate = index;
          this.updateBoard();
        }
      });
      __publicField(this, "onHoverEnd", (e) => {
        const t = e.target.closest("[data-cand]");
        if (!t) return;
        if (this.focusCandidate !== null) {
          this.focusCandidate = null;
          this.updateBoard();
        }
      });
      __publicField(this, "onKey", (e) => {
        const target = e.target;
        if (target?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]')) return;
        const g = this.game;
        const handled = {
          ArrowLeft: () => g.prev(),
          ArrowRight: () => g.next(),
          Home: () => g.goToStart(),
          End: () => g.goToEnd(),
          PageUp: () => {
            for (let i = 0; i < 10; i++) g.prev();
          },
          PageDown: () => {
            for (let i = 0; i < 10; i++) g.next();
          },
          ArrowDown: () => g.next(1)
        }[e.key];
        if (handled) {
          e.preventDefault();
          handled();
        }
      });
      injectStyles(opts.container.ownerDocument);
      this.game = opts.game;
      this.mode = opts.mode ?? "review";
      this.showOwnership = MODE_BEHAVIOR[this.mode].defaultOwnership;
      this.numbers = MODE_BEHAVIOR[this.mode].defaultMoveNumbers;
      this.guess = new KifuGuessSession({
        get current() {
          const s = opts.game.getSnapshot();
          return { id: s.currentId, children: s.variations.map((v) => ({ move: v.move })) };
        },
        next: (variation) => opts.game.next(variation),
        evaluation: () => opts.game.getSnapshot().evaluation
      });
      const view = opts.container.ownerDocument?.defaultView;
      this.consoleCollapsed = !!(view && typeof view.innerWidth === "number" && view.innerWidth > 0 && view.innerWidth < 760);
      this.engineStatus = opts.host?.getEngineStatus?.();
      this.autoAnalyze = this.engineStatus?.autoAnalyze !== false;
      this.settings = createSettingsState(this.game.info, opts.host?.getSourceInfo?.());
      const root = this.root = opts.container;
      root.classList.add("gw");
      root.tabIndex = 0;
      if (opts.theme && opts.theme !== "auto") root.dataset.theme = opts.theme;
      root.innerHTML = `<div class="gw-left"><div class="gw-bar"><div class="gw-modes" role="tablist" aria-label="\u6A21\u5F0F"></div><div class="gw-btns"></div></div><div class="gw-board"></div><div class="gw-status" role="status" aria-live="polite"></div></div><div class="gw-right"><div class="gw-topbar"><span class="gw-dot" data-tone="gray" data-engine-dot aria-hidden="true"></span><b data-engine-label>\u672A\u8FDE\u63A5</b><span class="gw-topbar-summary" data-engine-summary></span><span class="gw-topbar-spacer"></span><button class="gw-btn" data-act="analyze-current">\u5206\u6790\u5F53\u524D</button><button class="gw-btn" data-act="cancel-analysis" disabled>\u53D6\u6D88</button><label class="gw-check" title="\u5173\u95ED\u540E\u7FFB\u8C31/\u843D\u5B50\u4E0D\u81EA\u52A8\u8BF7\u6C42\u5206\u6790"><input type="checkbox" data-act="auto-toggle" checked /> \u81EA\u52A8</label><button class="gw-icon" data-act="console-toggle" aria-label="\u6298\u53E0\u63A7\u5236\u53F0">\u27E9</button></div><div class="gw-console"><div data-gw-settings></div><div data-gw-engine></div><div class="gw-card gw-live" data-gw-live hidden></div><div class="gw-card gw-chart"><p class="gw-h">\u80DC\u7387\uFF08\u5B9E\u7EBF\uFF09\u4E0E\u76EE\u5DEE\uFF08\u865A\u7EBF\uFF09\xB7 \u70B9\u51FB\u6216\u62D6\u52A8\u8DF3\u8F6C</p><div data-chart></div></div><div class="gw-card gw-info"></div></div></div>`;
      const q = (s) => root.querySelector(s);
      this.el = {
        modes: q(".gw-modes"),
        btns: q(".gw-btns"),
        board: q(".gw-board"),
        chart: q("[data-chart]"),
        chartCard: q(".gw-chart"),
        info: q(".gw-info"),
        status: q(".gw-status"),
        settings: q("[data-gw-settings]"),
        engine: q("[data-gw-engine]"),
        live: q("[data-gw-live]"),
        topbar: q(".gw-topbar"),
        console: q(".gw-console"),
        consoleBtn: q('[data-act="console-toggle"]')
      };
      this.boardView = new BoardView(this.el.board, { onPlay: (p) => this.onBoardPlay(p) });
      this.chartView = new ChartView(this.el.chart, (i) => {
        const entry = this.game.getSnapshot().line[i];
        if (entry) this.game.selectNode(entry.id);
      });
      root.addEventListener("click", this.onClick);
      root.addEventListener("keydown", this.onKey);
      root.addEventListener("input", this.onInput);
      root.addEventListener("change", this.onChange);
      root.addEventListener("toggle", this.onToggle, true);
      root.addEventListener("mouseover", this.onHover);
      root.addEventListener("mouseout", this.onHoverEnd);
      this.unsubscribe = this.game.subscribe(() => this.schedule());
      this.unsubscribeEngine = this.opts.host?.subscribeEngineStatus?.((status) => {
        this.engineStatus = status;
        this.autoAnalyze = status.autoAnalyze !== false;
        this.renderTopbar();
        this.renderEngine();
        this.schedule();
      });
      this.render();
      if (this.mode === "review" || this.mode === "research") this.maybeRequestAnalysis("navigate");
    }
    getMode() {
      return this.mode;
    }
    /** 复盘结果由宿主（batch_review_game）传入；空数组时回退到曲线上的失误标记。 */
    setReviewMoves(moves) {
      this.reviewMoves = moves;
      this.selectedKey = null;
      this.schedule();
    }
    setMode(mode) {
      if (mode === this.mode) return;
      this.mode = mode;
      this.showOwnership = MODE_BEHAVIOR[mode].defaultOwnership;
      this.numbers = MODE_BEHAVIOR[mode].defaultMoveNumbers;
      this.message = "";
      this.selectedKey = null;
      this.focusCandidate = null;
      if (mode === "kifu") {
        this.guess.reset();
        this.opts.host?.cancelAnalysis?.();
      }
      this.lastRequested = "";
      this.render();
      if (MODE_BEHAVIOR[mode].autoAnalyze) this.maybeRequestAnalysis("navigate");
    }
    destroy() {
      this.destroyed = true;
      this.unsubscribe();
      this.unsubscribeEngine?.();
      this.root.removeEventListener("click", this.onClick);
      this.root.removeEventListener("keydown", this.onKey);
      this.root.removeEventListener("input", this.onInput);
      this.root.removeEventListener("change", this.onChange);
      this.root.removeEventListener("toggle", this.onToggle, true);
      this.root.removeEventListener("mouseover", this.onHover);
      this.root.removeEventListener("mouseout", this.onHoverEnd);
      this.boardView.destroy();
      this.chartView.destroy();
      this.root.classList.remove("gw");
      this.root.innerHTML = "";
    }
    onBoardPlay(p) {
      const b = MODE_BEHAVIOR[this.mode];
      if (!b.allowPlay) {
        this.setMessage("\u590D\u76D8\u6A21\u5F0F\u4E0D\u80FD\u843D\u5B50\uFF1B\u5207\u6362\u5230\u300C\u7814\u7A76\u6A21\u5F0F\u300D\u53EF\u4EE5\u8BD5\u4E0B\u53D8\u5316\u3002");
        return;
      }
      if (this.mode === "kifu") {
        const r2 = this.guess.guess(p);
        if (!r2) {
          this.setMessage("\u68CB\u8C31\u5DF2\u5230\u672B\u5C3E");
          return;
        }
        const rank = r2.guessAiRank ? `\uFF08AI \u7B2C ${r2.guessAiRank} \u9009\uFF09` : "";
        this.setMessage(r2.correct ? `\u2713 \u731C\u5BF9\u4E86${rank}` : `\u2717 \u4E0D\u662F\u8FD9\u91CC${rank}\uFF0C\u518D\u60F3\u60F3\uFF0C\u6216\u70B9\u300C\u770B\u7B54\u6848\u300D`);
        return;
      }
      const r = this.game.play(p);
      if (!r.ok) {
        this.setMessage(`\u4E0D\u80FD\u843D\u5B50\uFF1A${REASON[r.reason ?? ""] ?? r.reason ?? "\u975E\u6CD5"}`, 2500);
        return;
      }
      this.message = "";
      if (r.created) this.maybeRequestAnalysis("research-move");
    }
    setMessage(m, _ms) {
      this.message = m;
      this.schedule();
    }
    requestManualAnalysis() {
      const snap = this.game.getSnapshot();
      if (this.engineStatus && this.engineStatus.state !== "ready") {
        this.setMessage("\u8BF7\u5148\u542F\u52A8\u5F15\u64CE");
        return;
      }
      if (!snap.trusted) {
        this.setMessage("\u5F53\u524D\u5206\u652F\u542B\u975E\u6CD5\u7740\u6CD5\uFF0C\u4E0D\u80FD\u5206\u6790");
        return;
      }
      this.lastRequested = snap.currentId;
      const req = { nodeId: snap.currentId, reason: "manual", mode: this.mode };
      if (this.opts.host?.analyzeCurrent) this.opts.host.analyzeCurrent();
      else this.opts.host?.requestAnalysis?.(req);
      this.setMessage("\u5DF2\u8BF7\u6C42\u5206\u6790\u5F53\u524D\u5C40\u9762");
    }
    runEngine(action) {
      const host2 = this.opts.host;
      if (!host2) {
        this.setMessage("\u5F53\u524D\u9875\u9762\u6CA1\u6709\u8FDE\u63A5\u5BBF\u4E3B\u5F15\u64CE");
        return;
      }
      if (action === "start" && this.engineStatus && !["stopped", "failed"].includes(this.engineStatus.state)) {
        this.setMessage("\u5F15\u64CE\u5DF2\u7ECF\u5728\u542F\u52A8/\u8FD0\u884C\u4E2D");
        return;
      }
      const fn = action === "start" ? host2.startEngine : action === "stop" ? host2.stopEngine : host2.restartEngine;
      if (!fn) {
        this.setMessage("\u5BBF\u4E3B\u672A\u63D0\u4F9B\u5F15\u64CE\u63A7\u5236");
        return;
      }
      this.setMessage(action === "start" ? "\u6B63\u5728\u542F\u52A8\u5F15\u64CE\u2026" : action === "stop" ? "\u6B63\u5728\u505C\u6B62\u5F15\u64CE\u2026" : "\u6B63\u5728\u91CD\u542F\u5F15\u64CE\u2026");
      try {
        const ret = fn.call(host2);
        if (ret && typeof ret.then === "function") {
          ret.catch((error) => this.setMessage(`\u5F15\u64CE\u64CD\u4F5C\u5931\u8D25\uFF1A${error.message}`));
        }
      } catch (error) {
        this.setMessage(`\u5F15\u64CE\u64CD\u4F5C\u5931\u8D25\uFF1A${error.message}`);
      }
    }
    setAutoAnalyze(enabled) {
      this.autoAnalyze = enabled;
      this.opts.host?.setAutoAnalyze?.(enabled);
      this.setMessage(enabled ? "\u81EA\u52A8\u5206\u6790\u5DF2\u5F00\u542F" : "\u81EA\u52A8\u5206\u6790\u5DF2\u5173\u95ED\uFF08\u624B\u52A8\u5206\u6790\u4ECD\u53EF\u7528\uFF09");
      if (enabled) this.maybeRequestAnalysis("navigate");
    }
    applyLiveOption(field, input) {
      const patch = {};
      if (field === "includeOwnership") patch.includeOwnership = input.checked;
      else {
        const value = Number(input.value);
        if (!Number.isFinite(value) || value < 0) {
          this.setMessage("\u53C2\u6570\u5FC5\u987B\u662F\u6570\u5B57");
          return;
        }
        if (field === "maxVisits") patch.maxVisits = Math.max(1, Math.round(value));
        else if (field === "topN") patch.topN = Math.max(1, Math.round(value));
        else if (field === "partialEverySec") patch.partialEverySec = value;
      }
      this.opts.host?.setLiveOptions?.(patch);
      this.setMessage("\u5206\u6790\u53C2\u6570\u5DF2\u66F4\u65B0");
    }
    async applySettings() {
      const invalid = validateSettings(this.settings);
      if (invalid) {
        this.settings = { ...this.settings, error: invalid };
        this.renderSettings();
        return;
      }
      const parsed = parseKomi(this.settings.draftKomi);
      if (!parsed.ok) {
        this.settings = { ...this.settings, error: parsed.error };
        this.renderSettings();
        return;
      }
      const target = { komi: parsed.value, rules: canonicalRule(this.settings.draftRules) };
      this.settings = { ...this.settings, applying: true, error: void 0 };
      this.renderSettings();
      try {
        const result = await this.opts.host?.applySettings?.(target);
        if (result && result.ok === false) {
          this.settings = { ...this.settings, applying: false, error: result.error ?? "\u5E94\u7528\u5931\u8D25" };
          this.renderSettings();
          return;
        }
        if (!this.opts.host?.applySettings && this.game.setInfo) this.game.setInfo(target);
        const info = result && result.info ? result.info : this.game.info;
        const source = (result && result.sourceInfo) ?? this.opts.host?.getSourceInfo?.();
        const withSource = source && Number.isFinite(source.komi) && typeof source.rules === "string" ? { ...this.settings, source: { komi: source.komi, rules: source.rules } } : this.settings;
        this.settings = syncCurrent({ ...withSource, applying: false, error: void 0 }, info);
        this.infoSig = `${info.komi}|${info.rules}`;
        this.renderSettings();
        this.setMessage("\u68CB\u5C40\u8BBE\u7F6E\u5DF2\u5E94\u7528\uFF0C\u6B63\u5728\u91CD\u65B0\u5206\u6790\u2026");
        const nodeId = this.opts.game.current.id;
        this.lastRequested = nodeId;
        if (this.mode !== "kifu") this.opts.host?.requestAnalysis?.({ nodeId, reason: "settings", mode: this.mode });
      } catch (error) {
        this.settings = { ...this.settings, applying: false, error: error.message };
        this.renderSettings();
      }
    }
    maybeRequestAnalysis(reason) {
      const snap = this.game.getSnapshot();
      if (!snap.trusted) return;
      if (MODE_BEHAVIOR[this.mode].hideAiUntilGuess) return;
      if (reason !== "settings" && reason !== "manual") {
        if (!this.autoAnalyze) return;
        if (this.engineStatus && this.engineStatus.state !== "ready") return;
      }
      if (!MODE_BEHAVIOR[this.mode].autoAnalyze && (reason === "navigate" || reason === "research-move")) return;
      if (snap.currentId === this.lastRequested && reason !== "settings" && reason !== "manual") return;
      this.lastRequested = snap.currentId;
      if (!snap.evaluation?.isFinal || reason === "settings" || reason === "manual") {
        this.opts.host?.requestAnalysis?.({ nodeId: snap.currentId, reason, mode: this.mode });
      }
    }
    /* ───────── 渲染 ───────── */
    schedule() {
      if (this.scheduled || this.destroyed) return;
      this.scheduled = true;
      raf(() => {
        this.scheduled = false;
        if (!this.destroyed) {
          this.render();
          this.maybeRequestAnalysis("navigate");
        }
      });
    }
    boardState(s) {
      const b = MODE_BEHAVIOR[this.mode];
      const ev = s.evaluation;
      const all = b.showCandidates && ev ? ev.candidates : [];
      const candidates = this.focusCandidate !== null && all[this.focusCandidate] ? [all[this.focusCandidate]] : all;
      return {
        size: s.size,
        board: s.board,
        moveOrder: s.moveOrder,
        lastMove: s.lastMove,
        koPoint: s.koPoint,
        nextPlayer: s.nextPlayer,
        markers: s.markers,
        candidates,
        candidatesToPlay: ev?.toPlay ?? s.nextPlayer,
        ownership: this.showOwnership && b.showCandidates ? ev?.ownership : void 0,
        showMoveNumbers: this.numbers,
        lastN: 8,
        showCoords: true,
        perspective: this.perspective,
        interactive: b.allowPlay && s.trusted,
        uid: this.uid
      };
    }
    updateBoard() {
      this.boardView.update(this.boardState(this.game.getSnapshot()));
    }
    render() {
      const s = this.game.getSnapshot();
      const b = MODE_BEHAVIOR[this.mode];
      const rev = this.game.analysisRevision ?? 0;
      if (s.evaluation) this.lastEval = { evaluation: s.evaluation, revision: rev };
      this.el.modes.innerHTML = MODES.map((m) => `<button role="tab" data-act="mode" data-mode="${m}" aria-selected="${m === this.mode}">${MODE_LABELS[m]}</button>`).join("");
      const hasPrev = s.currentId !== this.game.root.id, hasNext = this.game.current.children.length > 0;
      const btn = (act, label, text, extra = "", pressed) => `<button class="gw-btn" data-act="${act}" aria-label="${label}" title="${label}" ${pressed === void 0 ? "" : `aria-pressed="${pressed}"`} ${extra}>${text}</button>`;
      this.el.btns.innerHTML = btn("first", "\u56DE\u5230\u5F00\u5C40", "\u23EE", hasPrev ? "" : "disabled") + btn("prev", "\u4E0A\u4E00\u624B", "\u25C0", hasPrev ? "" : "disabled") + btn("next", "\u4E0B\u4E00\u624B", "\u25B6", hasNext ? "" : "disabled") + btn("last", "\u5230\u672B\u5C3E", "\u23ED", hasNext ? "" : "disabled") + (b.showCandidates ? btn("numbers", "\u5207\u6362\u624B\u6570\u663E\u793A", `\u624B\u6570:${{ off: "\u65E0", last: "\u8FD1", all: "\u5168" }[this.numbers]}`) + btn("ownership", "\u9886\u5730\u663E\u793A", "\u9886\u5730", "", this.showOwnership) + btn("perspective", "\u5207\u6362\u6570\u503C\u89C6\u89D2", this.perspective === "black" ? "\u9ED1\u65B9\u89C6\u89D2" : "\u884C\u68CB\u65B9\u89C6\u89D2") : "") + (this.opts.host?.requestReview && this.mode !== "kifu" ? btn("review", "\u6574\u76D8\u590D\u76D8", "\u6574\u76D8\u590D\u76D8") : "");
      this.updateBoard();
      this.el.chartCard.hidden = !b.showChart;
      if (b.showChart) this.chartView.update(chartModel(s.line, s.currentId));
      this.el.status.textContent = s.trusted ? this.message : this.message || "\u26A0 \u5F53\u524D\u5206\u652F\u542B\u975E\u6CD5\u7740\u6CD5\uFF0C\u5C40\u9762\u4E0D\u53EF\u4FE1\uFF0C\u5206\u6790\u5DF2\u505C\u7528";
      this.renderTopbar();
      this.renderLive();
      this.el.info.innerHTML = this.infoHtml(s);
      this.renderSettingsIfNeeded(s);
      if (this.engineStatus !== this.engineRendered) this.renderEngine();
    }
    renderSettingsIfNeeded(s) {
      const sig = `${s.info.komi}|${s.info.rules}`;
      const source = this.opts.host?.getSourceInfo?.();
      const sourceSig = source ? `${source.komi ?? ""}|${source.rules ?? ""}` : "";
      if (sig === this.infoSig && sourceSig === this.sourceSig) return;
      this.infoSig = sig;
      this.sourceSig = sourceSig;
      let next = syncCurrent(this.settings, s.info);
      if (source && Number.isFinite(source.komi) && typeof source.rules === "string") {
        next = { ...next, source: { komi: source.komi, rules: source.rules } };
      }
      this.settings = next;
      this.renderSettings();
    }
    renderSettings() {
      if (this.destroyed) return;
      const active = this.root.ownerDocument.activeElement;
      if (active && active.matches("input,select,textarea") && active.closest("[data-gw-settings]")) {
        const vm = settingsViewModel(this.settings);
        const dirty = this.el.settings.querySelector(".gw-dirty");
        if (dirty && vm.dirtyText) dirty.firstElementChild.textContent = vm.dirtyText;
        return;
      }
      this.el.settings.innerHTML = renderSettingsHtml(this.settings);
    }
    renderEngine() {
      if (this.destroyed) return;
      this.engineRendered = this.engineStatus;
      this.el.engine.innerHTML = renderEngineHtml(this.engineStatus, { logsOpen: this.engineLogsOpen });
    }
    renderTopbar() {
      const st = this.engineStatus;
      const dot = this.el.topbar.querySelector("[data-engine-dot]");
      const label = this.el.topbar.querySelector("[data-engine-label]");
      const summary = this.el.topbar.querySelector("[data-engine-summary]");
      const vm = engineView(st);
      dot.dataset.tone = st ? vm.tone : "gray";
      label.textContent = st ? vm.label : "\u672A\u8FDE\u63A5";
      summary.textContent = st ? vm.summary : "\u5BBF\u4E3B\u672A\u63D0\u4F9B\u5F15\u64CE\u72B6\u6001";
      const analyzeBtn = this.el.topbar.querySelector('[data-act="analyze-current"]');
      const cancelBtn = this.el.topbar.querySelector('[data-act="cancel-analysis"]');
      const auto = this.el.topbar.querySelector('[data-act="auto-toggle"]');
      const ready = !st || st.state === "ready";
      analyzeBtn.disabled = !ready;
      analyzeBtn.title = ready ? "\u5206\u6790\u5F53\u524D\u5C40\u9762\uFF08\u4E0D\u53D7\u81EA\u52A8\u5206\u6790\u5F00\u5173\u5F71\u54CD\uFF09" : `\u5F15\u64CE${vm.label}\uFF0C\u8BF7\u5148\u542F\u52A8\u5F15\u64CE`;
      const busy = !!st && st.queue.pending + st.queue.inFlight + st.queue.delayed > 0;
      cancelBtn.disabled = !st || !ready || !busy && this.game.getSnapshot().evaluation?.isFinal === true;
      if (auto.checked !== this.autoAnalyze) auto.checked = this.autoAnalyze;
      this.el.consoleBtn.textContent = this.consoleCollapsed ? "\u27E8" : "\u27E9";
      this.el.consoleBtn.setAttribute("aria-label", this.consoleCollapsed ? "\u5C55\u5F00\u63A7\u5236\u53F0" : "\u6298\u53E0\u63A7\u5236\u53F0");
      this.root.classList.toggle("gw-console-collapsed", this.consoleCollapsed);
    }
    applyConsoleState() {
      this.root.classList.toggle("gw-console-collapsed", this.consoleCollapsed);
      this.el.consoleBtn.textContent = this.consoleCollapsed ? "\u27E8" : "\u27E9";
    }
    renderLive() {
      const s = this.game.getSnapshot();
      const show = MODE_BEHAVIOR[this.mode].showCandidates;
      this.el.live.hidden = !show;
      if (!show) {
        this.el.live.innerHTML = "";
        return;
      }
      const active = this.root.ownerDocument.activeElement;
      if (active && active.closest("[data-gw-live]") && active.matches("input")) return;
      const vm = liveViewModel({
        mode: this.mode,
        evaluation: s.evaluation,
        lastEval: this.lastEval,
        revision: this.game.analysisRevision ?? 0,
        engineState: this.engineStatus?.state,
        live: this.engineStatus?.live,
        queue: this.engineStatus?.queue
      });
      const data = s.evaluation ?? (vm.stale ? this.lastEval?.evaluation : void 0);
      const live = this.engineStatus?.live ?? DEFAULT_LIVE_VIEW;
      const badgeTone = vm.status === "final" ? "done" : vm.status === "searching" ? "busy" : vm.status === "stale" ? "stale" : "idle";
      let html = `<div class="gw-card-head"><span class="gw-card-title">\u5B9E\u65F6\u5206\u6790</span><span class="gw-badge" data-tone="${badgeTone}">${escapeXml(vm.badge)}</span>${vm.queueText ? `<span class="gw-field-hint">${escapeXml(vm.queueText)}</span>` : ""}</div>`;
      if (data) {
        html += `<div class="gw-eval"><span><span class="k">\u9ED1\u80DC\u7387</span><b>${escapeXml(vm.winratePct ?? "")}</b></span><span><span class="k">\u76EE\u5DEE</span><b>${escapeXml(vm.scoreText ?? "")}</b></span><span><span class="k">\u8BBF\u95EE</span><b>${escapeXml(vm.visitsText ?? "")}</b></span></div>`;
        if (vm.hint) html += `<div class="gw-stale-hint">${escapeXml(vm.hint)}</div>`;
        html += this.candidatesHtml(data);
      } else {
        html += `<div class="gw-live-empty">${escapeXml(vm.hint ?? "\u6682\u65E0\u8BC4\u4F30")}</div>`;
      }
      html += `<details class="gw-adv" ${this.liveAdvancedOpen ? "open" : ""}><summary>\u5206\u6790\u53C2\u6570\uFF08\u9AD8\u7EA7\uFF09</summary><div class="gw-adv-grid"><label>\u6700\u5927\u8BBF\u95EE\u6570<input type="number" min="1" step="50" data-live="maxVisits" value="${live.maxVisits}" /></label><label>\u5019\u9009\u7740\u6CD5\u6570<input type="number" min="1" max="20" step="1" data-live="topN" value="${live.topN}" /></label><label>\u4E2D\u9014\u56DE\u62A5\uFF08\u79D2\uFF09<input type="number" min="0" step="0.1" data-live="partialEverySec" value="${live.partialEverySec}" /></label><label class="gw-check"><input type="checkbox" data-live="includeOwnership" ${live.includeOwnership ? "checked" : ""} /> \u8BA1\u7B97\u9886\u5730</label></div></details>`;
      this.el.live.innerHTML = html;
    }
    candidatesHtml(ev) {
      const list = ev.candidates ?? [];
      if (list.length === 0) return "";
      const mover = ev.toPlay ?? this.game.getSnapshot().nextPlayer;
      const best = list.reduce((acc, c) => {
        if (acc === null) return c.winrate;
        return mover === "B" ? Math.max(acc, c.winrate) : Math.min(acc, c.winrate);
      }, null);
      const rows = list.slice(0, 8).map((c, i) => {
        const delta = best === null ? 0 : Math.abs(c.winrate - best) * 100;
        return `<button type="button" class="gw-cand${this.focusCandidate === i ? " is-focus" : ""}" data-act="cand" data-index="${i}" data-cand="${i}" aria-label="\u5019\u9009 ${escapeXml(c.gtp)}"><span class="gw-cand-move">${escapeXml(c.gtp)}</span><span class="gw-cand-wr">${(c.winrate * 100).toFixed(1)}%</span><span class="gw-cand-score">${escapeXml(fmtScore(c.scoreLead))}</span><span class="gw-cand-delta">\u0394 ${delta.toFixed(1)}</span><span class="gw-cand-visits">${fmtInt(c.visits)}</span></button>`;
      }).join("");
      return `<div class="gw-cand-title">\u5019\u9009\u7740\u6CD5\uFF08\u9ED1\u65B9\u89C6\u89D2\uFF09</div><div class="gw-cand-head"><span>\u5750\u6807</span><span>\u80DC\u7387</span><span>\u76EE\u5DEE</span><span>\u80DC\u7387\u5DEE</span><span>\u8BBF\u95EE</span></div><div class="gw-cands">${rows}</div>`;
    }
    /** 复盘关键手：优先用宿主传入的 batch_review 数据，否则用曲线标记兜底。 */
    reviewChips(s) {
      if (this.reviewMoves.length > 0) return this.reviewMoves;
      return chartModel(s.line, s.currentId).marks.slice().sort((a, b) => b.loss - a.loss).slice(0, 8).map((mark) => ({ moveNumber: mark.index, color: mark.color, severity: mark.severity, lossScore: mark.loss }));
    }
    infoHtml(s) {
      const size = s.size;
      const i = s.info;
      const who = (n, r) => escapeXml(n ? r ? `${n} ${r}` : n : "\u2014");
      let html = `<div class="gw-players">\u25CF ${who(i.playerBlack, i.rankBlack)} <span class="muted">vs</span> \u25CB ${who(i.playerWhite, i.rankWhite)}${i.result ? ` <span class="muted">\xB7 ${escapeXml(i.result)}</span>` : ""}</div><div class="muted">\u7B2C ${s.moveNumber} \u624B \xB7 \u8F6E\u5230${s.nextPlayer === "B" ? "\u9ED1" : "\u767D"} \xB7 \u63D0\u5B50 \u9ED1${s.captures.B} \u767D${s.captures.W} \xB7 \u8D34\u76EE ${i.komi}</div>`;
      if (this.mode === "kifu") {
        const st = this.guess.stats, exp = this.guess.expected();
        html += `<p>\u731C\u4E00\u731C <b>${exp ? exp.color === "B" ? "\u9ED1" : "\u767D" : "\u2014"}</b> \u7684\u4E0B\u4E00\u624B\uFF1A\u76F4\u63A5\u70B9\u68CB\u76D8\u3002</p><div class="muted">\u731C\u5BF9 ${st.correct}/${st.attempts} \xB7 \u8FDE\u5BF9 ${st.streak}\uFF08\u6700\u9AD8 ${st.bestStreak}\uFF09\xB7 \u8FDB\u5165 AI \u524D\u4E09 ${st.aiTop3} \u6B21</div><div class="gw-btns" style="margin-top:8px"><button class="gw-btn" data-act="reveal" ${exp ? "" : "disabled"}>\u770B\u7B54\u6848</button><button class="gw-btn" data-act="reset-guess">\u91CD\u7F6E\u7EDF\u8BA1</button></div>`;
        const last = this.guess.lastResult;
        if (last) {
          html += `<div class="gw-eval" style="margin-top:8px"><span><span class="k">\u4E0A\u4E00\u731C</span><b>${last.correct ? "\u547D\u4E2D" : "\u672A\u4E2D"}</b></span>` + (last.actualAiRank ? `<span><span class="k">\u5B9E\u6218\u6392\u540D</span>${last.actualAiRank}</span>` : "") + (last.guessAiRank ? `<span><span class="k">\u731C\u6D4B\u6392\u540D</span>${last.guessAiRank}</span>` : "") + (last.guessLoss !== void 0 ? `<span><span class="k">\u6BD4\u6700\u4F73\u5DEE</span>${last.guessLoss.toFixed(1)}\u76EE</span>` : "") + `</div>`;
        }
        html += `<div class="gw-muted-hint">\u6253\u8C31\u9632\u5267\u900F\uFF1AAI \u80DC\u7387\u4E0E\u5019\u9009\u70B9\u5DF2\u9690\u85CF</div>`;
      } else {
        const chips = this.reviewChips(s);
        html += keyMoveListHtml(chips, this.selectedKey);
        const selected = this.selectedKey !== null ? chips[this.selectedKey] : void 0;
        if (selected) {
          const shallow = selected.shallowLoss !== void 0 ? `\u6D45\u5C42 ${selected.shallowLoss.toFixed(1)} \u76EE\uFF08${selected.shallowSeverity ?? "\u2014"}\uFF09` : "";
          html += `<div class="gw-eval" style="margin-top:8px"><span><span class="k">\u5931\u8BEF\u5BF9\u6BD4</span><b>\u6DF1\u5EA6 ${selected.lossScore.toFixed(1)} \u76EE\uFF08${escapeXml(selected.severity)}\uFF09</b></span>` + (shallow ? `<span><span class="k">\u5BF9\u7167</span>${escapeXml(shallow)}</span>` : "") + `</div>`;
          if (selected.reasons?.length) html += `<div class="muted">${selected.reasons.map(escapeXml).join("\uFF1B")}</div>`;
        }
      }
      const branches = s.variations.map((v) => ({
        id: v.id,
        label: v.move ? `${v.move.color === "B" ? "\u25CF" : "\u25CB"}${pointToGtp(v.move.point, size)}` : "\u2014",
        ...v.name ? { name: v.name } : {}
      }));
      if (branches.length > 1 || branches.length > 0 && MODE_BEHAVIOR[this.mode].allowBranchEdit) {
        html += variationListHtml(branches, MODE_BEHAVIOR[this.mode].allowBranchEdit);
      }
      if (s.comment) html += `<p class="gw-h" style="margin-top:10px">\u6CE8\u91CA</p><div class="gw-comment">${escapeXml(s.comment)}</div>`;
      return html;
    }
  };

  // packages/go-board-ui/demo/main.ts
  var MOVES = "pd dd pq dp qf nc qh cn fq fp gp eq go er hq dn jd id jc ic ie kc".split(" ");
  var sgf = "(;GM[1]FF[4]SZ[19]KM[6.5]RU[Japanese]PB[\u793A\u4F8B\xB7\u9ED1]PW[\u793A\u4F8B\xB7\u767D]BR[7d]WR[7d]RE[W+R]DT[2026-12-07]\nC[\u8FD9\u662F\u6F14\u793A\u68CB\u8C31\uFF0C\u8BC4\u4F30\u6570\u636E\u7531 demo \u91CC\u7684\u5047\u5F15\u64CE\u751F\u6210\uFF08\u7B2C 9 \u624B\u9ED1\u68CB\u88AB\u6545\u610F\u8BBE\u6210\u6076\u624B\uFF09\u3002\n\u5207\u6362\u4E0A\u65B9\u4E09\u79CD\u6A21\u5F0F\u8BD5\u8BD5\uFF1A\u590D\u76D8\u770B\u66F2\u7EBF\uFF0C\u7814\u7A76\u6A21\u5F0F\u53EF\u4EE5\u843D\u5B50\uFF0C\u6253\u8C31\u6A21\u5F0F\u731C\u4E0B\u4E00\u624B\u3002]\n" + MOVES.slice(0, 5).map((m, i) => `;${i % 2 ? "W" : "B"}[${m}]${i === 1 ? "C[\u767D\u68CB 4-4 \u5C0F\u76EE\uFF0C\u5E38\u89C1\u5F00\u5C40]TR[dd]" : ""}`).join("") + "(" + MOVES.slice(5).map((m, i) => `;${(i + 5) % 2 ? "W" : "B"}[${m}]`).join("") + ")(;W[oc];B[qh];W[cn]C[\u53E6\u4E00\u4E2A\u53D8\u5316\uFF1A\u767D O17 \u6302\u89D2])\n)";
  var game = Game.fromSgf(sgf);
  var lead = (n) => 1.5 + (n >= 9 ? -7 : 0) + (n >= 16 ? 4 : 0) + Math.sin(n / 2) * 0.6;
  function fakeEval(node) {
    const pos = game.positionAt(node);
    const n = pos.moveNumber, toPlay = pos.next, s = toPlay === "B" ? 1 : -1, L = lead(n);
    const near = pos.last?.point ?? { x: 9, y: 9 };
    const free = [];
    for (let r = 1; r < 9 && free.length < 6; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const p = { x: near.x + dx * 2, y: near.y + dy * 2 };
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || p.x < 0 || p.y < 0 || p.x > 18 || p.y > 18 || pos.cells[p.y * 19 + p.x] || free.length >= 6) continue;
        free.push(p);
      }
    const candidates = free.map((move, k) => {
      const sl = L - s * (k * 0.9 + (k > 3 ? 3 : 0));
      return {
        move,
        gtp: pointToGtp(move, { w: 19, h: 19 }),
        order: k,
        visits: Math.round(300 / (k + 1.3) ** 1.6),
        winrate: 1 / (1 + Math.exp(-sl / 6)),
        scoreLead: sl,
        prior: 0.3 / (k + 1),
        pv: [move, ...free.slice(k + 1, k + 4)]
      };
    });
    const ownership = Array.from({ length: 361 }, (_, i) => Math.max(-1, Math.min(1, (i % 19 < 9 ? 0.75 : -0.75) + L / 40 + Math.sin(i) * 0.15)));
    return {
      turn: n,
      toPlay,
      visits: 300,
      winrate: 1 / (1 + Math.exp(-L / 6)),
      scoreLead: L,
      candidates,
      ownership,
      isFinal: true,
      size: { w: 19, h: 19 },
      metadata: {
        perspective: "BLACK",
        scoreUnit: "points",
        winrateUnit: "fraction",
        rules: "chinese",
        komi: 6.5,
        isFinal: true,
        visits: 300,
        analyzedAt: Date.now()
      }
    };
  }
  var host = {
    requestAnalysis({ nodeId }) {
      const node = game.getNode(nodeId);
      if (node) setTimeout(() => {
        if (game.getNode(nodeId)) game.evalCache.set(nodeId, fakeEval(node));
      }, 120);
    },
    requestReview() {
      game.lineThrough().forEach((n, i) => setTimeout(() => game.evalCache.set(n.id, fakeEval(n)), i * 25));
    }
  };
  var el = document.getElementById("app");
  var wb = new GoWorkbench({ container: el, game, host, mode: "review" });
  window.wb = wb;
  window.setMode = (m) => wb.setMode(m);
  game.goToMove(12);
  host.requestReview();
})();
