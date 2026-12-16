var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name5 in all)
    __defProp(target, name5, { get: all[name5], enumerable: true });
};

// packages/deploy/src/records.ts
import { promises as fs4 } from "node:fs";
import path4 from "node:path";
async function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp-${process.pid}`;
  await fs4.mkdir(path4.dirname(file), { recursive: true });
  await fs4.writeFile(tmp, `${JSON.stringify(value, null, 2)}
`, "utf8");
  await fs4.rename(tmp, file);
}
async function appendLog(file, line) {
  await fs4.mkdir(path4.dirname(file), { recursive: true });
  await fs4.appendFile(file, `${(/* @__PURE__ */ new Date()).toISOString()} ${line}
`, "utf8");
}
async function writeRecords(installDir, bundle) {
  const files = {
    "installation-manifest.json": bundle.installation,
    "environment-report.json": bundle.environment,
    "verification-report.json": bundle.verification,
    "engine-config.json": bundle.installation.config,
    "registry-entry.json": bundle.instance
  };
  const written = [];
  for (const [name5, value] of Object.entries(files)) {
    const file = path4.join(installDir, name5);
    await writeJsonAtomic(file, value);
    written.push(file);
  }
  return written;
}
var init_records = __esm({
  "packages/deploy/src/records.ts"() {
    "use strict";
  }
});

// packages/deploy/src/registry.ts
var registry_exports = {};
__export(registry_exports, {
  defaultRegistryPath: () => defaultRegistryPath,
  readRegistry: () => readRegistry,
  removeEngine: () => removeEngine,
  upsertEngine: () => upsertEngine
});
import { promises as fs5 } from "node:fs";
import os2 from "node:os";
import path5 from "node:path";
function defaultRegistryPath() {
  return path5.join(os2.homedir(), ".gosoul", "engines.json");
}
async function readRegistry(file = defaultRegistryPath()) {
  try {
    const parsed = JSON.parse(await fs5.readFile(file, "utf8"));
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.engines)) throw new Error("\u6CE8\u518C\u8868\u683C\u5F0F\u4E0D\u53D7\u652F\u6301");
    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") return { schemaVersion: 1, engines: [] };
    throw error;
  }
}
async function upsertEngine(instance, file = defaultRegistryPath()) {
  const registry = await readRegistry(file);
  const engines = registry.engines.filter((e) => e.installDir !== instance.installDir && e.id !== instance.id);
  engines.push(instance);
  const next = { schemaVersion: 1, engines };
  await writeJsonAtomic(file, next);
  return next;
}
async function removeEngine(installDir, file = defaultRegistryPath()) {
  const registry = await readRegistry(file);
  const next = { schemaVersion: 1, engines: registry.engines.filter((e) => e.installDir !== installDir) };
  await writeJsonAtomic(file, next);
  return next;
}
var init_registry = __esm({
  "packages/deploy/src/registry.ts"() {
    "use strict";
    init_records();
  }
});

// plugin-host/src/index.ts
import fs11 from "node:fs";
import { randomUUID as randomUUID4 } from "node:crypto";

// packages/kifu-adapter/src/types.ts
var KifuAdapterError = class extends Error {
  constructor(code2, message) {
    super(message);
    this.code = code2;
    this.name = "KifuAdapterError";
  }
};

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
function toPlayAt(spec, turn) {
  return turn <= 0 ? spec.initialPlayer : opposite(spec.moves[turn - 1].color);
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
function gtpToPoint(s, size) {
  const t = s.trim().toUpperCase();
  if (t === "PASS") return null;
  const m = /^([A-HJ-Z])(\d{1,2})$/.exec(t);
  if (!m) return void 0;
  const p = { x: GTP_COLUMNS.indexOf(m[1]), y: size.h - Number(m[2]) };
  return inBounds(p, size) ? p : void 0;
}
function expandPointList(values, size) {
  const out = [];
  for (const v2 of values) {
    const [a, b] = v2.split(":");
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
  const put = (pts, v2) => {
    for (const p of pts) {
      if (p.x < 0 || p.y < 0 || p.x >= pos.w || p.y >= pos.h) continue;
      next.cells[p.y * pos.w + p.x] = v2;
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
var RulesMappingError = class extends Error {
  code = "RULES_UNSUPPORTED";
  constructor(message) {
    super(message);
    this.name = "RulesMappingError";
  }
};
var SUPPORTED_GO_RULES = [
  { rules: { scoring: "area", ko: "positional", suicide: false, komi: 0 }, kataGo: "chinese" },
  { rules: { scoring: "territory", ko: "simple", suicide: false, komi: 0 }, kataGo: "japanese" },
  { rules: { scoring: "area", ko: "positional", suicide: true, komi: 0 }, kataGo: "tromp-taylor" }
];
var keyOf = (r) => `${r.scoring}/${r.ko}/${r.suicide}`;
var RULE_MAP = new Map(SUPPORTED_GO_RULES.map((entry) => [keyOf(entry.rules), entry.kataGo]));
function toKataGoRules(rules) {
  if (!Number.isFinite(rules.komi)) throw new RulesMappingError(`komi \u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57\uFF0C\u6536\u5230 ${String(rules.komi)}`);
  if (rules.scoring !== "area" && rules.scoring !== "territory") {
    throw new RulesMappingError(`\u672A\u77E5 scoring: ${String(rules.scoring)}`);
  }
  if (rules.ko !== "simple" && rules.ko !== "positional" && rules.ko !== "situational") {
    throw new RulesMappingError(`\u672A\u77E5 ko: ${String(rules.ko)}`);
  }
  if (typeof rules.suicide !== "boolean") throw new RulesMappingError("suicide \u5FC5\u987B\u662F\u5E03\u5C14\u503C");
  const mapped = RULE_MAP.get(keyOf(rules));
  if (!mapped) {
    const supported = SUPPORTED_GO_RULES.map((entry) => entry.kataGo).join(", ");
    throw new RulesMappingError(
      `\u89C4\u5219\u7EC4\u5408 scoring=${rules.scoring}, ko=${rules.ko}, suicide=${rules.suicide} \u65E0\u6CD5\u7CBE\u786E\u6620\u5C04\u5230 KataGo \u89C4\u5219\uFF08\u5F53\u524D\u53EA\u652F\u6301\uFF1A${supported}\uFF09\uFF1B\u4E0D\u4F1A\u56DE\u9000\u4E3A\u4E2D\u56FD\u89C4\u5219`
    );
  }
  return mapped;
}
function fromKataGoRules(name5, komi) {
  const key = name5.trim().toLowerCase().replace(/[\s_]+/g, "-");
  const canonical = key === "cn" ? "chinese" : key === "jp" ? "japanese" : key === "tt" || key === "tromptaylor" ? "tromp-taylor" : key;
  const entry = SUPPORTED_GO_RULES.find((item) => item.kataGo === canonical);
  if (!entry) {
    throw new RulesMappingError(
      `KataGo \u89C4\u5219 "${name5}" \u6CA1\u6709\u5EFA\u7ACB\u5230\u5185\u90E8\u89C4\u5219\u6A21\u578B (${SUPPORTED_GO_RULES.map((e) => e.kataGo).join(", ")}) \u7684\u7CBE\u786E\u6620\u5C04\uFF0C\u62D2\u7EDD\u9759\u9ED8\u8F6C\u6362`
    );
  }
  if (!Number.isFinite(komi)) throw new RulesMappingError(`komi \u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57\uFF0C\u6536\u5230 ${String(komi)}`);
  return { ...entry.rules, komi };
}
function normalizeRules(ru) {
  const parsed = fromKataGoRules(ru, 0);
  return toKataGoRules(parsed);
}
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
  offset;
  constructor(message, offset) {
    super(`${message} (offset ${offset})`);
    this.name = "SgfParseError";
    this.offset = offset;
  }
};
var isAlpha = (c) => !!c && (c >= "A" && c <= "Z" || c >= "a" && c <= "z");
var isSpace = (c) => c === " " || c === "\n" || c === "\r" || c === "	" || c === "\f";
function parseSgfCollection(text) {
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
          let v2 = "";
          for (; ; ) {
            if (i >= n) throw new SgfParseError("unterminated property value", i);
            const d = src[i];
            if (d === "\\") {
              const e = src[i + 1];
              if (e === void 0) throw new SgfParseError("dangling escape", i);
              if (e === "\n") i += 2;
              else if (e === "\r") i += src[i + 2] === "\n" ? 3 : 2;
              else {
                v2 += e;
                i += 2;
              }
              continue;
            }
            if (d === "]") {
              i++;
              break;
            }
            v2 += d;
            i++;
          }
          values.push(v2);
        }
        if (id) (node.props[id] ??= []).push(...values);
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
var escapeValue = (v2) => v2.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
function propsToString(props) {
  let s = "";
  for (const [k, vs] of Object.entries(props)) {
    if (vs.length) s += k + vs.map((v2) => `[${escapeValue(v2)}]`).join("");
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
  id;
  parent = null;
  children = [];
  move = null;
  setup = null;
  /** SGF PL：指定下一手轮到谁 */
  playerToMove = null;
  comment = "";
  name = "";
  markers = [];
  /** 未识别属性原样保留 */
  extra = {};
  /** 解析阶段即非法的着法（坐标越界等）；原始属性保留在 extra 中，绝不替换成 pass */
  invalidMove;
  /** 该节点或祖先含非法着法：局面不可信，禁止用于分析 */
  untrustedReason;
  constructor(id) {
    this.id = id;
  }
};
var SgfIllegalMoveError = class extends Error {
  record;
  constructor(record) {
    super(`\u7B2C ${record.moveNumber} \u624B ${record.color}${record.raw ? `[${record.raw}]` : ""} \u975E\u6CD5\uFF1A${record.message}`);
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
  nodeId;
  untrustedReason;
  constructor(nodeId, untrustedReason) {
    super(`\u8282\u70B9 ${nodeId} \u6240\u5728\u5206\u652F\u542B\u975E\u6CD5\u7740\u6CD5\uFF08${untrustedReason}\uFF09\uFF0C\u4E0D\u80FD\u4F5C\u4E3A\u53EF\u4FE1\u5C40\u9762\u5206\u6790`);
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
  for (const [k, v2] of Object.entries(props)) {
    if (!ROOT_KEYS.has(k) && !NODE_KEYS.has(k)) info.extra[k] = v2;
  }
  return info;
}
function fillNode(node, props, info, warnings, isRoot) {
  const size = info.size;
  for (const color of ["B", "W"]) {
    const v2 = props[color]?.[0];
    if (v2 === void 0 || node.move) continue;
    const point = sgfToPoint(v2, size);
    if (point === void 0) {
      node.invalidMove = { color, raw: v2, reason: "invalid-coordinate", message: `\u5750\u6807 ${v2} \u8D85\u51FA ${size.w}x${size.h} \u68CB\u76D8` };
      node.extra[color] = [v2];
      warnings.push(`invalid ${color}[${v2}]: kept as-is and marked untrusted`);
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
  for (const [k, v2] of Object.entries(props)) {
    if (NODE_KEYS.has(k) || isRoot && ROOT_KEYS.has(k)) continue;
    if (isRoot && k in info.extra) continue;
    node.extra[k] = v2;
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
  for (const [k, v2] of Object.entries(node.extra)) p[k] = v2;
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
  for (const [k, v2] of text) if (v2) rootProps[k] = [v2];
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
  const fail4 = (record) => {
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
        if (mode === "strict") fail4(record);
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
        if (mode === "strict") fail4(record);
        invalid.push(record);
        child.untrustedReason = `\u975E\u6CD5\u7740\u6CD5\uFF1A${record.message}`;
        visit(child, next, child.untrustedReason);
        continue;
      }
      const result = playMove(next, child.move);
      if (!result.ok) {
        const record = makeRecord(child, next.moveNumber + 1, child.move.color, result.reason, playFailureMessage(result.reason));
        if (mode === "strict") fail4(record);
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
    if (mode === "strict") fail4(record);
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
  map = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  _version = 0;
  revisions = /* @__PURE__ */ new Map();
  // Save the independent evidence displaced by automatic analysis, if any.
  automatic = /* @__PURE__ */ new Map();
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

// packages/core/src/evaluation-validator.ts
var EvaluationValidationError = class extends Error {
  code = "EVAL_INVALID";
  path;
  constructor(path11, message) {
    super(`${path11}: ${message}`);
    this.name = "EvaluationValidationError";
    this.path = path11;
  }
};
function fail(path11, message) {
  throw new EvaluationValidationError(path11, message);
}
function isObj(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function num(value, path11) {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path11, "\u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57");
  return value;
}
function int(value, path11, min) {
  const n = num(value, path11);
  if (!Number.isInteger(n)) fail(path11, "\u5FC5\u987B\u662F\u6574\u6570");
  if (n < min) fail(path11, `\u4E0D\u5F97\u5C0F\u4E8E ${min}`);
  return n;
}
function fraction(value, path11) {
  const n = num(value, path11);
  if (n < 0 || n > 1) fail(path11, "\u5FC5\u987B\u5728 0..1 \u4E4B\u95F4");
  return n;
}
function str(value, path11, allowEmpty = true) {
  if (typeof value !== "string") fail(path11, "\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
  if (!allowEmpty && value.length === 0) fail(path11, "\u4E0D\u80FD\u4E3A\u7A7A\u5B57\u7B26\u4E32");
  return value;
}
function bool(value, path11) {
  if (typeof value !== "boolean") fail(path11, "\u5FC5\u987B\u662F\u5E03\u5C14\u503C");
  return value;
}
function validateSize(value, path11) {
  if (!isObj(value)) fail(path11, "\u5FC5\u987B\u662F { w, h } \u5BF9\u8C61");
  const w = int(value.w, `${path11}.w`, 1);
  const h = int(value.h, `${path11}.h`, 1);
  return { w, h };
}
function validatePoint(value, path11, size) {
  if (value === null) return null;
  if (!isObj(value)) fail(path11, "\u5FC5\u987B\u662F\u5750\u6807\u5BF9\u8C61\u6216 null\uFF08pass\uFF09");
  const x = int(value.x, `${path11}.x`, 0);
  const y = int(value.y, `${path11}.y`, 0);
  if (x >= size.w || y >= size.h) fail(path11, `\u5750\u6807 (${x}, ${y}) \u8D85\u51FA\u68CB\u76D8 ${size.w}x${size.h}`);
  return { x, y };
}
function validateCandidate(value, path11, size) {
  if (!isObj(value)) fail(path11, "\u5FC5\u987B\u662F\u5BF9\u8C61");
  const move = validatePoint(value.move, `${path11}.move`, size);
  const gtp2 = str(value.gtp, `${path11}.gtp`, false);
  const order = num(value.order, `${path11}.order`);
  const visits = int(value.visits, `${path11}.visits`, 0);
  const winrate = fraction(value.winrate, `${path11}.winrate`);
  const scoreLead = num(value.scoreLead, `${path11}.scoreLead`);
  const prior = num(value.prior, `${path11}.prior`);
  const lcb = value.lcb === void 0 ? void 0 : num(value.lcb, `${path11}.lcb`);
  if (!Array.isArray(value.pv)) fail(`${path11}.pv`, "\u5FC5\u987B\u662F\u6570\u7EC4");
  if (value.pv.length === 0) fail(`${path11}.pv`, "\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u81F3\u5C11\u5305\u542B\u5019\u9009\u70B9\u672C\u8EAB");
  const pv = value.pv.map((p, i) => validatePoint(p, `${path11}.pv[${i}]`, size));
  const candidate = { move, gtp: gtp2, order, visits, winrate, scoreLead, prior, pv };
  if (lcb !== void 0) candidate.lcb = lcb;
  return candidate;
}
function validateOwnership(value, size) {
  if (!Array.isArray(value)) fail("ownership", "\u5FC5\u987B\u662F\u6570\u7EC4");
  const expected = size.w * size.h;
  if (value.length !== expected) fail("ownership", `\u957F\u5EA6\u5FC5\u987B\u662F ${expected}\uFF08${size.w}x${size.h}\uFF09\uFF0C\u5B9E\u9645 ${value.length}`);
  return value.map((n, i) => {
    const v2 = num(n, `ownership[${i}]`);
    if (v2 < -1 || v2 > 1) fail(`ownership[${i}]`, "\u5FC5\u987B\u5728 -1..1 \u4E4B\u95F4");
    return v2;
  });
}
function optionalNonEmptyString(value, path11) {
  if (value === void 0) return void 0;
  return str(value, path11, false);
}
function validateMetadata(value, evaluation) {
  if (!isObj(value)) fail("metadata", "\u5FC5\u987B\u662F\u5BF9\u8C61");
  if (value.perspective !== "BLACK") fail("metadata.perspective", "\u5FC5\u987B\u662F 'BLACK'\uFF08\u672C\u9879\u76EE\u7EDF\u4E00\u9ED1\u65B9\u89C6\u89D2\uFF09");
  if (value.scoreUnit !== "points") fail("metadata.scoreUnit", "\u5FC5\u987B\u662F 'points'");
  if (value.winrateUnit !== "fraction") fail("metadata.winrateUnit", "\u5FC5\u987B\u662F 'fraction'");
  const rules = str(value.rules, "metadata.rules", false);
  const komi = num(value.komi, "metadata.komi");
  const isFinal = bool(value.isFinal, "metadata.isFinal");
  if (isFinal !== evaluation.isFinal) fail("metadata.isFinal", "\u5FC5\u987B\u4E0E\u8BC4\u4F30\u7684 isFinal \u4E00\u81F4");
  const visits = int(value.visits, "metadata.visits", 0);
  if (visits !== evaluation.visits) fail("metadata.visits", "\u5FC5\u987B\u4E0E\u8BC4\u4F30\u7684 visits \u4E00\u81F4");
  const analyzedAt = num(value.analyzedAt, "metadata.analyzedAt");
  const engineVersion = optionalNonEmptyString(value.engineVersion, "metadata.engineVersion");
  const modelId = optionalNonEmptyString(value.modelId, "metadata.modelId");
  const metadata = {
    perspective: "BLACK",
    scoreUnit: "points",
    winrateUnit: "fraction",
    rules,
    komi,
    isFinal,
    visits,
    analyzedAt
  };
  if (engineVersion !== void 0) metadata.engineVersion = engineVersion;
  if (modelId !== void 0) metadata.modelId = modelId;
  return metadata;
}
function validateEvaluation(value, options = {}) {
  if (!isObj(value)) fail("evaluation", "\u5FC5\u987B\u662F\u5BF9\u8C61");
  const size = validateSize(value.size, "size");
  if (options.boardSize !== void 0) {
    if (size.w !== options.boardSize.w || size.h !== options.boardSize.h) {
      fail("size", `\u4E0E\u671F\u671B\u68CB\u76D8\u5C3A\u5BF8\u4E0D\u4E00\u81F4\uFF1A\u8BC4\u4F30\u4E3A ${size.w}x${size.h}\uFF0C\u671F\u671B ${options.boardSize.w}x${options.boardSize.h}`);
    }
  }
  const turn = int(value.turn, "turn", 0);
  const toPlay = value.toPlay;
  if (toPlay !== "B" && toPlay !== "W") fail("toPlay", "\u5FC5\u987B\u662F 'B' \u6216 'W'");
  const visits = int(value.visits, "visits", 0);
  const winrate = fraction(value.winrate, "winrate");
  const scoreLead = num(value.scoreLead, "scoreLead");
  const isFinal = bool(value.isFinal, "isFinal");
  if (!Array.isArray(value.candidates)) fail("candidates", "\u5FC5\u987B\u662F\u6570\u7EC4");
  const candidates = value.candidates.map((c, i) => validateCandidate(c, `candidates[${i}]`, size));
  const ownership = value.ownership === void 0 ? void 0 : validateOwnership(value.ownership, size);
  const metadata = validateMetadata(value.metadata, { isFinal, visits });
  const evaluation = { turn, toPlay, visits, winrate, scoreLead, candidates, isFinal, size, metadata };
  if (ownership !== void 0) evaluation.ownership = ownership;
  return evaluation;
}

// packages/core/src/game.ts
var sameMove = (a, b) => !!a && a.color === b.color && samePoint(a.point, b.point);
var Game = class _Game {
  /** 每手 KataGo 评估缓存（引擎无关的 Evaluation） */
  evalCache = new EvalCache();
  warnings = [];
  _invalidMoves = [];
  _info;
  /** 导入时 SGF 自带的棋局信息（贴目/规则），供 UI 对比“棋谱原始值 vs 当前生效值” */
  _sourceInfo;
  _root;
  // Only navigation uses the atomic publication path. Other edits retain their
  // existing current/version updates. Both read the same private root.
  #cursor;
  get _current() {
    return this.#cursor.current;
  }
  set _current(node) {
    this.#cursor.current = node;
  }
  get _version() {
    return this.#cursor.version;
  }
  set _version(version) {
    this.#cursor.version = version;
  }
  #records = /* @__PURE__ */ new Map();
  #notices = /* @__PURE__ */ new Map();
  nodes = /* @__PURE__ */ new Map();
  positions = /* @__PURE__ */ new Map();
  idCounter;
  /** 分析配置版本：只在会影响分析结果的编辑后递增；普通导航与缓存更新不变 */
  _analysisRevision = 0;
  structureVersion = 0;
  listeners = /* @__PURE__ */ new Set();
  snap = null;
  snapPosition;
  snapStructure = -1;
  treeView = null;
  constructor(parsed, options = {}) {
    const invalidMoves = validateSgfTree(parsed, options.mode ?? "lenient");
    this._info = parsed.info;
    this._sourceInfo = { ...parsed.info, extra: { ...parsed.info.extra } };
    this._root = parsed.root;
    this.#cursor = { current: parsed.root, version: 0, fence: 0, serial: 0 };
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
    return this.#cursor.fence;
  }
  bump(structural, put = false) {
    this._version++;
    if (!put) this.#cursor.fence = this._version;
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
    const entry = this.#records.get(key);
    return entry && entry.serial <= this.#cursor.serial ? entry.receipt : void 0;
  }
  navigationPending(key) {
    return this.#notices.has(key);
  }
  // A pending notification pins its record even after consumer confirmation.
  retireNavigation(key, binding) {
    if (this.navigationPending(key) || this.navigationReceipt(key)?.binding !== binding) return false;
    return this.#records.delete(key);
  }
  get navigationUsage() {
    return { receipts: this.#records.size, pending: this.#notices.size };
  }
  // Prepare immutable values and listener intent without changing the game.
  prepareNavigation(key, command) {
    const current = this.nodes.get(command.nodeId);
    if (!current || this.#records.has(key)) throw Error("Invalid navigation");
    const changed = current !== this._current;
    const version = this._version + Number(changed);
    const serial = this.#cursor.serial + 1;
    const receipt = Object.freeze({
      ...command,
      treeRev: this.structureVersion,
      rev: version,
      ok: true,
      status: "COMMITTED"
    });
    const waiting = new Set(changed ? this.listeners : []);
    return {
      cursor: { current, version, serial, fence: changed ? version : this.#cursor.fence },
      entry: { serial, receipt },
      notice: { serial, waiting, delivering: false }
    };
  }
  commitNavigation(key, command, limits) {
    if (this.#records.size >= limits.receipts || this.#notices.size >= limits.pending) return;
    const { cursor, entry, notice } = this.prepareNavigation(key, command);
    try {
      this.#records.set(key, entry);
      if (notice.waiting.size) this.#notices.set(key, notice);
    } catch (error) {
      this.#records.delete(key);
      this.#notices.delete(key);
      throw error;
    }
    this.#cursor = cursor;
    this.deliverNavigation(key);
    return entry.receipt;
  }
  // Game subscriptions invalidate the view, not replay old moves. Only retry
  // failed invalidations. Never restore the cursor captured by an old command.
  deliverNavigation(key) {
    const intent = this.#notices.get(key);
    if (!intent || intent.serial > this.#cursor.serial || intent.delivering) return;
    intent.delivering = true;
    try {
      for (const listener of intent.waiting) {
        try {
          if (this.listeners.has(listener)) listener();
          intent.waiting.delete(listener);
        } catch {
        }
      }
      if (!intent.waiting.size) this.#notices.delete(key);
    } finally {
      intent.delivering = false;
    }
  }
  retryNavigationNotifications() {
    for (const key of [...this.#notices.keys()]) this.deliverNavigation(key);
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
  setName(id, name5) {
    const n = this.nodes.get(id);
    if (n) {
      n.name = name5;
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
    const path11 = this.pathTo(node);
    const untrusted = path11.find((n) => n.untrustedReason !== void 0);
    if (untrusted) throw new SgfUntrustedPositionError(untrusted.id, untrusted.untrustedReason);
    let start = 0;
    for (let i = path11.length - 1; i > 0; i--) if (path11[i].setup || path11[i].playerToMove) {
      start = i;
      break;
    }
    const startPos = this.positionAt(path11[start]);
    const moves = [];
    const nodeIds = [path11[start].id];
    for (let i = start + 1; i < path11.length; i++) {
      const mv = path11[i].move;
      if (mv) {
        moves.push(mv);
        nodeIds.push(path11[i].id);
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
      const [n, v2] = stack.pop();
      for (const c of n.children) {
        const cv = make(c);
        v2.children.push(cv);
        stack.push([c, cv]);
      }
    }
    this.treeView = { v: this.structureVersion, view: rootView };
    return rootView;
  }
};

// packages/kifu-adapter/src/converters.ts
var SGF_COLS = "abcdefghijklmnopqrs";
function esc(v2) {
  return v2.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
}
function toSgfCoord(x, y, size = 19) {
  if (x < 0 || x >= size || y < 0 || y >= size) return "";
  return `${SGF_COLS[x] ?? ""}${SGF_COLS[y] ?? ""}`;
}
function gibToSgf(gibText) {
  const lines = gibText.split(/\r?\n/);
  let black = "";
  let white = "";
  let rankB = "";
  let rankW = "";
  let result = "";
  let komi = 6.5;
  let size = 19;
  const moves = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const bMatch = line.match(/GAMEBLACKNAME=([^\\]+)/);
    if (bMatch) black = bMatch[1].replace(/\([^)]*\)/g, "").trim();
    const wMatch = line.match(/GAMEWHITENAME=([^\\]+)/);
    if (wMatch) white = wMatch[1].replace(/\([^)]*\)/g, "").trim();
    const rbMatch = line.match(/GAMEBLACKLEVEL=([^\\]+)/);
    if (rbMatch) rankB = rbMatch[1].trim();
    const rwMatch = line.match(/GAMEWHITELEVEL=([^\\]+)/);
    if (rwMatch) rankW = rwMatch[1].trim();
    const resMatch = line.match(/GAMERESULT=([^\\]+)/);
    if (resMatch) result = resMatch[1].trim();
    const komiMatch = line.match(/GAMEGONGJE=(\d+)/);
    if (komiMatch) komi = Number(komiMatch[1]) / 10;
    const szMatch = line.match(/BOARDTYPE=(\d+)/);
    if (szMatch && Number(szMatch[1]) > 4 && Number(szMatch[1]) <= 19) size = Number(szMatch[1]);
    const sto = line.match(/^STO\s+\d+\s+\d+\s+([12])\s+(-?\d+)\s+(-?\d+)/);
    if (sto) {
      const color = sto[1] === "1" ? "B" : "W";
      const x = Number(sto[2]);
      const y = Number(sto[3]);
      const coord = x >= 0 && y >= 0 ? toSgfCoord(x, y, size) : "";
      moves.push({ color, coord });
    }
  }
  if (moves.length === 0) {
    throw new KifuAdapterError("INVALID_KIFU", "GIB \u6587\u4EF6\u4E2D\u672A\u627E\u5230\u6709\u6548\u7740\u6CD5\uFF08STO \u8BB0\u5F55\uFF09");
  }
  const header = [
    "(;GM[1]FF[4]CA[UTF-8]AP[gosoul-kifu-adapter:0.4]",
    `SZ[${size}]`,
    `KM[${komi}]`,
    black ? `PB[${esc(black)}]` : "",
    white ? `PW[${esc(white)}]` : "",
    rankB ? `BR[${esc(rankB)}]` : "",
    rankW ? `WR[${esc(rankW)}]` : "",
    result ? `RE[${esc(result)}]` : ""
  ].filter(Boolean).join("");
  const body = moves.map((m) => `;${m.color}[${m.coord}]`).join("");
  return `${header}${body})`;
}
function ngfToSgf(ngfText) {
  const lines = ngfText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 10) {
    throw new KifuAdapterError("INVALID_KIFU", "NGF \u68CB\u8C31\u5185\u5BB9\u8FC7\u77ED");
  }
  const size = Math.max(5, Math.min(19, Number(lines[1]) || 19));
  const white = lines[2]?.split(/\s+/)[0] ?? "";
  const black = lines[3]?.split(/\s+/)[0] ?? "";
  const komi = Number(lines[7]) || 6.5;
  const resultRaw = lines[10] ?? "";
  const moves = [];
  for (const line of lines) {
    if (!line.startsWith("PM") || line.length < 7) continue;
    const colorIndex = line[4] === "B" || line[4] === "W" ? 4 : line[6] === "B" || line[6] === "W" ? 6 : -1;
    if (colorIndex < 0 || line.length < colorIndex + 3) continue;
    const color = line[colorIndex];
    const x = line.charCodeAt(colorIndex + 1) - 65;
    const y = line.charCodeAt(colorIndex + 2) - 65;
    const coord = toSgfCoord(x, y, size);
    if (coord) moves.push({ color, coord });
  }
  if (moves.length === 0) {
    throw new KifuAdapterError("INVALID_KIFU", "NGF \u6587\u4EF6\u4E2D\u672A\u627E\u5230\u6709\u6548\u7740\u6CD5\uFF08PM \u8BB0\u5F55\uFF09");
  }
  const header = [
    "(;GM[1]FF[4]CA[UTF-8]AP[gosoul-kifu-adapter:0.4]",
    `SZ[${size}]KM[${komi}]`,
    black ? `PB[${esc(black)}]` : "",
    white ? `PW[${esc(white)}]` : "",
    resultRaw ? `RE[${esc(resultRaw)}]` : ""
  ].filter(Boolean).join("");
  return `${header}${moves.map((m) => `;${m.color}[${m.coord}]`).join("")})`;
}
function jsonMovesToSgf(data) {
  const size = Math.max(5, Math.min(19, Number(data.size) || 19));
  const black = (data.black ?? data.blackName ?? "").trim();
  const white = (data.white ?? data.whiteName ?? "").trim();
  const komi = typeof data.komi === "number" && Number.isFinite(data.komi) ? data.komi : 7.5;
  const rules = (data.rules ?? "chinese").trim();
  const rawMoves = Array.isArray(data.moves) ? data.moves : [];
  if (rawMoves.length === 0) {
    throw new KifuAdapterError("INVALID_KIFU", "JSON \u68CB\u8C31\u7F3A\u5C11 moves \u7740\u6CD5\u6570\u7EC4");
  }
  const parsedMoves = [];
  rawMoves.forEach((item, idx) => {
    const defaultColor = idx % 2 === 0 ? "B" : "W";
    if (typeof item === "string") {
      const m = item.match(/^([BW])\[([a-s]{0,2})\]$/i);
      if (m) {
        parsedMoves.push({ color: m[1].toUpperCase(), coord: m[2].toLowerCase() });
        return;
      }
      const pt = gtpToPoint(item, { w: size, h: size });
      if (pt !== void 0) {
        parsedMoves.push({ color: defaultColor, coord: pointToSgf(pt) });
      }
      return;
    }
    const color = item.color?.toUpperCase() === "W" ? "W" : item.color?.toUpperCase() === "B" ? "B" : defaultColor;
    if (typeof item.sgf === "string") {
      parsedMoves.push({ color, coord: item.sgf.toLowerCase() });
    } else if (typeof item.gtp === "string") {
      const pt = gtpToPoint(item.gtp, { w: size, h: size });
      if (pt !== void 0) parsedMoves.push({ color, coord: pointToSgf(pt) });
    } else if (typeof item.x === "number" && typeof item.y === "number") {
      const pt = { x: item.x, y: item.y };
      parsedMoves.push({ color, coord: toSgfCoord(pt.x, pt.y, size) });
    }
  });
  if (parsedMoves.length === 0) {
    throw new KifuAdapterError("INVALID_KIFU", "\u65E0\u6CD5\u4ECE JSON moves \u89E3\u6790\u51FA\u6709\u6548\u843D\u5B50");
  }
  const header = [
    "(;GM[1]FF[4]CA[UTF-8]AP[gosoul-kifu-adapter:0.4]",
    `SZ[${size}]KM[${komi}]RU[${esc(rules)}]`,
    black ? `PB[${esc(black)}]` : "",
    white ? `PW[${esc(white)}]` : "",
    data.rankBlack ? `BR[${esc(data.rankBlack)}]` : "",
    data.rankWhite ? `WR[${esc(data.rankWhite)}]` : "",
    data.result ? `RE[${esc(data.result)}]` : ""
  ].filter(Boolean).join("");
  return `${header}${parsedMoves.map((m) => `;${m.color}[${m.coord}]`).join("")})`;
}
function extractSgfFromHtml(html) {
  const unescaped = html.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\//g, "/");
  const idx = unescaped.indexOf("(;");
  if (idx < 0) return null;
  let depth = 0;
  let inBracket = false;
  for (let i = idx; i < unescaped.length; i++) {
    const ch = unescaped[i];
    if (ch === "\\" && inBracket) {
      i++;
      continue;
    }
    if (ch === "[" && !inBracket) {
      inBracket = true;
      continue;
    }
    if (ch === "]" && inBracket) {
      inBracket = false;
      continue;
    }
    if (inBracket) continue;
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return unescaped.slice(idx, i + 1);
    }
  }
  return null;
}

// packages/kifu-adapter/src/ssrf-guard.ts
function isPrivateIpv4(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}
function isPrivateOrReservedIp(rawIp) {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!ip) return true;
  if (ip.startsWith("::ffff:")) return isPrivateIpv4(ip.slice(7));
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return isPrivateIpv4(ip);
  if (ip === "::" || ip === "::1") return true;
  if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true;
  if (/^ff[0-9a-f]{2}:/i.test(ip)) return true;
  return false;
}
async function defaultDnsLookup(hostname) {
  const dns = await import("node:dns/promises");
  return dns.lookup(hostname, { all: true });
}
async function assertSafeRemoteUrl(rawUrl, lookupFn = defaultDnsLookup) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new KifuAdapterError("INVALID_URL", "\u65E0\u6548\u7684 URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new KifuAdapterError("INVALID_URL", "\u4EC5\u652F\u6301 http \u6216 https \u534F\u8BAE");
  }
  const host = url.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new KifuAdapterError("INVALID_URL", `\u7981\u6B62\u8BBF\u95EE\u672C\u5730\u5730\u5740\uFF1A${host}`);
  }
  const cleanHost = host.replace(/^\[|\]$/g, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(cleanHost) || cleanHost.includes(":")) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new KifuAdapterError("INVALID_URL", `\u7981\u6B62\u8BBF\u95EE\u5185\u7F51\u6216\u4FDD\u7559 IP\uFF1A${cleanHost}`);
    }
    return { url, pinnedAddress: cleanHost, pinnedFamily: cleanHost.includes(":") ? 6 : 4 };
  }
  let records;
  try {
    records = await lookupFn(host);
  } catch {
    throw new KifuAdapterError("FETCH_FAILED", `\u57DF\u540D\u89E3\u6790\u5931\u8D25\uFF1A${host}`);
  }
  if (!records || records.length === 0) {
    throw new KifuAdapterError("FETCH_FAILED", `\u57DF\u540D\u672A\u8FD4\u56DE\u6709\u6548 IP\uFF1A${host}`);
  }
  const publicRecords = records.filter((rec) => !isPrivateOrReservedIp(rec.address));
  if (publicRecords.length === 0) {
    throw new KifuAdapterError("INVALID_URL", `\u57DF\u540D\u89E3\u6790\u5230\u5185\u7F51/\u4FDD\u7559\u5730\u5740\uFF1A${host} -> ${records.map((r) => r.address).join(", ")}`);
  }
  const first = publicRecords[0];
  return {
    url,
    pinnedAddress: first.address,
    pinnedFamily: first.family === 6 || first.address.includes(":") ? 6 : 4
  };
}
async function fetchPinnedText(rawUrl, options = {}) {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 15e3;
  const maxRedirects = options.maxRedirects ?? 3;
  const http = await import("node:http");
  const https = await import("node:https");
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (options.signal?.aborted) throw new KifuAdapterError("CANCELLED", "\u5DF2\u53D6\u6D88");
    const { url, pinnedAddress, pinnedFamily } = await assertSafeRemoteUrl(currentUrl, options.lookupFn);
    const outcome = await new Promise((resolve, reject) => {
      const lib = url.protocol === "https:" ? https : http;
      const req = lib.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || void 0,
          path: `${url.pathname}${url.search}`,
          method: options.method ?? "GET",
          ...options.signal ? { signal: options.signal } : {},
          headers: {
            "user-agent": "GoSoul-KifuAdapter/0.4",
            accept: "application/x-go-sgf, application/json, text/plain, text/html;q=0.9",
            ...options.body ? { "content-type": "application/x-www-form-urlencoded", "content-length": String(Buffer.byteLength(options.body)) } : {},
            ...options.headers
          },
          // 关键：直接返回已校验的固定 IP，彻底消除解析与连接之间的 TOCTOU
          lookup: ((_h, opts, cb) => {
            if (opts?.all) cb(null, [{ address: pinnedAddress, family: pinnedFamily }]);
            else cb(null, pinnedAddress, pinnedFamily);
          }),
          ...url.protocol === "https:" ? { servername: url.hostname } : {}
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            resolve({ kind: "redirect", location: new URL(res.headers.location, url).toString() });
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(new KifuAdapterError("FETCH_FAILED", `\u62C9\u53D6\u5931\u8D25\uFF1AHTTP ${status} (${url.toString()})`));
            return;
          }
          const chunks = [];
          let total = 0;
          res.on("data", (chunk) => {
            total += chunk.length;
            if (total > maxBytes) {
              req.destroy();
              reject(new KifuAdapterError("FETCH_FAILED", `\u54CD\u5E94\u4F53\u8D85\u8FC7\u4E0A\u9650\uFF08${Math.round(maxBytes / 1024 / 1024)}MB\uFF09`));
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => resolve({ kind: "body", text: Buffer.concat(chunks).toString("utf8") }));
          res.on("error", (err) => reject(new KifuAdapterError("FETCH_FAILED", err.message)));
        }
      );
      const onAbort = () => req.destroy();
      options.signal?.addEventListener("abort", onAbort, { once: true });
      req.on("close", () => options.signal?.removeEventListener("abort", onAbort));
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        reject(new KifuAdapterError("FETCH_FAILED", `\u8BF7\u6C42\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09`));
      });
      req.on("error", (err) => {
        if (err instanceof KifuAdapterError) reject(err);
        else if (options.signal?.aborted || err.name === "AbortError") reject(new KifuAdapterError("CANCELLED", "\u5DF2\u53D6\u6D88"));
        else reject(new KifuAdapterError("FETCH_FAILED", `\u7F51\u7EDC\u8BF7\u6C42\u5931\u8D25\uFF1A${err.message}`));
      });
      if (options.body) req.write(options.body);
      req.end();
    });
    if (outcome.kind === "body") return outcome.text;
    currentUrl = outcome.location;
  }
  throw new KifuAdapterError("FETCH_FAILED", `\u91CD\u5B9A\u5411\u6B21\u6570\u8D85\u8FC7\u4E0A\u9650\uFF08${maxRedirects} \u6B21\uFF09`);
}

// packages/kifu-adapter/src/foxwq.ts
var FOX_CHESS_API = "https://h5.foxwq.com/yehuDiamond/chessbook_local/YHWQFetchChess";
var FOX_CHESS_API_LEGACY = "https://happyapp.huanle.qq.com/cgi-bin/CommonMobileCGI/TXWQFetchChess";
function parseFoxShareUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!host.includes("foxwq.com") && !host.includes("weiqi.qq.com")) return null;
  const chessid = url.searchParams.get("chessid")?.trim();
  if (!chessid || !/^\d+$/.test(chessid)) return null;
  const desc = url.searchParams.get("desc")?.trim() || void 0;
  const title = url.searchParams.get("title")?.trim() || void 0;
  const bs = Number(url.searchParams.get("boardsize"));
  return {
    chessid,
    desc,
    title,
    boardsize: Number.isFinite(bs) && bs >= 5 && bs <= 19 ? bs : void 0
  };
}
async function fetchFoxKifu(rawUrl, options = {}) {
  const parsed = parseFoxShareUrl(rawUrl);
  if (!parsed) {
    throw new KifuAdapterError("INVALID_URL", "\u672A\u5728\u91CE\u72D0\u5206\u4EAB\u94FE\u63A5\u4E2D\u627E\u5230\u6709\u6548\u7684 chessid");
  }
  const body = `chessid=${encodeURIComponent(parsed.chessid)}`;
  let rawJson = "";
  let lastErr;
  const getUrl = `${FOX_CHESS_API}?chessid=${encodeURIComponent(parsed.chessid)}`;
  const attempts = options.fetchTextImpl ? [{ url: getUrl, method: "GET" }] : [
    { url: getUrl, method: "GET" },
    { url: FOX_CHESS_API_LEGACY, method: "POST", body }
  ];
  for (const attempt of attempts) {
    try {
      const text = options.fetchTextImpl ? await options.fetchTextImpl(attempt.url, attempt.body ?? "") : await fetchPinnedText(attempt.url, {
        method: attempt.method,
        ...attempt.body ? { body: attempt.body } : {},
        signal: options.signal,
        lookupFn: options.lookupFn
      });
      if (text) {
        try {
          const probe = JSON.parse(text);
          if (typeof probe.chess === "string" && probe.chess.trim().startsWith("(;")) {
            rawJson = text;
            break;
          }
          lastErr = new KifuAdapterError("INVALID_KIFU", probe.resultstr || probe.msg || "\u91CE\u72D0\u63A5\u53E3\u672A\u8FD4\u56DE\u6709\u6548 SGF \u68CB\u8C31");
        } catch {
          lastErr = new KifuAdapterError("UNSUPPORTED_FORMAT", "\u91CE\u72D0\u63A5\u53E3\u8FD4\u56DE\u975E JSON \u6570\u636E");
        }
      }
    } catch (e) {
      lastErr = e;
      if (options.signal?.aborted) throw e;
    }
  }
  if (!rawJson) {
    throw lastErr instanceof KifuAdapterError ? lastErr : new KifuAdapterError("FETCH_FAILED", `\u91CE\u72D0\u68CB\u8C31\u63A5\u53E3\u62C9\u53D6\u5931\u8D25\uFF1A${lastErr instanceof Error ? lastErr.message : "\u672A\u77E5\u9519\u8BEF"}`);
  }
  let json;
  try {
    json = JSON.parse(rawJson);
  } catch {
    throw new KifuAdapterError("UNSUPPORTED_FORMAT", "\u91CE\u72D0\u63A5\u53E3\u8FD4\u56DE\u975E JSON \u6570\u636E");
  }
  const sgf = typeof json.chess === "string" ? json.chess.trim() : "";
  if (!sgf.startsWith("(;")) {
    throw new KifuAdapterError("INVALID_KIFU", json.msg || "\u91CE\u72D0\u63A5\u53E3\u672A\u8FD4\u56DE\u6709\u6548 SGF \u68CB\u8C31\uFF08\u53EF\u80FD\u5DF2\u8FC7\u671F\u6216\u65E0\u6743\u9650\uFF09");
  }
  const game = Game.fromSgf(sgf, { mode: "lenient" });
  const snap = game.getSnapshot();
  const black = snap.info.playerBlack || "\u9ED1\u65B9";
  const white = snap.info.playerWhite || "\u767D\u65B9";
  const title = parsed.title || snap.info.name || `${black} vs ${white}`;
  return {
    platform: "fox",
    sourceUrl: rawUrl.trim(),
    title,
    sgf: game.toSgf(),
    metadata: {
      black,
      white,
      rankBlack: snap.info.rankBlack || void 0,
      rankWhite: snap.info.rankWhite || void 0,
      result: snap.info.result || void 0,
      komi: snap.info.komi,
      rules: snap.info.rules,
      date: snap.info.date || void 0,
      moveCount: Math.max(0, snap.line.length - 1)
    }
  };
}

// packages/kifu-adapter/src/adapter.ts
function isPrivateHost(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "::1" || h === "0:0:0:0:0:0:0:1") return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h)) return true;
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]), b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
  }
  return false;
}
function assertPublicHttpUrl(url) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new KifuAdapterError("INVALID_URL", "\u4EC5\u652F\u6301 http \u6216 https \u68CB\u8C31\u94FE\u63A5");
  }
  if (isPrivateHost(url.hostname)) {
    throw new KifuAdapterError("INVALID_URL", "\u4E0D\u5141\u8BB8\u8BBF\u95EE\u672C\u673A/\u5C40\u57DF\u7F51\u5730\u5740");
  }
}
function resolveKifuUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new KifuAdapterError("INVALID_URL", "\u8BF7\u8F93\u5165\u6709\u6548\u7684 http(s) \u68CB\u8C31\u94FE\u63A5");
  }
  assertPublicHttpUrl(url);
  const host = url.hostname.toLowerCase();
  const pathname = url.pathname;
  if (host.includes("online-go.com")) {
    const m = pathname.match(/\/(?:game|review)\/(\d+)/);
    if (m) {
      return {
        platform: "ogs",
        fetchUrl: `https://online-go.com/api/v1/games/${m[1]}/sgf`
      };
    }
  }
  if (host.includes("foxwq.com") || host.includes("weiqi.qq.com")) {
    return { platform: "fox", fetchUrl: url.toString() };
  }
  if (host.includes("yikeweiqi.com") || host.includes("golaxy.cn") || host.includes("101weiqi.com")) {
    return { platform: "yike", fetchUrl: url.toString() };
  }
  if (host.includes("gokgs.com")) {
    return { platform: "kgs", fetchUrl: url.toString() };
  }
  if (/\.gib$/i.test(pathname)) return { platform: "gib", fetchUrl: url.toString() };
  if (/\.ngf$/i.test(pathname)) return { platform: "ngf", fetchUrl: url.toString() };
  if (/\.sgf$/i.test(pathname)) return { platform: "direct-sgf", fetchUrl: url.toString() };
  return { platform: "generic-share", fetchUrl: url.toString() };
}
function normalizeToSgf(rawText, platformHint) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new KifuAdapterError("INVALID_KIFU", "\u8FDC\u7A0B\u8FD4\u56DE\u5185\u5BB9\u4E3A\u7A7A");
  }
  if (trimmed.startsWith("(;")) {
    return trimmed;
  }
  if (platformHint === "gib" || /^\\HS|GAMEBLACKNAME=|STO\s+\d+/m.test(trimmed)) {
    return gibToSgf(trimmed);
  }
  if (platformHint === "ngf" || /^PM\d{4}[BW][A-Za-z]{2}/m.test(trimmed)) {
    return ngfToSgf(trimmed);
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      const sgf = parsed.sgf ?? parsed.data?.sgf;
      if (typeof sgf === "string" && sgf.trim().startsWith("(;")) {
        return sgf.trim();
      }
      const payload = parsed.data && Array.isArray(parsed.data.moves) ? parsed.data : parsed;
      if (Array.isArray(payload.moves)) {
        return jsonMovesToSgf(payload);
      }
    } catch (e) {
      if (e instanceof KifuAdapterError) throw e;
    }
  }
  const embedded = extractSgfFromHtml(trimmed);
  if (embedded) {
    return embedded;
  }
  if (/<html/i.test(trimmed) && /(login|登录|captcha|验证)/i.test(trimmed)) {
    throw new KifuAdapterError("LOGIN_REQUIRED", "\u8BE5\u5E73\u53F0\u94FE\u63A5\u9700\u8981\u767B\u5F55\u6216\u4EBA\u673A\u9A8C\u8BC1\uFF0C\u65E0\u6CD5\u76F4\u63A5\u6293\u53D6\uFF1B\u8BF7\u5728\u8BE5\u5E73\u53F0\u5BFC\u51FA SGF/GIB \u540E\u4F7F\u7528\u300C\u672C\u5730 SGF\u300D\u5BFC\u5165\u3002");
  }
  throw new KifuAdapterError("UNSUPPORTED_FORMAT", "\u672A\u80FD\u4ECE\u8BE5\u94FE\u63A5\u8BC6\u522B\u5230\u6709\u6548\u7684 SGF / GIB / NGF \u6216\u5185\u5D4C\u68CB\u8C31\u6570\u636E");
}
async function fetchAndAdaptKifu(rawUrl, options = {}) {
  if (!options.fetchImpl && parseFoxShareUrl(rawUrl)) {
    return fetchFoxKifu(rawUrl, { signal: options.signal });
  }
  const { platform, fetchUrl } = resolveKifuUrl(rawUrl);
  let rawText;
  try {
    if (!options.fetchImpl) {
      rawText = await fetchPinnedText(fetchUrl, {
        timeoutMs: options.timeoutMs ?? 15e3,
        maxBytes: 5 * 1024 * 1024,
        maxRedirects: 3,
        ...options.signal ? { signal: options.signal } : {}
      });
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15e3);
      const abortExternal = () => controller.abort();
      options.signal?.addEventListener("abort", abortExternal, { once: true });
      try {
        let target = new URL(fetchUrl);
        let resp;
        for (let hop = 0; hop < 4; hop++) {
          assertPublicHttpUrl(target);
          resp = await options.fetchImpl(target, {
            signal: controller.signal,
            redirect: "manual",
            headers: {
              "user-agent": "GoSoul-KifuAdapter/0.4",
              accept: "application/x-go-sgf, application/json, text/plain, text/html;q=0.9"
            }
          });
          if ([301, 302, 303, 307, 308].includes(resp.status)) {
            const location = resp.headers.get("location");
            if (!location) throw new KifuAdapterError("FETCH_FAILED", "\u91CD\u5B9A\u5411\u7F3A\u5C11 Location");
            target = new URL(location, target);
            continue;
          }
          break;
        }
        if (!resp || !resp.ok) {
          throw new KifuAdapterError("FETCH_FAILED", `\u62C9\u53D6\u5931\u8D25\uFF1AHTTP ${resp?.status ?? 0} (${fetchUrl})`);
        }
        rawText = await resp.text();
        if (rawText.length > 5 * 1024 * 1024) throw new KifuAdapterError("FETCH_FAILED", "\u68CB\u8C31\u5185\u5BB9\u8D85\u8FC7 5MB \u4E0A\u9650");
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abortExternal);
      }
    }
  } catch (e) {
    if (options.signal?.aborted) throw new KifuAdapterError("CANCELLED", "\u5DF2\u53D6\u6D88\u68CB\u8C31\u94FE\u63A5\u62C9\u53D6");
    if (e instanceof KifuAdapterError) throw e;
    if (e?.name === "AbortError") throw new KifuAdapterError("CANCELLED", "\u5DF2\u53D6\u6D88\u68CB\u8C31\u94FE\u63A5\u62C9\u53D6");
    throw new KifuAdapterError("FETCH_FAILED", `\u7F51\u7EDC\u8BF7\u6C42\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
  }
  const sgf = normalizeToSgf(rawText, platform);
  const game = Game.fromSgf(sgf, { mode: "lenient" });
  const snap = game.getSnapshot();
  const black = snap.info.playerBlack || "\u9ED1\u65B9";
  const white = snap.info.playerWhite || "\u767D\u65B9";
  const title = snap.info.name || `${black} vs ${white}`;
  return {
    platform,
    sourceUrl: rawUrl.trim(),
    title,
    sgf: game.toSgf(),
    metadata: {
      black,
      white,
      rankBlack: snap.info.rankBlack || void 0,
      rankWhite: snap.info.rankWhite || void 0,
      result: snap.info.result || void 0,
      komi: snap.info.komi,
      rules: snap.info.rules,
      date: snap.info.date || void 0,
      moveCount: Math.max(0, snap.line.length - 1)
    }
  };
}

// packages/coach/src/schemas.ts
var TOOL_DEFINITIONS = [
  {
    name: "get_current_board_state",
    description: "\u8BFB\u53D6\u68CB\u76D8\u5F53\u524D\u72B6\u6001\uFF1A\u624B\u6570\u3001\u8F6E\u5230\u8C01\u3001\u6700\u540E\u4E00\u624B\u3001\u63D0\u5B50\u6570\u3001\u68CB\u624B/\u8D34\u76EE/\u89C4\u5219\u3001\u5F53\u524D\u8282\u70B9\u6CE8\u91CA\u3001\u5206\u652F\u60C5\u51B5\uFF0C\u4EE5\u53CA\u56F4\u7ED5\u6700\u540E\u4E00\u624B\uFF08\u6216\u6307\u5B9A\u4E2D\u5FC3\uFF09\u7684\u5C40\u90E8\u68CB\u5F62 ASCII \u4E0E\u5750\u6807\u5217\u8868\u3002\u8BB2\u89E3\u4EFB\u4F55\u5C40\u9762\u524D\u5148\u8C03\u7528\u5B83\uFF0C\u4E0D\u8981\u51ED\u8BB0\u5FC6\u63CF\u8FF0\u68CB\u5F62\u3002\u8FD4\u56DE\u7684 evidence[] \u4E2D board \u6761\u76EE\u662F\u68CB\u5F62\u5224\u65AD\u7684\u552F\u4E00\u4F9D\u636E\uFF1B\u8BB2\u89E3\u65F6\u5F15\u7528\u5B83\u548C ascii \u5B57\u6BB5\u3002rulesInfo \u7ED9\u51FA SGF \u539F\u59CB\u89C4\u5219\u540D\u4E0E\u7ED3\u6784\u5316\u6620\u5C04\uFF08supported \u4E3A false \u65F6\u4E0D\u8981\u5047\u88C5\u89C4\u5219\u4E0E KataGo \u4E00\u81F4\uFF0C\u66F4\u4E0D\u8981\u9759\u9ED8\u5F53\u6210\u4E2D\u56FD\u89C4\u5219\uFF09\u3002",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["local", "full"], description: "local=\u5C40\u90E8\u7A97\u53E3\uFF08\u9ED8\u8BA4\uFF09\uFF0Cfull=\u6574\u76D8" },
        center: { type: "string", description: '\u5C40\u90E8\u7A97\u53E3\u4E2D\u5FC3\uFF0CGTP \u5750\u6807\u5982 "Q16"\uFF1B\u7F3A\u7701\u4E3A\u6700\u540E\u4E00\u624B' },
        radius: { type: "integer", minimum: 2, maximum: 9, description: "\u5C40\u90E8\u7A97\u53E3\u534A\u5F84\uFF0C\u9ED8\u8BA4 5" }
      },
      additionalProperties: false
    }
  },
  {
    name: "analyze_position",
    description: "\u7528 KataGo \u5206\u6790\u5F53\u524D\u5C40\u9762\uFF0C\u6216\u5206\u6790\u201C\u5047\u5982\u5148\u8D70\u4E86 moves \u91CC\u8FD9\u4E9B\u7740\u6CD5\u201D\u7684\u5047\u8BBE\u5C40\u9762\u3002\u8FD4\u56DE\u9ED1\u65B9\u89C6\u89D2\u7684\u80DC\u7387\u4E0E\u76EE\u5DEE\u3001\u524D N \u4E2A\u5019\u9009\u70B9\uFF08\u542B\u80DC\u7387\u3001\u76EE\u5DEE\u3001\u8BBF\u95EE\u6570\u3001\u5148\u9A8C\u3001\u76F8\u5BF9\u6700\u4F73\u7684\u635F\u5931\u3001\u53D8\u5316\u56FE PV\uFF09\uFF0C\u4EE5\u53CA\u53EF\u9009\u7684\u9886\u5730\u5F52\u5C5E\u6458\u8981\u3002maxVisits \u8D8A\u5927\u8D8A\u51C6\u8D8A\u6162\uFF1B\u5FEB\u901F\u6D4F\u89C8\u7528 100\u2013300\uFF0C\u8BA4\u771F\u5224\u65AD\u7528 800\u20133000\u3002\u8FD4\u56DE\u7684 evidence[]\uFF08winrate/score/candidate/pv/ownership\uFF09\u662F\u8BB2\u89E3\u65F6\u552F\u4E00\u53EF\u5F15\u7528\u7684\u6570\u5B57\u4E0E\u53D8\u5316\u6765\u6E90\uFF1B\u4E0D\u8981\u5F15\u7528\u672A\u51FA\u73B0\u5728 evidence \u91CC\u7684\u5177\u4F53\u6570\u5B57\u6216\u7740\u624B\u3002",
    inputSchema: {
      type: "object",
      properties: {
        moves: {
          type: "array",
          items: { type: "string" },
          maxItems: 40,
          description: '\u5047\u8BBE\u7740\u6CD5\uFF0CGTP \u5750\u6807\u6216 "pass"\uFF0C\u4ECE\u5F53\u524D\u8F6E\u5230\u7684\u4E00\u65B9\u5F00\u59CB\u4EA4\u66FF\uFF1B\u4E5F\u53EF\u663E\u5F0F\u5199 "B:D4" / "W:Q16"\u3002\u7F3A\u7701\u5219\u5206\u6790\u5F53\u524D\u5C40\u9762\u3002'
        },
        maxVisits: { type: "integer", minimum: 1, maximum: 1e5, description: "\u641C\u7D22\u8BBF\u95EE\u6570\u4E0A\u9650\uFF0C\u9ED8\u8BA4 200" },
        topN: { type: "integer", minimum: 1, maximum: 10, description: "\u8FD4\u56DE\u5019\u9009\u70B9\u6570\uFF0C\u9ED8\u8BA4 5" },
        pvLength: { type: "integer", minimum: 1, maximum: 30, description: "\u6BCF\u4E2A\u5019\u9009\u7684\u53D8\u5316\u56FE\u957F\u5EA6\uFF0C\u9ED8\u8BA4 8" },
        includeOwnership: { type: "boolean", description: "\u662F\u5426\u8FD4\u56DE\u9886\u5730\u5F52\u5C5E\u6458\u8981\u4E0E ASCII \u9886\u5730\u56FE\uFF0C\u9ED8\u8BA4 true" }
      },
      additionalProperties: false
    }
  },
  {
    name: "batch_review_game",
    description: "\u5BF9\u5F53\u524D\u4E3B\u7EBF\u6574\u76D8\u590D\u76D8\uFF08\u4E24\u9636\u6BB5\uFF09\uFF1A\u5148\u7528\u4F4E\u8BBF\u95EE\u6570\u626B\u63CF\u5168\u76D8\uFF0C\u6309\u76EE\u5DEE/\u80DC\u7387/\u5019\u9009\u70B9/\u5148\u624B\u6743/\u9886\u5730\u7FFB\u8F6C\u591A\u4FE1\u53F7\u627E\u51FA\u5173\u952E\u624B\uFF1B\u518D\u5BF9\u8FD9\u4E9B\u5173\u952E\u624B\u7528\u9AD8\u8BBF\u95EE\u6570\u91CD\u7B97\u5E76\u91CD\u65B0\u6392\u5E8F\uFF0C\u7ED9\u51FA\u63A8\u8350\u7740\u6CD5\u4E0E\u53D8\u5316\u56FE\u3002\u8FD4\u56DE\u7ED3\u6784\u5316\u590D\u76D8\u6458\u8981\uFF08\u53CC\u65B9\u5931\u8BEF\u7EDF\u8BA1\u3001\u5173\u952E\u624B\u5217\u8868\u3001\u80DC\u7387\u66F2\u7EBF\u91C7\u6837\uFF09\u3002\u6BCF\u4E2A\u5173\u952E\u624B\u5E26 evidence[]\uFF08sourceTurn \u4E3A\u8BE5\u624B\u624B\u6570\uFF09\u548C shallow\uFF08\u6D45\u5C42\u5BF9\u7167\uFF09\uFF1B\u4E25\u91CD\u7A0B\u5EA6\u3001\u635F\u5931\u4E0E\u53D8\u5316\u56FE\u4E00\u5F8B\u4EE5\u6DF1\u5EA6\u7ED3\u679C\u548C evidence \u4E3A\u51C6\u3002\u8017\u65F6\u8F83\u957F\uFF0C\u8C03\u7528\u524D\u53EF\u544A\u77E5\u7528\u6237\u3002",
    inputSchema: {
      type: "object",
      properties: {
        quickVisits: { type: "integer", minimum: 5, maximum: 2e3, description: "\u9636\u6BB5\u4E00\u6BCF\u624B\u8BBF\u95EE\u6570\uFF0C\u9ED8\u8BA4 50" },
        deepVisits: { type: "integer", minimum: 20, maximum: 5e4, description: "\u9636\u6BB5\u4E8C\u5173\u952E\u624B\u8BBF\u95EE\u6570\uFF0C\u9ED8\u8BA4 600" },
        keyMoves: { type: "integer", minimum: 1, maximum: 30, description: "\u5173\u952E\u624B\u6570\u91CF\uFF0C\u9ED8\u8BA4 8" },
        side: { type: "string", enum: ["both", "B", "W"], description: "\u53EA\u770B\u54EA\u4E00\u65B9\u7684\u5931\u8BEF\uFF0C\u9ED8\u8BA4 both" },
        fromMove: { type: "integer", minimum: 1, description: "\u8D77\u59CB\u624B\u6570\uFF08\u542B\uFF09\uFF0C\u9ED8\u8BA4 1" },
        toMove: { type: "integer", minimum: 1, description: "\u7ED3\u675F\u624B\u6570\uFF08\u542B\uFF09\uFF0C\u9ED8\u8BA4\u672B\u624B" },
        includeDecided: { type: "boolean", description: "\u662F\u5426\u5305\u542B\u80DC\u8D1F\u5DF2\u5B9A\u4E4B\u540E\u7684\u5931\u8BEF\uFF0C\u9ED8\u8BA4 false" },
        annotate: { type: "boolean", description: "\u662F\u5426\u628A\u7ED3\u8BBA\u5199\u5165\u5BF9\u5E94\u68CB\u8C31\u8282\u70B9\u7684\u6CE8\u91CA\uFF0C\u9ED8\u8BA4 false" }
      },
      additionalProperties: false
    }
  },
  {
    name: "apply_variation_branch",
    description: "\u628A\u8BA8\u8BBA\u4E2D\u7684\u53D8\u5316\u56FE\u5199\u5165\u68CB\u8C31\u6811\u4F5C\u4E3A\u65B0\u5206\u652F\uFF0C\u7528\u6237\u53EF\u5728\u68CB\u76D8\u4E0A\u70B9\u51FB\u67E5\u770B\u3002\u7740\u6CD5\u5FC5\u987B\u5408\u6CD5\uFF08\u5426\u5219\u6574\u4F53\u4E0D\u5199\u5165\u5E76\u6307\u51FA\u7B2C\u51E0\u624B\u975E\u6CD5\uFF09\u3002\u4E0E\u5DF2\u6709\u5206\u652F\u524D\u7F00\u76F8\u540C\u7684\u90E8\u5206\u4F1A\u590D\u7528\u3002\u8D77\u70B9\u7528 fromNodeId \u6216 fromMoveNumber \u6307\u5B9A\uFF0C\u7F3A\u7701\u4E3A\u5F53\u524D\u8282\u70B9\u3002\u8FD4\u56DE\u7684 evidence[] \u4E2D pv \u6761\u76EE\u8BB0\u5F55\u5199\u5165\u7684\u53D8\u5316\uFF0C\u8BB2\u89E3\u65F6\u5F15\u7528\u5B83\u3002",
    inputSchema: {
      type: "object",
      properties: {
        moves: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 60,
          description: '\u53D8\u5316\u56FE\u7740\u6CD5\uFF0CGTP \u5750\u6807\u6216 "pass"\uFF0C\u4ECE\u8D77\u70B9\u5904\u8F6E\u5230\u7684\u4E00\u65B9\u5F00\u59CB\u4EA4\u66FF\uFF1B\u53EF\u663E\u5F0F\u5199 "B:D4"\u3002'
        },
        fromNodeId: { type: "string", description: "\u8D77\u70B9\u8282\u70B9 id\uFF08\u6765\u81EA get_current_board_state / \u590D\u76D8\u7ED3\u679C\u7684 nodeId\uFF09" },
        fromMoveNumber: { type: "integer", minimum: 0, description: "\u8D77\u70B9\u4E3A\u5F53\u524D\u4E3B\u7EBF\u7B2C N \u624B\u4E4B\u540E\uFF080=\u5F00\u5C40\uFF09\uFF1B\u4E0E fromNodeId \u4E8C\u9009\u4E00" },
        comment: { type: "string", maxLength: 2e3, description: "\u5199\u5728\u5206\u652F\u7B2C\u4E00\u624B\u4E0A\u7684\u6CE8\u91CA\uFF0C\u5EFA\u8BAE\u7B80\u8FF0\u8FD9\u4E2A\u53D8\u5316\u56FE\u7684\u8981\u70B9" },
        name: { type: "string", maxLength: 80, description: "\u5206\u652F\u540D\u79F0" },
        select: { type: "boolean", description: "\u5199\u5165\u540E\u662F\u5426\u8DF3\u8F6C\u5230\u53D8\u5316\u56FE\u672B\u5C3E\uFF0C\u9ED8\u8BA4 true" }
      },
      required: ["moves"],
      additionalProperties: false
    }
  },
  {
    name: "review_evaluation_report",
    description: "\u53EA\u6D88\u8D39\u5DF2\u751F\u6210\u7684 EvaluationReport \u751F\u6210\u7ED3\u6784\u5316\u6559\u7EC3\u89C6\u56FE\uFF08CoachReviewView\uFF09\u3001\u8BC1\u636E\u94FE\u4E0E\u4EBA\u7C7B\u53EF\u8BFB\u590D\u76D8\u8BB2\u89E3\u3002\u4E0D\u91CD\u65B0\u8FD0\u884C\u5F15\u64CE\uFF0C\u4E5F\u4E0D\u91CD\u7B97\u635F\u76EE/\u516D\u6863/\u543B\u5408\u5EA6/\u68CB\u529B\uFF1B\u6240\u6709\u6570\u5B57\u5FC5\u987B\u8FFD\u6EAF\u5230 report \u5B57\u6BB5\u3002",
    inputSchema: {
      type: "object",
      properties: {
        report: { type: "object", description: "EvaluationReport \u5BF9\u8C61" },
        maxKeyMoves: { type: "integer", minimum: 1, maximum: 20, description: "\u6700\u591A\u8FD4\u56DE\u5173\u952E\u624B\u6570\u91CF\uFF0C\u9ED8\u8BA4 5" }
      },
      required: ["report"],
      additionalProperties: false
    }
  },
  {
    name: "explain_move_with_evidence",
    description: "\u5BF9\u6307\u5B9A\u8282\u70B9/\u5F53\u524D\u624B\u8C03\u7528 Commentary Engine\uFF1A\u5148\u7528\u672C\u5C40\u771F\u5B9E EvalCache \u53D6\u8BC1\uFF0C\u8F93\u51FA CommentaryTask\uFF08\u4E8B\u5B9E/\u63A8\u8BBA\u5206\u79BB\uFF09\uFF0C\u82E5\u5BBF\u4E3B\u914D\u7F6E\u4E86 LLM\uFF0C\u518D\u8FD4\u56DE\u7ECF\u8BC1\u636E\u6821\u9A8C\u7684 CommentaryResult\uFF1B\u65E0 LLM \u65F6\u53EA\u8FD4\u56DE\u786E\u5B9A\u6027 task\u3002\u4E0D\u91CD\u65B0\u8DD1\u6574\u76D8\uFF0C\u4E0D\u7F16\u9020\u80DC\u7387\u3001\u76EE\u5DEE\u3001\u63A8\u8350\u70B9\u6216 PV\u3002",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: { type: "string", description: "\u76EE\u6807\u8282\u70B9 id\uFF1B\u7F3A\u7701\u5F53\u524D\u8282\u70B9" },
        docEpoch: { type: "integer", minimum: 0, description: "\u5BBF\u4E3B\u5FEB\u7167\u4E16\u4EE3\uFF1B\u5EFA\u8BAE\u4F20\u5F53\u524D\u503C" },
        fillMissing: { type: "boolean", description: "\u7F3A\u5C11 before/after \u65F6\u662F\u5426\u5141\u8BB8\u6309\u9700\u8865\u7B97\uFF0C\u9ED8\u8BA4 false" },
        minVisits: { type: "integer", minimum: 1, maximum: 1e5, description: "\u8BC1\u636E\u6700\u4F4E\u8BBF\u95EE\u6570\uFF0C\u9ED8\u8BA4 10" }
      },
      additionalProperties: false
    }
  },
  {
    name: "explain_game_commentary",
    description: "\u6D88\u8D39\u5DF2\u751F\u6210\u7684 EvaluationReport\uFF0C\u5BF9\u5176\u4E2D\u5173\u952E\u624B\u9010\u624B\u751F\u6210 CommentaryTask/Result \u6982\u89C8\u3002\u4E0D\u4F1A\u81EA\u52A8\u91CD\u7B97\u6574\u76D8\uFF1B\u5355\u70B9\u5931\u8D25\u4E0D\u5F71\u54CD\u5176\u4ED6\u624B\u3002\u65E0 LLM \u65F6\u8FD4\u56DE\u786E\u5B9A\u6027 facts/PV\u3002",
    inputSchema: {
      type: "object",
      properties: {
        report: { type: "object", description: "EvaluationReport \u5BF9\u8C61" },
        docEpoch: { type: "integer", minimum: 0, description: "\u5BBF\u4E3B\u5FEB\u7167\u4E16\u4EE3" },
        maxKeyMoves: { type: "integer", minimum: 1, maximum: 20, description: "\u6700\u591A\u8BB2\u89E3\u5173\u952E\u624B\u6570\u91CF\uFF0C\u9ED8\u8BA4 8" }
      },
      required: ["report"],
      additionalProperties: false
    }
  }
];

// packages/coach/src/validate.ts
function validateArgs(schema, value, path11 = "$") {
  const errs = [];
  const t = schema.type;
  const fail4 = (m) => errs.push(`${path11}: ${m}`);
  if (t === "string") {
    if (typeof value !== "string") return [`${path11}: \u5E94\u4E3A\u5B57\u7B26\u4E32`];
    if (schema.minLength !== void 0 && value.length < schema.minLength) fail4(`\u957F\u5EA6\u4E0D\u80FD\u5C0F\u4E8E ${schema.minLength}`);
    if (schema.maxLength !== void 0 && value.length > schema.maxLength) fail4(`\u957F\u5EA6\u4E0D\u80FD\u5927\u4E8E ${schema.maxLength}`);
  } else if (t === "number" || t === "integer") {
    if (typeof value !== "number" || !Number.isFinite(value)) return [`${path11}: \u5E94\u4E3A\u6570\u5B57`];
    if (t === "integer" && !Number.isInteger(value)) fail4("\u5E94\u4E3A\u6574\u6570");
    if (schema.minimum !== void 0 && value < schema.minimum) fail4(`\u4E0D\u80FD\u5C0F\u4E8E ${schema.minimum}`);
    if (schema.maximum !== void 0 && value > schema.maximum) fail4(`\u4E0D\u80FD\u5927\u4E8E ${schema.maximum}`);
  } else if (t === "boolean") {
    if (typeof value !== "boolean") return [`${path11}: \u5E94\u4E3A\u5E03\u5C14\u503C`];
  } else if (t === "array") {
    if (!Array.isArray(value)) return [`${path11}: \u5E94\u4E3A\u6570\u7EC4`];
    if (schema.minItems !== void 0 && value.length < schema.minItems) fail4(`\u81F3\u5C11 ${schema.minItems} \u9879`);
    if (schema.maxItems !== void 0 && value.length > schema.maxItems) fail4(`\u81F3\u591A ${schema.maxItems} \u9879`);
    if (schema.items) value.forEach((v2, i) => errs.push(...validateArgs(schema.items, v2, `${path11}[${i}]`)));
  } else if (t === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return [`${path11}: \u5E94\u4E3A\u5BF9\u8C61`];
    const obj = value;
    for (const k of schema.required ?? []) if (obj[k] === void 0) fail4(`\u7F3A\u5C11\u5FC5\u586B\u5B57\u6BB5 ${k}`);
    for (const [k, v2] of Object.entries(obj)) {
      const sub = schema.properties?.[k];
      if (v2 === void 0) continue;
      if (sub) errs.push(...validateArgs(sub, v2, `${path11}.${k}`));
      else if (schema.additionalProperties === false) fail4(`\u672A\u77E5\u5B57\u6BB5 ${k}`);
    }
  }
  if (schema.enum && !schema.enum.includes(value)) fail4(`\u53D6\u503C\u5FC5\u987B\u662F ${schema.enum.join(" | ")}`);
  return errs;
}

// packages/engine/src/errors.ts
var KataGoError = class extends Error {
  code;
  detail;
  constructor(code2, message, detail) {
    super(message);
    this.name = "KataGoError";
    this.code = code2;
    this.detail = detail;
  }
};
var isCancelled = (e) => e instanceof KataGoError && (e.code === "CANCELLED" || e.code === "SUPERSEDED");

// packages/engine/src/engine.ts
import { EventEmitter as EventEmitter2 } from "node:events";

// packages/engine/src/config.ts
import { access } from "node:fs/promises";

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
function index(s) {
  return new Map(s.line.filter((x) => x.evaluation).map((x) => [x.id, x.evaluationRev]));
}
function same(a, b) {
  return a.bootId === b.bootId && a.docEpoch === b.docEpoch && a.treeRev === b.treeRev;
}
function project(p, base) {
  const s = p.snapshot ?? p.snapshotWithoutTree;
  if (!base.enabled || !s || !same(base.stamp, p.stamp) || s.version !== p.stamp.rev || p.snapshot && !linear(s) || s.line.length > 512) return p;
  const { tree, evaluation, line, ...board } = s;
  const ops = [];
  const rows = line.map(({ evaluation: value, evaluationRev: version, ...row }) => {
    const prior = base.index.get(row.id) ?? 0;
    if (value && version !== prior) ops.push({ op: "put", nodeId: row.id, prior, version, value });
    else if (!value && prior) ops.push({ op: version ? "invalidate" : "delete", nodeId: row.id, prior, version: version ?? s.version });
    return row;
  });
  const { snapshot, snapshotWithoutTree, ...other } = p;
  return { ...other, snapshot: { ...board, line: rows }, evalPatch: { baseRev: base.stamp.rev, token: base.token, ops } };
}
var EvalSender = class {
  constructor(journal, host) {
    this.journal = journal;
    host.subscribe((e) => {
      if (e.type === "snapshot") return;
      try {
        this.notices.set(e, journal.append(e));
      } catch {
        this.failed = true;
      }
    });
  }
  sessions = /* @__PURE__ */ new Map();
  notices = /* @__PURE__ */ new WeakMap();
  failed = false;
  session(id) {
    const s = this.sessions.get(id);
    if (!s || Date.now() - s.touched > 12e4) {
      this.sessions.delete(id);
      return;
    }
    s.touched = Date.now();
    return s;
  }
  accept(s, token) {
    if (s.sent && s.sent.token === token) {
      s.ack = s.sent;
      s.sent = void 0;
    }
    return s.ack?.token === token ? s.ack : void 0;
  }
  async sign(body, id, head) {
    return { ...body, delta: { sid: id, head, token: await digest([id, head, body]) } };
  }
  async get(q, host, timeout) {
    const id = q.get("ed");
    if (q.has("receipt")) return this.sign({ receipt: this.journal.read(JSON.stringify([id, q.get("receipt")])) }, id, 0);
    if (this.failed) throw Error("Outbox unavailable");
    const session = this.session(id);
    if (!session) return { reset: true };
    if (q.has("notice")) {
      const n = Number(q.get("notice"));
      check(safe(n) && n > 0);
      return this.sign({ notice: this.journal.get(n) }, id, n);
    }
    const a = this.accept(session, q.get("ack") ?? "");
    if (!a || a.seq !== Number(q.get("since")) || a.stamp.bootId !== q.get("boot") || host.streamBoot !== a.stamp.bootId) return { reset: true };
    const event = await host.waitForEvent(a.seq, timeout);
    if (!event) return { events: [], bootId: host.streamBoot };
    if (event.seq !== a.seq + 1 || event.bootId !== a.stamp.bootId || session.ack !== a) return { reset: true };
    const p = event.type === "snapshot" ? event.payload : void 0;
    const enabled = p ? !!p.snapshot && linear(p.snapshot) : a.enabled;
    const wire = p ? { ...event, payload: project(p, a) } : event;
    const h = p ? 0 : this.notices.get(event);
    if (h === void 0 || this.failed) throw Error("Missing notification");
    const r = await this.sign({ events: [wire], bootId: host.streamBoot }, id, h);
    if (session.ack !== a) return { reset: true };
    session.sent = { enabled, seq: event.seq, token: r.delta.token, stamp: p?.stamp ?? a.stamp, index: p ? enabled ? index(p.snapshot) : /* @__PURE__ */ new Map() : a.index };
    return r;
  }
  valid(id) {
    return typeof id === "string" && !!this.session(id) && !this.failed;
  }
  original(args, type) {
    const { ed, ack, ...payload } = args;
    const session = this.session(String(ed));
    if (type === "navigate" && (!session || !this.accept(session, String(ack))?.enabled)) {
      delete payload.knownTreeRev;
    }
    return payload;
  }
  hasReceipt(id, requestId) {
    return !!this.journal.read(JSON.stringify([id, requestId]));
  }
  async reply(type, requestId, args, r, memoryNavigation = false) {
    const p = r.payload;
    if (this.failed) throw Error("Outbox unavailable");
    if (type === "sync" && args?.evalDelta === 1 && r.ok && p?.snapshot && safe(p.seq)) {
      const id2 = crypto.randomUUID();
      const msg = await this.sign(r, id2, this.journal.head());
      const enabled = linear(p.snapshot);
      if (this.sessions.size >= 8) this.sessions.delete(this.sessions.keys().next().value);
      this.sessions.set(id2, { sent: { enabled, stamp: p.stamp, seq: p.seq, index: enabled ? index(p.snapshot) : /* @__PURE__ */ new Map(), token: msg.delta.token }, touched: Date.now() });
      return msg;
    }
    const id = args?.ed;
    if (typeof id !== "string") return r;
    const s = this.session(id);
    const receipt = { requestId, ok: r.ok, error: r.error?.code, stamp: p?.stamp, type };
    if (!memoryNavigation && r.error?.code !== "DUPLICATE_REQUEST" && !this.hasReceipt(id, requestId)) {
      try {
        this.journal.put(JSON.stringify([id, requestId]), receipt);
      } catch {
        this.failed = true;
        throw Error("Outbox unavailable");
      }
    }
    const a = s && this.accept(s, String(args.ack));
    if (type === "navigate" && a?.enabled && r.ok && p.snapshotWithoutTree) {
      return this.sign({ ...r, payload: project(p, a) }, id, 0);
    }
    return this.sign(r, id, 0);
  }
};

// packages/dsh-adapter/src/rpc.ts
function ok(requestId, payload) {
  return payload === void 0 ? { requestId, ok: true } : { requestId, ok: true, payload };
}
function fail2(requestId, code2, message, details) {
  return { requestId, ok: false, error: details === void 0 ? { code: code2, message } : { code: code2, message, details } };
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
function createNodeHttpHandler(host, options = {}) {
  const path11 = options.path ?? "/api/go-rpc";
  const delta = options.evalDelta ? new EvalSender(options.evalDelta, host) : void 0;
  const localSubject = delta && !options.navigationSubject ? crypto.randomUUID() : void 0;
  const pollTimeoutMs = options.pollTimeoutMs ?? 25e3;
  const maxBodyBytes = options.maxBodyBytes ?? 1e6;
  const sendJson = (res, status, body) => {
    const text = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(text);
  };
  return async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== path11) return false;
    if (req.method === "GET") {
      if (delta && url.searchParams.has("ed")) {
        try {
          sendJson(res, 200, await delta.get(url.searchParams, host, pollTimeoutMs));
        } catch {
          sendJson(res, 503, { reset: true });
        }
        return true;
      }
      const since = Number(url.searchParams.get("since") ?? "0");
      const boot = url.searchParams.get("boot");
      const event = boot && host.streamBoot && boot !== host.streamBoot ? null : await host.waitForEvent(Number.isFinite(since) ? since : 0, pollTimeoutMs);
      let wire = event;
      const hint = url.searchParams.get("tree1");
      if (hint && boot && boot === host.streamBoot && event?.type === "snapshot" && event.bootId === boot) {
        const p = event.payload;
        const stamp = p?.stamp;
        if (stamp?.bootId === boot && stamp.docEpoch === event.docEpoch && Number.isSafeInteger(stamp.treeRev) && hint === `${stamp.docEpoch}.${stamp.treeRev}` && p.snapshot?.tree && p.snapshot.version === stamp.rev) {
          const { tree, ...snapshot } = p.snapshot;
          wire = { ...event, payload: { ...p, snapshot, treeRef: 1 } };
        }
      }
      sendJson(res, 200, { ...boot && host.streamBoot ? { bootId: host.streamBoot } : {}, events: wire ? [wire] : [] });
      return true;
    }
    if (req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req, maxBodyBytes));
        if (typeof body?.requestId !== "string" || typeof body?.type !== "string") {
          sendJson(res, 400, fail2(String(body?.requestId ?? ""), "BAD_REQUEST", "requestId/type \u5FC5\u586B"));
          return true;
        }
        const ed = body.payload?.ed;
        const lookup = body.type === "navigationReceipt";
        const command = body.type === "navigate";
        const requested = command && body.payload?.reliableNav === 1;
        if (body.type === "navigationAck") {
          const subject = options.navigationSubject?.(req);
          if (!subject || !host.navigationCommand) {
            sendJson(res, 403, fail2(body.requestId, "FORBIDDEN", "\u7F3A\u5C11\u8C03\u7528\u4E3B\u4F53"));
            return true;
          }
          sendJson(res, 200, await host.navigationCommand(subject, body));
          return true;
        }
        if (lookup || requested || command && delta && typeof ed === "string") {
          const subject = options.navigationSubject ? options.navigationSubject(req) : localSubject;
          if (!host.navigationCommand) {
            sendJson(res, 400, fail2(body.requestId, "UNSUPPORTED", "\u5BFC\u822A\u56DE\u6267\u4E0D\u53EF\u7528"));
            return true;
          }
          if (!subject) {
            sendJson(res, 403, fail2(body.requestId, "FORBIDDEN", "\u7F3A\u5C11\u8C03\u7528\u4E3B\u4F53"));
            return true;
          }
          if (!lookup && delta && ed !== void 0 && !delta.valid(ed)) {
            sendJson(res, 409, fail2(body.requestId, "STALE_CONNECTION", "\u8FDE\u63A5\u5DF2\u66F4\u65B0"));
            return true;
          }
          const result = await host.navigationCommand(subject, body);
          const receipt = lookup ? result.payload : result.navigationReceipt;
          const historical = result.payload;
          const reply2 = result.ok && receipt && (lookup || historical?.replay || historical?.superseded) ? { ...result, navigationVersion: { rev: receipt.rev, treeRev: receipt.treeRev } } : result;
          sendJson(res, 200, !lookup && delta && typeof ed === "string" ? await delta.reply(body.type, body.requestId, body.payload, reply2, true) : reply2);
          return true;
        }
        if (delta && ed !== void 0 && !delta.valid(ed)) {
          sendJson(res, 409, fail2(body.requestId, "STALE_CONNECTION", "\u8FDE\u63A5\u5DF2\u66F4\u65B0"));
          return true;
        }
        if (delta && typeof ed === "string" && delta.hasReceipt(ed, body.requestId)) {
          sendJson(res, 409, fail2(body.requestId, "DUPLICATE_REQUEST", "\u8BF7\u6838\u5BF9\u539F\u547D\u4EE4\u56DE\u6267"));
          return true;
        }
        const reply = await host.handle(delta && typeof ed === "string" ? { ...body, payload: delta.original(body.payload, body.type) } : body);
        sendJson(res, 200, delta ? await delta.reply(body.type, body.requestId, body.payload, reply) : reply);
      } catch (error) {
        sendJson(res, 400, fail2("", "BAD_REQUEST", error.message));
      }
      return true;
    }
    res.statusCode = 405;
    res.end();
    return true;
  };
}

// packages/dsh-adapter/src/index.ts
function getLogger(ctx, name5) {
  const made = typeof ctx.logger === "function" ? ctx.logger(name5) : void 0;
  if (made) return made;
  const p = `[${name5}]`;
  return {
    debug: () => {
    },
    info: (...a) => console.log(p, ...a),
    warn: (...a) => console.warn(p, ...a),
    error: (...a) => console.error(p, ...a)
  };
}
function provideService(ctx, name5, service, dispose) {
  let release;
  try {
    ctx.provide?.(name5);
  } catch {
  }
  if (typeof ctx.set === "function") release = ctx.set(name5, service);
  else ctx[name5] = service;
  let disposed = false;
  const runDispose = async () => {
    if (disposed) return;
    disposed = true;
    try {
      await dispose?.();
    } finally {
      if (typeof release === "function") release();
      else if (typeof ctx.set !== "function") delete ctx[name5];
    }
  };
  let effectInstalled = false;
  try {
    if (typeof ctx.effect === "function") {
      ctx.effect(() => () => {
        void runDispose();
      });
      effectInstalled = true;
    }
  } catch {
  }
  ctx.on?.("dispose", () => runDispose());
  if (!effectInstalled && typeof ctx.on !== "function") {
    console.warn(`[provideService] ${name5}: \u5BBF\u4E3B\u6CA1\u6709 effect/dispose\uFF0C\u65E0\u6CD5\u81EA\u52A8\u6E05\u7406`);
  }
}
function mergeConfig(defaults, patch) {
  const out = { ...defaults };
  for (const [k, v2] of Object.entries(patch ?? {})) if (k in defaults && v2 !== void 0) out[k] = v2;
  return out;
}

// packages/engine/src/config.ts
var DEFAULT_KATAGO_CONFIG = {
  executable: "katago",
  modelPath: "",
  configPath: "",
  prefixArgs: [],
  extraArgs: [],
  overrides: {},
  // 显式列出可选键：mergeConfig 只接受 defaults 中存在的键，否则 cwd/env 会被静默丢弃
  cwd: void 0,
  env: void 0,
  reportAs: "BLACK",
  startupTimeoutMs: 18e4,
  // 首次启动可能要做 OpenCL/CUDA 调优
  gracefulStopMs: 3e3,
  healthCheckIntervalMs: 15e3,
  healthTimeoutMs: 5e3,
  maxRestarts: 3,
  restartWindowMs: 6e4,
  restartBackoffMs: 500,
  maxInFlight: 4,
  maxAttempts: 2,
  defaultMaxVisits: 200,
  defaultPVLen: 15,
  rules: void 0
};
function resolveConfig(patch) {
  return mergeConfig(DEFAULT_KATAGO_CONFIG, patch);
}
function buildArgs(cfg) {
  const overrides = { ...cfg.overrides, reportAnalysisWinratesAs: cfg.reportAs };
  const o = Object.entries(overrides).map(([k, v2]) => `${k}=${v2}`).join(",");
  return [...cfg.prefixArgs, "analysis", "-config", cfg.configPath, "-model", cfg.modelPath, "-override-config", o, ...cfg.extraArgs];
}
async function validateConfig(cfg) {
  const problems = [];
  const need = async (label, p) => {
    if (!p) {
      problems.push(`${label} \u672A\u914D\u7F6E`);
      return;
    }
    try {
      await access(p);
    } catch {
      problems.push(`${label} \u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u8BFB: ${p}`);
    }
  };
  await need("modelPath\uFF08\u6A21\u578B\u6743\u91CD .bin.gz\uFF09", cfg.modelPath);
  await need("configPath\uFF08analysis.cfg\uFF09", cfg.configPath);
  if (/[\\/]/.test(cfg.executable)) await need("executable", cfg.executable);
  if (cfg.maxInFlight < 1) problems.push("maxInFlight \u5FC5\u987B >= 1");
  if (cfg.rules) {
    try {
      toKataGoRules(cfg.rules);
    } catch (e) {
      problems.push(`rules \u914D\u7F6E\u4E0D\u53D7\u652F\u6301\uFF1A${e.message}`);
    }
  }
  return problems;
}
var KATAGO_CONFIG_SCHEMA = {
  type: "object",
  properties: {
    executable: { type: "string", description: "katago \u53EF\u6267\u884C\u6587\u4EF6\u8DEF\u5F84\u6216\u547D\u4EE4\u540D", default: "katago" },
    modelPath: { type: "string", description: "\u6A21\u578B\u6743\u91CD .bin.gz \u8DEF\u5F84" },
    configPath: { type: "string", description: "analysis.cfg \u8DEF\u5F84" },
    prefixArgs: { type: "array", items: { type: "string" } },
    extraArgs: { type: "array", items: { type: "string" } },
    overrides: { type: "object", description: "-override-config \u952E\u503C\uFF0C\u5982 numSearchThreads" },
    reportAs: { enum: ["BLACK", "WHITE", "SIDETOMOVE"], default: "BLACK" },
    startupTimeoutMs: { type: "integer", minimum: 1e3, default: 18e4 },
    healthCheckIntervalMs: { type: "integer", minimum: 0, default: 15e3 },
    maxRestarts: { type: "integer", minimum: 0, default: 3 },
    maxInFlight: { type: "integer", minimum: 1, default: 4 },
    defaultMaxVisits: { type: "integer", minimum: 1, default: 200 },
    autoStart: { type: "boolean", default: true, description: "\u63D2\u4EF6\u52A0\u8F7D\u65F6\u81EA\u52A8\u542F\u52A8\u5F15\u64CE" },
    rules: {
      type: "object",
      description: "\u53EF\u9009\u7684\u7ED3\u6784\u5316\u9ED8\u8BA4\u89C4\u5219\uFF1B\u5FC5\u987B\u80FD\u7CBE\u786E\u6620\u5C04\u5230 KataGo\uFF08chinese / japanese / tromp-taylor\uFF09",
      properties: {
        scoring: { enum: ["area", "territory"] },
        ko: { enum: ["simple", "positional", "situational"] },
        suicide: { type: "boolean" },
        komi: { type: "number" }
      },
      required: ["scoring", "ko", "suicide", "komi"]
    }
  },
  required: ["modelPath", "configPath"]
};

// packages/engine/src/process.ts
import { spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { StringDecoder } from "node:string_decoder";
var LineSplitter = class {
  buf = "";
  dec = new StringDecoder("utf8");
  push(chunk) {
    this.buf += typeof chunk === "string" ? chunk : this.dec.write(chunk);
    const parts = this.buf.split("\n");
    this.buf = parts.pop() ?? "";
    return parts.map((l) => l.endsWith("\r") ? l.slice(0, -1) : l).filter((l) => l.length > 0);
  }
  flush() {
    const rest = (this.buf + this.dec.end()).trim();
    this.buf = "";
    return rest ? [rest] : [];
  }
};
var liveChildren = /* @__PURE__ */ new Set();
var signalGuardInstalled = false;
function ensureSignalGuard() {
  if (signalGuardInstalled) return;
  signalGuardInstalled = true;
  const signals = process.platform === "win32" ? ["SIGINT", "SIGTERM", "SIGBREAK"] : ["SIGINT", "SIGTERM"];
  for (const signal of signals) {
    if (process.listenerCount(signal) > 0) continue;
    process.once(signal, () => {
      for (const child of liveChildren) {
        try {
          child.kill("SIGKILL");
        } catch {
        }
      }
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  }
}
var KataGoProcess = class extends EventEmitter {
  constructor(opts, spawnFn = nodeSpawn) {
    super();
    this.opts = opts;
    this.spawnFn = spawnFn;
  }
  child = null;
  exited = false;
  tail = [];
  exitHook = null;
  get pid() {
    return this.child?.pid;
  }
  get hasExited() {
    return this.exited;
  }
  stderrTail(n = 30) {
    return this.tail.slice(-n);
  }
  start() {
    const child = this.spawnFn(this.opts.executable, this.opts.args, {
      cwd: this.opts.cwd,
      env: { ...process.env, ...this.opts.env },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    this.child = child;
    ensureSignalGuard();
    liveChildren.add(child);
    const forgetChild = () => {
      liveChildren.delete(child);
    };
    child.once("close", forgetChild);
    this.exitHook = () => {
      try {
        child.kill("SIGKILL");
      } catch {
      }
    };
    process.once("exit", this.exitHook);
    const out = new LineSplitter(), err = new LineSplitter();
    child.stdout.on("data", (d) => {
      for (const l of out.push(d)) this.emit("line", l);
    });
    child.stderr.on("data", (d) => {
      for (const l of err.push(d)) {
        this.tail.push(l);
        if (this.tail.length > 200) this.tail.shift();
        this.emit("stderr", l);
        if (/ready to begin handling requests/i.test(l)) this.emit("ready");
      }
    });
    child.stdin.on("error", (e) => this.emit("error", e));
    child.on("error", (e) => {
      this.emit("error", e);
      if (e.code === "ENOENT" || e.code === "EACCES") this.markExited({ code: -1, signal: null });
    });
    child.on("close", (code2, signal) => {
      for (const l of out.flush()) this.emit("line", l);
      for (const l of err.flush()) {
        this.tail.push(l);
        this.emit("stderr", l);
      }
      this.markExited({ code: code2, signal });
    });
  }
  markExited(info) {
    if (this.exited) return;
    if (this.child) liveChildren.delete(this.child);
    this.exited = true;
    if (this.exitHook) {
      process.off("exit", this.exitHook);
      this.exitHook = null;
    }
    this.emit("exit", info);
  }
  /**
   * 写入一行（自动补 \n）。
   * 返回 false 只代表“进程不可写/写入抛错”；stdin.write 返回的 false
   * 是 Node 的背压信号（数据已被接受、只是缓冲），不能当成未写入回滚重发。
   */
  write(line) {
    const c = this.child;
    if (!c || this.exited || !c.stdin.writable) return false;
    try {
      c.stdin.write(line.endsWith("\n") ? line : line + "\n");
      return true;
    } catch {
      return false;
    }
  }
  kill(signal = "SIGKILL") {
    try {
      this.child?.kill(signal);
    } catch {
    }
  }
  /** 优雅退出：关闭 stdin → 等待 → SIGTERM → SIGKILL */
  async stop(graceMs) {
    const child = this.child;
    if (!child || this.exited) return;
    const gone = new Promise((res) => this.once("exit", () => res(true)));
    const waitFor = (ms) => Promise.race([gone, new Promise((r) => setTimeout(() => r(false), ms).unref())]);
    try {
      child.stdin.end();
    } catch {
    }
    if (await waitFor(graceMs)) return;
    this.kill("SIGTERM");
    if (await waitFor(2e3)) return;
    this.kill("SIGKILL");
    await waitFor(2e3);
  }
};

// packages/engine/src/protocol.ts
function buildQuery(id, spec, turns, p) {
  const seen = /* @__PURE__ */ new Set();
  for (const t of turns) {
    if (!Number.isInteger(t) || t < 0 || t > spec.moves.length) throw new KataGoError("CONFIG", `turn ${t} out of range 0..${spec.moves.length}`);
    if (seen.has(t)) throw new KataGoError("CONFIG", `duplicate turn ${t}`);
    seen.add(t);
  }
  let rules;
  try {
    rules = normalizeRules(spec.rules);
  } catch (e) {
    throw new KataGoError("CONFIG", e.message);
  }
  const body = {
    id,
    rules,
    komi: spec.komi,
    boardXSize: spec.size.w,
    boardYSize: spec.size.h,
    initialStones: spec.initialStones.map((s) => [s.color, pointToGtp(s.point, spec.size)]),
    initialPlayer: spec.initialPlayer,
    moves: spec.moves.map((m) => [m.color, pointToGtp(m.point, spec.size)]),
    analyzeTurns: turns
  };
  const opt = [
    ["maxVisits", p.maxVisits],
    ["includeOwnership", p.includeOwnership],
    ["analysisPVLen", p.analysisPVLen],
    ["priority", p.priority],
    ["reportDuringSearchEvery", p.reportDuringSearchEvery],
    ["overrideSettings", p.overrideSettings]
  ];
  for (const [k, v2] of opt) if (v2 !== void 0) body[k] = v2;
  if (p.allowMoves && p.allowMoves.length > 0) {
    const seen2 = /* @__PURE__ */ new Set();
    body.allowMoves = p.allowMoves.map((a) => {
      if (seen2.has(a.player)) throw new KataGoError("CONFIG", `allowMoves only allows one entry per player (${a.player})`);
      seen2.add(a.player);
      if (a.moves.length === 0) throw new KataGoError("CONFIG", "allowMoves entry must have at least one move");
      if (a.untilDepth !== void 0 && (!Number.isInteger(a.untilDepth) || a.untilDepth < 1)) {
        throw new KataGoError("CONFIG", `invalid allowMoves untilDepth: ${a.untilDepth}`);
      }
      return {
        player: a.player,
        moves: a.moves.map((m) => pointToGtp(m, spec.size)),
        untilDepth: a.untilDepth ?? 1
      };
    });
  }
  return body;
}
var isObj2 = (v2) => typeof v2 === "object" && v2 !== null && !Array.isArray(v2);
function parseLine(line) {
  let obj;
  try {
    obj = JSON.parse(line);
  } catch {
    return { kind: "invalid", line };
  }
  if (!isObj2(obj)) return { kind: "invalid", line };
  const id = typeof obj.id === "string" ? obj.id : void 0;
  if (typeof obj.error === "string") return { kind: "error", id, message: obj.error, field: typeof obj.field === "string" ? obj.field : void 0 };
  if (typeof obj.warning === "string") return { kind: "warning", id, message: obj.warning, field: typeof obj.field === "string" ? obj.field : void 0 };
  if (id !== void 0 && ("moveInfos" in obj || "rootInfo" in obj)) return { kind: "analysis", id, raw: obj };
  if (id !== void 0 && typeof obj.action === "string") return { kind: "action", id, action: obj.action, payload: obj };
  return { kind: "invalid", line };
}
function num2(v2, what) {
  if (typeof v2 !== "number" || !Number.isFinite(v2)) throw new KataGoError("PROTOCOL", `field ${what} is not a finite number`, v2);
  return v2;
}
function normalizeAnalysis(raw, spec, reportAs, topN, source = {}) {
  const root = raw.rootInfo;
  if (!isObj2(root)) throw new KataGoError("PROTOCOL", "response has no rootInfo");
  const turn = num2(raw.turnNumber, "turnNumber");
  if (turn < 0 || turn > spec.moves.length) throw new KataGoError("PROTOCOL", `turnNumber ${turn} out of range`);
  const toPlay = toPlayAt(spec, turn);
  const reporter = root.currentPlayer === "B" || root.currentPlayer === "W" ? root.currentPlayer : toPlay;
  const sign2 = reportAs === "BLACK" ? 1 : reportAs === "WHITE" ? -1 : reporter === "B" ? 1 : -1;
  const wr = (w) => sign2 > 0 ? w : 1 - w;
  if (!Array.isArray(raw.moveInfos)) throw new KataGoError("PROTOCOL", "response has no moveInfos");
  const candidates = [];
  for (const mi of raw.moveInfos) {
    if (!isObj2(mi) || typeof mi.move !== "string") throw new KataGoError("PROTOCOL", "bad moveInfo entry", mi);
    const move = gtpToPoint(mi.move, spec.size);
    if (move === void 0) throw new KataGoError("PROTOCOL", `bad move coordinate ${mi.move}`);
    const pv = [];
    for (const m of Array.isArray(mi.pv) ? mi.pv : []) {
      const p = typeof m === "string" ? gtpToPoint(m, spec.size) : void 0;
      if (p === void 0) break;
      pv.push(p);
    }
    if (pv.length === 0) pv.push(move);
    candidates.push({
      move,
      gtp: pointToGtp(move, spec.size),
      order: typeof mi.order === "number" ? mi.order : candidates.length,
      visits: num2(mi.visits, "visits"),
      winrate: wr(num2(mi.winrate, "winrate")),
      scoreLead: sign2 * num2(mi.scoreLead, "scoreLead"),
      prior: typeof mi.prior === "number" ? mi.prior : 0,
      lcb: typeof mi.lcb === "number" ? sign2 > 0 ? mi.lcb : 1 - mi.lcb : void 0,
      pv
    });
  }
  candidates.sort((a, b) => a.order - b.order);
  let ownership;
  if (Array.isArray(raw.ownership) && raw.ownership.length === spec.size.w * spec.size.h && raw.ownership.every((x) => typeof x === "number")) {
    ownership = raw.ownership.map((o) => sign2 * o);
  }
  const isFinal = raw.isDuringSearch !== true;
  const visits = typeof root.visits === "number" ? root.visits : Math.max(0, ...candidates.map((c) => c.visits));
  const metadata = {
    perspective: "BLACK",
    scoreUnit: "points",
    winrateUnit: "fraction",
    rules: normalizeRules(spec.rules),
    komi: spec.komi,
    isFinal,
    visits,
    analyzedAt: source.analyzedAt ?? Date.now()
  };
  if (source.engineVersion !== void 0 && source.engineVersion !== "") metadata.engineVersion = source.engineVersion;
  if (source.modelId !== void 0 && source.modelId !== "") metadata.modelId = source.modelId;
  return {
    turn,
    toPlay,
    visits,
    winrate: wr(num2(root.winrate, "rootInfo.winrate")),
    scoreLead: sign2 * num2(root.scoreLead, "rootInfo.scoreLead"),
    candidates: topN !== void 0 ? candidates.slice(0, Math.max(0, topN)) : candidates,
    ownership,
    isFinal,
    size: spec.size,
    metadata
  };
}

// packages/engine/src/engine.ts
var KataGoEngine = class extends EventEmitter2 {
  constructor(config = {}, spawnFn) {
    super();
    this.spawnFn = spawnFn;
    this.config = resolveConfig(config);
  }
  config;
  _state = "stopped";
  proc = null;
  seq = 0;
  generation = 0;
  launching = false;
  all = /* @__PURE__ */ new Set();
  pending = [];
  inflight = /* @__PURE__ */ new Map();
  waiters = /* @__PURE__ */ new Map();
  restartTimes = [];
  healthTimer = null;
  healthFails = 0;
  /** query_version 真实返回的引擎版本；未知时保持空字符串，不伪造 */
  engineVersion = "";
  startPromise = null;
  stopPromise = null;
  restartTimer = null;
  stats = { sent: 0, completed: 0, cancelled: 0, restarts: 0 };
  on(event, listener) {
    return super.on(event, listener);
  }
  emit(event, ...args) {
    return super.emit(event, ...args);
  }
  get state() {
    return this._state;
  }
  get pid() {
    return this.proc?.pid;
  }
  get queue() {
    return { pending: this.pending.length, inFlight: this.inflight.size, delayed: [...this.all].filter((r) => r.state === "delayed").length };
  }
  setState(s) {
    if (s === this._state) return;
    const prev = this._state;
    this._state = s;
    this.emit("state", s, prev);
  }
  log(level, msg) {
    this.emit("log", level, msg);
  }
  /* ───────────── 生命周期 ───────────── */
  start() {
    return this.startInternal(true);
  }
  /**
   * 唯一启动入口。同一时刻只有一个 startPromise；
   * generation 在 stop/手动 start 时递增，旧的启动任务完成后不得再改写状态。
   */
  startInternal(resetRestartWindow) {
    if (this.startPromise) return this.startPromise;
    if (this._state === "ready") return Promise.resolve();
    if (this._state !== "stopped" && this._state !== "failed" && this._state !== "restarting") {
      return Promise.reject(new KataGoError("ENGINE_NOT_READY", `cannot start from state ${this._state}`));
    }
    this.clearRestartTimer();
    const gen = ++this.generation;
    if (resetRestartWindow) this.restartTimes = [];
    this.setState("starting");
    let promise;
    promise = this.launch().then(
      () => {
        if (gen !== this.generation) throw new KataGoError("STOPPED", "engine stopped during startup");
        this.onReady();
      },
      (e) => {
        if (gen === this.generation) {
          this.setState("failed");
          this.rejectAll(e);
        }
        throw e;
      }
    ).finally(() => {
      if (this.startPromise === promise) this.startPromise = null;
    });
    this.startPromise = promise;
    return promise;
  }
  onReady() {
    this.healthFails = 0;
    this.setState("ready");
    this.startHealth();
    this.pump();
  }
  /** 启动子进程并等待就绪（stderr 就绪标记，或对 query_version 探针的应答） */
  launch() {
    const proc = new KataGoProcess({
      executable: this.config.executable,
      args: buildArgs(this.config),
      cwd: this.config.cwd,
      env: this.config.env
    }, this.spawnFn);
    this.proc = proc;
    this.launching = true;
    proc.on("line", (l) => this.onLine(proc, l));
    proc.on("stderr", (l) => this.emit("stderr", l));
    proc.on("error", (e) => this.log("warn", `process error: ${e.message}`));
    proc.on("exit", (info) => this.onExit(proc, info));
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        this.launching = false;
        clearTimeout(timer);
        if (err) {
          proc.kill();
          if (this.proc === proc) this.proc = null;
          reject(err);
        } else resolve();
      };
      const timer = setTimeout(() => done(new KataGoError(
        "START_FAILED",
        `KataGo \u672A\u5728 ${this.config.startupTimeoutMs}ms \u5185\u5C31\u7EEA`,
        { stderr: proc.stderrTail() }
      )), this.config.startupTimeoutMs);
      proc.once("ready", () => done());
      proc.once("probe", () => done());
      proc.once("exit", (info) => done(new KataGoError(
        "START_FAILED",
        `KataGo \u542F\u52A8\u9636\u6BB5\u9000\u51FA (code=${info.code}, signal=${info.signal})
${proc.stderrTail(10).join("\n")}`,
        { stderr: proc.stderrTail() }
      )));
      proc.once("error", (e) => {
        if (e.code === "ENOENT" || e.code === "EACCES") done(new KataGoError("START_FAILED", `\u65E0\u6CD5\u6267\u884C ${this.config.executable}: ${e.message}`));
      });
      try {
        proc.start();
        proc.write(JSON.stringify({ id: "ready-probe", action: "query_version" }));
      } catch (e) {
        done(new KataGoError("START_FAILED", String(e)));
      }
    });
  }
  stop() {
    if (this.stopPromise) return this.stopPromise;
    if (this._state === "stopped" && this.startPromise === null && this.proc === null) return Promise.resolve();
    const gen = ++this.generation;
    this.clearRestartTimer();
    this.setState("stopping");
    this.stopHealth();
    this.rejectAll(new KataGoError("STOPPED", "engine stopped"));
    const startP = this.startPromise;
    const proc = this.proc;
    this.proc = null;
    let wrapped;
    const run = (async () => {
      if (proc) await proc.stop(this.config.gracefulStopMs);
      if (startP) await startP.catch(() => void 0);
      if (gen === this.generation) this.setState("stopped");
    })();
    wrapped = run.finally(() => {
      if (this.stopPromise === wrapped) this.stopPromise = null;
    });
    this.stopPromise = wrapped;
    return wrapped;
  }
  /** Cordis 风格别名 */
  dispose() {
    return this.stop();
  }
  async restart() {
    await this.stop();
    await this.start();
  }
  rejectAll(err) {
    for (const rec of [...this.all]) this.finish(rec, err);
    for (const [id, w] of this.waiters) {
      clearTimeout(w.timer);
      w.reject(err);
      this.waiters.delete(id);
    }
  }
  onExit(proc, info) {
    if (proc !== this.proc || this.launching) return;
    this.proc = null;
    this.stopHealth();
    for (const [id, w] of this.waiters) {
      clearTimeout(w.timer);
      w.reject(new KataGoError("ENGINE_CRASHED", "engine exited"));
      this.waiters.delete(id);
    }
    const reason = `exit code=${info.code} signal=${info.signal}`;
    this.log("error", `KataGo \u610F\u5916\u9000\u51FA (${reason})
${proc.stderrTail(10).join("\n")}`);
    for (const rec of [...this.inflight.values()]) {
      this.inflight.delete(rec.id);
      if (rec.attempts < this.config.maxAttempts) {
        rec.results.clear();
        rec.state = "pending";
        this.enqueue(rec, false);
      } else this.finish(rec, new KataGoError("ENGINE_CRASHED", `KataGo \u5D29\u6E83\uFF0C\u67E5\u8BE2\u5DF2\u91CD\u8BD5 ${rec.attempts} \u6B21\u4ECD\u5931\u8D25 (${reason})`));
    }
    void this.scheduleRestart(reason);
  }
  scheduleRestart(reason) {
    const gen = this.generation;
    const now = Date.now();
    this.restartTimes = this.restartTimes.filter((t) => now - t < this.config.restartWindowMs);
    if (this.restartTimes.length >= this.config.maxRestarts) {
      this.setState("failed");
      this.rejectAll(new KataGoError("ENGINE_CRASHED", `KataGo \u5728 ${this.config.restartWindowMs}ms \u5185\u5D29\u6E83\u8FC7\u591A\uFF0C\u5DF2\u653E\u5F03\u81EA\u52A8\u91CD\u542F (${reason})`));
      return;
    }
    this.restartTimes.push(now);
    this.stats.restarts++;
    this.setState("restarting");
    this.emit("restart", this.stats.restarts, reason);
    this.clearRestartTimer();
    const delay = Math.min(this.config.restartBackoffMs * 2 ** (this.restartTimes.length - 1), 3e4);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (gen !== this.generation) return;
      this.startInternal(false).catch((e) => {
        if (this._state !== "failed") return;
        this.log("error", `\u91CD\u542F\u5931\u8D25: ${e.message}`);
        this.scheduleRestart(String(e.message));
      });
    }, delay);
  }
  clearRestartTimer() {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
  /* ───────────── 健康检查 ───────────── */
  async health(timeoutMs = this.config.healthTimeoutMs) {
    if (this._state !== "ready") throw new KataGoError("ENGINE_NOT_READY", `engine is ${this._state}`);
    const t0 = Date.now();
    const p = await this.action({ id: `h${++this.seq}`, action: "query_version" }, timeoutMs);
    const info = {
      version: String(p.version ?? ""),
      gitHash: String(p.git_hash ?? ""),
      latencyMs: Date.now() - t0,
      inFlight: this.inflight.size,
      pending: this.pending.length,
      restarts: this.stats.restarts
    };
    if (info.version !== "") this.engineVersion = info.version;
    return info;
  }
  action(body, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(body.id);
        reject(new KataGoError("TIMEOUT", `${body.action} timed out`));
      }, timeoutMs);
      this.waiters.set(body.id, { resolve, reject, timer });
      if (!this.proc?.write(JSON.stringify(body))) {
        clearTimeout(timer);
        this.waiters.delete(body.id);
        reject(new KataGoError("ENGINE_NOT_READY", "engine stdin not writable"));
      }
    });
  }
  startHealth() {
    this.stopHealth();
    const every = this.config.healthCheckIntervalMs;
    if (!every) return;
    this.healthTimer = setInterval(() => {
      if (this._state !== "ready") return;
      this.health().then(() => {
        this.healthFails = 0;
      }, () => {
        if (this._state !== "ready") return;
        if (++this.healthFails >= 2) {
          this.log("error", "\u8FDE\u7EED\u4E24\u6B21\u5065\u5EB7\u68C0\u67E5\u5931\u8D25\uFF0C\u5224\u5B9A\u5F15\u64CE\u5361\u6B7B\uFF0C\u5F3A\u5236\u91CD\u542F");
          this.healthFails = 0;
          this.proc?.kill();
        }
      });
    }, every);
    this.healthTimer.unref();
  }
  stopHealth() {
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.healthTimer = null;
  }
  /* ───────────── 请求队列 ───────────── */
  analyze(spec, opts = {}) {
    return this.submit(spec, [spec.moves.length], opts, opts).then((r) => r[0]);
  }
  analyzeTurns(spec, turns, opts = {}) {
    if (turns.length === 0) return Promise.resolve([]);
    return this.submit(spec, turns, opts, { onTurn: opts.onTurn });
  }
  submit(spec, turns, o, hooks) {
    return new Promise((resolve, reject) => {
      if (this._state === "stopped" || this._state === "stopping" || this._state === "failed")
        return reject(new KataGoError("ENGINE_NOT_READY", `engine is ${this._state}`));
      const ao = o;
      const params = {
        maxVisits: o.maxVisits ?? this.config.defaultMaxVisits,
        includeOwnership: o.includeOwnership,
        analysisPVLen: o.analysisPVLen ?? this.config.defaultPVLen,
        priority: o.priority,
        reportDuringSearchEvery: ao.reportDuringSearchEvery,
        overrideSettings: o.overrideSettings,
        allowMoves: o.allowMoves
      };
      try {
        buildQuery("probe", spec, turns, params);
      } catch (e) {
        return reject(e);
      }
      if (o.signal?.aborted) return reject(new KataGoError("CANCELLED", "aborted before start"));
      const seq = ++this.seq;
      const rec = {
        id: `q${seq}`,
        seq,
        spec,
        turns,
        params,
        topN: o.topN,
        priority: o.priority ?? 0,
        lane: o.lane,
        expected: turns.length,
        results: /* @__PURE__ */ new Map(),
        attempts: 0,
        state: "pending",
        resolve,
        reject,
        onPartial: hooks.onPartial,
        onTurn: hooks.onTurn,
        cleanups: []
      };
      if (o.signal) {
        const onAbort = () => this.cancel(rec, new KataGoError("CANCELLED", "aborted"));
        o.signal.addEventListener("abort", onAbort, { once: true });
        rec.cleanups.push(() => o.signal.removeEventListener("abort", onAbort));
      }
      if (o.timeoutMs) rec.timeoutTimer = setTimeout(() => this.cancel(rec, new KataGoError("TIMEOUT", `query exceeded ${o.timeoutMs}ms`)), o.timeoutMs);
      if (rec.lane) {
        for (const other of [...this.all]) if (other.lane === rec.lane) this.cancel(other, new KataGoError("SUPERSEDED", `superseded in lane ${rec.lane}`));
      }
      this.all.add(rec);
      const debounce = hooks.debounceMs ?? 0;
      if (debounce > 0) {
        rec.state = "delayed";
        rec.delayTimer = setTimeout(() => {
          if (rec.state === "delayed") {
            rec.state = "pending";
            this.enqueue(rec);
          }
        }, debounce);
      } else this.enqueue(rec);
    });
  }
  enqueue(rec, pump = true) {
    let i = this.pending.length;
    while (i > 0 && this.pending[i - 1].priority < rec.priority) i--;
    this.pending.splice(i, 0, rec);
    if (pump) this.pump();
  }
  pump() {
    if (this._state !== "ready" || !this.proc) return;
    while (this.inflight.size < this.config.maxInFlight && this.pending.length) {
      const rec = this.pending.shift();
      rec.state = "inflight";
      rec.attempts++;
      this.inflight.set(rec.id, rec);
      this.stats.sent++;
      let ok3 = false;
      try {
        ok3 = this.proc.write(JSON.stringify(buildQuery(rec.id, rec.spec, rec.turns, rec.params)));
      } catch (e) {
        this.finish(rec, e);
        continue;
      }
      if (!ok3) {
        this.inflight.delete(rec.id);
        rec.state = "pending";
        rec.attempts--;
        this.stats.sent--;
        this.pending.unshift(rec);
        return;
      }
    }
  }
  cancel(rec, err) {
    if (rec.state === "done") return;
    if (rec.state === "inflight") {
      this.proc?.write(JSON.stringify({ id: `t${++this.seq}`, action: "terminate", terminateId: rec.id }));
    }
    this.stats.cancelled++;
    this.finish(rec, err);
    this.pump();
  }
  finish(rec, err, value) {
    if (rec.state === "done") return;
    rec.state = "done";
    this.all.delete(rec);
    this.inflight.delete(rec.id);
    const i = this.pending.indexOf(rec);
    if (i >= 0) this.pending.splice(i, 1);
    clearTimeout(rec.delayTimer);
    clearTimeout(rec.timeoutTimer);
    for (const c of rec.cleanups) c();
    if (err !== void 0) rec.reject(err);
    else {
      this.stats.completed++;
      rec.resolve(value);
    }
  }
  /* ───────────── 响应路由 ───────────── */
  onLine(proc, line) {
    if (proc !== this.proc) return;
    const msg = parseLine(line);
    switch (msg.kind) {
      case "analysis": {
        const rec = this.inflight.get(msg.id);
        if (!rec) return;
        let ev;
        try {
          ev = normalizeAnalysis(msg.raw, rec.spec, this.config.reportAs, rec.topN, {
            engineVersion: this.engineVersion || void 0,
            modelId: this.config.modelPath ? this.config.modelPath.split(/[\\/]/).pop() : void 0
          });
          ev = validateEvaluation(ev, { boardSize: rec.spec.size });
        } catch (e) {
          this.cancelOnEngine(rec);
          this.finish(rec, e instanceof EvaluationValidationError ? new KataGoError("PROTOCOL", `invalid evaluation: ${e.message}`) : e);
          this.pump();
          return;
        }
        if (!ev.isFinal) {
          try {
            rec.onPartial?.(ev);
          } catch (e) {
            this.log("warn", `onPartial threw: ${String(e)}`);
          }
          return;
        }
        rec.results.set(ev.turn, ev);
        try {
          rec.onTurn?.(ev.turn, ev, rec.results.size, rec.expected);
        } catch (e) {
          this.log("warn", `onTurn threw: ${String(e)}`);
        }
        if (rec.results.size >= rec.expected) {
          const out = rec.turns.map((t) => rec.results.get(t));
          if (out.some((x) => !x)) this.finish(rec, new KataGoError("PROTOCOL", "engine answered for unexpected turns"));
          else this.finish(rec, void 0, out);
          this.pump();
        }
        return;
      }
      case "error": {
        const rec = msg.id ? this.inflight.get(msg.id) : void 0;
        if (rec) {
          this.finish(rec, new KataGoError("QUERY_ERROR", msg.message, { field: msg.field }));
          this.pump();
        } else this.log("warn", `engine error: ${msg.message}`);
        return;
      }
      case "warning":
        this.log("warn", `engine warning: ${msg.message}`);
        return;
      case "action": {
        if (msg.id === "ready-probe") {
          const version = msg.payload.version;
          if (typeof version === "string" && version !== "") this.engineVersion = version;
          proc.emit("probe");
          return;
        }
        const w = this.waiters.get(msg.id);
        if (w) {
          clearTimeout(w.timer);
          this.waiters.delete(msg.id);
          w.resolve(msg.payload);
        }
        return;
      }
      default:
        this.log("warn", `unparseable engine line: ${msg.line.slice(0, 200)}`);
    }
  }
  cancelOnEngine(rec) {
    this.proc?.write(JSON.stringify({ id: `t${++this.seq}`, action: "terminate", terminateId: rec.id }));
  }
};

// packages/engine/src/plugin.ts
var name = "gosoul-engine";
var Config = KATAGO_CONFIG_SCHEMA;
async function apply(ctx, config = {}) {
  const logger = getLogger(ctx, name);
  const full = mergeConfig({ ...DEFAULT_KATAGO_CONFIG, autoStart: true }, config);
  const engine = new KataGoEngine(full);
  engine.on("log", (level, msg) => logger[level](msg));
  engine.on("state", (s, prev) => logger.info(`state ${prev} -> ${s}`));
  provideService(ctx, "katago", engine, () => engine.stop());
  if (!full.autoStart) return;
  const problems = await validateConfig(full);
  if (problems.length) {
    logger.error(`\u914D\u7F6E\u4E0D\u5B8C\u6574\uFF0C\u672A\u81EA\u52A8\u542F\u52A8\uFF1A
- ${problems.join("\n- ")}`);
    return;
  }
  engine.start().catch((e) => logger.error(`\u542F\u52A8\u5931\u8D25: ${e.message}`));
}

// packages/coach/src/ascii.ts
function hoshi(size) {
  const table = { 19: [3, 9, 15], 13: [3, 6, 9] };
  const s = /* @__PURE__ */ new Set();
  if (size.w === 9 && size.h === 9) {
    for (const [x, y] of [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]]) s.add(`${x},${y}`);
    return s;
  }
  if (size.w !== size.h) return s;
  const pts = table[size.w] ?? [];
  for (const x of pts) for (const y of pts) s.add(`${x},${y}`);
  return s;
}
function boardAscii(board, size, lastMove, opts = {}) {
  let x0 = 0, x1 = size.w - 1, y0 = 0, y1 = size.h - 1;
  if (opts.center && opts.radius !== void 0) {
    x0 = Math.max(0, opts.center.x - opts.radius);
    x1 = Math.min(size.w - 1, opts.center.x + opts.radius);
    y0 = Math.max(0, opts.center.y - opts.radius);
    y1 = Math.min(size.h - 1, opts.center.y + opts.radius);
  }
  const stars = hoshi(size);
  const last = lastMove?.point;
  const head = "   " + Array.from({ length: x1 - x0 + 1 }, (_, i) => ` ${GTP_COLUMNS[x0 + i]} `).join("");
  const lines = [head];
  for (let y = y0; y <= y1; y++) {
    const label = String(size.h - y).padStart(2, " ");
    let row = "";
    for (let x = x0; x <= x1; x++) {
      const s = board[y][x];
      const ch = s === "B" ? "X" : s === "W" ? "O" : stars.has(`${x},${y}`) ? "+" : ".";
      row += last && last.x === x && last.y === y ? `[${ch}]` : ` ${ch} `;
    }
    lines.push(`${label} ${row} ${label}`);
  }
  lines.push(head);
  return lines.join("\n");
}
function stonesIn(board, size, center, radius) {
  const black = [], white = [];
  for (let y = Math.max(0, center.y - radius); y <= Math.min(size.h - 1, center.y + radius); y++)
    for (let x = Math.max(0, center.x - radius); x <= Math.min(size.w - 1, center.x + radius); x++) {
      const s = board[y][x];
      if (s) (s === "B" ? black : white).push(pointToGtp({ x, y }, size));
    }
  return { black, white };
}
function ownershipAscii(own, size) {
  const head = "   " + Array.from({ length: size.w }, (_, i) => ` ${GTP_COLUMNS[i]}`).join("");
  const lines = [head];
  for (let y = 0; y < size.h; y++) {
    let row = "";
    for (let x = 0; x < size.w; x++) {
      const o = own[y * size.w + x];
      row += " " + (o > 0.7 ? "X" : o > 0.3 ? "x" : o < -0.7 ? "O" : o < -0.3 ? "o" : ".");
    }
    lines.push(String(size.h - y).padStart(2, " ") + " " + row);
  }
  return lines.join("\n");
}
var ZONE_NAMES = [["\u5DE6\u4E0A\u89D2", "\u4E0A\u8FB9", "\u53F3\u4E0A\u89D2"], ["\u5DE6\u8FB9", "\u4E2D\u8179", "\u53F3\u8FB9"], ["\u5DE6\u4E0B\u89D2", "\u4E0B\u8FB9", "\u53F3\u4E0B\u89D2"]];
function summarizeOwnership(own, size) {
  const acc = Array.from({ length: 9 }, () => ({ sum: 0, n: 0, contested: 0 }));
  let b = 0, w = 0, u = 0, net = 0;
  for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w; x++) {
    const o = own[y * size.w + x];
    net += o;
    if (o > 0.3) b++;
    else if (o < -0.3) w++;
    else u++;
    const z = acc[Math.min(2, Math.floor(y * 3 / size.h)) * 3 + Math.min(2, Math.floor(x * 3 / size.w))];
    z.sum += o;
    z.n++;
    if (Math.abs(o) < 0.3) z.contested++;
  }
  const r13 = (v2) => Math.round(v2 * 10) / 10;
  return {
    blackPoints: b,
    whitePoints: w,
    undecidedPoints: u,
    netBlackPoints: r13(net),
    zones: acc.map((z, i) => ({
      zone: ZONE_NAMES[Math.floor(i / 3)][i % 3],
      blackNetPoints: r13(z.sum),
      contestedPct: Math.round(z.contested / Math.max(1, z.n) * 100)
    }))
  };
}

// packages/coach/src/review.ts
var THRESHOLDS = { inaccuracy: 1, mistake: 3, blunder: 6 };
var classify = (lossScore) => lossScore >= THRESHOLDS.blunder ? "blunder" : lossScore >= THRESHOLDS.mistake ? "mistake" : lossScore >= THRESHOLDS.inaccuracy ? "inaccuracy" : "ok";
var QUALITY_RULES = {
  winrateHigh: 0.1,
  winrateMedium: 0.04,
  scoreHigh: 5,
  scoreMedium: 3,
  rankHigh: 5,
  rankMedium: 3,
  bestGapHigh: 5,
  bestGapMedium: 2,
  territoryHigh: 8,
  territoryMedium: 2,
  territoryRadius: 3,
  territoryMinOwnership: 0.25
};
var sgn = (c) => c === "B" ? 1 : -1;
var moverWr = (c, blackWr) => c === "B" ? blackWr : 1 - blackWr;
var r1 = (v2) => Math.round(v2 * 10) / 10;
var pct = (v2) => Math.round(v2 * 1e3) / 10;
function candidateSignals(before, move, color) {
  const total = before.candidates.length;
  if (total === 0) return { total };
  const index2 = before.candidates.findIndex((c) => samePoint(c.move, move.point));
  if (index2 < 0) return { total };
  const rank = index2 + 1;
  const best = before.candidates[0];
  const played = before.candidates[index2];
  const bestGap = Math.max(0, sgn(color) * (best.scoreLead - played.scoreLead));
  return { rank, bestGap, total };
}
function territoryFlipNear(before, after, move) {
  const ob = before.ownership, oa = after.ownership;
  if (!ob || !oa || !move.point) return 0;
  const size = before.size;
  if (ob.length !== size.w * size.h || oa.length !== size.w * size.h) return 0;
  const radius = QUALITY_RULES.territoryRadius;
  let weight = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = move.point.x + dx, y = move.point.y + dy;
      if (x < 0 || y < 0 || x >= size.w || y >= size.h) continue;
      const i = y * size.w + x;
      const a = ob[i], b = oa[i];
      if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) >= QUALITY_RULES.territoryMinOwnership) {
        weight += Math.min(Math.abs(a), Math.abs(b));
      }
    }
  }
  return Math.round(weight * 100) / 100;
}
function buildQuality(lossScore, lossWinrate, decided, signals, leadFlipped, territoryFlip, hasCandidates) {
  const evidence = [];
  if (decided) evidence.push({ code: "decided", detail: "\u80DC\u8D1F\u5DF2\u5B9A\uFF0C\u76EE\u5DEE\u635F\u5931\u4E0D\u5F71\u54CD\u7ED3\u679C", value: 1 });
  if (lossScore >= THRESHOLDS.inaccuracy) {
    evidence.push({ code: "score-loss", detail: `\u76EE\u5DEE\u635F\u5931 ${r1(lossScore)} \u76EE`, value: r1(lossScore) });
  }
  if (lossWinrate >= 0.01) {
    evidence.push({ code: "winrate-loss", detail: `\u80DC\u7387\u4E0B\u964D ${pct(lossWinrate)}%`, value: lossWinrate });
  }
  if (signals.rank !== void 0 && signals.rank > 1) {
    evidence.push({ code: "candidate-rank", detail: `\u5B9E\u6218\u7740\u4E0D\u5728 AI \u9996\u9009\uFF08\u7B2C ${signals.rank} \u540D\uFF09`, value: signals.rank });
  }
  if (signals.bestGap !== void 0 && signals.bestGap >= QUALITY_RULES.bestGapMedium) {
    evidence.push({ code: "best-gap", detail: `\u4E0E AI \u6700\u4F73\u70B9\u76F8\u5DEE ${r1(signals.bestGap)} \u76EE`, value: r1(signals.bestGap) });
  }
  if (leadFlipped) evidence.push({ code: "lead-flip", detail: "\u80DC\u7387\u8DE8\u8FC7 50%\uFF08\u5148\u624B\u6743/\u80DC\u8D1F\u65B9\u5411\u8F6C\u6362\uFF09", value: 1 });
  if (territoryFlip >= 0.5) evidence.push({ code: "territory-flip", detail: `\u5C40\u90E8\u9886\u5730\u7FFB\u8F6C ${r1(territoryFlip)} \u70B9`, value: territoryFlip });
  if (!hasCandidates) evidence.push({ code: "missing-candidates", detail: "\u7F3A\u5C11\u5019\u9009\u70B9\u6570\u636E\uFF0C\u65E0\u6CD5\u5224\u65AD\u5019\u9009\u70B9\u5DEE\u5F02", value: 0 });
  let educationalImportance;
  if (decided) educationalImportance = "low";
  else if (!hasCandidates) educationalImportance = "unknown";
  else if (lossWinrate >= QUALITY_RULES.winrateHigh || (signals.bestGap ?? 0) >= QUALITY_RULES.bestGapHigh || territoryFlip >= QUALITY_RULES.territoryHigh || leadFlipped && lossWinrate >= QUALITY_RULES.winrateMedium || (signals.rank ?? 0) >= QUALITY_RULES.rankHigh && (signals.bestGap ?? 0) >= QUALITY_RULES.bestGapMedium) educationalImportance = "high";
  else if (lossWinrate >= QUALITY_RULES.winrateMedium || lossScore >= QUALITY_RULES.scoreMedium || (signals.rank ?? 0) >= QUALITY_RULES.rankMedium || territoryFlip >= QUALITY_RULES.territoryMedium || leadFlipped) educationalImportance = "medium";
  else educationalImportance = "low";
  return {
    scoreLoss: lossScore,
    winrateLoss: lossWinrate,
    decided,
    severityByScore: decided ? "ok" : classify(lossScore),
    educationalImportance,
    evidence
  };
}
function computeLoss(spec, moveNumber, before, after) {
  const move = spec.moves[moveNumber - 1];
  const c = move.color;
  const sb = sgn(c) * before.scoreLead, sa = sgn(c) * after.scoreLead;
  const wb = moverWr(c, before.winrate), wa = moverWr(c, after.winrate);
  const decided = wb > 0.97 && wa > 0.9 || wb < 0.03 && wa < 0.1;
  const lossScore = Math.max(0, sb - sa);
  const lossWinrate = Math.max(0, wb - wa);
  const leadFlipped = (wb - 0.5) * (wa - 0.5) < 0;
  const signals = candidateSignals(before, move, c);
  const territoryFlip = territoryFlipNear(before, after, move);
  const quality = buildQuality(lossScore, lossWinrate, decided, signals, leadFlipped, territoryFlip, signals.total > 0);
  return {
    moveNumber,
    color: c,
    move,
    lossScore,
    lossWinrate,
    moverScoreBefore: sb,
    moverScoreAfter: sa,
    moverWinrateBefore: wb,
    moverWinrateAfter: wa,
    decided,
    severity: quality.severityByScore,
    quality
  };
}
function computeLosses(spec, evals) {
  const out = [];
  for (let k = 1; k <= spec.moves.length; k++) {
    const b = evals[k - 1], a = evals[k];
    if (b && a) out.push(computeLoss(spec, k, b, a));
  }
  return out;
}
function summarizeSides(losses) {
  const mk = (c) => {
    const ls = losses.filter((l) => l.color === c);
    const n = ls.length;
    const sum = ls.reduce((s, l) => s + (l.decided ? 0 : l.lossScore), 0);
    const count = (s) => ls.filter((l) => l.severity === s).length;
    return { moves: n, avgLoss: n ? Math.round(sum / n * 100) / 100 : 0, inaccuracies: count("inaccuracy"), mistakes: count("mistake"), blunders: count("blunder") };
  };
  return { B: mk("B"), W: mk("W") };
}
var IMPORTANCE_ORDER = { high: 3, medium: 2, low: 1, unknown: 0 };
function keyMoveReasons(l) {
  const reasons = [];
  for (const ev of l.quality.evidence) {
    if (ev.code === "decided" || ev.code === "missing-candidates") continue;
    reasons.push(ev.detail);
  }
  return reasons;
}
function pickKeyMoves(losses, opts) {
  return losses.filter((l) => (!opts.side || l.color === opts.side) && (opts.includeDecided || !l.decided) && l.lossScore >= (opts.minLoss ?? 0.3)).map((l) => {
    const reasons = keyMoveReasons(l);
    return { ...l, reasons, signalCount: reasons.length };
  }).sort(
    (a, b) => IMPORTANCE_ORDER[b.quality.educationalImportance] - IMPORTANCE_ORDER[a.quality.educationalImportance] || b.lossWinrate - a.lossWinrate || b.lossScore - a.lossScore || b.signalCount - a.signalCount || a.moveNumber - b.moveNumber
  ).slice(0, opts.count);
}

// packages/coach/src/evidence.ts
var EvidenceCollector = class {
  constructor(sourceTurn) {
    this.sourceTurn = sourceTurn;
  }
  items = [];
  add(type, description, sourceTurn = this.sourceTurn) {
    this.items.push({ type, sourceTurn, description });
    return this;
  }
  board(description, sourceTurn) {
    return this.add("board", description, sourceTurn);
  }
  score(description, sourceTurn) {
    return this.add("score", description, sourceTurn);
  }
  winrate(description, sourceTurn) {
    return this.add("winrate", description, sourceTurn);
  }
  candidate(description, sourceTurn) {
    return this.add("candidate", description, sourceTurn);
  }
  pv(description, sourceTurn) {
    return this.add("pv", description, sourceTurn);
  }
  ownership(description, sourceTurn) {
    return this.add("ownership", description, sourceTurn);
  }
  /**
   * 死活结论不是“算出来的数字”，必须来自可验证的变化图或棋盘事实。
   * 没有验证依据时不要调用；用 ownership 证据 + 不确定措辞代替。
   */
  lifeDeath(description, sourceTurn) {
    return this.add("life-and-death", description, sourceTurn);
  }
  list() {
    return [...this.items];
  }
  get size() {
    return this.items.length;
  }
};

// packages/coach/src/report-evidence.ts
var isObj3 = (v2) => typeof v2 === "object" && v2 !== null && !Array.isArray(v2);
function isValidEvaluationReport(raw) {
  if (!isObj3(raw)) return false;
  if (typeof raw.gameId !== "string" || !raw.gameId) return false;
  if (typeof raw.rules !== "string" || typeof raw.komi !== "number") return false;
  if (!isObj3(raw.boardSize) || typeof raw.boardSize.w !== "number" || typeof raw.boardSize.h !== "number") return false;
  if (!Array.isArray(raw.timeline)) return false;
  if (!raw.timeline.every((pt) => isObj3(pt) && typeof pt.turn === "number" && (pt.color === "B" || pt.color === "W" || pt.color === null) && typeof pt.scoreLoss === "number" && typeof pt.winrateLoss === "number" && typeof pt.tier === "string")) return false;
  if (!isObj3(raw.phases) || typeof raw.phases.openingEnd !== "number" || typeof raw.phases.endgameStart !== "number") return false;
  if (!isObj3(raw.byPhase) || !isObj3(raw.byPhase.all)) return false;
  if (!isObj3(raw.strength) || !isObj3(raw.strength.black) || !isObj3(raw.strength.white)) return false;
  for (const side of [raw.strength.black, raw.strength.white]) {
    if (typeof side.rankRange !== "string" || typeof side.experimentalLabel !== "string" || typeof side.basisNote !== "string") return false;
  }
  if (!isObj3(raw.provenance) || !Array.isArray(raw.provenance.movesNeedingAllowMoves) || typeof raw.provenance.totalMoves !== "number" || typeof raw.provenance.sameRootEnforced !== "boolean") return false;
  return true;
}
function resolvePhase(turn, phases) {
  if (turn <= phases.openingEnd) return "opening";
  if (turn >= phases.endgameStart) return "endgame";
  return "middlegame";
}
function mapSeverity(tier) {
  if (tier === "inaccuracy" || tier === "mistake" || tier === "blunder") return tier;
  if (tier === "uncertain") return "uncertain";
  return "ok";
}
function mapImportance(pt) {
  if (pt.tier === "uncertain" || pt.needsAllowMoves) return "unknown";
  if (pt.tier === "blunder" || pt.winrateLoss >= 0.15 || pt.scoreLoss >= 6) return "high";
  if (pt.tier === "mistake" || pt.winrateLoss >= 0.05 || pt.scoreLoss >= 2.5) return "medium";
  return "low";
}
var TIER_ZH = {
  blunder: "\u6076\u624B",
  mistake: "\u5931\u8BEF",
  inaccuracy: "\u6B20\u4F73",
  uncertain: "\u4E0D\u786E\u5B9A",
  ok: "\u6B63\u5E38"
};
var PHASE_ZH = {
  opening: "\u5E03\u5C40",
  middlegame: "\u4E2D\u76D8",
  endgame: "\u5B98\u5B50",
  custom: "\u81EA\u9009"
};
function priorityScore(pt) {
  const tierWeight = pt.tier === "blunder" ? 1e3 : pt.tier === "mistake" ? 500 : pt.tier === "inaccuracy" ? 200 : pt.tier === "uncertain" ? 50 : 0;
  return tierWeight + pt.scoreLoss * 10 + pt.winrateLoss * 100;
}
function buildCoachReviewView(report, opts = {}) {
  const maxKeyMoves = opts.maxKeyMoves ?? 5;
  const includePhases = opts.includePhases ?? true;
  const phases = includePhases ? ["all", "opening", "middlegame", "endgame"].filter((k) => Boolean(report.byPhase[k])).map((k) => ({
    phase: k,
    black: report.byPhase[k].black,
    white: report.byPhase[k].white
  })) : [];
  const indexed = report.timeline.map((pt, idx) => ({ pt, idx })).filter(({ pt }) => pt.color === "B" || pt.color === "W").filter(
    ({ pt }) => pt.tier === "blunder" || pt.tier === "mistake" || pt.tier === "inaccuracy" || pt.needsAllowMoves || pt.tier === "uncertain"
  );
  indexed.sort((a, b) => priorityScore(b.pt) - priorityScore(a.pt) || a.pt.turn - b.pt.turn);
  const picked = indexed.slice(0, Math.max(0, maxKeyMoves));
  picked.sort((a, b) => a.pt.turn - b.pt.turn);
  const keyMoves = picked.map(({ pt, idx }) => {
    const color = pt.color;
    const move = pointToGtp(pt.movePoint, report.boardSize);
    const phase = resolvePhase(pt.turn, report.phases);
    const uncertain = pt.tier === "uncertain" || pt.needsAllowMoves;
    const evidence = [
      {
        source: "timeline",
        field: `timeline[${idx}].tier`,
        value: pt.tier,
        text: `\u7B2C${pt.turn}\u624B\uFF08${color === "B" ? "\u9ED1" : "\u767D"} ${move}\uFF09\u5728\u8BC4\u4F30\u62A5\u544A\u4E2D\u5224\u5B9A\u4E3A ${pt.tier}`
      },
      {
        source: "timeline",
        field: `timeline[${idx}].scoreLoss`,
        value: Number(pt.scoreLoss.toFixed(2)),
        text: `\u76EE\u5DEE\u635F\u5931\u4E3A ${pt.scoreLoss.toFixed(2)} \u76EE`
      },
      {
        source: "timeline",
        field: `timeline[${idx}].winrateLoss`,
        value: Number(pt.winrateLoss.toFixed(4)),
        text: `\u80DC\u7387\u635F\u5931\u4E3A ${(pt.winrateLoss * 100).toFixed(1)}%`
      }
    ];
    if (pt.needsAllowMoves) {
      evidence.push({
        source: "provenance",
        field: "provenance.movesNeedingAllowMoves",
        value: pt.turn,
        text: `\u7B2C${pt.turn}\u624B\u672A\u8FDB\u5165\u6839\u5C40\u9762\u5019\u9009\uFF0C\u7F3A\u5C11 allowMoves \u5B9A\u5411\u8865\u7B97\uFF0C\u7ED3\u8BBA\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1`
      });
    }
    return {
      moveNumber: pt.turn,
      color,
      move,
      phase,
      severity: mapSeverity(pt.tier),
      scoreLoss: pt.scoreLoss,
      winrateLoss: pt.winrateLoss,
      importance: mapImportance(pt),
      evidence,
      uncertain
    };
  });
  const limitations = [];
  if (report.timeline.length === 0 || report.provenance.totalMoves === 0) {
    limitations.push("\u5F53\u524D\u8BC4\u4F30\u62A5\u544A\u672A\u5305\u542B\u7740\u6CD5\u65F6\u95F4\u7EBF\u6570\u636E\uFF0C\u65E0\u6CD5\u63D0\u53D6\u5173\u952E\u624B\uFF0C\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1\u3002");
  }
  if (report.provenance.movesNeedingAllowMoves.length > 0) {
    limitations.push(
      `\u90E8\u5206\u5173\u952E\u624B\u7F3A\u5C11\u5B9A\u5411\u5206\u6790\uFF08\u7B2C ${report.provenance.movesNeedingAllowMoves.join("\u3001")} \u624B\u672A\u8FDB\u6839\u5C40\u9762\u5019\u9009\uFF09\uFF0C\u76F8\u5173\u635F\u76EE\u4E0E\u5B9A\u7EA7\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1\u3002`
    );
  }
  if (!report.provenance.sameRootEnforced) {
    limitations.push("\u90E8\u5206\u624B\u6570\u672A\u901A\u8FC7\u540C\u6839\u5C40\u9762\u6821\u9A8C\uFF0C\u635F\u5931\u6307\u6807\u53EF\u4FE1\u5EA6\u53D7\u9650\u3002");
  }
  if (report.strength.black.experimentalLabel === "\u5B9E\u9A8C/\u672A\u6821\u51C6" || report.strength.white.experimentalLabel === "\u5B9E\u9A8C/\u672A\u6821\u51C6") {
    limitations.push("\u68CB\u529B\u4F30\u8BA1\u5F53\u524D\u6807\u8BB0\u4E3A\u300C\u5B9E\u9A8C/\u672A\u6821\u51C6\u300D\uFF0C\u4EC5\u4F9B\u53C2\u8003\uFF0C\u4E0D\u4F5C\u4E3A\u6743\u5A01\u6BB5\u4F4D\u4F9D\u636E\u3002");
  }
  if (report.timeline.some((t) => t.tier === "uncertain")) {
    limitations.push("\u5B58\u5728\u8BBF\u95EE\u6570\u4E0D\u8DB3\u6216\u672A\u6536\u655B\u7684\u5C40\u9762\uFF0C\u5DF2\u6807\u8BB0\u4E3A\u4E0D\u786E\u5B9A\uFF0C\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1\u3002");
  }
  return {
    gameId: report.gameId,
    rules: report.rules,
    komi: report.komi,
    totalMoves: report.provenance.totalMoves,
    phases,
    keyMoves,
    strength: {
      black: {
        rankRange: report.strength.black.rankRange,
        badge: report.strength.black.experimentalLabel,
        basisNote: report.strength.black.basisNote
      },
      white: {
        rankRange: report.strength.white.rankRange,
        badge: report.strength.white.experimentalLabel,
        basisNote: report.strength.white.basisNote
      }
    },
    limitations
  };
}
function buildCoachUiPayload(view) {
  const allPhase = view.phases.find((p) => p.phase === "all");
  const paragraphs = [];
  paragraphs.push(
    `\u672C\u5C40\uFF08${view.gameId}\uFF09\u91C7\u7528 ${view.rules} \u89C4\u5219\u3001\u8D34\u76EE ${view.komi}\uFF0C\u62A5\u544A\u5171\u8986\u76D6 ${view.totalMoves} \u624B\u3002`
  );
  if (allPhase?.black && allPhase?.white && view.totalMoves > 0) {
    const bLoss = (allPhase.black.avgScoreLoss ?? 0).toFixed(2);
    const wLoss = (allPhase.white.avgScoreLoss ?? 0).toFixed(2);
    const bTop1 = ((allPhase.black.agreement?.top1Rate ?? 0) * 100).toFixed(1);
    const wTop1 = ((allPhase.white.agreement?.top1Rate ?? 0) * 100).toFixed(1);
    paragraphs.push(
      `\u5168\u76D8\u7EDF\u8BA1\u663E\u793A\uFF1A\u9ED1\u65B9\u5E73\u5747\u76EE\u5DEE\u635F\u5931 ${bLoss} \u76EE\u3001\u4E00\u9009\u543B\u5408\u7387 ${bTop1}%\uFF1B\u767D\u65B9\u5E73\u5747\u76EE\u5DEE\u635F\u5931 ${wLoss} \u76EE\u3001\u4E00\u9009\u543B\u5408\u7387 ${wTop1}%\u3002`
    );
  }
  if (view.keyMoves.length > 0) {
    const summaryMoves = view.keyMoves.map((km) => {
      const side = km.color === "B" ? "\u9ED1" : "\u767D";
      const sev = TIER_ZH[km.severity] ?? km.severity;
      return `\u7B2C${km.moveNumber}\u624B(${side}${km.move}\xB7${sev}\xB7\u635F${km.scoreLoss.toFixed(1)}\u76EE)`;
    }).join("\u3001");
    paragraphs.push(
      `\u672C\u6B21\u63D0\u53D6 ${view.keyMoves.length} \u5904\u5173\u952E\u624B\uFF1A${summaryMoves}\u3002\u7531\u4E8E\u62A5\u544A\u4EC5\u542B\u5168\u5C40\u8BC4\u4F30\u4E0E\u635F\u76EE\u7EDF\u8BA1\uFF0C\u5177\u4F53\u5C40\u90E8\u653B\u9632\u53D8\u5316\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1\u3002`
    );
  } else {
    paragraphs.push("\u5F53\u524D\u62A5\u544A\u4E2D\u672A\u7B5B\u9009\u51FA\u53EF\u8FFD\u6EAF\u7684\u5173\u952E\u5931\u8BEF\u6216\u6076\u624B\uFF0C\u5C40\u90E8\u7EC6\u8282\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1\u3002");
  }
  paragraphs.push(
    `\u68CB\u529B\u53C2\u8003\uFF1A\u9ED1\u65B9\u300C${view.strength.black.rankRange}\u300D\uFF08${view.strength.black.badge}\uFF09\uFF0C\u767D\u65B9\u300C${view.strength.white.rankRange}\u300D\uFF08${view.strength.white.badge}\uFF09\u3002`
  );
  const keyMoveCards = view.keyMoves.map((km) => {
    const sev = TIER_ZH[km.severity] ?? km.severity;
    const phaseLabel = PHASE_ZH[km.phase] ?? km.phase;
    return {
      moveNumber: km.moveNumber,
      move: km.move,
      label: `${phaseLabel} \xB7 ${sev}`,
      detail: `${km.color === "B" ? "\u9ED1" : "\u767D"} ${km.move}\uFF1A\u76EE\u5DEE\u635F\u5931 ${km.scoreLoss.toFixed(2)} \u76EE\uFF0C\u80DC\u7387\u635F\u5931 ${(km.winrateLoss * 100).toFixed(1)}%\uFF08\u4F9D\u636E\uFF1A${km.evidence.map((e) => e.field).join(", ")}\uFF09`,
      ...km.uncertain ? { uncertainty: "\u7F3A\u5C11\u5B9A\u5411\u8865\u7B97\u6216\u8BBF\u95EE\u6570\u4E0D\u8DB3\uFF0C\u9700\u8981\u8FDB\u4E00\u6B65\u9A8C\u8BC1" } : {}
    };
  });
  return {
    title: `AI \u6559\u7EC3\u590D\u76D8\u6458\u8981\uFF08${view.gameId}\uFF09`,
    paragraphs,
    keyMoveCards,
    caveats: view.limitations
  };
}

// packages/coach/src/tools.ts
var DEFAULTS = { analyzeVisits: 200, quickVisits: 50, deepVisits: 600, topN: 5, keyMoves: 8, pvLength: 8 };
var fail3 = (code2, message, details) => ({ ok: false, error: { code: code2, message, details } });
var r12 = (x) => Math.round(x * 10) / 10 + 0;
var pct2 = (x) => r12(x * 100);
var leadText = (lead) => Math.abs(lead) < 0.05 ? "\u63A5\u8FD1\u5E73\u5206" : `${lead > 0 ? "\u9ED1" : "\u767D"}\u9886\u5148${Math.abs(lead).toFixed(1)}\u76EE`;
var REASON = { occupied: "\u8BE5\u70B9\u5DF2\u6709\u68CB\u5B50", suicide: "\u81EA\u6740\u624B", ko: "\u6253\u52AB\u7981\u7740\uFF08\u9700\u5148\u8131\u5148\uFF09", superko: "\u5168\u5C40\u540C\u5F62\u518D\u73B0\uFF08\u4E2D\u56FD\u89C4\u5219 2002 \u7981\u6B62\uFF09", "out-of-bounds": "\u8D85\u51FA\u68CB\u76D8", "no-such-node": "\u8D77\u70B9\u8282\u70B9\u4E0D\u5B58\u5728", empty: "\u6CA1\u6709\u7740\u6CD5" };
var SEVERITY_ZH = { ok: "\u6B63\u5E38", inaccuracy: "\u5C0F\u5931\u8BEF", mistake: "\u5931\u8BEF", blunder: "\u6076\u624B" };
var gtp = (p, size) => pointToGtp(p, size);
function parseMoveTokens(tokens, start, size) {
  const moves = [];
  let color = start;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const m = /^\s*([BWbw])\s*[:：-]\s*(\S+)\s*$/.exec(token);
    const c = m ? m[1].toUpperCase() : color;
    const point = gtpToPoint(m ? m[2] : token, size);
    if (point === void 0) return { ok: false, index: i, token, message: `\u4E0D\u662F\u5408\u6CD5\u5750\u6807\uFF08\u5217\u5B57\u6BCD A-T \u4E14\u65E0 I\uFF0C\u884C\u53F7 1-${size.h}\uFF09` };
    moves.push({ color: c, point });
    color = opposite(c);
  }
  return { ok: true, moves };
}
function candidateViews(ev, topK, pvLen) {
  const s = ev.toPlay === "B" ? 1 : -1;
  const best = ev.candidates[0];
  return ev.candidates.slice(0, topK).map((c, i) => ({
    rank: i + 1,
    move: c.gtp,
    winratePctBlack: pct2(c.winrate),
    scoreLeadBlack: r12(c.scoreLead),
    visits: c.visits,
    priorPct: pct2(c.prior),
    scoreLossVsBest: best ? r12(Math.max(0, s * best.scoreLead - s * c.scoreLead)) : 0,
    pv: c.pv.slice(0, pvLen).map((p) => gtp(p, ev.size))
  }));
}
function evalBrief(ev, topK = 3) {
  return {
    toPlay: ev.toPlay,
    visits: ev.visits,
    blackWinratePct: pct2(ev.winrate),
    scoreLeadBlack: r12(ev.scoreLead),
    summary: leadText(ev.scoreLead),
    candidates: candidateViews(ev, topK, 6)
  };
}
function mapError(e) {
  if (e instanceof SgfUntrustedPositionError) {
    return fail3("INVALID_ARGUMENTS", `\u5F53\u524D\u5C40\u9762\u4E0D\u53EF\u4FE1\uFF1A${e.message}\u3002\u8BF7\u56DE\u5230\u975E\u6CD5\u7740\u6CD5\u4E4B\u524D\u7684\u8282\u70B9\uFF0C\u6216\u91CD\u65B0\u5BFC\u5165\u5408\u6CD5\u68CB\u8C31\u3002`);
  }
  if (e instanceof KataGoError) {
    if (isCancelled(e)) return fail3("CANCELLED", "\u5206\u6790\u88AB\u53D6\u6D88\uFF08\u88AB\u65B0\u7684\u8BF7\u6C42\u9876\u66FF\u6216\u7528\u6237\u4E2D\u6B62\uFF09");
    return fail3(e.code.startsWith("ENGINE_") ? e.code : `ENGINE_${e.code}`, e.message);
  }
  return fail3("INTERNAL", e instanceof Error ? e.message : String(e));
}
function createGoCoachTools(deps) {
  const { game, engine, commentary } = deps;
  const d = { ...DEFAULTS, ...deps.defaults };
  async function getBoardState(a) {
    const snap = game.getSnapshot();
    const size = snap.size;
    let center = snap.lastMove?.point ?? { x: size.w - 1 >> 1, y: size.h - 1 >> 1 };
    if (a.center) {
      const p = gtpToPoint(a.center, size);
      if (!p) return fail3("INVALID_ARGUMENTS", `\u65E0\u6CD5\u89E3\u6790\u5750\u6807 ${a.center}`);
      center = p;
    }
    const full = a.scope === "full";
    const radius = a.radius ?? 5;
    const path11 = game.pathTo(game.current);
    const isMainLine = path11.every((n, i) => i === 0 || n.parent.children[0] === n);
    const player = (n, r) => n ? r ? `${n} ${r}` : n : "";
    const rulesInfo = (() => {
      try {
        const structured = fromKataGoRules(snap.info.rules, snap.info.komi);
        return { raw: snap.info.rules, kataGo: toKataGoRules(structured), structured, supported: true };
      } catch (e) {
        return { raw: snap.info.rules, supported: false, error: e.message };
      }
    })();
    const evidence = new EvidenceCollector(snap.moveNumber);
    evidence.board(`\u7B2C ${snap.moveNumber} \u624B\uFF0C\u8F6E\u5230${snap.nextPlayer === "B" ? "\u9ED1" : "\u767D"}\u8D70\uFF1B\u63D0\u5B50 \u9ED1${snap.captures.B} \u767D${snap.captures.W}\uFF1B${full ? "\u6574\u76D8" : "\u5C40\u90E8"}\u5C40\u9762\u89C1 ascii \u5B57\u6BB5`);
    if (!snap.trusted) evidence.board("\u5F53\u524D\u5206\u652F\u542B\u975E\u6CD5\u7740\u6CD5\uFF0C\u5C40\u9762\u4E0D\u53EF\u4FE1\uFF0C\u4E0D\u80FD\u636E\u6B64\u7ED9\u51FA\u5206\u6790\u7ED3\u8BBA");
    return {
      ok: true,
      data: {
        nodeId: snap.currentId,
        moveNumber: snap.moveNumber,
        totalMovesInLine: game.lineThrough().filter((n) => n.move).length,
        nextPlayer: snap.nextPlayer,
        lastMove: snap.lastMove ? { color: snap.lastMove.color, move: gtp(snap.lastMove.point, size) } : null,
        captures: { byBlack: snap.captures.B, byWhite: snap.captures.W },
        board: { width: size.w, height: size.h },
        komi: snap.info.komi,
        rules: snap.info.rules,
        rulesInfo,
        handicap: snap.info.handicap,
        players: { black: player(snap.info.playerBlack, snap.info.rankBlack), white: player(snap.info.playerWhite, snap.info.rankWhite) },
        result: snap.info.result || void 0,
        comment: snap.comment ? snap.comment.slice(0, 600) : void 0,
        isMainLine,
        variations: snap.variations.map((v2) => ({ nodeId: v2.id, move: v2.move ? `${v2.move.color}:${gtp(v2.move.point, size)}` : null })),
        legend: "X=\u9ED1 O=\u767D .=\u7A7A +=\u661F\u4F4D [X]=\u6700\u540E\u4E00\u624B\uFF1B\u5217\u5B57\u6BCD\u65E0 I\uFF0C\u884C\u53F7 1 \u5728\u5E95\u90E8",
        scope: full ? "full" : `local(center=${gtp(center, size)}, radius=${radius})`,
        ascii: full ? boardAscii(snap.board, size, snap.lastMove) : boardAscii(snap.board, size, snap.lastMove, { center, radius }),
        stones: stonesIn(snap.board, size, center, full ? Math.max(size.w, size.h) : radius),
        cachedEvaluation: snap.evaluation ? evalBrief(snap.evaluation) : void 0,
        trusted: snap.trusted,
        invalidMoves: snap.invalidMoves.map((m) => ({
          nodeId: m.nodeId,
          moveNumber: m.moveNumber,
          color: m.color,
          move: m.raw ?? null,
          reason: m.reason,
          message: m.message
        })),
        evidence: evidence.list()
      }
    };
  }
  async function analyzePosition(a, ctx) {
    const size = game.info.size;
    const base = game.exportPosition(game.current);
    let spec = base;
    let hypo = [];
    if (a.moves?.length) {
      let pos = game.positionAt(game.current);
      const parsed = parseMoveTokens(a.moves, pos.next, size);
      if (!parsed.ok) return fail3("INVALID_MOVE", `\u7B2C ${parsed.index + 1} \u4E2A\u7740\u6CD5 "${parsed.token}"\uFF1A${parsed.message}`, { index: parsed.index });
      for (let i = 0; i < parsed.moves.length; i++) {
        const r = playMove(pos, parsed.moves[i]);
        if (!r.ok) return fail3("INVALID_MOVE", `\u5047\u8BBE\u7740\u6CD5\u7B2C ${i + 1} \u624B ${a.moves[i]} \u975E\u6CD5\uFF1A${REASON[r.reason]}`, { index: i, reason: r.reason });
        pos = r.pos;
      }
      hypo = parsed.moves;
      spec = { ...base, moves: [...base.moves, ...hypo], nodeIds: [...base.nodeIds, ...hypo.map(() => "")] };
    }
    const wantOwn = a.includeOwnership ?? true;
    const ev = await engine.analyze(spec, {
      maxVisits: a.maxVisits ?? d.analyzeVisits,
      topN: a.topN ?? d.topN,
      analysisPVLen: a.pvLength ?? d.pvLength,
      includeOwnership: wantOwn,
      signal: ctx.signal
    });
    if (!hypo.length) game.evalCache.set(spec.nodeIds[spec.nodeIds.length - 1], ev);
    const s = ev.toPlay === "B" ? 1 : -1;
    const sourceTurn = game.moveNumberOf(game.current) + hypo.length;
    const ownSummary = wantOwn && ev.ownership ? summarizeOwnership(ev.ownership, ev.size) : void 0;
    const evidence = new EvidenceCollector(sourceTurn);
    evidence.winrate(`\u9ED1\u80DC\u7387 ${pct2(ev.winrate)}%\uFF0C\u8F6E\u5230${ev.toPlay === "B" ? "\u9ED1" : "\u767D"}\u8D70\uFF08\u8BBF\u95EE ${ev.visits}\uFF09`);
    evidence.score(`\u9ED1\u76EE\u5DEE ${r12(ev.scoreLead)} \u76EE\uFF08\u5DF2\u542B\u8D34\u76EE\uFF09`);
    const top = ev.candidates[0];
    if (top) {
      evidence.candidate(`AI \u9996\u9009 ${top.gtp}\uFF1A\u9ED1\u80DC\u7387 ${pct2(top.winrate)}\uFF0C\u9ED1\u76EE\u5DEE ${r12(top.scoreLead)}\uFF0C\u8BBF\u95EE ${top.visits}`);
      if (top.pv.length) evidence.pv(`AI \u4E3B\u53D8\u5316\uFF1A${top.pv.slice(0, 6).map((p) => gtp(p, size)).join(" ")}`);
    }
    if (ownSummary) evidence.ownership(`\u9886\u5730\u4F30\u8BA1\uFF1A\u9ED1\u5730 ${ownSummary.blackPoints} / \u767D\u5730 ${ownSummary.whitePoints} / \u672A\u5B9A ${ownSummary.undecidedPoints} \u70B9\uFF08\u6982\u7387\u671F\u671B\uFF0C\u4E0D\u662F\u6700\u7EC8\u6BD4\u5206\uFF09`);
    return {
      ok: true,
      data: {
        perspective: "\u6240\u6709\u80DC\u7387/\u76EE\u5DEE\u5747\u4E3A\u9ED1\u65B9\u89C6\u89D2\uFF1AwinratePctBlack=\u9ED1\u80DC\u7387\uFF0CscoreLeadBlack>0 \u8868\u793A\u9ED1\u9886\u5148\uFF08\u5DF2\u542B\u8D34\u76EE\uFF09",
        toPlay: ev.toPlay,
        moveNumber: game.moveNumberOf(game.current) + hypo.length,
        hypothetical: hypo.length > 0,
        hypotheticalMoves: hypo.map((m) => `${m.color}:${gtp(m.point, size)}`),
        visits: ev.visits,
        blackWinratePct: pct2(ev.winrate),
        scoreLeadBlack: r12(ev.scoreLead),
        summary: leadText(ev.scoreLead),
        toPlayView: { winratePct: pct2(s > 0 ? ev.winrate : 1 - ev.winrate), scoreLead: r12(s * ev.scoreLead) },
        candidates: candidateViews(ev, a.topN ?? d.topN, a.pvLength ?? d.pvLength),
        ownership: ownSummary && ev.ownership ? { ...ownSummary, legend: "X/x=\u9ED1\u5730(\u5F3A/\u5F31) O/o=\u767D\u5730(\u5F3A/\u5F31) .=\u672A\u5B9A", ascii: ownershipAscii(ev.ownership, ev.size) } : void 0,
        evidence: evidence.list()
      }
    };
  }
  async function batchReview(a, ctx) {
    const t0 = Date.now();
    const revision = game.analysisRevision;
    const nodeStillValid = (nodeId) => game.analysisRevision === revision && game.getNode(nodeId) !== void 0;
    const spec = game.exportLine();
    const n = spec.moves.length;
    if (n === 0) return fail3("NO_MOVES", "\u5F53\u524D\u68CB\u8C31\u6CA1\u6709\u7740\u6CD5\u53EF\u590D\u76D8");
    const from = Math.max(1, a.fromMove ?? 1), to = Math.min(n, a.toMove ?? n);
    if (from > to) return fail3("INVALID_ARGUMENTS", `fromMove(${from}) \u4E0D\u80FD\u5927\u4E8E toMove(${to})`);
    const size = spec.size;
    const side = a.side && a.side !== "both" ? a.side : void 0;
    const turns = Array.from({ length: to - from + 2 }, (_, i) => from - 1 + i);
    const scan = await engine.analyzeTurns(spec, turns, {
      maxVisits: a.quickVisits ?? d.quickVisits,
      lane: "review",
      priority: -1,
      topN: 3,
      analysisPVLen: 6,
      signal: ctx.signal,
      onTurn: (_t, _e, done, total) => ctx.onProgress?.({ phase: "scan", done, total })
    });
    const evals = new Array(n + 1).fill(void 0);
    turns.forEach((t, i) => {
      evals[t] = scan[i];
      const nodeId = spec.nodeIds[t];
      game.evalCache.setIf(nodeId, scan[i], () => nodeStillValid(nodeId));
    });
    const quickLosses = computeLosses(spec, evals);
    const picks = pickKeyMoves(quickLosses, { count: a.keyMoves ?? d.keyMoves, side, includeDecided: a.includeDecided });
    const deepVisits = a.deepVisits ?? d.deepVisits;
    const keyMoves = [];
    if (picks.length) {
      const need = [...new Set(picks.flatMap((p) => [p.moveNumber - 1, p.moveNumber]))].sort((x, y) => x - y);
      const deep = await engine.analyzeTurns(spec, need, {
        maxVisits: deepVisits,
        includeOwnership: true,
        priority: 5,
        topN: 5,
        analysisPVLen: 10,
        signal: ctx.signal,
        onTurn: (_t, _e, done, total) => ctx.onProgress?.({ phase: "deepen", done, total })
      });
      const deepAt = /* @__PURE__ */ new Map();
      need.forEach((t, i) => {
        deepAt.set(t, deep[i]);
        const nodeId = spec.nodeIds[t];
        game.evalCache.setIf(nodeId, deep[i], () => nodeStillValid(nodeId));
      });
      const quickByMove = new Map(picks.map((p, index2) => [p.moveNumber, { loss: p, quickOrder: index2 + 1 }]));
      const deepLosses = picks.map((p) => computeLoss(spec, p.moveNumber, deepAt.get(p.moveNumber - 1), deepAt.get(p.moveNumber)));
      const ranked = pickKeyMoves(deepLosses, { count: picks.length, side, includeDecided: a.includeDecided, minLoss: 0 });
      ranked.forEach((l, index2) => {
        const quick = quickByMove.get(l.moveNumber);
        const before = deepAt.get(l.moveNumber - 1), after = deepAt.get(l.moveNumber);
        const s = l.color === "B" ? 1 : -1;
        const played = gtp(l.move.point, size);
        keyMoves.push(keyMoveView(l, quick.loss, before, after, s, played, spec.nodeIds[l.moveNumber], size, {
          quickOrder: quick.quickOrder,
          deepOrder: index2 + 1
        }));
      });
      if (a.annotate && game.analysisRevision === revision) {
        for (const k of keyMoves) {
          const node = game.getNode(k.nodeId);
          if (!node) continue;
          const best = k.recommended[0]?.move ?? "?";
          const text = `[AI\u590D\u76D8] \u7B2C${k.moveNumber}\u624B ${k.color === "B" ? "\u9ED1" : "\u767D"}${k.played}\uFF1A${SEVERITY_ZH[k.severity]}\uFF0C\u635F\u5931\u7EA6${k.lossScore}\u76EE\uFF1B\u63A8\u8350 ${best}`;
          game.setComment(node.id, node.comment ? `${node.comment}

${text}` : text);
        }
      }
    }
    const rangeLosses = quickLosses.filter((l) => l.moveNumber >= from && l.moveNumber <= to);
    const sides = summarizeSides(rangeLosses);
    const stride = Math.max(1, Math.ceil(turns.length / 30));
    const curve = turns.filter((t, i) => i % stride === 0 || t === to).map((t) => ({
      move: t,
      blackWinratePct: pct2(evals[t].winrate),
      scoreLeadBlack: r12(evals[t].scoreLead)
    }));
    const finalEv = evals[to];
    return {
      ok: true,
      data: {
        perspective: "\u66F2\u7EBF\u4E0E\u7EC8\u5C40\u5224\u65AD\u4E3A\u9ED1\u65B9\u89C6\u89D2\uFF1BkeyMoves \u4E2D moverView \u4E3A\u201C\u8BE5\u624B\u884C\u68CB\u65B9\u201D\u89C6\u89D2",
        range: { fromMove: from, toMove: to, totalMoves: n },
        visits: { quick: a.quickVisits ?? d.quickVisits, deep: deepVisits },
        verdict: { blackWinratePct: pct2(finalEv.winrate), scoreLeadBlack: r12(finalEv.scoreLead), summary: leadText(finalEv.scoreLead) },
        sides: { black: sides.B, white: sides.W, note: "\u53CC\u65B9\u7EDF\u8BA1\u57FA\u4E8E\u9636\u6BB5\u4E00\u4F4E\u8BBF\u95EE\u6570\u626B\u63CF\uFF0C\u6570\u5B57\u504F\u7C97\uFF0C\u4EC5\u7528\u4E8E\u6BD4\u8F83\u4E0E\u5B9A\u4F4D" },
        keyMoves,
        curveSampled: curve,
        thresholds: "\u635F\u5931\u76EE\u6570\uFF1A\u22651 \u5C0F\u5931\u8BEF\uFF0C\u22653 \u5931\u8BEF\uFF0C\u22656 \u6076\u624B\uFF1B\u5173\u952E\u624B\u6309\u591A\u4FE1\u53F7\uFF08\u76EE\u5DEE/\u80DC\u7387/\u5019\u9009\u70B9/\u5148\u624B\u6743/\u9886\u5730\u7FFB\u8F6C\uFF09\u6392\u5E8F\u5E76\u7ECF\u6DF1\u5EA6\u590D\u6838\uFF1B\u80DC\u8D1F\u5DF2\u5B9A\u540E\u7684\u635F\u5931\u4E0D\u8BA1\u5165\u5173\u952E\u624B",
        elapsedMs: Date.now() - t0
      }
    };
  }
  function keyMoveView(l, quick, before, after, s, played, nodeId, size, order) {
    const overturned = quick.severity !== l.severity || order.quickOrder !== order.deepOrder;
    return {
      moveNumber: l.moveNumber,
      nodeId,
      color: l.color,
      played,
      severity: l.severity,
      severityText: SEVERITY_ZH[l.severity],
      decided: l.decided,
      lossScore: r12(l.lossScore),
      lossWinratePct: pct2(l.lossWinrate),
      quickLossScore: r12(quick.lossScore),
      quality: {
        scoreLoss: r12(l.quality.scoreLoss),
        winrateLossPct: pct2(l.quality.winrateLoss),
        decided: l.quality.decided,
        severityByScore: l.quality.severityByScore,
        educationalImportance: l.quality.educationalImportance,
        evidence: l.quality.evidence.map((e) => ({ code: e.code, detail: e.detail, value: e.value }))
      },
      reasons: l.reasons,
      ranking: {
        quickOrder: order.quickOrder,
        deepOrder: order.deepOrder,
        overturned,
        note: overturned ? "\u6DF1\u5EA6\u5206\u6790\u63A8\u7FFB\u4E86\u6D45\u5C42\u7ED3\u8BBA\uFF1Aseverity \u4E0E\u6392\u5E8F\u4EE5\u6DF1\u5EA6\u7ED3\u679C\u4E3A\u51C6\uFF0Cshallow \u4EC5\u4F5C\u5BF9\u7167" : "\u6DF1\u5EA6\u5206\u6790\u7EF4\u6301\u6D45\u5C42\u7ED3\u8BBA"
      },
      shallow: {
        severity: quick.severity,
        severityText: SEVERITY_ZH[quick.severity],
        lossScore: r12(quick.lossScore),
        lossWinratePct: pct2(quick.lossWinrate),
        educationalImportance: quick.quality.educationalImportance
      },
      evidence: (() => {
        const sourceTurn = l.moveNumber;
        const evidence = new EvidenceCollector(sourceTurn);
        evidence.winrate(`\u884C\u68CB\u65B9\u80DC\u7387 ${pct2(l.moverWinrateBefore)}% \u2192 ${pct2(l.moverWinrateAfter)}%\uFF08\u4E0B\u964D ${pct2(l.lossWinrate)}%\uFF09`);
        evidence.score(`\u884C\u68CB\u65B9\u76EE\u5DEE ${r12(l.moverScoreBefore)} \u2192 ${r12(l.moverScoreAfter)} \u76EE\uFF08\u635F\u5931 ${r12(l.lossScore)} \u76EE\uFF09`);
        const rankEvidence = l.quality.evidence.find((e) => e.code === "candidate-rank");
        const best = before.candidates[0];
        if (best && rankEvidence) evidence.candidate(`\u5B9E\u6218 ${played} \u5728\u5019\u9009\u7B2C ${rankEvidence.value} \u540D\uFF1BAI \u9996\u9009 ${best.gtp}\uFF08\u8BBF\u95EE ${best.visits}\uFF09`);
        else if (best) evidence.candidate(`AI \u9996\u9009 ${best.gtp}\uFF08\u8BBF\u95EE ${best.visits}\uFF09`);
        if (best?.pv.length) evidence.pv(`AI \u4E3B\u53D8\u5316\uFF1A${best.pv.slice(0, 6).map((p) => gtp(p, size)).join(" ")}`);
        const flip = l.quality.evidence.find((e) => e.code === "territory-flip");
        if (flip) evidence.ownership(`\u843D\u5B50\u9644\u8FD1 ownership \u7FFB\u8F6C\u7EA6 ${r12(flip.value)} \u70B9\uFF1B\u662F\u5426\u6D89\u53CA\u68CB\u5757\u6B7B\u6D3B\u9700\u7ED3\u5408\u53D8\u5316\u56FE\u786E\u8BA4\uFF0C\u4E0D\u80FD\u4EC5\u51ED ownership \u4E0B\u7ED3\u8BBA`);
        return evidence.list();
      })(),
      playedWasTopChoice: before.candidates[0]?.gtp === played,
      moverView: {
        scoreBefore: r12(l.moverScoreBefore),
        scoreAfter: r12(l.moverScoreAfter),
        winrateBeforePct: pct2(l.moverWinrateBefore),
        winrateAfterPct: pct2(l.moverWinrateAfter)
      },
      recommended: before.candidates.slice(0, 3).map((c) => ({
        move: c.gtp,
        moverScore: r12(s * c.scoreLead),
        moverWinratePct: pct2(s > 0 ? c.winrate : 1 - c.winrate),
        isPlayed: c.gtp === played,
        pv: c.pv.slice(0, 6).map((p) => gtp(p, size))
      })),
      expectedContinuation: (after.candidates[0]?.pv ?? []).slice(0, 6).map((p) => gtp(p, size))
    };
  }
  async function applyBranch(a) {
    const size = game.info.size;
    let from = game.current;
    if (a.fromNodeId !== void 0) {
      const n = game.getNode(a.fromNodeId);
      if (!n) return fail3("NOT_FOUND", `\u8282\u70B9 ${a.fromNodeId} \u4E0D\u5B58\u5728`);
      from = n;
    } else if (a.fromMoveNumber !== void 0) {
      const n = game.lineThrough().find((x) => game.moveNumberOf(x) === a.fromMoveNumber);
      if (!n) return fail3("NOT_FOUND", `\u5F53\u524D\u4E3B\u7EBF\u4E0A\u6CA1\u6709\u7B2C ${a.fromMoveNumber} \u624B`);
      from = n;
    }
    const startColor = game.positionAt(from).next;
    const parsed = parseMoveTokens(a.moves, startColor, size);
    if (!parsed.ok) return fail3("INVALID_MOVE", `\u7B2C ${parsed.index + 1} \u4E2A\u7740\u6CD5 "${parsed.token}"\uFF1A${parsed.message}`, { index: parsed.index });
    const r = game.addBranch(from.id, parsed.moves, { comment: a.comment, name: a.name, select: a.select });
    if (!r.ok) return fail3("INVALID_MOVE", `\u7B2C ${r.index + 1} \u624B ${a.moves[r.index] ?? ""} \u975E\u6CD5\uFF1A${REASON[r.reason] ?? r.reason}\uFF1B\u5206\u652F\u672A\u5199\u5165`, { index: r.index, reason: r.reason });
    const startNo = game.moveNumberOf(from);
    const evidence = new EvidenceCollector(startNo);
    evidence.pv(`\u53D8\u5316\u56FE\uFF08\u7B2C${startNo + 1}\u624B\u8D77\uFF09\uFF1A${parsed.moves.map((m) => `${m.color}:${gtp(m.point, size)}`).join(" ")}`);
    return {
      ok: true,
      data: {
        fromNodeId: from.id,
        fromMoveNumber: startNo,
        branchNodeIds: r.nodes.map((n) => n.id),
        reusedExistingMoves: r.reused,
        endNodeId: r.last.id,
        selected: a.select !== false,
        text: `\u5DF2\u5199\u5165\u53D8\u5316\u56FE\uFF08\u7B2C${startNo + 1}\u624B\u8D77\uFF09\uFF1A${parsed.moves.map((m) => `${m.color}:${gtp(m.point, size)}`).join(" ")}`,
        sgf: "(" + parsed.moves.map((m) => `;${m.color}[${pointToSgf(m.point)}]`).join("") + ")",
        evidence: evidence.list()
      }
    };
  }
  async function reviewEvaluationReport(a) {
    if (!isValidEvaluationReport(a.report)) {
      return fail3("INVALID_ARGUMENTS", "report \u4E0D\u662F\u5408\u6CD5\u7684 EvaluationReport\uFF08\u7F3A\u5C11 gameId / timeline / byPhase / strength / provenance\uFF09");
    }
    const view = buildCoachReviewView(a.report, { maxKeyMoves: a.maxKeyMoves });
    const ui = buildCoachUiPayload(view);
    return {
      ok: true,
      data: {
        view,
        text: ui.paragraphs.join("\n\n"),
        caveats: ui.caveats,
        ui
      }
    };
  }
  async function explainMoveWithEvidence(a) {
    if (!commentary) return fail3("COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
    const data = await commentary.explainMove({
      ...a.nodeId ? { nodeId: a.nodeId } : {},
      ...a.docEpoch !== void 0 ? { docEpoch: a.docEpoch } : {},
      ...a.fillMissing !== void 0 ? { fillMissing: a.fillMissing } : {},
      ...a.minVisits !== void 0 ? { minVisits: a.minVisits } : {}
    });
    return { ok: true, data };
  }
  async function explainGameCommentary(a) {
    if (!commentary) return fail3("COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
    if (!isValidEvaluationReport(a.report)) return fail3("INVALID_ARGUMENTS", "report \u4E0D\u662F\u5408\u6CD5\u7684 EvaluationReport");
    const data = await commentary.explainGame({
      report: a.report,
      ...a.docEpoch !== void 0 ? { docEpoch: a.docEpoch } : {},
      ...a.maxKeyMoves !== void 0 ? { maxKeyMoves: a.maxKeyMoves } : {}
    });
    return { ok: true, data };
  }
  const handlers = {
    get_current_board_state: getBoardState,
    analyze_position: analyzePosition,
    batch_review_game: batchReview,
    apply_variation_branch: applyBranch,
    review_evaluation_report: reviewEvaluationReport,
    explain_move_with_evidence: explainMoveWithEvidence,
    explain_game_commentary: explainGameCommentary
  };
  return {
    definitions: TOOL_DEFINITIONS,
    async call(name5, args, ctx = {}) {
      const def = TOOL_DEFINITIONS.find((t) => t.name === name5);
      if (!def) return fail3("UNKNOWN_TOOL", `\u672A\u77E5\u5DE5\u5177 ${name5}`);
      let input = args ?? {};
      if (typeof input === "string") {
        try {
          input = input.trim() ? JSON.parse(input) : {};
        } catch {
          return fail3("INVALID_ARGUMENTS", "\u53C2\u6570\u4E0D\u662F\u5408\u6CD5 JSON");
        }
      }
      const errs = validateArgs(def.inputSchema, input);
      if (errs.length) return fail3("INVALID_ARGUMENTS", errs.join("\uFF1B"), errs);
      try {
        return await handlers[name5](input, ctx);
      } catch (e) {
        return mapError(e);
      }
    },
    asOpenAITools: () => TOOL_DEFINITIONS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } }))
  };
}

// packages/coach/src/plugin.ts
var Config2 = {
  type: "object",
  properties: {
    analyzeVisits: { type: "integer", minimum: 1, default: 200 },
    quickVisits: { type: "integer", minimum: 5, default: 50 },
    deepVisits: { type: "integer", minimum: 20, default: 600 },
    topN: { type: "integer", minimum: 1, maximum: 10, default: 5 },
    keyMoves: { type: "integer", minimum: 1, maximum: 30, default: 8 },
    pvLength: { type: "integer", minimum: 1, maximum: 30, default: 8 }
  }
};

// packages/suite/src/live-analysis.ts
var DEFAULT_LIVE = { maxVisits: 300, debounceMs: 120, partialEverySec: 0.5, includeOwnership: true, topN: 8 };
var LiveAnalysisController = class {
  constructor(game, engine, opts = {}, hooks = {}) {
    this.game = game;
    this.engine = engine;
    this.hooks = hooks;
    this.opts = { ...DEFAULT_LIVE, ...opts };
    this.revision = game.analysisRevision;
    this.unsubscribe = game.subscribe(() => {
      if (game.analysisRevision !== this.revision) {
        this.revision = game.analysisRevision;
        this.cancelAnalysis();
      }
    });
  }
  opts;
  ac = null;
  revision;
  automatic = false;
  unsubscribe;
  requestAnalysis(req) {
    const node = this.game.getNode(req.nodeId);
    if (!node) return;
    const revision = this.revision = this.game.analysisRevision;
    const nodeId = req.nodeId;
    const spec = this.game.exportPosition(node);
    const automatic = req.reason === "navigate" || req.reason === "research-move";
    const stillValid = () => this.ac === ac && !ac.signal.aborted && this.game.analysisRevision === revision && this.game.getNode(nodeId) !== void 0;
    const store = (ev) => {
      if (stillValid()) this.game.evalCache.set(nodeId, ev, { automatic });
    };
    this.ac?.abort();
    this.automatic = automatic;
    const ac = this.ac = new AbortController();
    const clear = () => {
      if (this.ac === ac) this.ac = null;
    };
    this.engine.analyze(spec, {
      lane: "live",
      signal: ac.signal,
      // 落子是明确的“我要看这手”，不需要防抖；翻谱才防抖
      debounceMs: req.reason === "navigate" ? this.opts.debounceMs : 0,
      maxVisits: this.opts.maxVisits,
      includeOwnership: this.opts.includeOwnership,
      topN: this.opts.topN,
      reportDuringSearchEvery: this.opts.partialEverySec || void 0,
      onPartial: store
    }).then((ev) => {
      store(ev);
      clear();
    }, (e) => {
      clear();
      if (!isCancelled(e)) this.hooks.onError?.(e);
    });
  }
  /** 取消当前实时分析（例如用户离开棋盘/切到打谱模式） */
  cancelAutomatic() {
    if (this.automatic) this.cancelAnalysis();
    this.game.evalCache.invalidateAutomatic();
  }
  cancelAnalysis() {
    this.ac?.abort();
    this.ac = null;
  }
  hasActiveAnalysis() {
    return !!this.ac && !this.ac.signal.aborted;
  }
  /** 运行时更新分析参数（实施书 §5.3）；只影响之后提交的请求 */
  setOptions(next) {
    this.opts = { ...this.opts, ...next };
  }
  getOptions() {
    return { ...this.opts };
  }
  requestReview() {
    this.hooks.onReview?.();
  }
  /** 取消订阅并取消在途请求；由宿主在卸载时调用。 */
  dispose() {
    this.unsubscribe();
    this.cancelAnalysis();
  }
};

// packages/suite/src/rpc/navigation-windows.ts
var NavigationWindows = class {
  constructor(game, boot, owners, pages, width, limits) {
    this.game = game;
    this.boot = boot;
    this.width = width;
    const count = pages * owners.length;
    if (!owners.length || new Set(owners).size !== owners.length || owners.some((x) => typeof x !== "string" || !x || x.length > 256) || !Number.isSafeInteger(pages) || pages < 1 || !Number.isSafeInteger(width) || width < 1 || count > Math.min(64, limits.pending) || count * width > limits.receipts) throw Error("Invalid navigation quotas");
    this.pending = Math.floor(limits.pending / count);
    for (const owner of owners) for (let i = 0; i < pages; i++)
      this.slots.push({ owner, index: this.slots.length, generation: 0, name: "", sealed: true, floor: 0, entries: /* @__PURE__ */ new Map() });
  }
  slots = [];
  pending;
  open(owner, evalFence = false) {
    const s = this.slots.find((x) => x.owner === owner && x.sealed && this.empty(x) && x.generation < Number.MAX_SAFE_INTEGER);
    if (!s) throw Error("NO_FREE_PAGE");
    s.name = (evalFence ? "@nav/e1/" : "@nav/") + this.boot + "/" + s.index + "/" + ++s.generation + "/";
    s.sealed = false;
    s.floor = 0;
    return s.name;
  }
  empty(s) {
    this.drain(s);
    return s.entries.size === 0;
  }
  seal(owner, name5) {
    const s = this.slots.find((x) => name5 && x.name === name5 && x.owner === owner);
    if (!s) throw Error("SPACE_CLOSED");
    s.sealed = true;
    return this.empty(s);
  }
  // Read-only preflight used by host capacity hints. Abandon still requires
  // the generation to be sealed and repeats the checks at mutation time.
  canAbandon(owner, name5) {
    const s = this.slots.find((x) => name5 && x.name === name5 && x.owner === owner);
    return !!s && [...s.entries.values()].every((e) => e.rejected || !this.game.navigationPending(e.key) && this.game.navigationReceipt(e.key)?.binding === e.binding);
  }
  // Explicit abandonment is not confirmation. Preflight the whole sealed
  // generation, including notices, before retiring any receipt. No callbacks
  // or awaits between validation and revocation.
  abandon(owner, name5) {
    const s = this.slots.find((x) => name5 && x.name === name5 && x.owner === owner && x.sealed);
    if (!s || !this.canAbandon(owner, name5)) return void 0;
    const records = [...s.entries.values()].filter((e) => !e.rejected);
    for (const e of records) {
      if (!this.game.retireNavigation(e.key, e.binding)) throw Error("Invalid abandonment");
    }
    const abandoned = records.filter((e) => !e.confirmed).length;
    s.entries.clear();
    s.name = "";
    return abandoned;
  }
  // Trusted recovery inventory for a replacement consumer, never an HTTP write.
  inventory(owner) {
    return this.slots.filter((s) => s.owner === owner && s.name).map((s) => {
      this.drain(s);
      return { name: s.name, sealed: s.sealed, floor: s.floor, entries: [...s.entries].map(([seq, e]) => ({ seq, expectedRev: e.expectedRev, expectedTreeRev: e.expectedTreeRev, confirmed: e.confirmed, rejected: e.rejected, receipt: this.game.navigationReceipt(e.key) })) };
    });
  }
  locate(owner, id) {
    const slot = this.slots.find((s) => s.owner === owner && s.name && id.startsWith(s.name));
    if (!slot) return "SPACE_CLOSED";
    const seq = Number(id.slice(slot.name.length));
    if (!Number.isSafeInteger(seq) || seq < 1 || id !== slot.name + seq) return "BAD_SEQUENCE";
    this.drain(slot);
    return seq <= slot.floor ? "RETIRED" : { slot, seq };
  }
  admit({ slot, seq }, key, binding, expectedRev, expectedTreeRev) {
    if (slot.sealed) return "SPACE_CLOSED";
    if (seq !== slot.floor + slot.entries.size + 1) return "SEQUENCE_GAP";
    if (slot.entries.size >= this.width) return "WINDOW_FULL";
    for (const e of slot.entries.values())
      if (!e.rejected && !this.game.navigationReceipt(e.key)) return "PAGE_BUSY";
    slot.entries.set(seq, { key, binding, expectedRev, expectedTreeRev, confirmed: false });
    return void 0;
  }
  canPublish({ slot }) {
    if (slot.sealed) return false;
    let n = 0;
    for (const e of slot.entries.values()) if (this.game.navigationPending(e.key)) n++;
    return n < this.pending;
  }
  finish({ slot, seq }, error) {
    const e = slot.entries.get(seq);
    if (e && !this.game.navigationReceipt(e.key)) {
      e.rejected = error;
      this.drain(slot);
    }
  }
  confirm({ slot, seq }, proof) {
    const e = slot.entries.get(seq);
    const r = e && this.game.navigationReceipt(e.key);
    if (!e || !r || proof.fence !== r.fence || proof.before !== r.before || proof.proof !== r.proof || proof.binding !== r.binding || proof.rev !== r.rev || proof.treeRev !== r.treeRev || proof.nodeId !== r.nodeId || proof.docEpoch !== r.docEpoch || proof.status !== "COMMITTED" || proof.ok !== true || proof.requestId !== r.requestId || proof.bootId !== r.bootId) return false;
    e.confirmed = true;
    this.drain(slot);
    return true;
  }
  drain(s) {
    for (; ; ) {
      const n = s.floor + 1;
      const e = s.entries.get(n);
      if (!e || !e.confirmed && !e.rejected) return;
      if (e.confirmed && !this.game.retireNavigation(e.key, e.binding)) return;
      s.entries.delete(n);
      s.floor = n;
    }
  }
};

// packages/suite/src/rpc/host.ts
import * as crypto2 from "node:crypto";
import { createHash as createHash2, randomUUID } from "node:crypto";
import { promises as fs8 } from "node:fs";
import os3 from "node:os";
import path8 from "node:path";

// packages/deploy/src/platform.ts
import { existsSync, readFileSync, statfsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
function osKind(platform) {
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "macos";
  return "linux";
}
function archKind(arch) {
  if (arch === "arm64" || arch === "aarch64") return "arm64";
  if (arch === "x64" || arch === "amd64") return "x64";
  return "other";
}
function roundMB(bytes) {
  return Math.round(bytes / 1024 / 1024);
}
function detectPlatform(options = {}) {
  const platform = options.platform ?? process.platform;
  const arch = archKind(options.arch ?? process.arch);
  let kernelRelease = options.kernelRelease;
  if (kernelRelease === void 0) {
    kernelRelease = os.release();
    if (platform === "linux") {
      try {
        kernelRelease = readFileSync("/proc/version", "utf8").trim();
      } catch {
      }
    }
  }
  const androidKernel = /android/i.test(kernelRelease);
  const hasSystemBin = options.hasSystemBin ?? existsSync("/system/bin/linker64");
  const runtime = androidKernel ? hasSystemBin ? "native" : "linux-container" : "native";
  const abi = platform === "win32" ? "msvc" : androidKernel && hasSystemBin ? "bionic" : platform === "linux" ? "gnu" : "unknown";
  let backend = "cpu";
  if (options.hasNvidia ?? (existsSync("/dev/nvidia0") || process.env.CUDA_VISIBLE_DEVICES !== void 0)) {
    backend = "cuda";
  } else if (options.hasOpenCl ?? (existsSync("/usr/lib/aarch64-linux-gnu/libOpenCL.so.1") || existsSync("/usr/lib/x86_64-linux-gnu/libOpenCL.so.1"))) {
    backend = "opencl";
  }
  let freeDiskMB;
  try {
    const stats = statfsSync(options.probeDir ?? process.cwd());
    freeDiskMB = roundMB(stats.bsize * stats.bavail);
  } catch {
  }
  return {
    os: osKind(platform),
    arch,
    runtime,
    androidKernel,
    abi,
    backend,
    nodeVersion: process.version,
    totalMemMB: roundMB(options.totalMem ?? os.totalmem()),
    freeMemMB: roundMB(options.freeMem ?? os.freemem()),
    ...freeDiskMB !== void 0 ? { freeDiskMB } : {},
    cpuCount: options.cpuCount ?? (os.cpus().length || (typeof os.availableParallelism === "function" ? os.availableParallelism() : 1)),
    kernelRelease
  };
}
function defaultCacheDir() {
  return path.join(os.homedir(), ".gosoul", "cache");
}

// packages/deploy/src/manifest.ts
import { promises as fs2 } from "node:fs";
import path2 from "node:path";

// packages/deploy/src/checksum.ts
import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash2 = createHash("sha256");
    const stream = createReadStream(file);
    stream.on("data", (chunk) => hash2.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash2.digest("hex")));
  });
}
async function verifyFile(file, expectedSha256, expectedSize) {
  try {
    const stat = await fs.stat(file);
    if (expectedSize !== void 0 && stat.size !== expectedSize) {
      return { ok: false, size: stat.size, error: `\u6587\u4EF6\u5927\u5C0F\u4E0D\u5339\u914D\uFF1A\u671F\u671B ${expectedSize}\uFF0C\u5B9E\u9645 ${stat.size}` };
    }
    const sha = await sha256File(file);
    if (sha.toLowerCase() !== expectedSha256.toLowerCase()) {
      return { ok: false, sha256: sha, size: stat.size, error: `SHA-256 \u4E0D\u5339\u914D\uFF1A\u671F\u671B ${expectedSha256}\uFF0C\u5B9E\u9645 ${sha}` };
    }
    return { ok: true, sha256: sha, size: stat.size };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// packages/deploy/src/manifest.ts
var PLACEHOLDERS = /^(PINNED_VERSION|OFFICIAL_RELEASE_URL|VERIFIED_SHA256|REPLACE.*|TODO|TBD)$/i;
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function sourceProblems(source) {
  if (!isObject(source)) return [{ field: "source", message: "source \u5FC5\u987B\u662F\u5BF9\u8C61" }];
  if (source.kind === "local") {
    if (typeof source.path !== "string" || source.path.length === 0) return [{ field: "source.path", message: "\u672C\u5730\u8D44\u6E90\u5FC5\u987B\u7ED9\u51FA path" }];
    return [];
  }
  if (source.kind === "http" || source.kind === "https") {
    if (typeof source.url !== "string" || !/^https?:\/\//i.test(source.url)) {
      return [{ field: "source.url", message: "\u4E0B\u8F7D\u6E90\u5FC5\u987B\u662F http(s) URL" }];
    }
    if (PLACEHOLDERS.test(source.url)) return [{ field: "source.url", message: "\u4E0B\u8F7D\u6E90\u4ECD\u662F\u5360\u4F4D\u7B26" }];
    return [];
  }
  return [{ field: "source.kind", message: "source.kind \u5FC5\u987B\u662F local/http/https" }];
}
function validateManifest(manifest) {
  const problems = [];
  if (!isObject(manifest)) return [{ field: "$", message: "manifest \u5FC5\u987B\u662F\u5BF9\u8C61" }];
  if (manifest.schemaVersion !== 1) problems.push({ field: "schemaVersion", message: "\u5FC5\u987B\u4E3A 1" });
  if (manifest.kind !== "engine" && manifest.kind !== "model" && manifest.kind !== "tsumego-pack") problems.push({ field: "kind", message: "\u5FC5\u987B\u662F engine\u3001model \u6216 tsumego-pack" });
  for (const field of ["id", "version", "filename"]) {
    if (typeof manifest[field] !== "string" || manifest[field].length === 0) problems.push({ field, message: "\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32" });
  }
  if (typeof manifest.size !== "number" || !Number.isInteger(manifest.size) || manifest.size <= 0) {
    problems.push({ field: "size", message: "\u5FC5\u987B\u662F\u6B63\u6574\u6570\uFF08\u5B57\u8282\uFF09" });
  }
  if (typeof manifest.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(manifest.sha256) || PLACEHOLDERS.test(manifest.sha256)) {
    problems.push({ field: "sha256", message: "\u5FC5\u987B\u662F 64 \u4F4D\u5341\u516D\u8FDB\u5236 SHA-256\uFF08\u4E0D\u80FD\u662F\u5360\u4F4D\u7B26\uFF09" });
  }
  problems.push(...sourceProblems(manifest.source));
  if (typeof manifest.license !== "string" || manifest.license.length === 0) problems.push({ field: "license", message: "\u5FC5\u987B\u8BB0\u5F55\u8BB8\u53EF\u8BC1" });
  if (!isObject(manifest.provenance) || typeof manifest.provenance.project !== "string" || typeof manifest.provenance.upstream !== "string") {
    problems.push({ field: "provenance", message: "\u5FC5\u987B\u8BB0\u5F55 project \u4E0E upstream" });
  }
  if (manifest.kind === "engine") {
    if (!isObject(manifest.platform) || typeof manifest.platform.os !== "string" || typeof manifest.platform.arch !== "string") {
      problems.push({ field: "platform", message: "\u5F15\u64CE\u5FC5\u987B\u58F0\u660E platform.os / platform.arch" });
    }
    if (typeof manifest.backend !== "string") problems.push({ field: "backend", message: "\u5F15\u64CE\u5FC5\u987B\u58F0\u660E backend" });
    if (!["verified", "unverified", "planned"].includes(String(manifest.compatibility))) {
      problems.push({ field: "compatibility", message: "\u5FC5\u987B\u662F verified/unverified/planned" });
    }
  }
  if (manifest.kind === "model" && !["verified", "unverified", "planned"].includes(String(manifest.compatibility))) {
    problems.push({ field: "compatibility", message: "\u5FC5\u987B\u662F verified/unverified/planned" });
  }
  if (manifest.kind === "tsumego-pack") {
    if (typeof manifest.problemCount !== "number" || !Number.isInteger(manifest.problemCount) || manifest.problemCount <= 0) {
      problems.push({ field: "problemCount", message: "\u5FC5\u987B\u662F\u6B63\u6574\u6570" });
    }
    if (!Array.isArray(manifest.rankRange) || manifest.rankRange.length !== 2) {
      problems.push({ field: "rankRange", message: '\u5FC5\u987B\u662F\u957F\u5EA6\u4E3A 2 \u7684\u7EA7\u522B\u533A\u95F4\u6570\u7EC4\uFF0C\u5982 ["30k", "9d"]' });
    }
    if (!["makago-sgf", "sgf-collection", "makago-zip"].includes(String(manifest.format))) {
      problems.push({ field: "format", message: "\u5FC5\u987B\u662F makago-sgf / sgf-collection / makago-zip" });
    }
    if (!["verified", "unverified", "planned"].includes(String(manifest.compatibility))) {
      problems.push({ field: "compatibility", message: "\u5FC5\u987B\u662F verified/unverified/planned" });
    }
  }
  return problems;
}
function assertManifest(manifest) {
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error(`Manifest \u6821\u9A8C\u5931\u8D25\uFF1A
- ${problems.map((p) => `${p.field}: ${p.message}`).join("\n- ")}`);
}
function enginePlatformCompatible(engine, platform) {
  const os6 = platform.os === "android" ? "android" : platform.os;
  if (engine.platform.os !== os6) return { ok: false, reason: `\u5F15\u64CE\u9762\u5411 ${engine.platform.os}\uFF0C\u5F53\u524D ${os6}` };
  if (engine.platform.arch !== platform.arch) return { ok: false, reason: `\u5F15\u64CE\u9762\u5411 ${engine.platform.arch}\uFF0C\u5F53\u524D ${platform.arch}` };
  if (engine.backend !== "cpu" && engine.backend !== platform.backend) {
    return { ok: false, reason: `\u5F15\u64CE\u540E\u7AEF ${engine.backend} \u4E0E\u5F53\u524D\u53EF\u7528\u540E\u7AEF ${platform.backend} \u4E0D\u5339\u914D` };
  }
  if (engine.platform.abi && platform.abi !== "unknown" && engine.platform.abi !== platform.abi) {
    return { ok: false, reason: `ABI \u4E0D\u5339\u914D\uFF1A\u5F15\u64CE ${engine.platform.abi}\uFF0C\u5F53\u524D ${platform.abi}` };
  }
  return { ok: true };
}
async function createManifestFromFile(options) {
  const stat = await fs2.stat(options.file);
  const sha256 = await sha256File(options.file);
  const base = {
    schemaVersion: 1,
    id: options.id ?? path2.basename(options.file),
    version: options.version,
    filename: path2.basename(options.file),
    size: stat.size,
    sha256,
    source: options.source ?? { kind: "local", path: path2.resolve(options.file) },
    license: options.license,
    provenance: options.provenance,
    compatibility: options.compatibility ?? "verified"
  };
  if (options.kind === "engine") {
    if (!options.platform || !options.backend) throw new Error("\u751F\u6210\u5F15\u64CE Manifest \u9700\u8981 platform \u4E0E backend");
    return {
      ...base,
      kind: "engine",
      platform: options.platform,
      backend: options.backend
    };
  }
  if (options.kind === "tsumego-pack") {
    return {
      ...base,
      kind: "tsumego-pack",
      problemCount: options.problemCount ?? 1,
      rankRange: options.rankRange ?? ["30k", "9d"],
      format: options.format ?? "makago-sgf"
    };
  }
  return { ...base, kind: "model", ...options.network ? { network: options.network } : {} };
}

// packages/deploy/src/download.ts
import { createWriteStream, promises as fs3 } from "node:fs";
import { get } from "node:http";
import { get as getHttps } from "node:https";
import path3 from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
function cachePath(cacheDir, sha256, filename) {
  return path3.join(cacheDir, sha256.toLowerCase(), filename);
}
function request(url, headers, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? getHttps : get;
    const req = lib(url, { headers }, (res) => resolve(res));
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`\u4E0B\u8F7D\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09\uFF1A${url}`));
    });
    signal?.addEventListener("abort", () => req.destroy(new Error("\u4E0B\u8F7D\u5DF2\u53D6\u6D88")), { once: true });
  });
}
async function downloadHttp(url, dest, options, attempt = 0) {
  const headers = {};
  let start = 0;
  try {
    const stat = await fs3.stat(dest);
    start = stat.size;
    if (start > 0) headers.range = `bytes=${start}-`;
  } catch {
  }
  const res = await request(url, headers, options.timeoutMs ?? 3e4, options.signal);
  const status = res.statusCode ?? 0;
  if (status >= 300 && status < 400 && res.headers.location) {
    res.resume();
    const next = new URL(res.headers.location, url).toString();
    const tmp = `${dest}.tmp-${process.pid}`;
    await fs3.rm(tmp, { force: true });
    await downloadHttp(next, tmp, { ...options, signal: options.signal }, attempt);
    await fs3.rename(tmp, dest);
    return;
  }
  if (status === 416 && start > 0) {
    res.resume();
    return;
  }
  if (status !== 200 && status !== 206) {
    res.resume();
    throw new Error(`\u4E0B\u8F7D\u5931\u8D25\uFF1AHTTP ${status} ${url}`);
  }
  if (status === 200) start = 0;
  const total = Number(res.headers["content-length"] ?? 0) + start || options.size;
  let received = start;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      options.onProgress?.(received, total);
      callback(null, chunk);
    }
  });
  const stream = createWriteStream(dest, { flags: start > 0 ? "a" : "w" });
  try {
    await pipeline(res, meter, stream);
  } catch (error) {
    if (attempt < (options.retries ?? 2) && !options.signal?.aborted) {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      return downloadHttp(url, dest, options, attempt + 1);
    }
    throw error;
  }
}
async function copyLocal(source, dest, options) {
  const stat = await fs3.stat(source);
  if (stat.size !== options.size) throw new Error(`\u672C\u5730\u6587\u4EF6\u5927\u5C0F\u4E0D\u7B26\uFF1A\u671F\u671B ${options.size}\uFF0C\u5B9E\u9645 ${stat.size}`);
  await fs3.mkdir(path3.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}`;
  await fs3.copyFile(source, tmp);
  await fs3.rename(tmp, dest);
}
async function acquireResource(source, options) {
  const target = cachePath(options.cacheDir, options.sha256, options.filename);
  const reuse = async () => {
    try {
      const stat2 = await fs3.stat(target);
      if (stat2.size !== options.size) return false;
      const sha2 = await sha256File(target);
      return sha2.toLowerCase() === options.sha256.toLowerCase();
    } catch {
      return false;
    }
  };
  if (await reuse()) return target;
  if (options.offline) {
    throw new Error(`\u79BB\u7EBF\u6A21\u5F0F\uFF1A\u7F13\u5B58\u4E2D\u6CA1\u6709\u6821\u9A8C\u901A\u8FC7\u7684 ${options.filename}\uFF08${options.sha256}\uFF09`);
  }
  await fs3.mkdir(path3.dirname(target), { recursive: true });
  const tmp = `${target}.part`;
  await fs3.rm(tmp, { force: true });
  if (source.kind === "local") {
    await copyLocal(source.path, target, options);
  } else {
    const urls = [source.url, ...source.mirrors ?? []];
    let lastError;
    for (const url of urls) {
      try {
        await downloadHttp(url, tmp, options);
        await fs3.rename(tmp, target);
        lastError = void 0;
        break;
      } catch (error) {
        lastError = error;
        if (options.signal?.aborted) throw error;
      }
    }
    if (lastError) throw lastError;
  }
  const sha = await sha256File(target);
  if (sha.toLowerCase() !== options.sha256.toLowerCase()) {
    await fs3.rm(target, { force: true });
    throw new Error(`\u6821\u9A8C\u5931\u8D25\uFF1A${options.filename} \u671F\u671B ${options.sha256}\uFF0C\u5B9E\u9645 ${sha}`);
  }
  const stat = await fs3.stat(target);
  if (stat.size !== options.size) {
    await fs3.rm(target, { force: true });
    throw new Error(`\u5927\u5C0F\u6821\u9A8C\u5931\u8D25\uFF1A\u671F\u671B ${options.size}\uFF0C\u5B9E\u9645 ${stat.size}`);
  }
  return target;
}

// packages/deploy/src/state.ts
var TRANSITIONS = {
  IDLE: ["DETECTING", "DOWNLOADING_TSUMEGO_PACK", "CANCELLED"],
  DETECTING: ["CHECKING_COMPATIBILITY", "FAILED", "CANCELLED"],
  CHECKING_COMPATIBILITY: ["RESOLVING_DEPENDENCIES", "FAILED", "CANCELLED"],
  RESOLVING_DEPENDENCIES: ["DOWNLOADING_ENGINE", "FAILED", "CANCELLED"],
  DOWNLOADING_ENGINE: ["DOWNLOADING_MODEL", "VERIFYING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  DOWNLOADING_MODEL: ["VERIFYING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  DOWNLOADING_TSUMEGO_PACK: ["VERIFYING", "INSTALLING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  VERIFYING: ["INSTALLING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  INSTALLING: ["CONFIGURING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  CONFIGURING: ["STARTING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  STARTING: ["SELF_TESTING", "FAILED", "CANCELLED", "ROLLING_BACK"],
  SELF_TESTING: ["READY", "FAILED", "CANCELLED", "ROLLING_BACK"],
  READY: [],
  FAILED: ["ROLLING_BACK", "IDLE"],
  CANCELLED: ["ROLLING_BACK", "IDLE"],
  ROLLING_BACK: ["FAILED", "CANCELLED"]
};
var DeployStateMachine = class {
  current = "IDLE";
  history = ["IDLE"];
  get state() {
    return this.current;
  }
  get trail() {
    return this.history;
  }
  can(next) {
    return TRANSITIONS[this.current].includes(next);
  }
  transition(next) {
    if (!this.can(next)) throw new Error(`\u975E\u6CD5\u72B6\u6001\u8F6C\u6362\uFF1A${this.current} \u2192 ${next}`);
    this.current = next;
    this.history.push(next);
  }
};

// packages/deploy/src/config.ts
import { readFileSync as readFileSync2 } from "node:fs";
function buildAnalysisCfg(o) {
  const threads = o.threads?.analysis ?? 2;
  const search = o.threads?.search ?? 2;
  return [
    "# Generated by GoSoul Runtime Installer. Do not edit by hand.",
    `logDir = ${o.installDir}/logs`,
    "reportAnalysisWinratesAs = BLACK",
    `numAnalysisThreads = ${threads}`,
    `numSearchThreads = ${search}`,
    "logAllRequests = false",
    "logAllResponses = false",
    "logSearchInfo = false",
    ""
  ].join("\n");
}
function buildGtpCfg(o) {
  const search = o.threads?.search ?? 2;
  const visits = o.maxVisits ?? 200;
  const template = readFileSync2(new URL("../templates/gtp.cfg", import.meta.url), "utf8");
  const set = (text, key, value) => {
    const re = new RegExp(`^${key}\\s*=.*$`, "m");
    return re.test(text) ? text.replace(re, `${key} = ${value}`) : `${text}
${key} = ${value}`;
  };
  let cfg = template;
  cfg = set(cfg, "logDir", `${o.installDir}/logs`);
  cfg = set(cfg, "logAllGTPCommunication", "false");
  cfg = set(cfg, "logSearchInfo", "false");
  cfg = set(cfg, "logAllRequests", "false");
  cfg = set(cfg, "logAllResponses", "false");
  cfg = set(cfg, "numSearchThreads", String(search));
  cfg = set(cfg, "maxVisits", String(visits));
  return cfg;
}
function buildEngineConfig(o) {
  return {
    schemaVersion: 1,
    engine: { id: "katago", version: o.version, backend: o.backend },
    executable: o.executable,
    modelPath: o.modelPath,
    analysisConfig: `${o.installDir}/analysis.cfg`,
    gtpConfig: `${o.installDir}/gtp.cfg`,
    threads: { analysis: o.threads?.analysis ?? 2, search: o.threads?.search ?? 2 },
    maxVisits: o.maxVisits ?? 200
  };
}
function generateConfigs(o) {
  return {
    analysisCfg: buildAnalysisCfg(o),
    gtpCfg: buildGtpCfg(o),
    engineConfig: buildEngineConfig(o)
  };
}

// packages/deploy/src/index.ts
init_records();
init_registry();

// packages/deploy/src/gtp.ts
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
async function gtpHandshake(options) {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? 3e4;
  const args = ["gtp", "-model", options.modelPath, ...options.configPath ? ["-config", options.configPath] : []];
  const child = spawn(options.executable, args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...options.env ?? {}, NODE_OPTIONS: "" }
  });
  const responses = [];
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const rl = createInterface({ input: child.stdout });
  const waitFor = (command) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`GTP \u8D85\u65F6\uFF1A${command}`)), timeoutMs);
    const onLine = (line) => {
      const text = line.trim();
      if (text.startsWith("=") || text.startsWith("?")) {
        clearTimeout(timer);
        rl.off("line", onLine);
        if (text.startsWith("?")) reject(new Error(`GTP \u9519\u8BEF\uFF1A${command} \u2192 ${text}`));
        else resolve(text.replace(/^=\s*/, ""));
      }
    };
    rl.on("line", onLine);
    child.stdin.write(`${command}
`);
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("GTP \u5F15\u64CE\u542F\u52A8\u8D85\u65F6")), timeoutMs);
      child.once("spawn", () => {
        clearTimeout(timer);
        resolve();
      });
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    const version = await waitFor("version");
    responses.push(`version: ${version}`);
    responses.push(`boardsize: ${await waitFor("boardsize 19")}`);
    responses.push(`clear_board: ${await waitFor("clear_board")}`);
    child.stdin.write("quit\n");
    await new Promise((resolve) => {
      child.once("exit", () => resolve());
      setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 3e3);
    });
    return { ok: true, version, responses, durationMs: Date.now() - started };
  } catch (error) {
    child.kill("SIGKILL");
    return {
      ok: false,
      responses,
      error: `${error instanceof Error ? error.message : String(error)}${stderr ? `
${stderr.slice(-500)}` : ""}`,
      durationMs: Date.now() - started
    };
  } finally {
    rl.close();
  }
}

// packages/deploy/src/installer.ts
import { promises as fs6 } from "node:fs";
import path6 from "node:path";
init_records();
init_registry();
var INSTALLER_VERSION = "0.7.0-rc.1";
var MIN_FREE_MB = 64;
function sanitize(name5) {
  return name5.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "resource";
}
function instanceId(options) {
  return sanitize(`${options.engine.id}-${options.engine.version}-${options.engine.backend}-${options.model.id}`);
}
async function readInstance(installDir, registryPath) {
  try {
    const all = await (await Promise.resolve().then(() => (init_registry(), registry_exports))).readRegistry(registryPath);
    return all.engines.find((e) => e.installDir === installDir);
  } catch {
    return void 0;
  }
}
async function reuseIfValid(installDir, registryPath, engineSha, modelSha) {
  try {
    const record = JSON.parse(await fs6.readFile(path6.join(installDir, "installation-manifest.json"), "utf8"));
    if (record.engine?.sha256 !== engineSha || record.model?.sha256 !== modelSha) return void 0;
    for (const file of record.files) {
      const result = await verifyFile(path6.join(installDir, file.path), file.sha256, file.size);
      if (!result.ok) return void 0;
    }
    const instance = await readInstance(installDir, registryPath);
    if (!instance) return void 0;
    const verification = JSON.parse(await fs6.readFile(path6.join(installDir, "verification-report.json"), "utf8").catch(() => '{"selfTest":{"ok":true,"durationMs":0}}'));
    return {
      instance,
      state: "READY",
      reused: true,
      selfTest: verification.selfTest ?? { ok: true, durationMs: 0 },
      records: ["installation-manifest.json", "environment-report.json", "verification-report.json", "engine-config.json", "registry-entry.json"],
      durationMs: 0
    };
  } catch {
    return void 0;
  }
}
async function checkCancelled(signal) {
  if (signal?.aborted) throw new Error("\u5B89\u88C5\u5DF2\u53D6\u6D88");
}
async function installKataGo(options) {
  const started = Date.now();
  const machine = new DeployStateMachine();
  const destDir = path6.resolve(options.destDir);
  const cacheDir = path6.resolve(options.cacheDir ?? defaultCacheDir());
  const registryPath = path6.resolve(options.registryPath ?? defaultRegistryPath());
  const logFile = path6.join(destDir, "install.log");
  const progress = (state, message, percent) => {
    options.onProgress?.({ state, message, ...percent !== void 0 ? { percent } : {} });
    void appendLog(logFile, `[${state}] ${message}`).catch(() => {
    });
  };
  const move = (next, message, percent) => {
    machine.transition(next);
    progress(next, message, percent);
    options.log?.(`[${stateLabel(next)}] ${message}`);
  };
  const finalId = instanceId(options);
  const installDir = path6.join(destDir, finalId);
  await fs6.mkdir(destDir, { recursive: true });
  await appendLog(logFile, `installer ${INSTALLER_VERSION} start engine=${options.engine.id}@${options.engine.version} model=${options.model.id}`);
  const reuse = await reuseIfValid(installDir, registryPath, options.engine.sha256, options.model.sha256);
  if (reuse) {
    progress("READY", `\u5DF2\u5B89\u88C5\u4E14\u6821\u9A8C\u901A\u8FC7\uFF0C\u590D\u7528 ${installDir}`);
    options.log?.(`\u590D\u7528\u5DF2\u5B89\u88C5\u5F15\u64CE\uFF1A${installDir}`);
    return reuse;
  }
  let staging;
  try {
    move("DETECTING", "\u68C0\u6D4B\u5E73\u53F0\u4E0E\u786C\u4EF6");
    const platform = options.platform ?? detectPlatform({ probeDir: destDir });
    await checkCancelled(options.signal);
    move("CHECKING_COMPATIBILITY", `\u68C0\u67E5 ${options.engine.id}@${options.engine.version} \u4E0E ${platform.os}/${platform.arch}/${platform.backend} \u7684\u517C\u5BB9\u6027`);
    const compatible = enginePlatformCompatible(options.engine, platform);
    if (!compatible.ok) throw new Error(compatible.reason);
    if (options.engine.compatibility !== "verified" && options.allowUnverified !== true) {
      throw new Error(`\u5F15\u64CE Manifest \u6807\u8BB0\u4E3A ${options.engine.compatibility}\uFF1B\u5982\u786E\u8BA4\u98CE\u9669\uFF0C\u4F20 --allow-unverified`);
    }
    if (options.model.compatibility !== "verified" && options.allowUnverified !== true) {
      throw new Error(`\u6A21\u578B Manifest \u6807\u8BB0\u4E3A ${options.model.compatibility}\uFF1B\u5982\u786E\u8BA4\u98CE\u9669\uFF0C\u4F20 --allow-unverified`);
    }
    move("RESOLVING_DEPENDENCIES", "\u68C0\u67E5\u78C1\u76D8\u7A7A\u95F4\u4E0E\u7F13\u5B58\u76EE\u5F55");
    const needMB = Math.ceil((options.engine.size + options.model.size) * 2 / 1024 / 1024) + MIN_FREE_MB;
    if (platform.freeDiskMB !== void 0 && platform.freeDiskMB < needMB) {
      throw new Error(`\u78C1\u76D8\u7A7A\u95F4\u4E0D\u8DB3\uFF1A\u9700\u8981\u7EA6 ${needMB}MB\uFF0C\u53EF\u7528 ${platform.freeDiskMB}MB`);
    }
    await fs6.mkdir(cacheDir, { recursive: true });
    move("DOWNLOADING_ENGINE", `\u83B7\u53D6\u5F15\u64CE ${options.engine.filename}`);
    const engineFile = await acquireResource(options.engine.source, {
      cacheDir,
      filename: options.engine.filename,
      size: options.engine.size,
      sha256: options.engine.sha256,
      offline: options.offline,
      signal: options.signal,
      onProgress: (r, t) => progress("DOWNLOADING_ENGINE", `\u5F15\u64CE\u4E0B\u8F7D ${r}/${t}`, t ? Math.round(r / t * 100) : void 0)
    });
    await checkCancelled(options.signal);
    move("DOWNLOADING_MODEL", `\u83B7\u53D6\u6A21\u578B ${options.model.filename}`);
    const modelFile = await acquireResource(options.model.source, {
      cacheDir,
      filename: options.model.filename,
      size: options.model.size,
      sha256: options.model.sha256,
      offline: options.offline,
      signal: options.signal,
      onProgress: (r, t) => progress("DOWNLOADING_MODEL", `\u6A21\u578B\u4E0B\u8F7D ${r}/${t}`, t ? Math.round(r / t * 100) : void 0)
    });
    await checkCancelled(options.signal);
    move("VERIFYING", "\u6821\u9A8C\u7F13\u5B58\u6587\u4EF6 SHA-256 \u4E0E\u5927\u5C0F");
    for (const [file, expected] of [[engineFile, options.engine], [modelFile, options.model]]) {
      const result = await verifyFile(file, expected.sha256, expected.size);
      if (!result.ok) throw new Error(result.error);
    }
    move("INSTALLING", `\u5B89\u88C5\u5230 ${installDir}`);
    staging = `${installDir}.staging-${process.pid}-${Date.now()}`;
    await fs6.rm(staging, { recursive: true, force: true });
    await fs6.mkdir(path6.join(staging, "bin"), { recursive: true });
    await fs6.mkdir(path6.join(staging, "models"), { recursive: true });
    await fs6.mkdir(path6.join(staging, "logs"), { recursive: true });
    const executable = path6.join(staging, "bin", sanitize(options.engine.filename));
    const modelPath = path6.join(staging, "models", sanitize(options.model.filename));
    await fs6.copyFile(engineFile, executable);
    await fs6.chmod(executable, 493);
    await fs6.copyFile(modelFile, modelPath);
    move("CONFIGURING", "\u751F\u6210 analysis.cfg / gtp.cfg / engine-config.json");
    const cfg = generateConfigs({
      installDir: staging,
      executable,
      modelPath,
      backend: options.engine.backend,
      version: options.engine.version,
      ...options.threads ? { threads: options.threads } : {},
      ...options.maxVisits !== void 0 ? { maxVisits: options.maxVisits } : {}
    });
    const analysisCfg = path6.join(staging, "analysis.cfg");
    const gtpCfg = path6.join(staging, "gtp.cfg");
    await fs6.writeFile(analysisCfg, cfg.analysisCfg, "utf8");
    await fs6.writeFile(gtpCfg, cfg.gtpCfg, "utf8");
    move("STARTING", "\u542F\u52A8\u5F15\u64CE\u505A\u81EA\u68C0");
    const selfTest = await runSelfTest({ executable, modelPath, analysisCfg, gtpCfg, maxVisits: Math.min(options.maxVisits ?? 200, 64), gtp: options.gtpSelfTest !== false });
    if (!selfTest.ok) throw new Error(`\u5F15\u64CE\u81EA\u68C0\u5931\u8D25\uFF1A${selfTest.error ?? "\u672A\u77E5\u9519\u8BEF"}`);
    move("SELF_TESTING", `\u81EA\u68C0\u901A\u8FC7\uFF1A\u5F15\u64CE ${selfTest.engineVersion ?? "?"}\uFF0C\u5019\u9009 ${selfTest.candidates ?? 0}\uFF0CGTP ${selfTest.gtpVersion ?? "\u672A\u6D4B"}`);
    try {
      const stat = await fs6.stat(installDir);
      if (stat.isDirectory()) await fs6.rename(installDir, `${installDir}.broken-${Date.now()}`);
    } catch {
    }
    await fs6.rename(staging, installDir);
    staging = void 0;
    await fs6.mkdir(path6.join(installDir, "logs"), { recursive: true });
    const finalCfg = generateConfigs({
      installDir,
      executable: path6.join(installDir, "bin", path6.basename(executable)),
      modelPath: path6.join(installDir, "models", path6.basename(modelPath)),
      backend: options.engine.backend,
      version: options.engine.version,
      ...options.threads ? { threads: options.threads } : {},
      ...options.maxVisits !== void 0 ? { maxVisits: options.maxVisits } : {}
    });
    await fs6.writeFile(path6.join(installDir, "analysis.cfg"), finalCfg.analysisCfg, "utf8");
    await fs6.writeFile(path6.join(installDir, "gtp.cfg"), finalCfg.gtpCfg, "utf8");
    const installedFiles = [
      { path: "bin/" + path6.basename(executable), size: options.engine.size, sha256: options.engine.sha256 },
      { path: "models/" + path6.basename(modelPath), size: options.model.size, sha256: options.model.sha256 },
      { path: "analysis.cfg", size: Buffer.byteLength(finalCfg.analysisCfg), sha256: await sha256OfText(finalCfg.analysisCfg) },
      { path: "gtp.cfg", size: Buffer.byteLength(finalCfg.gtpCfg), sha256: await sha256OfText(finalCfg.gtpCfg) }
    ];
    const instance = {
      id: finalId,
      engineVersion: options.engine.version,
      modelId: options.model.id,
      installDir,
      executable: path6.join(installDir, "bin", path6.basename(executable)),
      modelPath: path6.join(installDir, "models", path6.basename(modelPath)),
      configPath: path6.join(installDir, "analysis.cfg"),
      backend: options.engine.backend,
      installedAt: (/* @__PURE__ */ new Date()).toISOString(),
      engineSha256: options.engine.sha256,
      modelSha256: options.model.sha256
    };
    const installation = {
      schemaVersion: 1,
      installerVersion: INSTALLER_VERSION,
      installedAt: instance.installedAt,
      platform,
      engine: options.engine,
      model: options.model,
      files: installedFiles,
      config: finalCfg.engineConfig
    };
    const records = await writeRecords(installDir, {
      installation,
      environment: { schemaVersion: 1, detectedAt: (/* @__PURE__ */ new Date()).toISOString(), platform },
      verification: { schemaVersion: 1, verifiedAt: (/* @__PURE__ */ new Date()).toISOString(), selfTest, files: installedFiles },
      instance
    });
    await upsertEngine(instance, registryPath);
    await appendLog(path6.join(installDir, "install.log"), `READY ${instance.id} ${instance.installDir}`);
    move("READY", "\u90E8\u7F72\u5B8C\u6210\u5E76\u6CE8\u518C");
    return { instance, state: "READY", reused: false, selfTest, records, durationMs: Date.now() - started };
  } catch (error) {
    if (staging) await fs6.rm(staging, { recursive: true, force: true }).catch(() => {
    });
    if (!["CANCELLED", "ROLLING_BACK"].includes(machine.state)) {
      try {
        machine.transition(options.signal?.aborted ? "CANCELLED" : "ROLLING_BACK");
      } catch {
      }
    }
    try {
      machine.transition(options.signal?.aborted ? "CANCELLED" : "FAILED");
    } catch {
    }
    const message = error instanceof Error ? error.message : String(error);
    await appendLog(logFile, `FAILED ${message}`);
    options.onProgress?.({ state: options.signal?.aborted ? "CANCELLED" : "FAILED", message });
    throw error;
  }
}
async function sha256OfText(text) {
  const { createHash: createHash4 } = await import("node:crypto");
  return createHash4("sha256").update(text).digest("hex");
}
async function runSelfTest(input) {
  const started = Date.now();
  const engine = new KataGoEngine({
    executable: input.executable,
    modelPath: input.modelPath,
    configPath: input.analysisCfg,
    healthCheckIntervalMs: 0,
    startupTimeoutMs: 6e4,
    gracefulStopMs: 3e3,
    env: { NODE_OPTIONS: "" }
  });
  try {
    await engine.start();
    const health = await engine.health(1e4);
    const evaluation = await engine.analyze({
      size: { w: 19, h: 19 },
      komi: 7.5,
      rules: "chinese",
      initialStones: [],
      initialPlayer: "B",
      moves: [],
      nodeIds: []
    }, { maxVisits: input.maxVisits, includeOwnership: false, topN: 3 });
    await engine.stop();
    let gtpVersion;
    if (input.gtp) {
      const gtp2 = await gtpHandshake({ executable: input.executable, modelPath: input.modelPath, configPath: input.gtpCfg });
      if (!gtp2.ok) return { ok: false, engineVersion: health.version, error: `GTP \u63E1\u624B\u5931\u8D25\uFF1A${gtp2.error}`, durationMs: Date.now() - started };
      gtpVersion = gtp2.version;
    }
    return {
      ok: true,
      engineVersion: health.version,
      ...gtpVersion ? { gtpVersion } : {},
      candidates: evaluation.candidates.length,
      visits: evaluation.visits,
      durationMs: Date.now() - started
    };
  } catch (error) {
    await engine.stop().catch(() => {
    });
    return { ok: false, error: error instanceof Error ? error.message : String(error), durationMs: Date.now() - started };
  }
}
function stateLabel(state) {
  return state;
}

// packages/deploy/src/tsumego-installer.ts
import { promises as fs7 } from "node:fs";
import path7 from "node:path";
var PACK_RECORD_FILE = "installed-pack.json";
async function installTsumegoPack(options) {
  const start = Date.now();
  const { pack, destDir, onProgress } = options;
  assertManifest(pack);
  if (pack.kind !== "tsumego-pack") {
    throw new Error(`\u671F\u671B kind=tsumego-pack\uFF0C\u5B9E\u9645\u4E3A ${pack.kind}`);
  }
  if (!options.allowUnverified && pack.compatibility !== "verified") {
    throw new Error(`\u9898\u5E93 ${pack.id} \u517C\u5BB9\u6027\u72B6\u6001\u4E3A ${pack.compatibility}\uFF0C\u672A\u663E\u5F0F\u5141\u8BB8\u5B89\u88C5`);
  }
  const installDir = path7.join(destDir, "tsumego", pack.id);
  const filePath = path7.join(installDir, pack.filename);
  const recordPath = path7.join(installDir, PACK_RECORD_FILE);
  try {
    const existingSha = await sha256File(filePath);
    if (existingSha.toLowerCase() === pack.sha256.toLowerCase()) {
      const instance2 = {
        id: pack.id,
        version: pack.version,
        installDir,
        filePath,
        problemCount: pack.problemCount,
        rankRange: pack.rankRange,
        format: pack.format,
        sha256: existingSha,
        installedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      onProgress?.({ state: "READY", message: `\u6B7B\u6D3B\u9898\u5E93 ${pack.id} \u5DF2\u5C31\u7EEA\uFF08\u590D\u7528\u672C\u5730\u7F13\u5B58\uFF09`, percent: 100 });
      return { instance: instance2, reused: true, durationMs: Date.now() - start };
    }
  } catch {
  }
  onProgress?.({ state: "DOWNLOADING_TSUMEGO_PACK", message: `\u6B63\u5728\u4E0B\u8F7D\u6B7B\u6D3B\u9898\u5E93 ${pack.id}\uFF08${pack.problemCount} \u9898\uFF09\u2026`, percent: 0 });
  const cacheDir = options.cacheDir ?? path7.join(destDir, "cache");
  const cachedPath = await acquireResource(pack.source, {
    cacheDir,
    filename: pack.filename,
    size: pack.size,
    sha256: pack.sha256,
    offline: options.offline,
    signal: options.signal,
    onProgress: (received, total) => {
      const pct3 = total > 0 ? Math.min(95, Math.round(received / total * 95)) : void 0;
      onProgress?.({ state: "DOWNLOADING_TSUMEGO_PACK", message: `\u4E0B\u8F7D ${pack.filename}\u2026`, percent: pct3 });
    }
  });
  onProgress?.({ state: "INSTALLING", message: `\u6B63\u5728\u5199\u5165\u9898\u5E93\u76EE\u5F55 ${installDir}\u2026`, percent: 96 });
  await fs7.mkdir(installDir, { recursive: true });
  const tmpFile = `${filePath}.tmp-${process.pid}`;
  await fs7.copyFile(cachedPath, tmpFile);
  await fs7.rename(tmpFile, filePath);
  const instance = {
    id: pack.id,
    version: pack.version,
    installDir,
    filePath,
    problemCount: pack.problemCount,
    rankRange: pack.rankRange,
    format: pack.format,
    sha256: pack.sha256,
    installedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await fs7.writeFile(recordPath, `${JSON.stringify(instance, null, 2)}
`, "utf8");
  onProgress?.({ state: "READY", message: `\u6B7B\u6D3B\u9898\u5E93 ${pack.id} \u5B89\u88C5\u5B8C\u6210`, percent: 100 });
  return { instance, reused: false, durationMs: Date.now() - start };
}
async function listInstalledTsumegoPacks(destDir) {
  const root = path7.join(destDir, "tsumego");
  const out = [];
  let entries = [];
  try {
    entries = await fs7.readdir(root);
  } catch {
    return out;
  }
  for (const name5 of entries) {
    const recPath = path7.join(root, name5, PACK_RECORD_FILE);
    try {
      const raw = JSON.parse(await fs7.readFile(recPath, "utf8"));
      await fs7.stat(raw.filePath);
      out.push(raw);
    } catch {
    }
  }
  return out;
}

// packages/evaluator/src/types.ts
var DEFAULT_PHASE_RANGE = {
  openingEnd: 50,
  endgameStart: 150
};
var DEFAULT_QUALITY_THRESHOLDS = {
  best: { maxScoreLoss: 0.2, maxWinrateLoss: 0.01 },
  good: { maxScoreLoss: 0.7, maxWinrateLoss: 0.02 },
  normal: { maxScoreLoss: 2, maxWinrateLoss: 0.05 },
  inaccuracy: { maxScoreLoss: 4.5, maxWinrateLoss: 0.12 },
  mistake: { maxScoreLoss: 8, maxWinrateLoss: 0.25 },
  minVisits: 10
};

// packages/evaluator/src/loss-calculator.ts
function toMoverScore(scoreLeadBlack, mover) {
  return mover === "B" ? scoreLeadBlack : -scoreLeadBlack;
}
function toMoverWinrate(winrateBlack, mover) {
  return mover === "B" ? winrateBlack : 1 - winrateBlack;
}
function sameEvalConfig(a, b) {
  return a.size.w === b.size.w && a.size.h === b.size.h && a.metadata.rules === b.metadata.rules && a.metadata.komi === b.metadata.komi && a.toPlay === b.toPlay;
}
function findCandidate(ev, movePoint) {
  for (let i = 0; i < ev.candidates.length; i++) {
    const c = ev.candidates[i];
    if (samePoint(c.move, movePoint)) {
      return { candidate: c, rank: i + 1 };
    }
  }
  return void 0;
}
function calculateMoveLoss(input, minVisits = 10) {
  const { nodeId, turn, move, rootEval, supplementalEval, sameRootVerified } = input;
  if (!move) {
    return {
      nodeId,
      turn,
      color: null,
      movePoint: null,
      bestMove: null,
      bestScore: 0,
      playedScore: 0,
      bestWinrate: 0.5,
      playedWinrate: 0.5,
      scoreLoss: 0,
      winrateLoss: 0,
      candidateRank: null,
      playedVisits: 0,
      rootVisits: rootEval?.visits ?? 0,
      reliable: false,
      unreliableReason: "missing-move",
      needsAllowMoves: false
    };
  }
  const mover = move.color;
  if (!rootEval) {
    return {
      nodeId,
      turn,
      color: mover,
      movePoint: move.point,
      bestMove: null,
      bestScore: 0,
      playedScore: 0,
      bestWinrate: 0.5,
      playedWinrate: 0.5,
      scoreLoss: 0,
      winrateLoss: 0,
      candidateRank: null,
      playedVisits: 0,
      rootVisits: 0,
      reliable: false,
      unreliableReason: "missing-root-eval",
      needsAllowMoves: true
    };
  }
  if (rootEval.toPlay !== mover) {
    return {
      nodeId,
      turn,
      color: mover,
      movePoint: move.point,
      bestMove: rootEval.candidates[0]?.move ?? null,
      bestScore: 0,
      playedScore: 0,
      bestWinrate: 0.5,
      playedWinrate: 0.5,
      scoreLoss: 0,
      winrateLoss: 0,
      candidateRank: null,
      playedVisits: 0,
      rootVisits: rootEval.visits,
      reliable: false,
      unreliableReason: "root-player-mismatch",
      needsAllowMoves: false
    };
  }
  const topCand = rootEval.candidates[0];
  const bestMove = topCand?.move ?? null;
  const bestScore = toMoverScore(topCand?.scoreLead ?? rootEval.scoreLead, mover);
  const bestWinrate = toMoverWinrate(topCand?.winrate ?? rootEval.winrate, mover);
  const directMatch = findCandidate(rootEval, move.point);
  if (directMatch) {
    const { candidate, rank } = directMatch;
    const playedScore = toMoverScore(candidate.scoreLead, mover);
    const playedWinrate = toMoverWinrate(candidate.winrate, mover);
    const scoreLoss = Math.max(0, bestScore - playedScore);
    const winrateLoss = Math.max(0, bestWinrate - playedWinrate);
    const lowVisits = !rootEval.isFinal || rootEval.visits < minVisits || candidate.visits < minVisits;
    return {
      nodeId,
      turn,
      color: mover,
      movePoint: move.point,
      bestMove,
      bestScore,
      playedScore,
      bestWinrate,
      playedWinrate,
      scoreLoss,
      winrateLoss,
      candidateRank: rank,
      playedVisits: candidate.visits,
      rootVisits: rootEval.visits,
      reliable: !lowVisits,
      unreliableReason: lowVisits ? "low-visits-or-partial" : void 0,
      needsAllowMoves: false
    };
  }
  if (supplementalEval) {
    if (sameRootVerified !== true || !sameEvalConfig(rootEval, supplementalEval)) {
      return {
        nodeId,
        turn,
        color: mover,
        movePoint: move.point,
        bestMove,
        bestScore,
        playedScore: bestScore,
        bestWinrate,
        playedWinrate: bestWinrate,
        scoreLoss: 0,
        winrateLoss: 0,
        candidateRank: null,
        playedVisits: 0,
        rootVisits: rootEval.visits,
        reliable: false,
        unreliableReason: "root-mismatch",
        needsAllowMoves: true
      };
    }
    const supMatch = findCandidate(supplementalEval, move.point);
    const playedScore = toMoverScore(supMatch?.candidate.scoreLead ?? supplementalEval.scoreLead, mover);
    const playedWinrate = toMoverWinrate(supMatch?.candidate.winrate ?? supplementalEval.winrate, mover);
    const playedVisits = supMatch?.candidate.visits ?? supplementalEval.visits;
    const scoreLoss = Math.max(0, bestScore - playedScore);
    const winrateLoss = Math.max(0, bestWinrate - playedWinrate);
    const lowVisits = !supplementalEval.isFinal || playedVisits < minVisits;
    return {
      nodeId,
      turn,
      color: mover,
      movePoint: move.point,
      bestMove,
      bestScore,
      playedScore,
      bestWinrate,
      playedWinrate,
      scoreLoss,
      winrateLoss,
      candidateRank: null,
      playedVisits,
      rootVisits: rootEval.visits,
      reliable: !lowVisits,
      unreliableReason: lowVisits ? "low-visits-or-partial" : void 0,
      needsAllowMoves: false
    };
  }
  return {
    nodeId,
    turn,
    color: mover,
    movePoint: move.point,
    bestMove,
    bestScore,
    playedScore: bestScore,
    bestWinrate,
    playedWinrate: bestWinrate,
    scoreLoss: 0,
    winrateLoss: 0,
    candidateRank: null,
    playedVisits: 0,
    rootVisits: rootEval.visits,
    reliable: false,
    unreliableReason: "missing-played-move",
    needsAllowMoves: true
  };
}

// packages/evaluator/src/quality-classifier.ts
function mergeThresholds(partial) {
  if (!partial) return DEFAULT_QUALITY_THRESHOLDS;
  return {
    best: partial.best ?? DEFAULT_QUALITY_THRESHOLDS.best,
    good: partial.good ?? DEFAULT_QUALITY_THRESHOLDS.good,
    normal: partial.normal ?? DEFAULT_QUALITY_THRESHOLDS.normal,
    inaccuracy: partial.inaccuracy ?? DEFAULT_QUALITY_THRESHOLDS.inaccuracy,
    mistake: partial.mistake ?? DEFAULT_QUALITY_THRESHOLDS.mistake,
    minVisits: partial.minVisits ?? DEFAULT_QUALITY_THRESHOLDS.minVisits
  };
}
function classifyMoveQuality(loss, thresholds = DEFAULT_QUALITY_THRESHOLDS) {
  if (!loss.reliable) return "uncertain";
  const ls = Math.max(0, loss.scoreLoss);
  const lw = Math.max(0, loss.winrateLoss);
  if (ls <= thresholds.best.maxScoreLoss && lw <= thresholds.best.maxWinrateLoss) return "best";
  if (ls <= thresholds.good.maxScoreLoss && lw <= thresholds.good.maxWinrateLoss) return "good";
  if (ls <= thresholds.normal.maxScoreLoss && lw <= thresholds.normal.maxWinrateLoss) return "normal";
  if (ls <= thresholds.inaccuracy.maxScoreLoss && lw <= thresholds.inaccuracy.maxWinrateLoss) return "inaccuracy";
  if (ls <= thresholds.mistake.maxScoreLoss && lw <= thresholds.mistake.maxWinrateLoss) return "mistake";
  return "blunder";
}

// packages/evaluator/src/agreement-tracker.ts
function extractStreaks(points, color, kind, minLength = 3) {
  const streaks = [];
  let startTurn = -1;
  let endTurn = -1;
  let len = 0;
  const flush = () => {
    if (len >= minLength) {
      streaks.push({ color, kind, startTurn, endTurn, length: len });
    }
    startTurn = -1;
    endTurn = -1;
    len = 0;
  };
  for (const pt of points) {
    if (pt.color !== color) continue;
    if (pt.tier === "uncertain") {
      flush();
      continue;
    }
    const hit = kind === "top1" ? pt.isTop1 : pt.isGoodOrBetter;
    if (hit) {
      if (len === 0) startTurn = pt.turn;
      endTurn = pt.turn;
      len++;
    } else {
      flush();
    }
  }
  flush();
  return streaks;
}
function computeAgreementMetrics(points, color) {
  let validMoves = 0;
  let top1Count = 0;
  let top5Count = 0;
  let goodOrBetterCount = 0;
  for (const pt of points) {
    if (pt.color !== color) continue;
    if (pt.tier === "uncertain") continue;
    validMoves++;
    if (pt.isTop1) top1Count++;
    if (pt.isTop5) top5Count++;
    if (pt.isGoodOrBetter) goodOrBetterCount++;
  }
  const streaks = [
    ...extractStreaks(points, color, "top1", 3),
    ...extractStreaks(points, color, "good", 4)
  ];
  return {
    validMoves,
    top1Count,
    top5Count,
    goodOrBetterCount,
    top1Rate: validMoves > 0 ? top1Count / validMoves : 0,
    top5Rate: validMoves > 0 ? top5Count / validMoves : 0,
    goodRate: validMoves > 0 ? goodOrBetterCount / validMoves : 0,
    streaks
  };
}

// packages/evaluator/src/difficulty-model.ts
function clamp01(v2) {
  if (!Number.isFinite(v2)) return 0;
  return Math.max(0, Math.min(1, v2));
}
function computeDifficultyMetrics(rootEval) {
  if (!rootEval || rootEval.candidates.length === 0) {
    return { complexityC: 0, precisionPressureP: 0, tacticalVolatilityT: 0, calibrated: false };
  }
  const top5 = rootEval.candidates.slice(0, 5);
  const k = top5.length;
  let complexityC = 0;
  if (k > 1) {
    const priors = top5.map((c) => Math.max(0, c.prior));
    const sum = priors.reduce((acc, p) => acc + p, 0);
    if (sum > 0) {
      let entropy = 0;
      for (const p of priors) {
        const prob = p / sum;
        if (prob > 0) entropy -= prob * Math.log(prob);
      }
      complexityC = clamp01(entropy / Math.log(k));
    }
  }
  let precisionPressureP = 0;
  if (k >= 2) {
    const gap = Math.abs(top5[0].scoreLead - top5[1].scoreLead);
    precisionPressureP = clamp01(1 - Math.exp(-gap / 3));
  }
  let tacticalVolatilityT = 0;
  if (k >= 2) {
    const mean = top5.reduce((acc, c) => acc + c.winrate, 0) / k;
    const variance = top5.reduce((acc, c) => acc + (c.winrate - mean) ** 2, 0) / k;
    const std = Math.sqrt(variance);
    tacticalVolatilityT = clamp01(std / 0.25);
  }
  return {
    complexityC,
    precisionPressureP,
    tacticalVolatilityT,
    calibrated: false
  };
}

// packages/evaluator/src/blunder-filter.ts
function manhattan(a, b) {
  if (!a || !b) return null;
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
function extractBlunders(entries, suppressRepeatedBlunders) {
  const items = [];
  const lastByColor = /* @__PURE__ */ new Map();
  for (const { loss, tier } of entries) {
    if (!loss.color) continue;
    if (tier !== "inaccuracy" && tier !== "mistake" && tier !== "blunder") continue;
    let suppressed = false;
    let suppressionReason;
    if (suppressRepeatedBlunders) {
      const prev = lastByColor.get(loss.color);
      if ((loss.bestWinrate < 0.03 || loss.bestScore < -30) && prev) {
        suppressed = true;
        suppressionReason = "decided-losing-position";
      } else if (prev && loss.turn - prev.turn <= 3) {
        const dist = manhattan(loss.movePoint, prev.point);
        if (dist !== null && dist <= 4) {
          suppressed = true;
          suppressionReason = "repeated-local-sequence";
        }
      }
    }
    items.push({
      nodeId: loss.nodeId,
      turn: loss.turn,
      color: loss.color,
      tier,
      movePoint: loss.movePoint,
      bestMove: loss.bestMove,
      scoreLoss: loss.scoreLoss,
      winrateLoss: loss.winrateLoss,
      suppressed,
      suppressionReason
    });
    if (!suppressed) {
      lastByColor.set(loss.color, { turn: loss.turn, point: loss.movePoint });
    }
  }
  return items;
}

// packages/evaluator/src/strength-model.ts
function featuresOf(sample) {
  return {
    avgScoreLoss: sample.avgScoreLoss,
    goodRate: sample.goodRate,
    top1Rate: sample.top1Rate ?? 0,
    avgWinrateLoss: sample.avgWinrateLoss ?? 0,
    blunderRate: sample.blunderRate ?? 0,
    mistakeRate: sample.mistakeRate ?? 0,
    inaccuracyRate: sample.inaccuracyRate ?? 0,
    bestRate: sample.bestRate ?? 0,
    avgComplexity: sample.avgComplexity ?? 0,
    avgPrecisionPressure: sample.avgPrecisionPressure ?? 0,
    avgTacticalVolatility: sample.avgTacticalVolatility ?? 0
  };
}
function predict(model, features) {
  let y = model.bias;
  model.featureNames.forEach((name5, i) => {
    y += model.weights[i] * ((features[name5] - model.mean[i]) / (model.scale[i] || 1));
  });
  return y;
}
function isStrengthModelReliable(model) {
  return !!model && model.validation.sampleCount >= 50 && model.validation.mae <= 1.5 && model.validation.withinOne >= 0.6;
}
function predictRankOrdinal(model, sample) {
  return predict(model, featuresOf(sample));
}

// packages/evaluator/src/strength-estimator.ts
var MIN_EFFECTIVE_MOVES_FOR_STRENGTH = 30;
function rankOrdinal(rank) {
  const m = /(\d+)\s*([kd])/i.exec(rank);
  if (!m) return 0;
  const n = Number(m[1]);
  return m[2].toLowerCase() === "d" ? 18 + n : 18 - n;
}
var DEFAULT_EXPERIMENTAL_BUCKETS = [
  { rankRange: "\u4E1A\u4F59 6\u6BB5 \u2013 \u804C\u4E1A\u521D\u6BB5", maxAvgScoreLoss: 0.7, minGoodRate: 0.75, sampleCount: 0 },
  { rankRange: "\u4E1A\u4F59 5\u6BB5 \u2013 6\u6BB5", maxAvgScoreLoss: 1.2, minGoodRate: 0.65, sampleCount: 0 },
  { rankRange: "\u4E1A\u4F59 3\u6BB5 \u2013 5\u6BB5", maxAvgScoreLoss: 1.9, minGoodRate: 0.55, sampleCount: 0 },
  { rankRange: "\u4E1A\u4F59 1\u6BB5 \u2013 3\u6BB5", maxAvgScoreLoss: 3, minGoodRate: 0, sampleCount: 0 },
  { rankRange: "\u4E1A\u4F59 5\u7EA7 \u2013 1\u6BB5", maxAvgScoreLoss: 5, minGoodRate: 0, sampleCount: 0 },
  { rankRange: "\u4E1A\u4F59 10\u7EA7 \u2013 5\u7EA7", maxAvgScoreLoss: Number.POSITIVE_INFINITY, minGoodRate: 0, sampleCount: 0 }
];
function estimateStrength(timeline, color, garbageTimeThreshold = 0.98, calibrationProfile) {
  const hasModel = !!calibrationProfile?.model;
  const isCalibrated = !!calibrationProfile?.calibrated && calibrationProfile.buckets.length > 0 && (!hasModel || isStrengthModelReliable(calibrationProfile.model));
  const experimentalLabel = isCalibrated ? "\u5DF2\u6821\u51C6" : "\u5B9E\u9A8C/\u672A\u6821\u51C6";
  const effective = timeline.filter((pt) => {
    if (pt.color !== color) return false;
    if (pt.tier === "uncertain") return false;
    if (pt.blackWinrate > garbageTimeThreshold || pt.blackWinrate < 1 - garbageTimeThreshold) return false;
    return true;
  });
  const effectiveMoves = effective.length;
  if (effectiveMoves < MIN_EFFECTIVE_MOVES_FOR_STRENGTH) {
    return {
      rankRange: "\u6837\u672C\u91CF\u4E0D\u8DB3",
      confidence: "insufficient",
      effectiveMoves,
      calibrated: isCalibrated,
      experimentalLabel,
      corpusName: calibrationProfile?.corpusName,
      basisNote: `[${experimentalLabel}] \u6709\u6548\u624B\u6570 ${effectiveMoves} \u624B\uFF08\u4F4E\u4E8E ${MIN_EFFECTIVE_MOVES_FOR_STRENGTH} \u624B\u9608\u503C\uFF0C\u4E0D\u8F93\u51FA\u6BB5\u4F4D\u4F30\u8BA1\uFF09`
    };
  }
  if (!isCalibrated) {
    const quality = effective.filter((p) => p.isGoodOrBetter).length / effectiveMoves;
    return {
      rankRange: "\u672A\u6821\u51C6\uFF08\u4EC5\u8BC4\u4F30\u53D1\u6325\u8D28\u91CF\uFF09",
      confidence: effectiveMoves >= 80 ? "medium" : "low",
      effectiveMoves,
      calibrated: false,
      experimentalLabel: "\u5B9E\u9A8C/\u672A\u6821\u51C6",
      basisNote: `[\u5B9E\u9A8C/\u672A\u6821\u51C6] \u57FA\u4E8E ${effectiveMoves} \u624B\u6709\u6548\u5C40\u9762\uFF0C\u597D\u624B\u7387 ${(quality * 100).toFixed(1)}%\uFF1B\u5F53\u524D\u6821\u51C6\u6837\u672C/\u6A21\u578B\u672A\u8FBE\u5230\u53EF\u4FE1\u95E8\u69DB\uFF0C\u4E0D\u8F93\u51FA\u7EDD\u5BF9\u6BB5\u4F4D\uFF0C\u907F\u514D\u628A\u804C\u4E1A\u68CB\u624B\u8BEF\u62A5\u4E3A 5\u20136 \u6BB5\u3002`
    };
  }
  const avgLoss = effective.reduce((s, p) => s + p.scoreLoss, 0) / effectiveMoves;
  const top1Rate = effective.filter((p) => p.isTop1).length / effectiveMoves;
  const goodRate = effective.filter((p) => p.isGoodOrBetter).length / effectiveMoves;
  const buckets = isCalibrated ? [...calibrationProfile.buckets].sort((a, b) => rankOrdinal(b.rankRange) - rankOrdinal(a.rankRange)) : DEFAULT_EXPERIMENTAL_BUCKETS;
  const avgWinrateLoss = effective.reduce((s, p) => s + p.winrateLoss, 0) / effectiveMoves;
  const rate = (tier) => effective.filter((p) => p.tier === tier).length / effectiveMoves;
  const avgDifficulty = effective.reduce((acc, p) => ({
    c: acc.c + p.difficulty.complexityC,
    p: acc.p + p.difficulty.precisionPressureP,
    t: acc.t + p.difficulty.tacticalVolatilityT
  }), { c: 0, p: 0, t: 0 });
  let matched = buckets[buckets.length - 1];
  let modelText = "";
  if (isCalibrated && calibrationProfile.model) {
    const predicted = predictRankOrdinal(calibrationProfile.model, {
      actualRank: "",
      avgScoreLoss: avgLoss,
      goodRate,
      top1Rate,
      avgWinrateLoss,
      blunderRate: rate("blunder"),
      mistakeRate: rate("mistake"),
      inaccuracyRate: rate("inaccuracy"),
      bestRate: rate("best"),
      avgComplexity: avgDifficulty.c / effectiveMoves,
      avgPrecisionPressure: avgDifficulty.p / effectiveMoves,
      avgTacticalVolatility: avgDifficulty.t / effectiveMoves,
      effectiveMoves
    });
    const safePredicted = Math.max(0, Math.min(30, predicted));
    matched = buckets.reduce((best, b) => Math.abs(rankOrdinal(b.rankRange) - safePredicted) < Math.abs(rankOrdinal(best.rankRange) - safePredicted) ? b : best, buckets[buckets.length - 1]);
    const v2 = calibrationProfile.model.validation;
    modelText = `\uFF0C\u56DE\u5F52\u9884\u6D4B\u5E8F\u4F4D ${safePredicted.toFixed(1)}\uFF085-fold MAE ${v2.mae.toFixed(2)} \u7EA7\uFF0C\xB11\u7EA7 ${(v2.withinOne * 100).toFixed(0)}%\uFF09`;
  } else {
    for (const b of buckets) {
      if (avgLoss <= b.maxAvgScoreLoss && goodRate >= b.minGoodRate) {
        matched = b;
        break;
      }
    }
  }
  const confidence = effectiveMoves >= 80 ? "high" : effectiveMoves >= 50 ? "medium" : "low";
  const calibText = isCalibrated ? `\u5DF2\u6821\u51C6\uFF08\u5BF9\u5C40\u5E93\uFF1A${calibrationProfile.corpusName}\uFF0C\u6837\u672C ${calibrationProfile.sampleCount} \u5C40\uFF09` : "\u5B9E\u9A8C/\u672A\u6821\u51C6\uFF08\u672A\u7ECF\u771F\u5B9E\u5BF9\u5C40\u5E93\u6821\u51C6\uFF0C\u4EC5\u4F9B\u53C2\u8003\uFF09";
  return {
    rankRange: matched.rankRange,
    confidence,
    effectiveMoves,
    calibrated: isCalibrated,
    experimentalLabel,
    corpusName: calibrationProfile?.corpusName,
    basisNote: `[${calibText}] \u57FA\u4E8E ${effectiveMoves} \u624B\u6709\u6548\u5C40\u9762\uFF08\u5254\u9664\u80DC\u7387 >${Math.round(garbageTimeThreshold * 100)}% \u5783\u573E\u65F6\u95F4\uFF09\uFF0C\u5E73\u5747\u76EE\u5DEE\u635F\u5931 ${avgLoss.toFixed(2)}\uFF0C\u4E00\u9009\u543B\u5408 ${(top1Rate * 100).toFixed(1)}%\uFF0C\u597D\u624B\u7387 ${(goodRate * 100).toFixed(1)}%${modelText}`
  };
}

// packages/evaluator/src/pipeline.ts
function emptyDistribution() {
  return {
    best: 0,
    good: 0,
    normal: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    uncertain: 0
  };
}
function summarizePlayerPhase(points, color) {
  const dist = emptyDistribution();
  let totalMoves = 0;
  let validMoves = 0;
  let sumScoreLoss = 0;
  let sumWinrateLoss = 0;
  let sumC = 0;
  let sumP = 0;
  let sumT = 0;
  for (const pt of points) {
    if (pt.color !== color) continue;
    totalMoves++;
    dist[pt.tier]++;
    if (pt.tier !== "uncertain") {
      validMoves++;
      sumScoreLoss += pt.scoreLoss;
      sumWinrateLoss += pt.winrateLoss;
      sumC += pt.difficulty.complexityC;
      sumP += pt.difficulty.precisionPressureP;
      sumT += pt.difficulty.tacticalVolatilityT;
    }
  }
  return {
    totalMoves,
    validMoves,
    avgScoreLoss: validMoves > 0 ? sumScoreLoss / validMoves : 0,
    avgWinrateLoss: validMoves > 0 ? sumWinrateLoss / validMoves : 0,
    agreement: computeAgreementMetrics(points, color),
    qualityDistribution: dist,
    avgDifficulty: {
      complexityC: validMoves > 0 ? sumC / validMoves : 0,
      precisionPressureP: validMoves > 0 ? sumP / validMoves : 0,
      tacticalVolatilityT: validMoves > 0 ? sumT / validMoves : 0,
      calibrated: false
    }
  };
}
function inPhase(turn, phase, range) {
  switch (phase) {
    case "all":
      return true;
    case "opening":
      return turn <= range.openingEnd;
    case "middlegame":
      return turn > range.openingEnd && turn < range.endgameStart;
    case "endgame":
      return turn >= range.endgameStart;
    case "custom": {
      if (!range.customRange) return false;
      const [s, e] = range.customRange;
      return turn >= s && turn <= e;
    }
  }
}
function evaluateGame(input) {
  const phases = {
    openingEnd: input.phases?.openingEnd ?? DEFAULT_PHASE_RANGE.openingEnd,
    endgameStart: input.phases?.endgameStart ?? DEFAULT_PHASE_RANGE.endgameStart,
    customRange: input.phases?.customRange
  };
  const thresholds = mergeThresholds(input.options?.thresholds);
  const suppressRepeated = input.options?.suppressRepeatedBlunders ?? true;
  const garbageThreshold = input.options?.garbageTimeWinrateThreshold ?? 0.98;
  const calibrationProfile = input.options?.calibrationProfile;
  const evaluatedEntries = [];
  const movesNeedingAllowMoves = [];
  for (const m of input.moves) {
    const loss = calculateMoveLoss(m, thresholds.minVisits);
    const tier = classifyMoveQuality(loss, thresholds);
    const difficulty = computeDifficultyMetrics(m.rootEval);
    if (loss.needsAllowMoves) movesNeedingAllowMoves.push(m.turn);
    const blackWinrate = loss.color ? loss.color === "B" ? loss.playedWinrate : 1 - loss.playedWinrate : m.rootEval?.winrate ?? 0.5;
    const blackScoreLead = loss.color ? loss.color === "B" ? loss.playedScore : -loss.playedScore : m.rootEval?.scoreLead ?? 0;
    const point = {
      nodeId: loss.nodeId,
      turn: loss.turn,
      color: loss.color,
      movePoint: loss.movePoint,
      blackWinrate,
      blackScoreLead,
      scoreLoss: loss.scoreLoss,
      winrateLoss: loss.winrateLoss,
      tier,
      candidateRank: loss.candidateRank,
      isTop1: loss.reliable && loss.candidateRank === 1,
      isTop5: loss.reliable && loss.candidateRank !== null && loss.candidateRank <= 5,
      isGoodOrBetter: tier === "best" || tier === "good",
      difficulty,
      needsAllowMoves: loss.needsAllowMoves
    };
    evaluatedEntries.push({ loss, tier, point });
  }
  const timeline = evaluatedEntries.map((e) => e.point);
  const phaseKeys = ["all", "opening", "middlegame", "endgame", "custom"];
  const byPhase = {};
  for (const phase of phaseKeys) {
    const filtered = evaluatedEntries.filter((e) => inPhase(e.point.turn, phase, phases));
    const pts = filtered.map((e) => e.point);
    byPhase[phase] = {
      black: summarizePlayerPhase(pts, "B"),
      white: summarizePlayerPhase(pts, "W"),
      blunders: extractBlunders(filtered, suppressRepeated)
    };
  }
  return {
    gameId: input.gameId,
    configHash: input.configHash,
    rules: input.rules,
    komi: input.komi,
    boardSize: input.boardSize,
    phases,
    byPhase,
    timeline,
    strength: {
      black: estimateStrength(timeline, "B", garbageThreshold, calibrationProfile),
      white: estimateStrength(timeline, "W", garbageThreshold, calibrationProfile)
    },
    provenance: {
      evaluatedAt: Date.now(),
      totalMoves: input.moves.length,
      movesNeedingAllowMoves,
      sameRootEnforced: evaluatedEntries.every((e) => e.loss.unreliableReason !== "root-mismatch" && e.loss.unreliableReason !== "root-player-mismatch")
    }
  };
}

// packages/evaluator/src/adapter.ts
function buildMoveInputsFromGame(game, supplementalMap, targetNode) {
  const line = game.lineThrough(targetNode);
  const inputs = [];
  for (let i = 1; i < line.length; i++) {
    const prevNode = line[i - 1];
    const currNode = line[i];
    if (!currNode.move) continue;
    const rootEval = game.evalCache.get(prevNode.id);
    const supplementalEval = supplementalMap?.get(currNode.id);
    inputs.push({
      nodeId: currNode.id,
      turn: i,
      move: currNode.move,
      rootEval,
      supplementalEval,
      sameRootVerified: supplementalEval ? true : void 0
    });
  }
  return inputs;
}
async function evaluateGameWithHost(opts) {
  const { game, gameId, configHash, targetNode, engine, supplementalVisits = 200, signal, pipelineOptions, phases } = opts;
  const startRevision = game.analysisRevision;
  const supplementalMap = /* @__PURE__ */ new Map();
  const buildInput = () => ({
    gameId,
    boardSize: game.info.size,
    rules: game.info.rules,
    komi: game.info.komi,
    configHash,
    moves: buildMoveInputsFromGame(game, supplementalMap, targetNode),
    phases,
    options: pipelineOptions
  });
  let report = evaluateGame(buildInput());
  if (engine && report.provenance.movesNeedingAllowMoves.length > 0 && !signal?.aborted) {
    const line = game.lineThrough(targetNode);
    for (const turn of report.provenance.movesNeedingAllowMoves) {
      if (signal?.aborted || game.analysisRevision !== startRevision) break;
      const prevNode = line[turn - 1];
      const currNode = line[turn];
      if (!prevNode || !currNode?.move) continue;
      if (!game.evalCache.get(prevNode.id)) continue;
      const rootSpec = game.exportPosition(prevNode);
      const supEval = await engine.analyze(rootSpec, {
        maxVisits: supplementalVisits,
        topN: 1,
        allowMoves: [{ player: currNode.move.color, moves: [currNode.move.point], untilDepth: 1 }],
        signal
      });
      if (game.analysisRevision !== startRevision) break;
      supplementalMap.set(currNode.id, supEval);
    }
    if (supplementalMap.size > 0 && game.analysisRevision === startRevision) {
      report = evaluateGame(buildInput());
    }
  }
  return report;
}
function buildReviewReportPayload(report) {
  return {
    report,
    strengthDisplay: {
      black: {
        rankRange: report.strength.black.rankRange,
        badge: report.strength.black.experimentalLabel,
        basisNote: report.strength.black.basisNote
      },
      white: {
        rankRange: report.strength.white.rankRange,
        badge: report.strength.white.experimentalLabel,
        basisNote: report.strength.white.basisNote
      }
    }
  };
}

// packages/suite/src/review-report.ts
var ReviewReportError = class extends Error {
  constructor(code2, message) {
    super(message);
    this.code = code2;
    this.name = "ReviewReportError";
  }
};
var ReviewReportService = class {
  game;
  engine;
  configHash;
  gameId;
  maxVisits;
  getStamp;
  calibrationProfile;
  activeController = null;
  activeRequestId = null;
  constructor(options) {
    this.game = options.game;
    this.engine = options.engine;
    this.configHash = options.configHash;
    this.gameId = options.gameId ?? "default";
    this.maxVisits = options.maxVisits ?? 200;
    this.getStamp = options.getStamp;
    this.calibrationProfile = options.calibrationProfile;
  }
  get isBusy() {
    return this.activeController !== null;
  }
  cancel(targetRequestId) {
    if (!this.activeController) return false;
    if (targetRequestId && this.activeRequestId !== targetRequestId) return false;
    if (this.activeController.signal.aborted) return false;
    this.activeController.abort();
    return true;
  }
  async build(opts = {}) {
    if (this.activeController) {
      throw new ReviewReportError("REVIEW_BUSY", "\u5DF2\u6709\u590D\u76D8\u62A5\u544A\u4EFB\u52A1\u6B63\u5728\u8FDB\u884C");
    }
    const targetNode = opts.targetNodeId !== void 0 ? this.game.getNode(opts.targetNodeId) : this.game.current;
    if (!targetNode) {
      throw new ReviewReportError("NOT_FOUND", `\u8282\u70B9 ${opts.targetNodeId} \u4E0D\u5B58\u5728`);
    }
    if (opts.signal?.aborted) {
      throw new ReviewReportError("CANCELLED", "\u590D\u76D8\u62A5\u544A\u5DF2\u53D6\u6D88");
    }
    const controller = new AbortController();
    this.activeController = controller;
    this.activeRequestId = opts.requestId ?? null;
    const onExternalAbort = () => controller.abort();
    opts.signal?.addEventListener("abort", onExternalAbort, { once: true });
    const startRevision = this.game.analysisRevision;
    const evidence = () => JSON.stringify([
      this.game.analysisRevision,
      this.game.lineThrough(targetNode).map((n) => [n.id, this.game.evalCache.has(n.id) ? this.game.evalCache.revisionOf(n.id) : 0])
    ]);
    const analysisKey = evidence();
    const startStamp = this.getStamp?.() ?? {
      bootId: "local",
      docEpoch: 0,
      rev: this.game.version
    };
    try {
      opts.onProgress?.({ phase: "analysis", done: 0, total: 1 });
      let reportedSupplement = false;
      const wrappedEngine = this.engine ? {
        analyze: async (spec, analyzeOpts) => {
          if (!reportedSupplement) {
            reportedSupplement = true;
            opts.onProgress?.({ phase: "supplement", done: 0, total: 1 });
          }
          return this.engine.analyze(spec, analyzeOpts);
        }
      } : void 0;
      const report = await evaluateGameWithHost({
        game: this.game,
        gameId: this.gameId,
        configHash: this.configHash,
        targetNode,
        engine: wrappedEngine,
        supplementalVisits: opts.maxVisits ?? this.maxVisits,
        signal: controller.signal,
        ...this.calibrationProfile ? { pipelineOptions: { calibrationProfile: this.calibrationProfile } } : {}
      });
      if (controller.signal.aborted) {
        throw new ReviewReportError("CANCELLED", "\u590D\u76D8\u62A5\u544A\u5DF2\u53D6\u6D88");
      }
      const currentStamp = this.getStamp?.();
      if (this.game.analysisRevision !== startRevision || evidence() !== analysisKey || currentStamp && currentStamp.docEpoch !== startStamp.docEpoch) {
        throw new ReviewReportError("STALE_REVISION", "\u751F\u6210\u62A5\u544A\u671F\u95F4\u68CB\u5C40\u914D\u7F6E\u6216\u68CB\u8C31\u5DF2\u53D8\u66F4\uFF0C\u65E7\u62A5\u544A\u5DF2\u4E22\u5F03");
      }
      const payload = buildReviewReportPayload(report);
      opts.onProgress?.({ phase: "done", done: 1, total: 1 });
      return {
        report,
        payload,
        analysisKey,
        analysisRevision: startRevision,
        stamp: startStamp
      };
    } catch (error) {
      if (error instanceof ReviewReportError) throw error;
      if (controller.signal.aborted || isCancelled(error)) {
        throw new ReviewReportError("CANCELLED", "\u590D\u76D8\u62A5\u544A\u5DF2\u53D6\u6D88");
      }
      throw error;
    } finally {
      opts.signal?.removeEventListener("abort", onExternalAbort);
      if (this.activeController === controller) {
        this.activeController = null;
        this.activeRequestId = null;
      }
    }
  }
};

// packages/suite/src/rpc/host.ts
var DEFAULT_LIVE_VIEW = {
  maxVisits: 300,
  topN: 8,
  includeOwnership: true,
  partialEverySec: 0.5,
  debounceMs: 120
};
function syncCanonicalEngineRules(game) {
  const info = game.info;
  let canonical;
  try {
    canonical = normalizeRules(info.rules);
  } catch {
    const resolved = resolveGameRules({
      rawRules: info.ruleResolution?.rawRules ?? info.rules,
      komi: info.komi,
      hasExplicitKomi: info.ruleResolution?.hasExplicitKomi ?? true,
      handicap: info.handicap
    });
    canonical = resolved.engineRules;
  }
  if (canonical === info.rules) return false;
  game.setInfo({
    rules: canonical,
    ...info.ruleResolution ? { ruleResolution: info.ruleResolution } : {}
  });
  return true;
}
function isObj4(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var MAX_LOGS = 20;
var GoRpcHost = class {
  game;
  engine;
  coach;
  live;
  maxEvents;
  maxSeenRequests;
  autoAnalyze;
  autoVersion = 0;
  liveOptions;
  modelLabel;
  backendLabel;
  library;
  deploy;
  commentary;
  bootId = randomUUID();
  get streamBoot() {
    return this.bootId;
  }
  explanationGeneration = 0;
  docEpoch = 0;
  replacing = false;
  // Only suppress synchronous intermediate states, never the async library read.
  stagingSnapshot = false;
  savedRev;
  seq = 0;
  events = [];
  listeners = /* @__PURE__ */ new Set();
  waiters = /* @__PURE__ */ new Set();
  seen = /* @__PURE__ */ new Set();
  seenOrder = [];
  controllers = /* @__PURE__ */ new Map();
  unsubscribeGame;
  logs = [];
  lastError;
  engineVersion = "";
  onState;
  onLog;
  reviewReportService;
  constructor(options) {
    this.game = options.game;
    this.savedRev = this.game.version;
    this.engine = options.engine;
    this.coach = options.coach;
    this.live = options.live;
    this.liveOptions = { ...DEFAULT_LIVE_VIEW, ...options.liveOptions ?? {} };
    this.autoAnalyze = options.autoAnalyze ?? true;
    this.modelLabel = options.modelLabel;
    this.backendLabel = options.backendLabel;
    this.library = options.library;
    this.deploy = options.deploy;
    this.commentary = options.commentary;
    this.commentary?.setDocEpochProvider(() => this.docEpoch);
    this.maxEvents = options.maxEvents ?? 500;
    const limits = options.navigationLimits ?? { receipts: 8192, pending: 128 };
    if (![limits.receipts, limits.pending].every((n) => Number.isSafeInteger(n) && n > 0)) throw Error("Navigation limits");
    this.navigationLimits = Object.freeze({ ...limits });
    this.maxSeenRequests = options.maxSeenRequests ?? 2e3;
    this.reviewReportService = new ReviewReportService({
      game: this.game,
      engine: this.engine,
      configHash: this.modelLabel ?? "default",
      getStamp: () => this.stamp()
    });
    this.onState = (state, previous) => {
      this.pushLog(state === "failed" ? "error" : "info", `\u5F15\u64CE\u72B6\u6001 ${previous} \u2192 ${state}`);
      this.emit("engineStatus", this.statusView());
    };
    this.onLog = (level, message) => {
      this.pushLog(level, message);
      if (level === "error") this.lastError = message;
      this.emit("engineStatus", this.statusView());
    };
    this.engine.on("state", this.onState);
    this.engine.on("log", this.onLog);
    this.unsubscribeGame = this.game.subscribe(() => {
      if (!this.stagingSnapshot) this.emit("snapshot", this.snapshotPayload());
    });
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  async waitForEvent(afterSeq, timeoutMs) {
    const existing = this.events.find((event) => event.seq > afterSeq);
    if (existing) return existing;
    return new Promise((resolve) => {
      const waiter = {
        afterSeq,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          resolve(null);
        }, timeoutMs)
      };
      this.waiters.add(waiter);
    });
  }
  async handle(request2) {
    if (!request2 || typeof request2.requestId !== "string" || request2.requestId.length === 0) {
      return fail2("", "BAD_REQUEST", "requestId \u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    }
    if (typeof request2.type !== "string" || request2.type.length === 0) {
      return fail2(request2.requestId, "BAD_REQUEST", "type \u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    }
    if (request2.type === "navigate" && request2.requestId.startsWith("@nav/"))
      return fail2(request2.requestId, "SPACE_CLOSED", "\u9700\u8981\u53EF\u9760\u5BFC\u822A\u901A\u9053");
    if (this.seen.has(request2.requestId)) {
      return fail2(request2.requestId, "DUPLICATE_REQUEST", `requestId ${request2.requestId} \u5DF2\u88AB\u4F7F\u7528\uFF0C\u5FC5\u987B\u552F\u4E00`);
    }
    this.remember(request2.requestId);
    const payload = request2.payload;
    try {
      switch (request2.type) {
        case "snapshot":
          return ok(request2.requestId, { ...this.snapshotPayload(), ...this.replacing ? { replacing: true } : {} });
        case "sync": {
          const sync = await this.syncPayload(isObj4(payload) && payload.boardOnly === true);
          return ok(request2.requestId, isObj4(payload) && payload.eventTree === 1 ? { ...sync, eventTree: 1 } : sync);
        }
        case "navigate":
          return this.navigate(request2.requestId, payload);
        case "play":
          return this.play(request2.requestId, payload);
        case "loadSgf":
          return this.loadSgf(request2.requestId, payload);
        case "setName":
          return this.setName(request2.requestId, payload);
        case "deleteNode":
          return this.deleteNode(request2.requestId, payload);
        case "promoteVariation":
          return this.promoteVariation(request2.requestId, payload);
        case "exportSgf":
          return ok(request2.requestId, { sgf: this.game.toSgf() });
        case "analyze":
          return await this.analyze(request2.requestId, payload);
        case "cancel":
          return this.cancel(payload);
        case "cancelAll":
          return this.cancelAll(request2.requestId);
        case "review":
          return await this.review(request2.requestId, payload);
        case "reviewReport":
          return await this.handleReviewReport(request2.requestId, payload);
        case "cancelReviewReport":
          return this.handleCancelReviewReport(request2.requestId, payload);
        case "engineStatus":
          return ok(request2.requestId, await this.statusFresh());
        case "engineStart":
          return await this.engineAction(request2.requestId, "start");
        case "engineStop":
          return await this.engineAction(request2.requestId, "stop");
        case "engineRestart":
          return await this.engineAction(request2.requestId, "restart");
        case "setInfo":
          return this.setInfo(request2.requestId, payload);
        case "requestAnalysis":
          return this.requestAnalysis(request2.requestId, payload);
        case "cancelAnalysis":
          return this.cancelAnalysis(request2.requestId);
        case "setAutoAnalyze":
          return this.setAutoAnalyze(request2.requestId, payload);
        case "setLiveOptions":
          return this.setLiveOptions(request2.requestId, payload);
        case "libraryList":
          return await this.libraryList(request2.requestId);
        case "librarySave":
          return await this.librarySave(request2.requestId, payload);
        case "libraryLoad":
          return await this.libraryLoad(request2.requestId, payload);
        case "libraryDelete":
          return await this.libraryDelete(request2.requestId, payload);
        case "libraryRename":
          return await this.libraryRename(request2.requestId, payload);
        case "libraryOpen":
          return await this.libraryOpen(request2.requestId, payload);
        case "libraryImportUrl":
          return await this.libraryImportUrl(request2.requestId, payload);
        case "libraryImportCancel":
          return this.libraryImportCancel(request2.requestId, payload);
        case "deployStatus":
          return await this.deployStatus(request2.requestId);
        case "deployInstall":
          return await this.deployInstall(request2.requestId);
        case "tsumegoPackList":
          return await this.tsumegoPackList(request2.requestId);
        case "tsumegoPackInstall":
          return await this.tsumegoPackInstall(request2.requestId, payload);
        case "tsumegoPackLoad":
          return await this.tsumegoPackLoad(request2.requestId, payload);
        case "commentaryExplainMove": {
          if (!this.commentary) return fail2(request2.requestId, "COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
          return ok(request2.requestId, await this.commentary.explainMove(payload));
        }
        case "commentaryExplainGame": {
          if (!this.commentary) return fail2(request2.requestId, "COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
          const data = payload;
          const matches = () => {
            if (data?.bootId !== void 0 && data.bootId !== this.bootId) return false;
            if (data?.analysisKey === void 0) return true;
            const target = data.targetNodeId && this.game.getNode(data.targetNodeId);
            return !!target && data.analysisKey === JSON.stringify([
              this.game.analysisRevision,
              this.game.lineThrough(target).map((n) => [n.id, this.game.evalCache.has(n.id) ? this.game.evalCache.revisionOf(n.id) : 0])
            ]);
          };
          if (!matches()) return fail2(request2.requestId, "STALE_DOCUMENT", "\u8BC4\u4F30\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u62A5\u544A");
          const result = await this.commentary.explainGame(payload);
          if (!matches()) return fail2(request2.requestId, "STALE_DOCUMENT", "\u8BB2\u89E3\u4F9D\u636E\u5DF2\u66F4\u65B0");
          return ok(request2.requestId, result);
        }
        case "commentaryFollowUp": {
          if (!this.commentary) return fail2(request2.requestId, "COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
          return ok(request2.requestId, await this.commentary.followUp(payload));
        }
        case "commentaryApplyPv": {
          if (!this.commentary) return fail2(request2.requestId, "COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
          return ok(request2.requestId, await this.commentary.applyPv(payload));
        }
        case "commentaryLlmConfig": {
          if (!this.commentary) return fail2(request2.requestId, "COMMENTARY_UNAVAILABLE", "CommentaryService \u672A\u542F\u7528");
          const p = payload;
          if (p.action === "get") return ok(request2.requestId, { action: "get", config: this.commentary.getLlmConfig() });
          if (p.action === "set") {
            const config = this.commentary.saveLlmConfig(p);
            this.explanationGeneration++;
            this.emit("engineStatus", this.statusView());
            return ok(request2.requestId, { action: "set", config });
          }
          if (p.action === "test") return ok(request2.requestId, { action: "test", result: await this.commentary.testLlm() });
          return fail2(request2.requestId, "BAD_REQUEST", "action \u5FC5\u987B\u662F get/set/test");
        }
        default:
          return fail2(request2.requestId, "BAD_REQUEST", `\u672A\u77E5 RPC type: ${request2.type}`);
      }
    } catch (error) {
      return fail2(request2.requestId, "INTERNAL", error instanceof Error ? error.message : String(error));
    }
  }
  close() {
    this.unsubscribeGame();
    this.engine.off("state", this.onState);
    this.engine.off("log", this.onLog);
    this.reviewReportService.cancel();
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(null);
    }
    this.waiters.clear();
    this.listeners.clear();
  }
  // ── 内部 ──────────────────────────────────────────────────────────────
  remember(requestId) {
    this.seen.add(requestId);
    this.seenOrder.push(requestId);
    if (this.seenOrder.length > this.maxSeenRequests) {
      const old = this.seenOrder.shift();
      this.seen.delete(old);
    }
  }
  pushLog(level, text) {
    this.logs.push({ ts: Date.now(), level, text });
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
  }
  stamp() {
    return { bootId: this.bootId, docEpoch: this.docEpoch, rev: this.game.version, treeRev: this.game.treeRevision };
  }
  snapshotPayload() {
    return { snapshot: this.game.getSnapshot(), analysisRevision: this.game.analysisRevision, stamp: this.stamp() };
  }
  /** 整局替换/显式取消的统一入口；返回实际取消的任务计数。 */
  cancelAllInFlight() {
    const liveCancelled = this.live?.hasActiveAnalysis?.() === true;
    this.live?.cancelAnalysis();
    const reviewCancelled = this.reviewReportService.cancel();
    let count = 0;
    const controllers = [...this.controllers.values()];
    for (const controller of controllers) {
      if (!controller.signal.aborted) {
        controller.abort();
        count++;
      }
    }
    this.controllers.clear();
    return { count, liveCancelled, reviewCancelled };
  }
  replaceGameLocked(sgf, mode = "lenient", cursorPath) {
    const old = this.game.getSnapshot();
    const hasMoves = old.line.some((entry) => !!entry.move) || old.variations.some((v2) => !!v2.move);
    if (this.library && this.game.version > this.savedRev && hasMoves) {
      try {
        this.library.autosave(this.game.toSgf());
        this.pushLog("info", "\u6362\u5C40\u524D\u5DF2\u5199 autosave/last-replaced.sgf");
      } catch (e) {
        this.pushLog("warn", `autosave \u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      }
    }
    this.cancelAllInFlight();
    this.stagingSnapshot = true;
    try {
      this.game.loadSgf(sgf, { mode });
      this.docEpoch++;
      syncCanonicalEngineRules(this.game);
      if (Array.isArray(cursorPath) && cursorPath.length) {
        let node = this.game.getNode(this.game.getSnapshot().path[0] ?? "");
        for (const step of cursorPath) {
          const child = node?.children.find((c) => c.move && c.move.color === step.color && (c.move.point === null ? step.point === null : !!step.point && c.move.point.x === step.point.x && c.move.point.y === step.point.y));
          if (!child) break;
          node = child;
        }
        if (node) this.game.selectNode(node.id);
      }
      this.savedRev = this.game.version;
    } finally {
      this.stagingSnapshot = false;
    }
    const final = this.snapshotPayload();
    this.emit("snapshot", final);
    return final;
  }
  async syncPayload(boardOnly) {
    const engine = await this.statusFresh();
    const base = { ...this.snapshotPayload(), seq: this.seq, sourceInfo: this.game.sourceInfo, engine };
    if (boardOnly) return base;
    const evaluations = [...this.game.evalCache.entries()].map(([nodeId, evaluation]) => ({
      nodeId,
      evaluation,
      analysisRevision: this.game.analysisRevision
    }));
    return { ...base, evaluations, sgf: this.game.toSgf() };
  }
  /** 同步视图：只用缓存信息，不调用引擎（事件推送里用） */
  statusView() {
    return {
      state: this.engine.state,
      ...this.engine.pid !== void 0 ? { pid: this.engine.pid } : {},
      ...this.lastError !== void 0 ? { error: this.lastError } : {},
      queue: this.engine.queue,
      ...this.modelLabel ? { model: this.modelLabel } : {},
      ...this.backendLabel ? { backend: this.backendLabel } : {},
      ...this.engineVersion ? { version: this.engineVersion } : {},
      recentLogs: [...this.logs],
      autoAnalyze: this.autoAnalyze,
      autoVersion: this.autoVersion,
      explanationGeneration: this.explanationGeneration,
      live: { ...this.liveOptions }
    };
  }
  /** 新鲜视图：ready 时顺便查一次真实版本；失败不伪造 */
  async statusFresh() {
    if (this.engine.state === "ready" && this.engineVersion === "") {
      try {
        const health = await this.engine.health(2e3);
        this.engineVersion = health.version;
      } catch {
      }
    }
    return this.statusView();
  }
  async engineAction(requestId, action) {
    const state = this.engine.state;
    if (action === "start" && (state === "starting" || state === "stopping" || state === "restarting" || state === "ready")) {
      return fail2(requestId, "ENGINE_BUSY", `\u5F15\u64CE\u5F53\u524D\u662F ${state}\uFF0C\u4E0D\u80FD\u91CD\u590D\u542F\u52A8`);
    }
    if (action === "stop" && (state === "stopping" || state === "stopped")) {
      return fail2(requestId, "ENGINE_BUSY", `\u5F15\u64CE\u5F53\u524D\u662F ${state}\uFF0C\u4E0D\u80FD\u91CD\u590D\u505C\u6B62`);
    }
    try {
      if (action === "start") await this.engine.start();
      else if (action === "stop") await this.engine.stop();
      else await this.engine.restart();
      if (action !== "stop") this.lastError = void 0;
      return ok(requestId, await this.statusFresh());
    } catch (error) {
      return fail2(requestId, "ENGINE_ERROR", error instanceof Error ? error.message : String(error));
    }
  }
  navigationLimits;
  navigationFlights = /* @__PURE__ */ new Map();
  windows;
  #navigationKey;
  // Opt in once at trusted host initialization. No remotely allocated owners.
  configureNavigationWindows(owners, pages, width) {
    if (this.windows || this.navigationFlights.size || this.game.navigationUsage.receipts)
      throw Error("Navigation already active");
    const windows = new NavigationWindows(this.game, this.bootId, owners, pages, width, this.navigationLimits);
    this.windows = windows;
    return {
      open: (owner) => windows.open(owner),
      // Only trusted page bootstrap can allocate this distinct command namespace.
      openEval: (owner) => {
        this.#navigationKey ??= crypto2.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
        const publicKey = crypto2.createPublicKey(this.#navigationKey).export({ format: "jwk" });
        return { prefix: windows.open(owner, true), publicKey };
      },
      seal: (owner, name5) => windows.seal(owner, name5),
      inventory: (owner) => windows.inventory(owner),
      canRecover: () => !this.replacing && this.navigationFlights.size === 0,
      canAbandon: (owner, name5) => windows.canAbandon(owner, name5),
      abandon: (owner, name5) => !this.replacing && this.navigationFlights.size === 0 ? windows.abandon(owner, name5) : void 0
    };
  }
  // Trusted in-process entry point. Never obtain the subject from the JSON body.
  navigationCommand(subject, request2) {
    const id = request2.requestId;
    const reject = (code2) => Promise.resolve(fail2(id, code2, code2));
    const read = request2.type === "navigationReceipt";
    const p = request2.payload;
    if (request2.type === "navigationAck") {
      if (!isObj4(p) || p.bootId !== this.bootId) return reject("STALE_DOCUMENT");
      if (!this.windows || typeof p.requestId !== "string") return reject("BAD_ACK");
      const address2 = this.windows.locate(subject, p.requestId);
      if (typeof address2 === "string") return reject(address2);
      return this.windows.confirm(address2, p) ? Promise.resolve(ok(id, { confirmed: p.requestId })) : reject("BAD_ACK");
    }
    if (!isObj4(p) || !read && request2.type !== "navigate") return reject("BAD_REQUEST");
    const commandId = read ? p.commandId : id;
    const { nodeId, bootId, docEpoch, expectedRev, expectedTreeRev, knownTreeRev } = p;
    const valid = (x) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
    const text = (x) => typeof x === "string" && !!x && x.length <= 256;
    if (!text(subject) || !text(commandId) || !text(nodeId) || !text(bootId) || !valid(docEpoch) || [expectedRev, expectedTreeRev, knownTreeRev].some((x) => x !== void 0 && !valid(x))) return reject("BAD_REQUEST");
    if (bootId !== this.bootId) return reject(read ? "OUTCOME_UNKNOWN" : "STALE_DOCUMENT");
    const windows = this.windows;
    if (!windows && commandId.startsWith("@nav/")) return reject("SPACE_CLOSED");
    const address = windows?.locate(subject, commandId);
    if (typeof address === "string") return reject(address);
    const extended = commandId.startsWith("@nav/e1/");
    const fromNode = p.fromNode;
    if (extended ? !address || !this.#navigationKey || p.evalFence !== 1 || !text(fromNode) || !valid(expectedRev) || !valid(expectedTreeRev) || knownTreeRev !== expectedTreeRev : p.evalFence !== void 0) return reject("BAD_REQUEST");
    const key = JSON.stringify([bootId, subject, commandId]);
    const encoded = JSON.stringify([
      ...extended ? ["navigate/3", commandId, fromNode] : address ? ["navigate/2", commandId] : ["navigate/1"],
      bootId,
      docEpoch,
      expectedTreeRev ?? null,
      expectedRev ?? null,
      nodeId
    ]);
    const binding = typeof crypto2.hash === "function" ? crypto2.hash("sha256", encoded, "hex") : createHash2("sha256").update(encoded).digest("hex");
    const existing = address?.slot.entries.get(address.seq);
    if (existing && existing.binding !== binding) return reject("COMMAND_CONFLICT");
    if (existing?.rejected) return reject(existing.rejected);
    const receipt = this.game.navigationReceipt(key);
    if (receipt) {
      if (receipt.binding !== binding) return reject("COMMAND_CONFLICT");
      return Promise.resolve(read ? ok(id, receipt) : { ...ok(id, { replay: true }), navigationReceipt: receipt });
    }
    const flight = this.navigationFlights.get(key);
    if (flight) {
      if (flight.binding !== binding) return reject("COMMAND_CONFLICT");
      return read ? reject("IN_PROGRESS") : flight.promise;
    }
    if (read) return reject("OUTCOME_UNKNOWN");
    if (this.navigationFlights.size >= 64) return reject("NAVIGATION_BUSY");
    if (windows && address) {
      const refused = windows.admit(
        address,
        key,
        binding,
        valid(expectedRev) ? expectedRev : void 0,
        valid(expectedTreeRev) ? expectedTreeRev : void 0
      );
      if (refused) return reject(refused);
    }
    const execute = () => {
      if (windows && address && !windows.canPublish(address))
        return fail2(id, address.slot.sealed ? "SPACE_CLOSED" : "NAVIGATION_BUSY", "\u5BFC\u822A\u672A\u63D0\u4EA4");
      const before = this.game.version;
      const fence = this.game.navigationFence;
      const stale = extended ? !valid(expectedRev) || expectedRev < fence || expectedRev > before || fromNode !== this.game.current.id : expectedRev !== void 0 && expectedRev !== before;
      if (this.replacing || docEpoch !== this.docEpoch || expectedTreeRev !== void 0 && expectedTreeRev !== this.game.treeRevision || stale) return fail2(id, "STALE_DOCUMENT", "\u68CB\u5C40\u5DF2\u66F4\u65B0");
      if (!this.game.getNode(nodeId)) return fail2(id, "NOT_FOUND", "\u8282\u70B9\u4E0D\u5B58\u5728");
      const after = before + Number(nodeId !== fromNode);
      const witness = extended ? { fence, before, proof: crypto2.sign(
        "sha256",
        Buffer.from(JSON.stringify(["nav-proof/1", binding, fence, before, after])),
        { key: this.#navigationKey, dsaEncoding: "ieee-p1363" }
      ).toString("base64") } : void 0;
      const committed = this.game.commitNavigation(key, {
        ...witness,
        requestId: commandId,
        binding,
        nodeId,
        bootId,
        docEpoch
      }, this.navigationLimits);
      if (!committed) return fail2(id, "NAVIGATION_BUSY", "\u5BFC\u822A\u8BB0\u5F55\u5BB9\u91CF\u5DF2\u6EE1");
      if (this.game.version !== committed.rev || this.docEpoch !== committed.docEpoch)
        return { ...ok(id, { superseded: true }), navigationReceipt: committed };
      const result = this.snapshotPayload();
      if (knownTreeRev === committed.treeRev) {
        const { tree, ...snapshotWithoutTree } = result.snapshot;
        return {
          ...ok(id, { stamp: result.stamp, analysisRevision: result.analysisRevision, snapshotWithoutTree }),
          navigationReceipt: committed
        };
      }
      return { ...ok(id, result), navigationReceipt: committed };
    };
    const promise = Promise.resolve().then(() => {
      let result;
      try {
        return result = execute();
      } finally {
        if (windows && address && !result?.ok) windows.finish(address, result?.error?.code ?? "INTERNAL_ERROR");
        this.navigationFlights.delete(key);
      }
    });
    this.navigationFlights.set(key, { binding, promise });
    return promise;
  }
  navigate(requestId, payload) {
    if (!payload || typeof payload.nodeId !== "string") return fail2(requestId, "BAD_REQUEST", "nodeId \u5FC5\u586B");
    if (payload.knownTreeRev !== void 0 && (!Number.isSafeInteger(payload.knownTreeRev) || payload.knownTreeRev < 0)) {
      return fail2(requestId, "BAD_REQUEST", "\u6811\u7248\u672C\u65E0\u6548");
    }
    if ((payload.bootId !== void 0 || payload.docEpoch !== void 0) && (payload.bootId !== this.bootId || payload.docEpoch !== this.docEpoch)) {
      return fail2(requestId, "STALE_DOCUMENT", "\u68CB\u5C40\u5DF2\u5207\u6362\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u8282\u70B9");
    }
    if (!this.game.getNode(payload.nodeId)) return fail2(requestId, "NOT_FOUND", `\u8282\u70B9 ${payload.nodeId} \u4E0D\u5B58\u5728`);
    this.game.selectNode(payload.nodeId);
    const result = this.snapshotPayload();
    if (payload.bootId === this.bootId && payload.docEpoch === this.docEpoch && payload.knownTreeRev === this.game.treeRevision) {
      const { tree, ...snapshotWithoutTree } = result.snapshot;
      return ok(requestId, { stamp: result.stamp, analysisRevision: result.analysisRevision, snapshotWithoutTree });
    }
    return ok(requestId, result);
  }
  play(requestId, payload) {
    if (!payload || !("point" in payload)) return fail2(requestId, "BAD_REQUEST", "point \u5FC5\u586B\uFF08pass \u7528 null\uFF09");
    const point = payload.point;
    if (point !== null && (!isObj4(point) || typeof point.x !== "number" || typeof point.y !== "number")) {
      return fail2(requestId, "BAD_REQUEST", "point \u5FC5\u987B\u662F {x,y} \u6216 null");
    }
    const result = this.game.play(point, payload.color);
    if (!result.ok) return fail2(requestId, "INVALID_MOVE", `\u843D\u5B50\u975E\u6CD5: ${result.reason}`, { reason: result.reason });
    return ok(requestId, { ...this.snapshotPayload(), created: result.created, nodeId: result.node.id });
  }
  loadSgf(requestId, payload) {
    if (!payload || typeof payload.sgf !== "string") return fail2(requestId, "BAD_REQUEST", "sgf \u5FC5\u586B");
    try {
      if (this.replacing) return fail2(requestId, "LIBRARY_BUSY", "\u5DF2\u6709\u6574\u5C40\u66FF\u6362\u6B63\u5728\u8FDB\u884C");
      this.replacing = true;
      try {
        return ok(requestId, this.replaceGameLocked(payload.sgf, payload.mode, payload.cursorPath));
      } finally {
        this.replacing = false;
      }
    } catch (error) {
      return fail2(requestId, "INVALID_SGF", error instanceof Error ? error.message : String(error));
    }
  }
  setName(requestId, payload) {
    if (!payload || typeof payload.nodeId !== "string") return fail2(requestId, "BAD_REQUEST", "nodeId \u5FC5\u586B");
    if (!this.game.getNode(payload.nodeId)) return fail2(requestId, "NOT_FOUND", `\u8282\u70B9 ${payload.nodeId} \u4E0D\u5B58\u5728`);
    this.game.setName(payload.nodeId, typeof payload.name === "string" ? payload.name : "");
    return ok(requestId, this.snapshotPayload());
  }
  deleteNode(requestId, payload) {
    if (!payload || typeof payload.nodeId !== "string") return fail2(requestId, "BAD_REQUEST", "nodeId \u5FC5\u586B");
    if (!this.game.getNode(payload.nodeId)) return fail2(requestId, "NOT_FOUND", `\u8282\u70B9 ${payload.nodeId} \u4E0D\u5B58\u5728`);
    if (!this.game.deleteNode(payload.nodeId)) return fail2(requestId, "MAINLINE", "\u4E0D\u80FD\u5220\u9664\u5F53\u524D\u4E3B\u7EBF\u4E0A\u7684\u8282\u70B9");
    return ok(requestId, this.snapshotPayload());
  }
  async analyze(requestId, payload) {
    const nodeId = typeof payload?.nodeId === "string" ? payload.nodeId : this.game.current.id;
    const node = this.game.getNode(nodeId);
    if (!node) return fail2(requestId, "NOT_FOUND", `\u8282\u70B9 ${nodeId} \u4E0D\u5B58\u5728`);
    const revision = this.game.analysisRevision;
    const docEpoch = this.docEpoch;
    const controller = new AbortController();
    this.controllers.set(requestId, controller);
    try {
      const spec = this.game.exportPosition(node);
      const evaluation = await this.engine.analyze(spec, {
        maxVisits: typeof payload?.maxVisits === "number" ? payload.maxVisits : void 0,
        includeOwnership: payload?.includeOwnership === true,
        topN: typeof payload?.topN === "number" ? payload.topN : void 0,
        analysisPVLen: typeof payload?.pvLength === "number" ? payload.pvLength : void 0,
        signal: controller.signal
      });
      const stillValid = revision === this.game.analysisRevision && this.game.getNode(nodeId) !== void 0;
      if (stillValid) {
        this.game.evalCache.setIf(nodeId, evaluation, () => revision === this.game.analysisRevision && this.game.getNode(nodeId) !== void 0);
      }
      const eventPayload = { nodeId, analysisRevision: revision, docEpoch, evaluation, persisted: stillValid };
      this.emit("evaluation", eventPayload);
      const result = { nodeId, analysisRevision: revision, evaluation };
      return ok(requestId, result);
    } catch (error) {
      if (isCancelled(error)) return fail2(requestId, "CANCELLED", "\u5206\u6790\u5DF2\u53D6\u6D88");
      return fail2(requestId, "ENGINE_ERROR", error instanceof Error ? error.message : String(error));
    } finally {
      this.controllers.delete(requestId);
    }
  }
  cancel(payload) {
    if (!payload || typeof payload.targetRequestId !== "string") return fail2("", "BAD_REQUEST", "targetRequestId \u5FC5\u586B");
    const controller = this.controllers.get(payload.targetRequestId);
    if (!controller) return ok(payload.targetRequestId, { cancelled: false });
    controller.abort();
    this.emit("cancelled", { targetRequestId: payload.targetRequestId });
    return ok(payload.targetRequestId, { cancelled: true });
  }
  cancelAll(requestId) {
    const result = this.cancelAllInFlight();
    return ok(requestId, { cancelled: result.count > 0 || result.liveCancelled || result.reviewCancelled, count: result.count });
  }
  promoteVariation(requestId, payload) {
    if (!payload || typeof payload.nodeId !== "string") return fail2(requestId, "BAD_REQUEST", "nodeId \u5FC5\u586B");
    if (!this.game.promoteVariation(payload.nodeId)) return fail2(requestId, "MAINLINE", "\u8BE5\u5206\u652F\u4E0D\u5B58\u5728\u6216\u5DF2\u7ECF\u662F\u4E3B\u7EBF");
    return ok(requestId, this.snapshotPayload());
  }
  setInfo(requestId, payload) {
    if (!payload || typeof payload !== "object") return fail2(requestId, "BAD_REQUEST", "\u8BBE\u7F6E\u5185\u5BB9\u5FC5\u586B");
    const patch = {};
    if (payload.komi !== void 0) {
      const komi = payload.komi;
      if (typeof komi !== "number" || !Number.isFinite(komi) || komi < -100 || komi > 100) {
        return fail2(requestId, "INVALID_KOMI", "\u8D34\u76EE\u5FC5\u987B\u662F -100 \u5230 100 \u4E4B\u95F4\u7684\u6709\u9650\u6570\u5B57");
      }
      patch.komi = komi;
    }
    if (payload.rules !== void 0) {
      if (typeof payload.rules !== "string" || payload.rules.trim() === "") {
        return fail2(requestId, "BAD_REQUEST", "\u89C4\u5219\u540D\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
      }
      try {
        patch.rules = normalizeRules(payload.rules);
      } catch (error) {
        return fail2(requestId, "RULES_UNSUPPORTED", error instanceof Error ? error.message : String(error));
      }
    }
    for (const field of ["playerBlack", "playerWhite", "result", "name", "date", "event"]) {
      const value = payload[field];
      if (value === void 0) continue;
      if (typeof value !== "string" || value.length > 200) return fail2(requestId, "BAD_REQUEST", `${field} \u5FC5\u987B\u662F\u4E0D\u8D85\u8FC7 200 \u5B57\u7684\u5B57\u7B26\u4E32`);
      patch[field] = value;
    }
    if (Object.keys(patch).length === 0) {
      return fail2(requestId, "BAD_REQUEST", "\u6CA1\u6709\u8981\u5E94\u7528\u7684\u68CB\u5C40\u8BBE\u7F6E");
    }
    if (payload.manualKomi !== void 0 || this.game.info.ruleResolution) {
      const prevRes = this.game.info.ruleResolution;
      const nextRules = patch.rules ?? this.game.info.rules;
      const lower = nextRules.trim().toLowerCase();
      const displayRule = patch.rules !== void 0 ? lower === "japanese" ? "japanese" : lower === "tromp-taylor" ? "tromp-taylor" : "chinese" : prevRes?.displayRule ?? (lower === "japanese" ? "japanese" : lower === "tromp-taylor" ? "tromp-taylor" : "chinese");
      const nextKomi = patch.komi ?? this.game.info.komi;
      const nextHandicapKind = prevRes?.handicapKind === "sen" && nextKomi !== 0 ? "none" : prevRes?.handicapKind ?? (this.game.info.handicap >= 2 ? "handicap" : "none");
      const nextResolution = {
        source: patch.rules !== void 0 ? "ru" : prevRes?.source ?? "ru",
        displayRule,
        ...patch.rules === void 0 && prevRes?.rawRules ? { rawRules: prevRes.rawRules } : {},
        hasExplicitKomi: prevRes?.hasExplicitKomi ?? true,
        handicapKind: nextHandicapKind,
        manualKomi: payload.manualKomi ?? prevRes?.manualKomi,
        ...prevRes?.warnings ? { warnings: prevRes.warnings } : {}
      };
      patch.ruleResolution = nextResolution;
    }
    this.live?.cancelAnalysis();
    this.game.setInfo(patch);
    const result = {
      ...this.snapshotPayload(),
      info: this.game.info,
      sourceInfo: this.game.sourceInfo
    };
    return ok(requestId, result);
  }
  requestAnalysis(requestId, payload) {
    const nodeId = typeof payload?.nodeId === "string" ? payload.nodeId : this.game.current.id;
    if (!this.game.getNode(nodeId)) return fail2(requestId, "NOT_FOUND", `\u8282\u70B9 ${nodeId} \u4E0D\u5B58\u5728`);
    const reason = payload?.reason ?? "manual";
    if (payload?.mode === "kifu" && reason !== "settings") {
      return ok(requestId, { queued: false, skipped: "kifu-mode" });
    }
    if (this.engine.state !== "ready") {
      if (reason === "navigate" || reason === "research-move") {
        return ok(requestId, { queued: false, skipped: "engine-not-ready" });
      }
      return fail2(requestId, "ENGINE_NOT_READY", "\u8BF7\u5148\u542F\u52A8\u5F15\u64CE");
    }
    if (!this.autoAnalyze && (reason === "navigate" || reason === "research-move")) {
      return ok(requestId, { queued: false, skipped: "auto-off" });
    }
    if (!this.live) return fail2(requestId, "UNAVAILABLE", "\u5B9E\u65F6\u5206\u6790\u63A7\u5236\u5668\u672A\u542F\u7528");
    if (!this.game.getSnapshot().trusted) {
      return ok(requestId, { queued: false, skipped: "untrusted" });
    }
    this.live.requestAnalysis({ nodeId, reason, mode: payload?.mode ?? "review" });
    return ok(requestId, { queued: true });
  }
  cancelAnalysis(requestId) {
    this.live?.cancelAnalysis();
    return ok(requestId, { cancelled: true });
  }
  setAutoAnalyze(requestId, payload) {
    if (typeof payload?.enabled !== "boolean") return fail2(requestId, "BAD_REQUEST", "enabled \u5FC5\u987B\u662F\u5E03\u5C14\u503C");
    this.autoAnalyze = payload.enabled;
    this.autoVersion++;
    if (!payload.enabled) this.live?.cancelAutomatic?.();
    this.emit("engineStatus", this.statusView());
    return ok(requestId, { enabled: this.autoAnalyze, autoVersion: this.autoVersion });
  }
  setLiveOptions(requestId, payload) {
    const next = {};
    if (payload?.maxVisits !== void 0) {
      if (!Number.isFinite(payload.maxVisits) || payload.maxVisits < 1) return fail2(requestId, "BAD_REQUEST", "maxVisits \u5FC5\u987B\u662F\u6B63\u6574\u6570");
      next.maxVisits = Math.round(payload.maxVisits);
    }
    if (payload?.topN !== void 0) {
      if (!Number.isFinite(payload.topN) || payload.topN < 1) return fail2(requestId, "BAD_REQUEST", "topN \u5FC5\u987B\u662F\u6B63\u6574\u6570");
      next.topN = Math.round(payload.topN);
    }
    if (payload?.includeOwnership !== void 0) next.includeOwnership = payload.includeOwnership === true;
    if (payload?.partialEverySec !== void 0) {
      if (!Number.isFinite(payload.partialEverySec) || payload.partialEverySec < 0) return fail2(requestId, "BAD_REQUEST", "partialEverySec \u5FC5\u987B >= 0");
      next.partialEverySec = payload.partialEverySec;
    }
    if (payload?.debounceMs !== void 0) {
      if (!Number.isFinite(payload.debounceMs) || payload.debounceMs < 0) return fail2(requestId, "BAD_REQUEST", "debounceMs \u5FC5\u987B >= 0");
      next.debounceMs = payload.debounceMs;
    }
    this.liveOptions = { ...this.liveOptions, ...next };
    this.live?.setOptions?.(this.liveOptions);
    this.emit("engineStatus", this.statusView());
    return ok(requestId, { ...this.liveOptions });
  }
  async handleReviewReport(requestId, payload) {
    if (payload !== void 0 && payload !== null && !isObj4(payload)) {
      return fail2(requestId, "BAD_REQUEST", "payload \u5FC5\u987B\u662F\u5BF9\u8C61");
    }
    const p = payload ?? {};
    if (p.targetNodeId !== void 0 && typeof p.targetNodeId !== "string") {
      return fail2(requestId, "BAD_REQUEST", "targetNodeId \u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    }
    if (p.maxVisits !== void 0 && (typeof p.maxVisits !== "number" || !Number.isFinite(p.maxVisits) || p.maxVisits < 1)) {
      return fail2(requestId, "BAD_REQUEST", "maxVisits \u5FC5\u987B\u662F\u6B63\u6574\u6570");
    }
    try {
      const res = await this.reviewReportService.build({
        requestId,
        targetNodeId: typeof p.targetNodeId === "string" ? p.targetNodeId : void 0,
        maxVisits: typeof p.maxVisits === "number" ? Math.round(p.maxVisits) : void 0,
        onProgress: (p2) => this.emit("reviewProgress", { requestId, ...p2 })
      });
      const result = { ...res, requestId };
      return ok(requestId, result);
    } catch (error) {
      if (error instanceof ReviewReportError) {
        return fail2(requestId, error.code, error.message);
      }
      if (isCancelled(error)) {
        return fail2(requestId, "CANCELLED", "\u590D\u76D8\u62A5\u544A\u5DF2\u53D6\u6D88");
      }
      return fail2(requestId, "ENGINE_ERROR", error instanceof Error ? error.message : String(error));
    }
  }
  handleCancelReviewReport(requestId, payload) {
    if (payload !== void 0 && payload !== null && !isObj4(payload)) {
      return fail2(requestId, "BAD_REQUEST", "payload \u5FC5\u987B\u662F\u5BF9\u8C61");
    }
    const p = payload ?? {};
    if (p.targetRequestId !== void 0 && typeof p.targetRequestId !== "string") {
      return fail2(requestId, "BAD_REQUEST", "targetRequestId \u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    }
    const cancelled = this.reviewReportService.cancel(typeof p.targetRequestId === "string" ? p.targetRequestId : void 0);
    return ok(requestId, { cancelled });
  }
  async review(requestId, payload) {
    const controller = new AbortController();
    this.controllers.set(requestId, controller);
    try {
      const result = await this.coach.call("batch_review_game", payload ?? {}, {
        signal: controller.signal,
        onProgress: (progress) => this.emit("reviewProgress", progress)
      });
      if (!result.ok) return fail2(requestId, result.error.code, result.error.message, result.error.details);
      this.emit("reviewDone", result.data);
      return ok(requestId, result.data);
    } catch (error) {
      if (isCancelled(error)) return fail2(requestId, "CANCELLED", "\u590D\u76D8\u5DF2\u53D6\u6D88");
      return fail2(requestId, "ENGINE_ERROR", error instanceof Error ? error.message : String(error));
    } finally {
      this.controllers.delete(requestId);
    }
  }
  async libraryOpen(requestId, payload) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    if (!payload || typeof payload.id !== "string") return fail2(requestId, "BAD_REQUEST", "id \u5FC5\u586B");
    if (this.replacing) return fail2(requestId, "LIBRARY_BUSY", "\u5DF2\u6709\u6574\u5C40\u66FF\u6362\u6B63\u5728\u8FDB\u884C");
    this.replacing = true;
    try {
      const loaded = await this.library.load(payload.id);
      const sgfHash = createHash2("sha256").update(loaded.sgf, "utf8").digest("hex");
      const normalized = this.replaceGameLocked(loaded.sgf);
      const result = { ...normalized, stamp: normalized.stamp, entry: loaded.entry, sgfHash };
      return ok(requestId, result);
    } catch (e) {
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    } finally {
      this.replacing = false;
    }
  }
  async libraryList(requestId) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    try {
      return ok(requestId, { entries: await this.library.list() });
    } catch (e) {
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async librarySave(requestId, payload) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    if (!payload || typeof payload.sgf !== "string") return fail2(requestId, "BAD_REQUEST", "sgf \u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    try {
      const docEpoch = this.docEpoch;
      const rev = this.game.version;
      const matchesCurrent = payload.sgf === this.game.toSgf();
      const entry = await this.library.save(payload);
      if (matchesCurrent && docEpoch === this.docEpoch && rev === this.game.version) {
        this.savedRev = rev;
      }
      return ok(requestId, entry);
    } catch (e) {
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async libraryLoad(requestId, payload) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    try {
      return ok(requestId, await this.library.load(payload?.id));
    } catch (e) {
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async libraryRename(requestId, payload) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    if (!payload || typeof payload.id !== "string" || typeof payload.name !== "string") return fail2(requestId, "BAD_REQUEST", "id/name \u5FC5\u586B");
    try {
      return ok(requestId, await this.library.rename(payload.id, payload.name));
    } catch (e) {
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async libraryImportUrl(requestId, payload) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    if (!payload?.url || typeof payload.url !== "string") return fail2(requestId, "BAD_REQUEST", "\u7F3A\u5C11\u68CB\u8C31\u94FE\u63A5 url");
    const key = payload.importId ? `import:${payload.importId}` : "";
    const controller = new AbortController();
    if (key) this.controllers.set(key, controller);
    try {
      const adapted = await fetchAndAdaptKifu(payload.url, { signal: controller.signal });
      let sgf = adapted.sgf;
      try {
        const tempGame = Game.fromSgf(sgf, { mode: "lenient" });
        syncCanonicalEngineRules(tempGame);
        sgf = tempGame.toSgf();
      } catch {
      }
      const entry = await this.library.save({ name: (payload.name ?? "").trim() || adapted.title, sgf, source: "import" });
      return ok(requestId, { entry, platform: adapted.platform, title: adapted.title, metadata: adapted.metadata });
    } catch (e) {
      if (controller.signal.aborted) return fail2(requestId, "CANCELLED", "\u5DF2\u53D6\u6D88\u68CB\u8C31\u94FE\u63A5\u5BFC\u5165");
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    } finally {
      if (key && this.controllers.get(key) === controller) this.controllers.delete(key);
    }
  }
  libraryImportCancel(requestId, payload) {
    if (!payload?.importId) return fail2(requestId, "BAD_REQUEST", "importId \u5FC5\u586B");
    const key = `import:${payload.importId}`;
    const controller = this.controllers.get(key);
    if (!controller) return ok(requestId, { cancelled: false });
    controller.abort();
    this.controllers.delete(key);
    return ok(requestId, { cancelled: true });
  }
  async libraryDelete(requestId, payload) {
    if (!this.library) return fail2(requestId, "UNAVAILABLE", "\u68CB\u8C31\u5E93\u672A\u542F\u7528");
    try {
      await this.library.delete(payload?.id);
      return ok(requestId, { deleted: true });
    } catch (e) {
      return fail2(requestId, "LIBRARY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async deployStatus(requestId) {
    if (!this.deploy) return fail2(requestId, "UNAVAILABLE", "\u90E8\u7F72\u670D\u52A1\u672A\u542F\u7528");
    try {
      return ok(requestId, await this.deploy.status());
    } catch (e) {
      return fail2(requestId, "DEPLOY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async deployInstall(requestId) {
    if (!this.deploy) return fail2(requestId, "UNAVAILABLE", "\u90E8\u7F72\u670D\u52A1\u672A\u542F\u7528");
    try {
      return ok(requestId, await this.deploy.install());
    } catch (e) {
      return fail2(requestId, "DEPLOY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  tsumegoDestDir() {
    return path8.join(os3.homedir(), ".gosoul");
  }
  async tsumegoPackList(requestId) {
    try {
      return ok(requestId, { packs: await listInstalledTsumegoPacks(this.tsumegoDestDir()) });
    } catch (e) {
      return fail2(requestId, "DEPLOY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async tsumegoPackInstall(requestId, payload) {
    try {
      const pack = payload?.pack ?? (payload?.manifestJson ? JSON.parse(payload.manifestJson) : void 0);
      if (!pack || typeof pack !== "object") return fail2(requestId, "BAD_REQUEST", "\u7F3A\u5C11\u6709\u6548\u7684 TsumegoPackManifest");
      return ok(requestId, await installTsumegoPack({ destDir: this.tsumegoDestDir(), pack, allowUnverified: payload?.allowUnverified ?? true }));
    } catch (e) {
      return fail2(requestId, "DEPLOY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  async tsumegoPackLoad(requestId, payload) {
    if (!payload?.id) return fail2(requestId, "BAD_REQUEST", "\u7F3A\u5C11\u9898\u5E93 id");
    try {
      const packs = await listInstalledTsumegoPacks(this.tsumegoDestDir());
      const found = packs.find((p) => p.id === payload.id);
      if (!found) return fail2(requestId, "NOT_FOUND", `\u672A\u627E\u5230\u5DF2\u5B89\u88C5\u9898\u5E93\uFF1A${payload.id}`);
      const sgfText = await fs8.readFile(found.filePath, "utf8");
      return ok(requestId, { id: found.id, name: found.id, version: found.version, problemCount: found.problemCount, sgfText });
    } catch (e) {
      return fail2(requestId, "DEPLOY_ERROR", e instanceof Error ? e.message : String(e));
    }
  }
  emit(type, payload) {
    const event = { bootId: this.bootId, docEpoch: this.docEpoch, seq: ++this.seq, type, payload, analysisRevision: this.game.analysisRevision };
    this.events.push(event);
    if (this.events.length > this.maxEvents) this.events.splice(0, this.events.length - this.maxEvents);
    for (const waiter of [...this.waiters]) {
      if (event.seq > waiter.afterSeq) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.resolve(event);
      }
    }
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
      }
    }
  }
};
function createGoRpcHost(options) {
  return new GoRpcHost(options);
}

// packages/commentary/src/board-context.ts
function edgeDistance(x, y, size) {
  return Math.min(x, size.w - 1 - x, y, size.h - 1 - y) + 1;
}
function regionName(x, y, size) {
  const w3 = size.w / 3;
  const h3 = size.h / 3;
  const col = x < w3 ? "\u5DE6" : x >= size.w - w3 ? "\u53F3" : "\u4E2D";
  const row = y < h3 ? "\u4E0A" : y >= size.h - h3 ? "\u4E0B" : "\u4E2D";
  if (col === "\u4E2D" && row === "\u4E2D") return "\u4E2D\u8179";
  if (col !== "\u4E2D" && row !== "\u4E2D") return `${col}${row}\u89D2`;
  if (row === "\u4E0A") return "\u4E0A\u8FB9";
  if (row === "\u4E0B") return "\u4E0B\u8FB9";
  if (col === "\u5DE6") return "\u5DE6\u8FB9";
  return "\u53F3\u8FB9";
}
function lineText(line) {
  if (line === 1) return "\u4E00\u8DEF";
  if (line === 2) return "\u4E8C\u8DEF";
  if (line === 3) return "\u4E09\u7EBF";
  if (line === 4) return "\u56DB\u7EBF";
  return "\u9AD8\u4F4D";
}
function describeBoardPoint(game, beforeNode, point, player) {
  const size = game.info.size;
  if (!point) {
    return { region: "\u5168\u5C40", lineLabel: "\u505C\u4E00\u624B", surroundings: "\u9009\u62E9\u505C\u4E00\u624B" };
  }
  const region = regionName(point.x, point.y, size);
  const lineLabel = lineText(edgeDistance(point.x, point.y, size));
  const pos = game.positionAt(beforeNode);
  let ownNear = 0;
  let oppNear = 0;
  let ownAdjacent = 0;
  let oppAdjacent = 0;
  for (const st of positionStones(pos)) {
    const dx = Math.abs(st.point.x - point.x);
    const dy = Math.abs(st.point.y - point.y);
    const dist = Math.max(dx, dy);
    const manhattan2 = dx + dy;
    if (dist === 0 || dist > 2) continue;
    if (st.color === player) {
      ownNear++;
      if (manhattan2 === 1) ownAdjacent++;
    } else {
      oppNear++;
      if (manhattan2 === 1) oppAdjacent++;
    }
  }
  let surroundings = "\u7A7A\u65F7\u5927\u573A\u9644\u8FD1";
  if (oppAdjacent > 0 && ownAdjacent > 0) surroundings = "\u53CC\u65B9\u7D27\u90BB\u63A5\u89E6\u6218";
  else if (oppAdjacent > 0) surroundings = "\u7D27\u8D34\u5BF9\u65B9\u68CB\u5B50\uFF08\u9760/\u6273/\u65AD\u7B49\u63A5\u89E6\u6218\uFF09";
  else if (oppNear > 0 && ownNear > 0) surroundings = "\u9644\u8FD1\u5DF2\u6709\u9ED1\u767D\u4EA4\u950B";
  else if (oppNear > 0) surroundings = "\u9760\u8FD1\u5BF9\u65B9\u9635\u5730\uFF08\u6302\u89D2/\u6253\u5165/\u903C\u8FD1\uFF09";
  else if (ownNear > 0) surroundings = "\u9760\u8FD1\u5DF1\u65B9\u68CB\u5B50\uFF08\u62C6\u8FB9/\u8865\u5F3A/\u56F4\u7A7A\uFF09";
  return { region, lineLabel, surroundings };
}
function describeMoveContext(game, beforeNode, actualPoint, recommendedGtp, player) {
  const actual = describeBoardPoint(game, beforeNode, actualPoint, player);
  const recPt = recommendedGtp ? gtpToPoint(recommendedGtp, game.info.size) : void 0;
  const rec = recPt !== void 0 ? describeBoardPoint(game, beforeNode, recPt, player) : void 0;
  return {
    actualRegion: `${actual.region}${actual.lineLabel}`,
    actualContext: actual.surroundings,
    ...rec ? { recommendedRegion: `${rec.region}${rec.lineLabel}`, recommendedContext: rec.surroundings } : {}
  };
}

// packages/commentary/src/language/intent.ts
function detectCommentaryIntent(input) {
  if (input.explicitIntent) return input.explicitIntent;
  const q = (input.question ?? "").trim();
  if (q) {
    if (/如果|要是|假如|反击|成立|不行/.test(q)) return "variation_check";
    if (/后续|接下来|怎么接|怎么走|变化/.test(q)) return "follow_up_pv";
    if (/为什么推荐|推荐.*为什么|一选|改下/.test(q)) return "why_recommended";
    if (/厚势|弃子|转换|取舍|外势|实地/.test(q)) return "thickness_sacrifice";
    if (/攻|守|杀|做活|治孤|打入|侵消/.test(q)) return "attack_defense";
    if (/棋形|效率|方向|大场|急所|拆|挂/.test(q)) return "direction_shape";
    if (/对比|区别|二选|备选|哪个好/.test(q)) return "compare_candidates";
    return "move_quality";
  }
  const { evidence, topic, severity } = input.task;
  const ctx = evidence.boardContext;
  if (ctx?.actualContext.includes("\u63A5\u89E6\u6218") || topic === "TACTICS") {
    return "attack_defense";
  }
  if (topic === "OPENING" || topic === "SHAPE") {
    return "direction_shape";
  }
  if (severity === "BEST" && evidence.candidates.length >= 2) {
    return "compare_candidates";
  }
  if (evidence.actualMoveGtp !== evidence.recommendedMoveGtp && (severity === "MISTAKE" || severity === "BLUNDER")) {
    return "why_recommended";
  }
  return "move_quality";
}
function intentLabel(intent) {
  switch (intent) {
    case "move_quality":
      return "\u8BC4\u4EF7\u5B9E\u6218\u5F97\u5931";
    case "why_recommended":
      return "\u89E3\u91CA\u63A8\u8350\u7740\u6CD5\u68CB\u7406";
    case "direction_shape":
      return "\u5206\u6790\u68CB\u5F62\u4E0E\u5168\u5C40\u65B9\u5411";
    case "attack_defense":
      return "\u5206\u6790\u5C40\u90E8\u653B\u9632\u4E0E\u63A5\u89E6\u6218";
    case "thickness_sacrifice":
      return "\u5206\u6790\u539A\u8584\u3001\u5B9E\u5730\u4E0E\u5F03\u5B50\u53D6\u820D";
    case "compare_candidates":
      return "\u5BF9\u6BD4\u591A\u9009\u70B9\u6218\u7565\u5DEE\u5F02";
    case "follow_up_pv":
      return "\u63A8\u6F14\u540E\u7EED\u5E94\u5BF9\u4E0E\u5B9A\u578B";
    case "variation_check":
      return "\u9A8C\u8BC1\u7279\u5B9A\u53D8\u5316\u662F\u5426\u6210\u7ACB";
  }
}

// packages/commentary/src/language/semantics.ts
function buildSemanticBrief(task, intent) {
  const { evidence, confidence } = task;
  const isBlack = evidence.player === "B";
  const playerSide = isBlack ? "\u9ED1\u65B9" : "\u767D\u65B9";
  const opponentSide = isBlack ? "\u767D\u65B9" : "\u9ED1\u65B9";
  const hasSufficientEvidence = confidence !== "INSUFFICIENT_EVIDENCE" && !!evidence.before;
  const wr = (wBlack) => ((isBlack ? wBlack : 1 - wBlack) * 100).toFixed(1);
  const actualWr = evidence.after ? `${wr(evidence.after.winrateBlack)}%` : "\u672A\u77E5";
  const beforeWr = evidence.before ? `${wr(evidence.before.winrateBlack)}%` : "\u672A\u77E5";
  let situationTone = "\u5F53\u524D\u5C40\u9762\u7F3A\u5C11\u5B8C\u6574\u8BC4\u4F30\uFF0C\u6682\u65E0\u6CD5\u53EF\u9760\u5224\u65AD\u5F97\u5931\u3002";
  if (hasSufficientEvidence && evidence.before) {
    const best = evidence.before.candidates[0];
    const actualCand = evidence.before.candidates.find((c) => c.gtp === evidence.actualMoveGtp);
    const loss = best && actualCand ? Math.max(0, (isBlack ? 1 : -1) * (best.scoreLeadBlack - actualCand.scoreLeadBlack)) : null;
    if (evidence.actualMoveGtp === evidence.recommendedMoveGtp || loss !== null && loss < 0.4) {
      situationTone = `${playerSide}\u8FD9\u624B\u68CB\u6B65\u8C03\u5408\u7406\uFF0C\u4E0E AI \u9996\u9009\u65B9\u5411\u57FA\u672C\u4E00\u81F4\uFF0C\u7A33\u4F4F\u4E86\u5F53\u524D\u4E3B\u52A8\u6743\u3002`;
    } else if (loss !== null && loss < 2) {
      situationTone = `${playerSide}\u5B9E\u6218\u7565\u5FAE\u504F\u7F13\uFF0C\u5C40\u90E8\u6216\u65B9\u5411\u4E0A\u5927\u81F4\u4E8F\u4E86\u7EA6 ${loss.toFixed(1)} \u76EE\uFF0C\u6574\u4F53\u4ECD\u5C5E\u7EC6\u5C0F\u5DEE\u8DDD\u3002`;
    } else if (loss !== null && loss < 5) {
      situationTone = `${playerSide}\u8FD9\u4E00\u624B\u6709\u660E\u663E\u5546\u69B7\u4F59\u5730\uFF0C\u5927\u81F4\u635F\u5931\u7EA6 ${loss.toFixed(1)} \u76EE\uFF0C\u8BA9${opponentSide}\u83B7\u5F97\u66F4\u8212\u670D\u7684\u817E\u632A\u6216\u53CD\u62A2\u5927\u573A\u673A\u4F1A\u3002`;
    } else if (loss !== null) {
      situationTone = `${playerSide}\u8FD9\u4E00\u624B\u5931\u5206\u8F83\u5927\uFF08\u7EA6 ${loss.toFixed(1)} \u76EE\uFF09\uFF0C\u5C40\u52BF\u4E3B\u52A8\u6743\u660E\u663E\u5411${opponentSide}\u503E\u659C\u3002`;
    } else {
      situationTone = `${playerSide}\u5B9E\u6218\u9009\u70B9\u672A\u8FDB\u5165\u843D\u5B50\u524D\u4E3B\u6D41\u5019\u9009\uFF0C\u9700\u8981\u7559\u610F\u5C40\u90E8\u4E0E\u5168\u5C40\u7684\u5E73\u8861\u3002`;
    }
  }
  const ctx = evidence.boardContext;
  const actualWhere = ctx ? `${ctx.actualRegion} ${evidence.actualMoveGtp}\uFF08${ctx.actualContext}\uFF09` : evidence.actualMoveGtp;
  const recWhere = evidence.recommendedMoveGtp ? ctx?.recommendedRegion ? `${ctx.recommendedRegion} ${evidence.recommendedMoveGtp}\uFF08${ctx.recommendedContext ?? "\u5019\u9009\u63A8\u8350"}\uFF09` : evidence.recommendedMoveGtp : "";
  const boardFocus = recWhere && evidence.recommendedMoveGtp !== evidence.actualMoveGtp ? `${playerSide}\u5B9E\u6218\u4E0B\u5728${actualWhere}\uFF1B\u800C\u66F4\u503C\u5F97\u4F18\u5148\u8003\u8651\u7684\u662F${recWhere}\u3002` : `${playerSide}\u843D\u5728${actualWhere}\u3002`;
  const bestCand = evidence.candidates[0];
  const followUpFocus = bestCand && bestCand.pv.length > 1 ? `\u82E5\u6309\u63A8\u8350\u4E0B\u6CD5\u5C55\u5F00\uFF0C\u5E38\u89C1\u53C2\u8003\u8FDB\u7A0B\u4E3A ${bestCand.pv.slice(0, 4).join(" \u2192 ")}\u3002` : "\u5F53\u524D\u7F3A\u5C11\u8DB3\u591F\u6DF1\u7684\u540E\u7EED\u53D8\u5316\u56FE\uFF0C\u5177\u4F53\u5E94\u5BF9\u9700\u7ED3\u5408\u5C40\u90E8\u518D\u770B\u3002";
  const alt = evidence.candidates[1];
  const alternativesFocus = alt ? `\u9664\u4E00\u9009\u5916\uFF0C${alt.gtp} \u4E5F\u662F\u53EF\u884C\u9009\u62E9\uFF08${playerSide}\u80DC\u7387\u7EA6 ${wr(alt.winrateBlack)}%\uFF09\u3002` : "";
  const visits = evidence.before?.visits ?? evidence.after?.visits ?? 0;
  const metricsFooter = `\u7B2C ${evidence.moveNumber} \u624B \xB7 ${playerSide}\u80DC\u7387 ${beforeWr} \u2192 ${actualWr} \xB7 ${visits} visits \xB7 \u7F6E\u4FE1\u5EA6 ${confidence}`;
  return {
    intent,
    playerSide,
    opponentSide,
    situationTone,
    boardFocus,
    followUpFocus,
    alternativesFocus,
    metricsFooter,
    hasSufficientEvidence
  };
}

// packages/commentary/src/language/depth.ts
var DEPTH_PROFILES = {
  beginner: {
    depth: "beginner",
    label: "\u5165\u95E8\u8BB2\u89E3",
    styleGuide: [
      "\u9762\u5411\u56F4\u68CB\u521D\u5B66\u8005\uFF1A\u7528\u901A\u4FD7\u76F4\u767D\u7684\u5927\u767D\u8BDD\u8BB2\u6E05\u695A\u201C\u8FD9\u624B\u68CB\u60F3\u5E72\u561B\u3001\u54EA\u91CC\u6709\u65AD\u70B9\u6216\u5371\u9669\u3001\u66F4\u597D\u7684\u4F4D\u7F6E\u597D\u5728\u54EA\u91CC\u201D\u3002",
      "\u5C3D\u91CF\u5C11\u7528\u672A\u7ECF\u89E3\u91CA\u7684\u751F\u50FB\u672F\u8BED\uFF1B\u82E5\u63D0\u5230\u201C\u6C14\u3001\u65AD\u70B9\u3001\u5927\u573A\u3001\u5148\u624B\u201D\uFF0C\u987A\u5E26\u7528\u534A\u53E5\u8BDD\u70B9\u660E\u610F\u601D\u3002",
      "\u63A7\u5236\u7BC7\u5E45\u7CBE\u70BC\uFF0C\u4E0D\u5C55\u5F00\u8FC7\u6DF1\u7684\u53D8\u5316\u5206\u652F\u3002"
    ].join("\n")
  },
  amateur_dan: {
    depth: "amateur_dan",
    label: "\u4E1A\u4F59\u6BB5\u4F4D",
    styleGuide: [
      "\u9762\u5411\u6709\u5B9E\u6218\u7ECF\u9A8C\u7684\u4E1A\u4F59\u6BB5\u4F4D\u68CB\u624B\uFF1A\u91CD\u70B9\u8BB2\u6E05\u68CB\u5F62\u6548\u7387\u3001\u5168\u5C40\u65B9\u5411\u3001\u653B\u5B88\u8F6C\u6362\u3001\u539A\u52BF\u5229\u7528\u4E0E\u5C40\u90E8/\u5168\u5C40\u53D6\u820D\u3002",
      "\u81EA\u7136\u4F7F\u7528\u56F4\u68CB\u5E38\u89C1\u672F\u8BED\uFF08\u5982\u5927\u573A\u3001\u6025\u6240\u3001\u539A\u8584\u3001\u5148\u624B\u3001\u5F03\u5B50\u3001\u4FB5\u6D88\uFF09\uFF0C\u4E0D\u5806\u780C\u3001\u4E0D\u751F\u786C\u3002",
      "\u7ED3\u5408\u63A8\u8350\u53D8\u5316\u7684\u524D 2~4 \u624B\u8BF4\u660E\u540E\u7EED\u610F\u56FE\u7684\u8854\u63A5\u3002"
    ].join("\n")
  },
  advanced: {
    depth: "advanced",
    label: "\u9AD8\u6C34\u5E73\u68CB\u7406",
    styleGuide: [
      "\u9762\u5411\u9AD8\u6BB5\u4E0E\u6DF1\u5165\u7814\u7A76\u573A\u666F\uFF1A\u91CD\u70B9\u5256\u6790\u5019\u9009\u7740\u6CD5\u4E4B\u95F4\u7684\u6218\u7565\u6743\u8861\u3001\u5148\u540E\u624B\u4EF7\u503C\u3001\u6F5C\u5728\u5473\u9053\u4E0E\u539A\u8584\u6548\u7387\u5BF9\u6BD4\u3002",
      "\u53EF\u8BA8\u8BBA\u591A\u9009\u70B9\u5404\u81EA\u7684\u4EE3\u4EF7\u4E0E\u9002\u7528\u524D\u63D0\uFF0C\u6307\u51FA\u540E\u7EED\u53D8\u5316\u6210\u7ACB\u6216\u4E0D\u6210\u7ACB\u7684\u5173\u952E\u8282\u70B9\u3002",
      "\u4FDD\u6301\u5BA2\u89C2\u514B\u5236\uFF0C\u5BF9\u641C\u7D22\u6DF1\u5EA6\u6709\u9650\u5904\u660E\u786E\u8FB9\u754C\uFF0C\u4E0D\u628A\u4F30\u7B97\u7EDD\u5BF9\u5316\u3002"
    ].join("\n")
  }
};
function getDepthProfile(depth = "amateur_dan") {
  return DEPTH_PROFILES[depth] ?? DEPTH_PROFILES.amateur_dan;
}

// packages/commentary/src/language/style-guard.ts
var ROBOTIC_PHRASES = [
  { pattern: /从数据可以看出/, reason: "\u5305\u542B\u673A\u68B0\u5F00\u5934\u300C\u4ECE\u6570\u636E\u53EF\u4EE5\u770B\u51FA\u300D" },
  { pattern: /该着的价值在于/, reason: "\u5305\u542B\u673A\u68B0\u53E5\u5F0F\u300C\u8BE5\u7740\u7684\u4EF7\u503C\u5728\u4E8E\u300D" },
  { pattern: /此手导致胜率下降/, reason: "\u5305\u542B\u80DC\u7387\u64AD\u62A5\u5F0F\u53E5\u5F0F\u300C\u6B64\u624B\u5BFC\u81F4\u80DC\u7387\u4E0B\u964D\u300D" },
  { pattern: /综合来看[，,]?该着并非最优/, reason: "\u5305\u542B\u5957\u8BDD\u300C\u7EFC\u5408\u6765\u770B\uFF0C\u8BE5\u7740\u5E76\u975E\u6700\u4F18\u300D" },
  { pattern: /AI\s*推荐此着的原因是/, reason: "\u5305\u542B\u673A\u68B0\u53E5\u5F0F\u300CAI\u63A8\u8350\u6B64\u7740\u7684\u539F\u56E0\u662F\u300D" },
  { pattern: /同一落子前根局面/, reason: "\u6CC4\u9732\u5185\u90E8\u5DE5\u7A0B\u672F\u8BED\u300C\u540C\u4E00\u843D\u5B50\u524D\u6839\u5C40\u9762\u300D" },
  { pattern: /\blocal\s*归属变化|\bownership\b/i, reason: "\u6B63\u6587\u4E2D\u51FA\u73B0\u539F\u59CB\u5F15\u64CE\u5B57\u6BB5 ownership/local \u5F52\u5C5E" },
  { pattern: /\b\d+\s*visits\b/i, reason: "\u6B63\u6587\u4E2D\u76F4\u63A5\u5806\u780C visits \u8BA1\u6570" }
];
function validateNaturalStyle(text) {
  const clean = text.trim();
  const issues = [];
  if (clean.length < 18) {
    issues.push("\u8BB2\u89E3\u8FC7\u77ED\uFF0C\u672A\u8BF4\u6E05\u68CB\u5C40\u903B\u8F91");
  }
  for (const rule of ROBOTIC_PHRASES) {
    if (rule.pattern.test(clean)) {
      issues.push(rule.reason);
    }
  }
  const pctCount = (clean.match(/\d+(?:\.\d+)?%/g) ?? []).length;
  const goWords = (clean.match(/大场|角|边|中腹|棋形|效率|厚|薄|实地|外势|先手|后手|攻|守|连接|断|眼|劫|定型|方向|急所|弃子/g) ?? []).length;
  if (pctCount >= 3 && goWords <= 1) {
    issues.push("\u8FC7\u5EA6\u5806\u780C\u80DC\u7387\u6570\u5B57\u800C\u7F3A\u4E4F\u56F4\u68CB\u68CB\u7406\u8BF4\u660E");
  }
  return {
    ok: issues.length === 0,
    issues,
    shouldRetry: issues.length > 0
  };
}

// packages/commentary/src/language/natural-generator.ts
function buildNaturalCommentaryPrompt(options) {
  const depth = options.depth ?? "amateur_dan";
  const depthProfile = getDepthProfile(depth);
  const intent = detectCommentaryIntent({
    task: options.task,
    question: options.question,
    explicitIntent: options.intent
  });
  const brief = buildSemanticBrief(options.task, intent);
  const system = [
    "\u4F60\u662F\u4E00\u4F4D\u5177\u6709\u6DF1\u539A\u56F4\u68CB\u5B9E\u6218\u4E0E\u6559\u5B66\u7ECF\u9A8C\u7684\u8BB2\u89E3\u8005\uFF0C\u6B63\u5728\u548C\u68CB\u53CB\u81EA\u7136\u4EA4\u6D41\u590D\u76D8\u3002",
    "\u4F60\u7684\u4EFB\u52A1\u4E0D\u662F\u64AD\u62A5 AI \u6570\u636E\uFF0C\u800C\u662F\u5E2E\u52A9\u68CB\u624B\u771F\u6B63\u770B\u61C2\u68CB\u5C40\u3002",
    "",
    "\u3010\u8BB2\u89E3\u6DF1\u5EA6\u8981\u6C42\u3011",
    `\u5F53\u524D\u8BB2\u89E3\u6DF1\u5EA6\uFF1A${depthProfile.label}`,
    depthProfile.styleGuide,
    "",
    "\u3010\u8868\u8FBE\u539F\u5219\u3011",
    "1. \u5148\u8BB2\u68CB\u3001\u518D\u5E26\u51FA\u5FC5\u8981\u6570\u636E\uFF1B\u5148\u89E3\u91CA\u76D8\u9762\u53D1\u751F\u4E86\u4EC0\u4E48\uFF0C\u518D\u70B9\u660E\u4EE3\u4EF7\u6216\u6536\u76CA\u3002",
    "2. \u5168\u7A0B\u4EE5\u5F53\u524D\u884C\u68CB\u65B9\u89C6\u89D2\u4EA4\u6D41\uFF0C\u4E0D\u7528\u8BA9\u8BFB\u8005\u81EA\u5DF1\u7528 100% \u53BB\u51CF\u9ED1\u80DC\u7387\u3002",
    "3. \u7528\u5177\u4F53\u68CB\u76D8\u4F4D\u7F6E\u5173\u7CFB\uFF08\u5982\u5927\u573A\u3001\u62C6\u8FB9\u3001\u63A5\u89E6\u6218\u3001\u539A\u8584\u3001\u5148\u624B\uFF09\u8BF4\u8BDD\uFF0C\u4E0D\u8981\u7A7A\u6D1E\u8BC4\u4EF7\u3002",
    "4. \u660E\u786E\u7981\u6B62\u673A\u68B0\u6A21\u677F\u53E5\u5F0F\uFF1A\u300C\u4ECE\u6570\u636E\u53EF\u4EE5\u770B\u51FA\u300D\u300C\u8BE5\u7740\u7684\u4EF7\u503C\u5728\u4E8E\u300D\u300C\u6B64\u624B\u5BFC\u81F4\u80DC\u7387\u4E0B\u964D\u300D\u300C\u7EFC\u5408\u6765\u770B\uFF0C\u8BE5\u7740\u5E76\u975E\u6700\u4F18\u9009\u62E9\u300D\u300CAI \u63A8\u8350\u6B64\u7740\u7684\u539F\u56E0\u662F\u300D\u3002",
    "5. \u4E25\u7981\u5728\u8BB2\u89E3\u6B63\u6587\u51FA\u73B0 visits\u3001ownership\u3001\u540C\u6839\u5C40\u9762\u3001local \u5F52\u5C5E\u53D8\u5316\u7B49\u5DE5\u7A0B\u8C03\u8BD5\u8BCD\u3002",
    "6. \u4E25\u7981\u7F16\u9020\u8BC1\u636E\u4E2D\u4E0D\u5B58\u5728\u7684\u5750\u6807\u3001\u53D8\u5316\u56FE\u6216\u80DC\u7387\uFF1B\u8BC1\u636E\u4E0D\u8DB3\u65F6\u76F4\u63A5\u8BDA\u5B9E\u8BF4\u660E\u65E0\u6CD5\u786E\u8BA4\u3002",
    "",
    "\u3010\u8F93\u51FA JSON \u683C\u5F0F\u3011",
    '{"observation":"\u8FD9\u624B\u68CB\u4E0B\u5728\u54EA\u3001\u60F3\u89E3\u51B3\u4EC0\u4E48\u95EE\u9898\u4EE5\u53CA\u5927\u81F4\u8BC4\u4EF7","reasoning":"\u7ED3\u5408\u76D8\u9762\u4E0E\u5C40\u90E8\u5173\u7CFB\u89E3\u91CA\u4E3A\u4EC0\u4E48\u8FD9\u6837\u8D70\u6216\u4E3A\u4F55\u6709\u66F4\u597D\u7684\u9009\u62E9","alternative":"\u4E3B\u8981\u63A8\u8350\u7740\u6CD5\u53CA\u540E\u7EED 2~4 \u624B\u5B9A\u578B\u610F\u56FE\uFF08\u82E5\u65E0\u53EF\u7701\u7565\uFF09","teachingPoint":"\u4E00\u53E5\u53EF\u8FC1\u79FB\u5230\u5B9E\u6218\u7684\u601D\u8003\u8981\u70B9","scope":"local \u6216 global","limitations":["\u57FA\u4E8E KataGo \u641C\u7D22\u4F30\u7B97\uFF0C\u4EC5\u4F9B\u53C2\u8003\uFF0C\u4E0D\u4EE3\u8868\u7EDD\u5BF9\u7ED3\u8BBA\u3002"]}'
  ].join("\n");
  const promptParts = [
    `\u3010\u672C\u6B21\u8BB2\u89E3\u91CD\u70B9\u3011${intentLabel(intent)}`,
    options.question ? `\u3010\u68CB\u53CB\u8FFD\u95EE\u3011${options.question}` : "",
    `\u3010\u68CB\u5C40\u8BED\u5883\u3011
- ${brief.boardFocus}
- ${brief.situationTone}`,
    `\u3010\u5BA2\u89C2\u4E8B\u5B9E\u3011
${options.task.facts.map((x) => `- ${x}`).join("\n")}`,
    options.task.strategicNotes.length > 0 ? `\u3010\u6218\u7565\u53C2\u8003\u3011
${options.task.strategicNotes.map((x) => `- ${x}`).join("\n")}` : "",
    `\u3010\u540E\u7EED\u4E0E\u5907\u9009\u3011
- ${brief.followUpFocus}${brief.alternativesFocus ? `
- ${brief.alternativesFocus}` : ""}`,
    options.task.limitations.length > 0 ? `\u3010\u8BC1\u636E\u8FB9\u754C\u3011
${options.task.limitations.map((x) => `- ${x}`).join("\n")}` : ""
  ].filter(Boolean);
  return {
    system,
    prompt: promptParts.join("\n\n"),
    intent,
    depth,
    metricsFooter: brief.metricsFooter
  };
}
function renderNaturalFallback(task, depth = "amateur_dan", explicitIntent) {
  const intent = detectCommentaryIntent({ task, explicitIntent });
  const brief = buildSemanticBrief(task, intent);
  const observation = `${brief.boardFocus} ${brief.situationTone}`.trim();
  let reasoning = "";
  if (!brief.hasSufficientEvidence) {
    reasoning = "\u5F53\u524D\u8FD9\u4E00\u624B\u8FD8\u7F3A\u5C11\u8DB3\u591F\u7684\u5F15\u64CE\u8BC4\u4F30\u6216\u524D\u540E\u5BF9\u6BD4\u6570\u636E\uFF0C\u6682\u65F6\u4E0D\u80FD\u53EF\u9760\u5224\u65AD\u68CB\u7406\u5F97\u5931\uFF1B\u5EFA\u8BAE\u5148\u505A\u4E00\u6B21\u5355\u70B9\u6DF1\u5165\u5206\u6790\u540E\u518D\u770B\u3002";
  } else if (task.strategicNotes.length > 0) {
    reasoning = task.strategicNotes.join(" ");
  } else {
    reasoning = "\u8FD9\u624B\u68CB\u4E3B\u8981\u6D89\u53CA\u5F53\u524D\u5C40\u90E8\u4E0E\u5168\u5C40\u5927\u573A\u4E4B\u95F4\u7684\u8F7B\u91CD\u53D6\u820D\uFF0C\u53EF\u7ED3\u5408\u63A8\u8350\u53D8\u5316\u5BF9\u7167\u53CC\u65B9\u7684\u6B65\u8C03\u5DEE\u5F02\u3002";
  }
  const alternative = [brief.followUpFocus, brief.alternativesFocus].filter(Boolean).join(" ");
  let teachingPoint = "\u4E0B\u68CB\u65F6\u4F18\u5148\u6BD4\u8F83\u201C\u54EA\u91CC\u66F4\u6025\u3001\u54EA\u91CC\u7A7A\u95F4\u66F4\u5927\u201D\uFF0C\u5F80\u5F80\u6BD4\u6B7B\u62A0\u4E00\u4E24\u76EE\u7684\u5C40\u90E8\u5F97\u5931\u66F4\u91CD\u8981\u3002";
  if (depth === "beginner") {
    teachingPoint = "\u5148\u770B\u770B\u68CB\u76D8\u4E0A\u54EA\u91CC\u6700\u7A7A\u3001\u6216\u8005\u54EA\u5757\u68CB\u6700\u5371\u9669\uFF0C\u628A\u5927\u68CB\u548C\u8981\u7D27\u7684\u68CB\u5148\u8D70\u4E0A\u3002";
  } else if (depth === "advanced") {
    teachingPoint = "\u5927\u573A\u4E0E\u6025\u6240\u7684\u53D6\u820D\u53D6\u51B3\u4E8E\u524D\u540E\u624B\u7684\u5EF6\u7EED\u4EF7\u503C\uFF0C\u843D\u5B50\u524D\u5148\u770B\u6E05\u5BF9\u624B\u8131\u5148\u540E\u6700\u4E25\u5389\u7684\u53CD\u62A2\u4F4D\u7F6E\u3002";
  }
  return {
    observation,
    reasoning,
    alternative,
    teachingPoint,
    metricsFooter: brief.metricsFooter
  };
}

// packages/commentary/src/types.ts
var STANDARD_DISCLAIMER = "\u57FA\u4E8E KataGo \u641C\u7D22\u4F30\u7B97\uFF0C\u4EC5\u4F9B\u53C2\u8003\uFF0C\u4E0D\u4EE3\u8868\u7EDD\u5BF9\u7ED3\u8BBA\u3002";

// packages/commentary/src/extractor.ts
var EvidenceExtractionError = class extends Error {
  code;
  constructor(code2, message) {
    super(message);
    this.name = "EvidenceExtractionError";
    this.code = code2;
  }
};
var toSnapshot = (ev) => ({
  winrateBlack: ev.winrate,
  scoreLeadBlack: ev.scoreLead,
  visits: ev.visits,
  rules: ev.metadata.rules,
  komi: ev.metadata.komi,
  ...ev.metadata.engineVersion ? { engineVersion: ev.metadata.engineVersion } : {},
  ...ev.metadata.modelId ? { modelId: ev.metadata.modelId } : {},
  candidates: ev.candidates.map((c) => ({
    gtp: c.gtp,
    winrateBlack: c.winrate,
    scoreLeadBlack: c.scoreLead,
    visits: c.visits,
    pv: c.pv.map((p) => pointToGtp(p, ev.size))
  })),
  ...ev.ownership ? { ownership: [...ev.ownership] } : {}
});
var meanOwnership = (arr) => {
  if (!arr || arr.length === 0) return void 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
};
var localShift = (before, after, node, size) => {
  if (!before?.ownership || !after?.ownership || !node.move?.point) return void 0;
  const { x: cx, y: cy } = node.move.point;
  let b = 0, a = 0, n = 0;
  for (let y = Math.max(0, cy - 4); y <= Math.min(size.h - 1, cy + 4); y++) {
    for (let x = Math.max(0, cx - 4); x <= Math.min(size.w - 1, cx + 4); x++) {
      const i = y * size.w + x;
      b += before.ownership[i] ?? 0;
      a += after.ownership[i] ?? 0;
      n++;
    }
  }
  return n ? a / n - b / n : void 0;
};
async function extractAnalysisEvidence(options) {
  const { game, nodeId, docEpoch, engine, fillMissing = false } = options;
  const target = nodeId ? game.getNode(nodeId) : game.current;
  if (!target) throw new EvidenceExtractionError("NODE_NOT_FOUND", `\u8282\u70B9 ${nodeId ?? "(current)"} \u4E0D\u5B58\u5728`);
  if (target.untrustedReason) {
    throw new EvidenceExtractionError("UNTRUSTED_NODE", `\u8282\u70B9 ${target.id} \u6240\u5728\u5206\u652F\u4E0D\u53EF\u4FE1\uFF1A${target.untrustedReason}`);
  }
  const line = game.lineThrough(target);
  const moveNumber = game.moveNumberOf(target);
  const afterNode = line[moveNumber];
  const beforeNode = line[moveNumber - 1];
  if (!afterNode?.move || !beforeNode) {
    throw new EvidenceExtractionError("NO_ACTUAL_MOVE", "\u8BE5\u8282\u70B9\u6CA1\u6709\u53EF\u8BB2\u89E3\u7684\u5B9E\u9645\u7740\u6CD5\uFF08\u5F00\u5C40/\u975E\u6CD5\u8282\u70B9\uFF09");
  }
  let before = game.evalCache.get(beforeNode.id);
  let after = game.evalCache.get(afterNode.id);
  const minVisits = options.minVisits ?? 10;
  const needsBefore = !before || options.requireOwnership === true && !before.ownership;
  const needsAfter = !after || options.requireOwnership === true && !after.ownership;
  if (fillMissing && engine) {
    const fill = async (node) => {
      const startRevision = game.analysisRevision;
      const ev = await engine.analyze(game.exportPosition(node), {
        maxVisits: options.maxVisits ?? 200,
        topN: options.topN ?? 5,
        includeOwnership: true,
        analysisPVLen: 8
      });
      if (game.analysisRevision !== startRevision || !game.getNode(node.id)) {
        throw new EvidenceExtractionError("STALE_REVISION", "\u8865\u7B97\u671F\u95F4\u68CB\u5C40\u5206\u6790\u7248\u672C\u5DF2\u53D8\u5316\uFF0C\u62D2\u7EDD\u91C7\u4FE1\u65E7\u7ED3\u679C");
      }
      game.evalCache.setIf(node.id, ev, () => game.analysisRevision === startRevision);
      return ev;
    };
    if (needsBefore) before = await fill(beforeNode);
    if (needsAfter) after = await fill(afterNode);
  }
  const limitations = [];
  if (!before) limitations.push("\u7F3A\u5C11\u843D\u5B50\u524D\u8BC4\u4F30\uFF08before\uFF09\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u540C\u6839\u5019\u9009\u635F\u5931\u3002");
  if (!after) limitations.push("\u7F3A\u5C11\u843D\u5B50\u540E\u8BC4\u4F30\uFF08after\uFF09\uFF0C\u65E0\u6CD5\u7ED9\u51FA\u5C40\u9762\u53D8\u5316\u3002");
  if (before && before.visits < minVisits) limitations.push(`\u843D\u5B50\u524D\u8BBF\u95EE\u6570 ${before.visits} \u4F4E\u4E8E ${minVisits}\u3002`);
  if (after && after.visits < minVisits) limitations.push(`\u843D\u5B50\u540E\u8BBF\u95EE\u6570 ${after.visits} \u4F4E\u4E8E ${minVisits}\u3002`);
  if (!before?.ownership || !after?.ownership) limitations.push("\u672A\u542B\u53CC\u65B9 ownership\uFF1B\u4E0D\u80FD\u505A\u9886\u5730/\u539A\u8584\u63A8\u65AD\u3002");
  if (before && !before.candidates.some((c) => c.gtp === pointToGtp(afterNode.move.point, game.info.size))) {
    limitations.push("\u5B9E\u6218\u7740\u6CD5\u672A\u8FDB\u5165\u843D\u5B50\u524D\u6839\u5C40\u9762\u5019\u9009\uFF1B\u5019\u9009\u5BF9\u6BD4\u4E0E\u63A8\u8350\u53EF\u80FD\u4E0D\u5B8C\u6574\u3002");
  }
  const candidates = before ? before.candidates.map((c) => ({
    gtp: c.gtp,
    winrateBlack: c.winrate,
    scoreLeadBlack: c.scoreLead,
    visits: c.visits,
    pv: c.pv.map((p) => pointToGtp(p, before.size))
  })) : [];
  const actualMoveGtp = pointToGtp(afterNode.move.point, game.info.size);
  const recommendedMoveGtp = candidates[0]?.gtp ?? null;
  const boardContext = describeMoveContext(game, beforeNode, afterNode.move.point, recommendedMoveGtp, afterNode.move.color);
  const globalBefore = meanOwnership(before?.ownership);
  const globalAfter = meanOwnership(after?.ownership);
  const local = localShift(before, after, afterNode, game.info.size);
  const ownershipSummary = local !== void 0 && globalBefore !== void 0 && globalAfter !== void 0 ? { localShift: local, globalBalance: globalAfter - globalBefore } : void 0;
  return {
    schemaVersion: 1,
    gameId: game.info.extra?.GN?.[0] || game.info.name || "local",
    nodeId: afterNode.id,
    boardSize: { ...game.info.size },
    gameRevision: game.version,
    analysisRevision: game.analysisRevision,
    ...docEpoch !== void 0 ? { docEpoch } : {},
    ...options.stamp ? { stamp: options.stamp } : {},
    moveNumber,
    player: afterNode.move.color,
    actualMoveGtp,
    recommendedMoveGtp,
    ...before ? { before: toSnapshot(before) } : {},
    ...after ? { after: toSnapshot(after) } : {},
    candidates,
    boardContext,
    ...ownershipSummary ? { ownershipSummary } : {},
    limitations
  };
}

// packages/commentary/src/classifier.ts
var tierSeverity = (tier) => {
  switch (tier) {
    case "best":
      return "BEST";
    case "good":
      return "BEST";
    case "normal":
      return "INFO";
    case "inaccuracy":
      return "INACCURACY";
    case "mistake":
      return "MISTAKE";
    case "blunder":
      return "BLUNDER";
    case "uncertain":
      return "INFO";
  }
};
var phaseOf = (moveNumber, phase) => {
  if (phase) return phase;
  if (moveNumber <= 40) return "opening";
  if (moveNumber >= 150) return "endgame";
  return "middlegame";
};
function computeEvidenceLoss(evidence) {
  const before = evidence.before;
  if (!before || before.candidates.length === 0) {
    return { scoreLoss: 0, winrateLoss: 0, reliable: false, reason: "missing-before-candidates" };
  }
  const best = before.candidates[0];
  const actual = before.candidates.find((c) => c.gtp === evidence.actualMoveGtp);
  if (!actual) {
    return { scoreLoss: 0, winrateLoss: 0, reliable: false, reason: "actual-move-not-in-candidates" };
  }
  const sign2 = evidence.player === "B" ? 1 : -1;
  const scoreLoss = Math.max(0, sign2 * (best.scoreLeadBlack - actual.scoreLeadBlack));
  const bestWr = evidence.player === "B" ? best.winrateBlack : 1 - best.winrateBlack;
  const actualWr = evidence.player === "B" ? actual.winrateBlack : 1 - actual.winrateBlack;
  const winrateLoss = Math.max(0, bestWr - actualWr);
  const minVisits = 10;
  const reliable = before.visits >= minVisits && actual.visits >= minVisits;
  return { scoreLoss, winrateLoss, reliable, ...reliable ? {} : { reason: "low-visits" } };
}
function classifyMoveIssue(input) {
  const { evidence } = input;
  const loss = input.scoreLoss !== void 0 && input.winrateLoss !== void 0 ? { scoreLoss: input.scoreLoss, winrateLoss: input.winrateLoss, reliable: input.reliable ?? true } : computeEvidenceLoss(evidence);
  const tier = !loss.reliable ? "unknown" : input.tier && input.tier !== "uncertain" ? input.tier : classifyMoveQuality({ scoreLoss: loss.scoreLoss, winrateLoss: loss.winrateLoss, reliable: true });
  const severity = tier === "unknown" ? "INFO" : tierSeverity(tier);
  const phase = phaseOf(evidence.moveNumber, input.phase);
  const limitations = [...evidence.limitations];
  if (!loss.reliable) {
    limitations.push(`\u5019\u9009\u635F\u5931\u4E0D\u53EF\u9760\uFF1A${loss.reason ?? "unknown"}`);
    return {
      topic: "UNKNOWN",
      severity: "INFO",
      confidence: "INSUFFICIENT_EVIDENCE",
      scoreLoss: null,
      winrateLoss: null,
      tier: "unknown",
      reasons: ["\u7F3A\u5C11\u540C\u6839\u5019\u9009\u6216\u8BBF\u95EE\u6570\u4E0D\u8DB3\uFF0C\u4E0D\u80FD\u53EF\u9760\u5206\u7C7B\u3002"],
      limitations
    };
  }
  const topic = tier === "blunder" || tier === "mistake" ? "MISTAKE" : phase === "opening" ? "OPENING" : phase === "endgame" ? "ENDGAME" : "UNKNOWN";
  const beforeVisits = evidence.before?.visits ?? 0;
  const afterVisits = evidence.after?.visits ?? 0;
  const confidence = beforeVisits >= 100 && afterVisits >= 100 ? "HIGH" : beforeVisits >= 30 ? "MEDIUM" : "LOW";
  const reasons = [
    `\u540C\u6839\u5019\u9009\u635F\u5931\u7EA6 ${loss.scoreLoss.toFixed(1)} \u76EE\u3001\u80DC\u7387 ${(loss.winrateLoss * 100).toFixed(1)}%\u3002`
  ];
  if (tier === "blunder" || tier === "mistake") reasons.push("\u635F\u5931\u8D85\u8FC7\u5931\u8BEF\u9608\u503C\uFF0C\u4F46\u8FD9\u53EA\u8BF4\u660E\u91CF\u7EA7\uFF0C\u4E0D\u81EA\u52A8\u7B49\u540C\u4E8E\u68CB\u5F62/\u6218\u672F\u7ED3\u8BBA\u3002");
  return {
    topic,
    severity,
    confidence,
    scoreLoss: loss.scoreLoss,
    winrateLoss: loss.winrateLoss,
    tier,
    reasons,
    limitations
  };
}

// packages/commentary/src/strategic.ts
function analyzeStrategicContext(evidence) {
  const notes = [];
  const limitations = [...evidence.limitations];
  if (evidence.ownershipSummary) {
    const { localShift: localShift2 } = evidence.ownershipSummary;
    const towardPlayer = evidence.player === "B" ? localShift2 : -localShift2;
    if (towardPlayer >= 0.08) {
      notes.push("\u5C40\u90E8\u5B9E\u5730\u5F52\u5C5E\u660E\u663E\u5411\u884C\u68CB\u65B9\u5DE9\u56FA\u3002");
    } else if (towardPlayer <= -0.08) {
      notes.push("\u5C40\u90E8\u5F52\u5C5E\u5411\u5BF9\u65B9\u503E\u659C\uFF0C\u6B64\u5904\u53EF\u80FD\u7559\u6709\u8584\u5473\u6216\u88AB\u5229\u7528\u7A7A\u95F4\u3002");
    } else {
      notes.push("\u5C40\u90E8\u9886\u5730\u5F52\u5C5E\u53D8\u5316\u4E0D\u5927\uFF0C\u4E3B\u8981\u5F71\u54CD\u5168\u5C40\u65B9\u5411\u4E0E\u540E\u7EED\u9009\u62E9\u3002");
    }
  } else {
    limitations.push("\u672A\u542B\u9886\u5730\u5F52\u5C5E\u6570\u636E\uFF0C\u6218\u7565\u5BF9\u6BD4\u4EC5\u57FA\u4E8E\u5019\u9009\u53D8\u5316\u3002");
  }
  const before = evidence.before;
  if (before && before.candidates.length >= 2) {
    const a = before.candidates[0];
    const b = before.candidates[1];
    const gap = Math.abs(a.scoreLeadBlack - b.scoreLeadBlack);
    if (gap <= 0.8) {
      notes.push(`\u524D\u4E24\u9009\uFF08${a.gtp} \u4E0E ${b.gtp}\uFF09\u76EE\u5DEE\u4EC5\u5DEE ${gap.toFixed(1)} \u76EE\uFF0C\u5747\u4E3A\u53EF\u884C\u4E0B\u6CD5\u3002`);
    } else {
      notes.push(`\u4E00\u9009 ${a.gtp} \u660E\u663E\u4F18\u4E8E\u6B21\u9009 ${b.gtp}\uFF08\u7EA6\u5DEE ${gap.toFixed(1)} \u76EE\uFF09\u3002`);
    }
  }
  const boardSize = evidence.boardSize ?? { w: 19, h: 19 };
  const actual = gtpToPoint(evidence.actualMoveGtp, boardSize);
  if (actual === void 0) limitations.push("\u5B9E\u6218\u7740\u6CD5\u5750\u6807\u65E0\u6CD5\u89E3\u6790\uFF0C\u6218\u7565\u5BF9\u7167\u4EC5\u9650\u5019\u9009\u6570\u636E\u3002");
  return {
    notes,
    limitations,
    confidence: evidence.ownershipSummary ? "MEDIUM" : "LOW"
  };
}

// packages/commentary/src/generator.ts
var unique = (xs) => [...new Set(xs.filter(Boolean))];
function sideName(player) {
  return player === "B" ? "\u9ED1" : "\u767D";
}
function playerWinrate(winrateBlack, player) {
  return player === "B" ? winrateBlack : 1 - winrateBlack;
}
function formatLeadForPlayer(scoreLeadBlack, player) {
  const diff = player === "B" ? scoreLeadBlack : -scoreLeadBlack;
  const side = sideName(player);
  const opp = player === "B" ? "\u767D" : "\u9ED1";
  if (Math.abs(diff) < 0.2) return "\u5C40\u9762\u57FA\u672C\u5747\u52BF";
  return diff > 0 ? `${side}\u9886\u5148 ${diff.toFixed(1)} \u76EE` : `${opp}\u9886\u5148 ${Math.abs(diff).toFixed(1)} \u76EE`;
}
function joinCandidatesNatural(evidence) {
  if (evidence.candidates.length === 0) return "\u6682\u65E0\u5019\u9009\u6570\u636E";
  const side = sideName(evidence.player);
  return evidence.candidates.slice(0, 3).map((c, idx) => {
    const label = idx === 0 ? "\u4E00\u9009" : idx === 1 ? "\u4E8C\u9009" : "\u4E09\u9009";
    const wr = (playerWinrate(c.winrateBlack, evidence.player) * 100).toFixed(1);
    const pv = c.pv.length > 1 ? `\uFF0C\u540E\u7EED ${c.pv.slice(0, 4).join(" \u2192 ")}` : "";
    return `${label} ${c.gtp}\uFF08${side}\u80DC\u7387 ${wr}%${pv}\uFF09`;
  }).join("\uFF1B");
}
function buildCommentaryTask(evidence, issue, strategic) {
  const side = sideName(evidence.player);
  const ctx = evidence.boardContext;
  const actualDesc = ctx ? `\u7B2C ${evidence.moveNumber} \u624B\uFF0C${side}\u65B9\u4E0B\u5728${ctx.actualRegion} ${evidence.actualMoveGtp}\uFF08${ctx.actualContext}\uFF09\u3002` : `\u7B2C ${evidence.moveNumber} \u624B\uFF0C${side}\u65B9\u5B9E\u6218 ${evidence.actualMoveGtp}\u3002`;
  const facts = [actualDesc];
  if (evidence.before) {
    const wrBefore = (playerWinrate(evidence.before.winrateBlack, evidence.player) * 100).toFixed(1);
    const leadBefore = formatLeadForPlayer(evidence.before.scoreLeadBlack, evidence.player);
    facts.push(`\u843D\u5B50\u524D${side}\u65B9\u80DC\u7387 ${wrBefore}%\uFF08${leadBefore}\uFF09\u3002`);
    facts.push(`AI \u5019\u9009\uFF1A${joinCandidatesNatural(evidence)}\u3002`);
  } else {
    facts.push("\u7F3A\u5C11\u843D\u5B50\u524D\u8BC4\u4F30\uFF0C\u6682\u65E0\u6CD5\u5BF9\u6BD4\u5019\u9009\u53D8\u5316\u3002");
  }
  if (evidence.after) {
    const wrAfter = (playerWinrate(evidence.after.winrateBlack, evidence.player) * 100).toFixed(1);
    const leadAfter = formatLeadForPlayer(evidence.after.scoreLeadBlack, evidence.player);
    facts.push(`\u843D\u5B50\u540E${side}\u65B9\u80DC\u7387 ${wrAfter}%\uFF08${leadAfter}\uFF09\u3002`);
  }
  if (evidence.recommendedMoveGtp && evidence.recommendedMoveGtp !== evidence.actualMoveGtp) {
    const recWhere = ctx?.recommendedRegion ? `${ctx.recommendedRegion} ` : "";
    const recCtx = ctx?.recommendedContext ? `\uFF08${ctx.recommendedContext}\uFF09` : "";
    facts.push(`AI \u9996\u9009\u63A8\u8350 ${recWhere}${evidence.recommendedMoveGtp}${recCtx}\u3002`);
  }
  const limitations = unique([
    ...evidence.limitations,
    ...issue.limitations,
    ...strategic.limitations,
    STANDARD_DISCLAIMER
  ]);
  let confidence = issue.confidence;
  if (!evidence.before || !evidence.after) confidence = "INSUFFICIENT_EVIDENCE";
  if (limitations.some((x) => x.includes("\u7F3A\u5C11\u843D\u5B50\u524D") || x.includes("\u7F3A\u5C11\u843D\u5B50\u540E")) && confidence === "HIGH") {
    confidence = "MEDIUM";
  }
  const inferences = [];
  if (confidence !== "INSUFFICIENT_EVIDENCE" && issue.scoreLoss !== null && issue.winrateLoss !== null) {
    if (evidence.actualMoveGtp === evidence.recommendedMoveGtp || issue.scoreLoss < 0.3) {
      inferences.push(`\u8FD9\u624B\u68CB\u4E0E AI \u9996\u9009\u51E0\u4E4E\u4E00\u81F4\uFF0C\u65B9\u5411\u51C6\u786E\u3001\u6B65\u8C03\u7A33\u5065\u3002`);
    } else if (issue.scoreLoss < 2) {
      inferences.push(`\u5B9E\u6218\u7565\u5FAE\u504F\u7F13\uFF08\u7EA6\u4E8F ${issue.scoreLoss.toFixed(1)} \u76EE\uFF0C\u80DC\u7387\u5C0F\u5E45\u6CE2\u52A8 ${(issue.winrateLoss * 100).toFixed(1)}%\uFF09\uFF0C\u5C5E\u4E8E\u7EC6\u5C0F\u7684\u65B9\u5411\u9009\u62E9\u5DEE\u5F02\u3002`);
    } else if (issue.scoreLoss < 5) {
      inferences.push(`\u5B9E\u6218\u5B58\u5728\u660E\u663E\u95EE\u9898\uFF08\u7EA6\u4E8F ${issue.scoreLoss.toFixed(1)} \u76EE\uFF0C\u80DC\u7387\u4E0B\u964D ${(issue.winrateLoss * 100).toFixed(1)}%\uFF09\uFF0C\u5EFA\u8BAE\u5BF9\u7167\u63A8\u8350\u53D8\u5316\u91CD\u65B0\u628A\u63E1\u8F7B\u91CD\u4E0E\u6B21\u5E8F\u3002`);
    } else {
      inferences.push(`\u8FD9\u662F\u4E00\u6B65\u4E25\u91CD\u5931\u8BEF\uFF08\u7EA6\u4E8F ${issue.scoreLoss.toFixed(1)} \u76EE\uFF0C\u80DC\u7387\u5927\u5E45\u4E0B\u6ED1 ${(issue.winrateLoss * 100).toFixed(1)}%\uFF09\uFF0C\u76F4\u63A5\u5F71\u54CD\u4E86\u5C40\u90E8\u6216\u5168\u5C40\u7684\u80DC\u8D1F\u8D70\u5411\u3002`);
    }
  }
  const openQuestions = [];
  if (!evidence.ownershipSummary) openQuestions.push("\u9700\u8981\u8865\u5145\u9886\u5730\u5F52\u5C5E\u5206\u6790\u4EE5\u786E\u8BA4\u539A\u8584\u53D8\u5316\u3002");
  if (!evidence.before) openQuestions.push("\u843D\u5B50\u524D\u8BC4\u4F30\u7F3A\u5931\uFF0C\u5EFA\u8BAE\u5148\u505A\u5355\u70B9\u8865\u7B97\u3002");
  if (evidence.actualMoveGtp !== evidence.recommendedMoveGtp && evidence.recommendedMoveGtp) {
    openQuestions.push(`\u5982\u679C\u6539\u4E0B ${evidence.recommendedMoveGtp}\uFF0C\u540E\u7EED\u5B9A\u578B\u4F1A\u5982\u4F55\u5C55\u5F00\uFF1F`);
  }
  return {
    schemaVersion: 1,
    evidence,
    topic: issue.topic,
    severity: issue.severity,
    facts: unique(facts),
    inferences: unique(inferences),
    strategicNotes: unique(strategic.notes),
    confidence,
    limitations,
    openQuestions
  };
}

// packages/commentary/src/validator.ts
var ok2 = (violations) => ({
  valid: violations.every((v2) => !v2.fatal),
  violations
});
var v = (code2, message, fatal = true) => ({ code: code2, message, fatal });
function validateEvidence(evidence, expected) {
  const violations = [];
  if (expected.gameId !== void 0 && evidence.gameId !== expected.gameId) {
    violations.push(v("GAME_MISMATCH", `gameId ${evidence.gameId} \u4E0E\u671F\u671B ${expected.gameId} \u4E0D\u4E00\u81F4`));
  }
  if (evidence.nodeId !== expected.nodeId) {
    violations.push(v("NODE_MISMATCH", `nodeId ${evidence.nodeId} \u4E0E\u76EE\u6807 ${expected.nodeId} \u4E0D\u4E00\u81F4`));
  }
  if (evidence.moveNumber !== expected.moveNumber) {
    violations.push(v("MOVE_NUMBER_MISMATCH", `moveNumber ${evidence.moveNumber} \u4E0E\u76EE\u6807 ${expected.moveNumber} \u4E0D\u4E00\u81F4`));
  }
  if (evidence.player !== expected.player) {
    violations.push(v("PLAYER_MISMATCH", `player ${evidence.player} \u4E0E\u5B9E\u9645\u884C\u68CB\u65B9 ${expected.player} \u4E0D\u4E00\u81F4`));
  }
  if (evidence.boardSize.w !== expected.boardSize.w || evidence.boardSize.h !== expected.boardSize.h) {
    violations.push(v("BOARD_SIZE_MISMATCH", `boardSize ${evidence.boardSize.w}x${evidence.boardSize.h} \u4E0E\u76EE\u6807 ${expected.boardSize.w}x${expected.boardSize.h} \u4E0D\u4E00\u81F4`));
  }
  const actual = gtpToPoint(evidence.actualMoveGtp, expected.boardSize);
  if (actual === void 0) {
    violations.push(v("ILLEGAL_ACTUAL_MOVE", `actualMoveGtp "${evidence.actualMoveGtp}" \u4E0D\u662F\u5408\u6CD5 GTP \u5750\u6807`));
  }
  if (evidence.recommendedMoveGtp !== null) {
    const recommended = gtpToPoint(evidence.recommendedMoveGtp, expected.boardSize);
    if (recommended === void 0) {
      violations.push(v("ILLEGAL_RECOMMENDED_MOVE", `recommendedMoveGtp "${evidence.recommendedMoveGtp}" \u4E0D\u662F\u5408\u6CD5 GTP \u5750\u6807`));
    }
    if (!evidence.candidates.some((c) => c.gtp === evidence.recommendedMoveGtp)) {
      violations.push(v("RECOMMENDED_NOT_IN_CANDIDATES", `\u63A8\u8350\u7740\u6CD5 ${evidence.recommendedMoveGtp} \u4E0D\u5728\u5019\u9009\u5217\u8868\u4E2D`));
    }
  } else if (evidence.candidates.length > 0) {
    violations.push(v("MISSING_RECOMMENDED_MOVE", "\u6709\u5019\u9009\u70B9\u4F46 recommendedMoveGtp \u4E3A null"));
  }
  for (const cand of evidence.candidates) {
    if (cand.pv.length > 0 && cand.pv[0] !== cand.gtp) {
      violations.push(v("PV_NOT_OWNED_BY_CANDIDATE", `\u5019\u9009 ${cand.gtp} \u7684 PV \u9996\u9879\u662F ${cand.pv[0]}\uFF0C\u4E0D\u5C5E\u4E8E\u8BE5\u5019\u9009`, true));
    }
    for (const move of cand.pv) {
      if (gtpToPoint(move, expected.boardSize) === void 0) {
        violations.push(v("ILLEGAL_PV_MOVE", `\u5019\u9009 ${cand.gtp} \u7684 PV \u542B\u975E\u6CD5\u5750\u6807 ${move}`, true));
        break;
      }
    }
  }
  if (expected.evalCache) {
    const cached = expected.evalCache.get(evidence.nodeId);
    if (!cached && evidence.after) {
      violations.push(v("EVAL_CACHE_MISSING", `\u76EE\u6807\u8282\u70B9 ${evidence.nodeId} \u5728 EvalCache \u4E2D\u6CA1\u6709\u6709\u6548\u8BC4\u4F30`));
    } else if (cached && evidence.after && (cached.metadata.rules !== evidence.after.rules || cached.metadata.komi !== evidence.after.komi)) {
      violations.push(v("EVAL_CACHE_CONFIG_MISMATCH", "EvalCache \u8BC4\u4F30\u7684\u89C4\u5219/\u8D34\u76EE\u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
    }
  }
  if (evidence.analysisRevision !== expected.analysisRevision) {
    violations.push(v("STALE_ANALYSIS_REVISION", `analysisRevision ${evidence.analysisRevision} \u5DF2\u8FC7\u671F\uFF08\u5F53\u524D ${expected.analysisRevision}\uFF09`));
  }
  if (expected.docEpoch !== void 0 && evidence.docEpoch !== void 0 && evidence.docEpoch !== expected.docEpoch) {
    violations.push(v("STALE_DOC_EPOCH", `docEpoch ${evidence.docEpoch} \u4E0E\u5F53\u524D ${expected.docEpoch} \u4E0D\u4E00\u81F4\uFF0C\u53EF\u80FD\u5DF2\u6362\u76D8/\u91CD\u8F7D`));
  }
  const minVisits = expected.minVisits ?? 10;
  const visits = evidence.before?.visits ?? 0;
  if (visits < minVisits) {
    violations.push(v("LOW_VISITS", `\u8BBF\u95EE\u6570 ${visits} \u4F4E\u4E8E\u6700\u4F4E\u8981\u6C42 ${minVisits}\uFF0C\u53EA\u80FD\u964D\u7EA7\u4E3A INSUFFICIENT_EVIDENCE`, false));
  }
  return ok2(violations);
}
function validateCommentaryResult(result, evidence, expected) {
  const base = validateEvidence(evidence, expected);
  const violations = [...base.violations];
  if (result.gameId !== evidence.gameId) violations.push(v("RESULT_GAME_MISMATCH", "\u7ED3\u679C gameId \u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  if (result.nodeId !== evidence.nodeId) violations.push(v("RESULT_NODE_MISMATCH", "\u7ED3\u679C nodeId \u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  if (result.moveNumber !== evidence.moveNumber) violations.push(v("RESULT_MOVE_NUMBER_MISMATCH", "\u7ED3\u679C moveNumber \u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  if (result.scope !== "local" && result.scope !== "global") violations.push(v("INVALID_SCOPE", "scope \u5FC5\u987B\u662F local \u6216 global"));
  if (!Array.isArray(result.limitations)) violations.push(v("MISSING_LIMITATIONS", "limitations \u5FC5\u987B\u662F\u6570\u7EC4"));
  if (!result.limitations.some((x) => x.includes("\u4EC5\u4F9B\u53C2\u8003"))) {
    violations.push(v("MISSING_DISCLAIMER", `limitations \u7F3A\u5C11\u56FA\u5B9A\u514D\u8D23\u63D0\u793A\uFF1A${STANDARD_DISCLAIMER}`, false));
  }
  if (result.analysisRevision !== evidence.analysisRevision) {
    violations.push(v("RESULT_STALE_ANALYSIS_REVISION", "\u7ED3\u679C analysisRevision \u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  }
  if (result.docEpoch !== void 0 && evidence.docEpoch !== void 0 && result.docEpoch !== evidence.docEpoch) {
    violations.push(v("RESULT_STALE_DOC_EPOCH", "\u7ED3\u679C docEpoch \u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  }
  if (!result.evidenceRef || typeof result.evidenceRef !== "object") {
    violations.push(v("RESULT_EVIDENCE_REF_MISSING", "\u7ED3\u679C\u7F3A\u5C11 evidenceRef"));
  } else if (result.evidenceRef.visits !== (evidence.before?.visits ?? 0)) {
    violations.push(v("RESULT_VISITS_MISMATCH", "\u7ED3\u679C evidenceRef.visits \u4E0E before \u8BC4\u4F30\u4E0D\u4E00\u81F4"));
  }
  const allowedNumbers = /* @__PURE__ */ new Set([0, 100, evidence.moveNumber]);
  const allowedCoords = /* @__PURE__ */ new Set(["PASS"]);
  const addNum = (x) => {
    if (x !== void 0 && Number.isFinite(x)) allowedNumbers.add(Math.round(x * 10) / 10);
  };
  const addCoord = (x) => {
    if (x) allowedCoords.add(x.toUpperCase());
  };
  addCoord(evidence.actualMoveGtp);
  addCoord(evidence.recommendedMoveGtp);
  for (const snap of [evidence.before, evidence.after]) {
    if (!snap) continue;
    addNum(snap.winrateBlack * 100);
    addNum(snap.scoreLeadBlack);
    addNum(snap.visits);
    for (const c of snap.candidates) {
      addCoord(c.gtp);
      addNum(c.winrateBlack * 100);
      addNum(c.scoreLeadBlack);
      addNum(c.visits);
      c.pv.forEach(addCoord);
    }
  }
  for (const c of evidence.candidates) {
    addCoord(c.gtp);
    addNum(c.winrateBlack * 100);
    addNum(c.scoreLeadBlack);
    addNum(c.visits);
    c.pv.forEach(addCoord);
    if (evidence.before?.candidates[0]) addNum(Math.abs(evidence.before.candidates[0].scoreLeadBlack - c.scoreLeadBlack));
    if (evidence.before?.candidates[0]) addNum(Math.abs(evidence.before.candidates[0].winrateBlack * 100 - c.winrateBlack * 100));
  }
  const text = Object.values(result.explanation).join(" ");
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) {
    const n = Number(m[1]);
    if (![...allowedNumbers].some((x) => Math.abs(x - n) <= 0.2)) violations.push(v("FABRICATED_NUMBER", `\u767E\u5206\u6BD4 ${m[1]}% \u4E0D\u5728\u8BC1\u636E\u767D\u540D\u5355\u5185`));
  }
  for (const m of text.matchAll(/([+-]?\d+(?:\.\d+)?)\s*目/g)) {
    const n = Number(m[1]);
    if (![...allowedNumbers].some((x) => Math.abs(x - n) <= 0.2)) violations.push(v("FABRICATED_NUMBER", `\u76EE\u6570 ${m[1]} \u4E0D\u5728\u8BC1\u636E\u767D\u540D\u5355\u5185`));
  }
  for (const m of text.toUpperCase().matchAll(/\b([A-HJ-T](?:1\d|[1-9]))\b/g)) {
    const c = m[1];
    if (!allowedCoords.has(c)) violations.push(v("FABRICATED_COORD", `\u5750\u6807 ${c} \u4E0D\u5728\u5B9E\u9645\u624B/\u5019\u9009/PV \u767D\u540D\u5355\u5185`));
  }
  if (result.recommendedMove !== evidence.recommendedMoveGtp) {
    violations.push(v("RESULT_RECOMMENDED_MISMATCH", "\u7ED3\u679C\u63A8\u8350\u7740\u6CD5\u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  }
  if (result.actualMove !== evidence.actualMoveGtp) {
    violations.push(v("RESULT_ACTUAL_MISMATCH", "\u7ED3\u679C\u5B9E\u6218\u7740\u6CD5\u4E0E\u8BC1\u636E\u4E0D\u4E00\u81F4"));
  }
  return { valid: violations.every((x) => !x.fatal), violations };
}
function validateTask(task, expected) {
  const base = validateEvidence(task.evidence, expected);
  const violations = [...base.violations];
  if (!Array.isArray(task.facts) || !Array.isArray(task.inferences)) {
    violations.push(v("INVALID_TASK_ARRAYS", "facts/inferences \u5FC5\u987B\u662F\u6570\u7EC4"));
  }
  if (task.confidence === "INSUFFICIENT_EVIDENCE" && task.inferences.length > 0) {
    violations.push(v("INFERENCE_WITH_INSUFFICIENT_EVIDENCE", "\u8BC1\u636E\u4E0D\u8DB3\u65F6\u4E0D\u80FD\u8F93\u51FA\u53EF\u8FFD\u6EAF\u63A8\u8BBA"));
  }
  return { valid: violations.every((x) => !x.fatal), violations };
}

// packages/commentary/src/service.ts
var CommentaryEngine = class {
  constructor(game, engine) {
    this.game = game;
    this.engine = engine;
  }
  async buildTask(options = {}) {
    const nodeId = options.nodeId ?? this.game.current.id;
    const evidence = await extractAnalysisEvidence({
      game: this.game,
      nodeId,
      ...options.docEpoch !== void 0 ? { docEpoch: options.docEpoch } : {},
      ...options.minVisits !== void 0 ? { minVisits: options.minVisits } : {},
      ...this.engine ? { engine: this.engine } : {},
      ...options.fillMissing !== void 0 ? { fillMissing: options.fillMissing } : {},
      ...options.maxVisits !== void 0 ? { maxVisits: options.maxVisits } : {},
      ...options.topN !== void 0 ? { topN: options.topN } : {},
      ...options.requireOwnership !== void 0 ? { requireOwnership: options.requireOwnership } : {}
    });
    const target = this.game.getNode(nodeId);
    const moveNumber = this.game.moveNumberOf(target);
    const player = target.move?.color ?? "B";
    const expectation = {
      gameId: evidence.gameId,
      nodeId: evidence.nodeId,
      moveNumber,
      player,
      boardSize: this.game.info.size,
      analysisRevision: this.game.analysisRevision,
      ...options.docEpoch !== void 0 ? { docEpoch: options.docEpoch } : {},
      minVisits: options.minVisits ?? 10,
      evalCache: this.game.evalCache
    };
    const issue = classifyMoveIssue({
      evidence,
      ...options.phase ? { phase: options.phase } : {},
      ...options.scoreLoss !== void 0 ? { scoreLoss: options.scoreLoss } : {},
      ...options.winrateLoss !== void 0 ? { winrateLoss: options.winrateLoss } : {},
      ...options.reliable !== void 0 ? { reliable: options.reliable } : {},
      ...options.tier !== void 0 ? { tier: options.tier } : {}
    });
    const strategic = analyzeStrategicContext(evidence);
    const task = buildCommentaryTask(evidence, issue, strategic);
    return { task, evidence, validation: validateTask(task, expectation) };
  }
};

// packages/llm-adapter/src/types.ts
var LlmError = class extends Error {
  code;
  attempts;
  constructor(code2, message, attempts = 0) {
    super(message);
    this.name = "LlmError";
    this.code = code2;
    this.attempts = attempts;
  }
};

// packages/llm-adapter/src/mock.ts
var MockProvider = class {
  name = "mock";
  model;
  calls = [];
  handler;
  constructor(handler = () => ({ ok: true }), model = "mock-model") {
    this.handler = handler;
    this.model = model;
  }
  setHandler(handler) {
    this.handler = handler;
  }
  async completeStructured(request2, validate) {
    this.calls.push(request2);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await this.handler(request2, attempt);
        const text = typeof raw === "string" ? raw : JSON.stringify(raw);
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        return { value: validate(parsed), raw: text, provider: "mock", model: this.model, attempts: attempt + 1 };
      } catch (e) {
        if (attempt === 1) throw e instanceof LlmError ? e : new LlmError("MOCK_FAILED", e instanceof Error ? e.message : String(e), attempt + 1);
      }
    }
    throw new LlmError("MOCK_FAILED", "unreachable");
  }
};

// packages/llm-adapter/src/providers.ts
var extractJson = (text) => {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  try {
    return JSON.parse(t);
  } catch {
  }
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error("LLM \u8FD4\u56DE\u4E0D\u662F\u5408\u6CD5 JSON");
};
var withTimeout = async (fn, timeoutMs) => {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new LlmError("TIMEOUT", `LLM \u8BF7\u6C42\u8D85\u8FC7 ${timeoutMs}ms`, 0));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
var redact = (text) => text.replace(/key=[^&\s]+/gi, "key=***").replace(/api[_-]?key["']?\s*[:=]\s*["']?[^\s,"']+/gi, "apiKey=***");
var postJson = async (url, headers, body, signal) => {
  let res;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  } catch (e) {
    throw new LlmError("NETWORK_ERROR", redact(e instanceof Error ? e.message : String(e)), 0);
  }
  const text = await res.text();
  if (!res.ok) throw new LlmError("HTTP_ERROR", redact(`LLM HTTP ${res.status}: ${text.slice(0, 300)}`), 0);
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmError("BAD_JSON_RESPONSE", "LLM \u54CD\u5E94\u4E0D\u662F JSON", 0);
  }
};
var RetryingProvider = class {
  model;
  config;
  constructor(config, fallbackModel) {
    this.config = config;
    this.model = config.model ?? fallbackModel;
  }
  /** 允许 Provider 在重试前调整请求形态（例如去掉不兼容的 response_format）。 */
  beforeRetry(_error, _attempt) {
  }
  async completeStructured(request2, validate) {
    const timeoutMs = this.config.timeoutMs ?? 2e4;
    let last;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await withTimeout((signal) => this.call(request2, signal), timeoutMs);
        const value = validate(extractJson(text));
        return { value, raw: text, provider: this.name, model: this.model, attempts: attempt + 1 };
      } catch (e) {
        last = e;
        this.beforeRetry(e, attempt);
        if (attempt === 1) break;
      }
    }
    throw last instanceof LlmError ? last : new LlmError("LLM_FAILED", last instanceof Error ? last.message : String(last), 2);
  }
};
var OpenAICompatibleProvider = class extends RetryingProvider {
  name = "openai";
  dropJsonMode = false;
  constructor(config) {
    super(config, "gpt-4o-mini");
  }
  beforeRetry(error, _attempt) {
    if (this.config.jsonMode !== false && !this.dropJsonMode && error instanceof LlmError && error.code === "HTTP_ERROR" && /HTTP 400/.test(error.message)) {
      this.dropJsonMode = true;
    }
  }
  async call(request2, signal) {
    if (!this.config.baseUrl) throw new LlmError("MISSING_BASE_URL", "OpenAI-compatible \u9700\u8981 baseUrl");
    const url = `${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`;
    const body = {
      model: this.model,
      messages: [
        ...request2.system ? [{ role: "system", content: request2.system }] : [],
        { role: "user", content: request2.prompt }
      ],
      temperature: request2.temperature ?? 0.2,
      max_tokens: request2.maxTokens ?? 1800
    };
    if (this.config.jsonMode !== false && !this.dropJsonMode) body.response_format = { type: "json_object" };
    const json = await postJson(url, { authorization: `Bearer ${this.config.apiKey ?? ""}` }, body, signal);
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new LlmError("BAD_PROVIDER_RESPONSE", "OpenAI-compatible \u54CD\u5E94\u7F3A\u5C11 choices[0].message.content");
    return content;
  }
};
var AnthropicClaudeProvider = class extends RetryingProvider {
  name = "anthropic";
  constructor(config) {
    super(config, "claude-3-5-sonnet-latest");
  }
  async call(request2, signal) {
    const base = (this.config.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "");
    const json = await postJson(`${base}/v1/messages`, {
      "x-api-key": this.config.apiKey ?? "",
      "anthropic-version": "2023-06-01"
    }, {
      model: this.model,
      max_tokens: request2.maxTokens ?? 1800,
      temperature: request2.temperature ?? 0.2,
      ...request2.system ? { system: request2.system } : {},
      messages: [{ role: "user", content: request2.prompt }]
    }, signal);
    const content = json.content?.[0]?.text;
    if (typeof content !== "string") throw new LlmError("BAD_PROVIDER_RESPONSE", "Anthropic \u54CD\u5E94\u7F3A\u5C11 content[0].text");
    return content;
  }
};
var GoogleGeminiProvider = class extends RetryingProvider {
  name = "gemini";
  constructor(config) {
    super(config, "gemini-2.0-flash");
  }
  async call(request2, signal) {
    const base = (this.config.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
    const url = `${base}/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.config.apiKey ?? "")}`;
    const json = await postJson(url, {}, {
      contents: [{ parts: [{ text: request2.prompt }] }],
      ...request2.system ? { systemInstruction: { parts: [{ text: request2.system }] } } : {},
      generationConfig: { temperature: request2.temperature ?? 0.2, maxOutputTokens: request2.maxTokens ?? 1800, responseMimeType: "application/json" }
    }, signal);
    const parts = json.candidates?.[0]?.content?.parts;
    const content = parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!content) throw new LlmError("BAD_PROVIDER_RESPONSE", "Gemini \u54CD\u5E94\u7F3A\u5C11 candidates[0].content.parts");
    return content;
  }
};

// packages/llm-adapter/src/config.ts
import { mkdirSync, readFileSync as readFileSync3, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
var DEFAULT_LLM_CONFIG_PATH = join(homedir(), ".gosoul", "llm.json");
var isObj5 = (v2) => typeof v2 === "object" && v2 !== null && !Array.isArray(v2);
function parseLlmConfig(raw) {
  if (!isObj5(raw)) return null;
  const provider = raw.provider;
  if (provider !== "mock" && provider !== "openai" && provider !== "anthropic" && provider !== "gemini") return null;
  const cfg = { provider };
  if (typeof raw.baseUrl === "string" && raw.baseUrl) cfg.baseUrl = raw.baseUrl;
  if (typeof raw.apiKey === "string" && raw.apiKey) cfg.apiKey = raw.apiKey;
  if (typeof raw.model === "string" && raw.model) cfg.model = raw.model;
  if (typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0) cfg.timeoutMs = raw.timeoutMs;
  if (typeof raw.jsonMode === "boolean") cfg.jsonMode = raw.jsonMode;
  return cfg;
}
var envConfig = () => {
  const provider = process.env.GOSOUL_LLM_PROVIDER;
  if (!provider) return null;
  const raw = { provider };
  if (process.env.GOSOUL_LLM_BASE_URL) raw.baseUrl = process.env.GOSOUL_LLM_BASE_URL;
  if (process.env.GOSOUL_LLM_API_KEY) raw.apiKey = process.env.GOSOUL_LLM_API_KEY;
  if (process.env.GOSOUL_LLM_MODEL) raw.model = process.env.GOSOUL_LLM_MODEL;
  if (process.env.GOSOUL_LLM_TIMEOUT_MS) raw.timeoutMs = Number(process.env.GOSOUL_LLM_TIMEOUT_MS);
  if (process.env.GOSOUL_LLM_JSON_MODE) raw.jsonMode = process.env.GOSOUL_LLM_JSON_MODE !== "0";
  return parseLlmConfig(raw);
};
function saveLlmConfig(config, path11 = DEFAULT_LLM_CONFIG_PATH) {
  const dir = path11.slice(0, path11.lastIndexOf("/"));
  if (dir) mkdirSync(dir, { recursive: true, mode: 448 });
  writeFileSync(path11, `${JSON.stringify(config, null, 2)}
`, { mode: 384 });
}
function loadLlmConfig(path11 = DEFAULT_LLM_CONFIG_PATH) {
  let fileCfg = null;
  try {
    fileCfg = parseLlmConfig(JSON.parse(readFileSync3(path11, "utf8")));
  } catch {
  }
  return envConfig() ?? fileCfg;
}
function createLlmProvider(config) {
  if (!config) return null;
  if (config.provider === "mock") return new MockProvider();
  if (config.provider === "openai") {
    if (!config.baseUrl) return null;
    return new OpenAICompatibleProvider(config);
  }
  if (config.provider === "anthropic") {
    if (!config.apiKey) return null;
    return new AnthropicClaudeProvider(config);
  }
  if (config.provider === "gemini") {
    if (!config.apiKey) return null;
    return new GoogleGeminiProvider(config);
  }
  return null;
}

// packages/suite/src/commentary-service.ts
import { unlinkSync } from "node:fs";
var CommentaryServiceError = class extends Error {
  code;
  constructor(code2, message) {
    super(message);
    this.name = "CommentaryServiceError";
    this.code = code2;
  }
};
var naturalAnswerShapeOk = (raw) => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const r = raw;
  return ["observation", "reasoning", "alternative", "teachingPoint"].every((k) => typeof r[k] === "string") && (r.scope === "local" || r.scope === "global") && Array.isArray(r.limitations) && r.limitations.every((x) => typeof x === "string");
};
var CommentaryService = class {
  constructor(game, katago, makeLlm = () => createLlmProvider(loadLlmConfig())) {
    this.game = game;
    this.katago = katago;
    this.makeLlm = makeLlm;
    this.engine = new CommentaryEngine(game, katago);
  }
  engine;
  llm;
  applyVariation;
  docEpochProvider;
  setVariationApplier(applier) {
    this.applyVariation = applier;
  }
  setDocEpochProvider(provider) {
    this.docEpochProvider = provider;
  }
  getLlmConfig() {
    const cfg = loadLlmConfig();
    if (!cfg) return { provider: "none", enabled: false, hasKey: false };
    return {
      provider: cfg.provider,
      ...cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {},
      ...cfg.model ? { model: cfg.model } : {},
      enabled: cfg.provider !== "mock",
      hasKey: Boolean(cfg.apiKey)
    };
  }
  saveLlmConfig(payload) {
    if (payload.provider === "none") {
      try {
        unlinkSync(DEFAULT_LLM_CONFIG_PATH);
      } catch {
      }
      this.llm = null;
      return { provider: "none", enabled: false, hasKey: false };
    }
    const provider = payload.provider;
    if (provider !== "openai" && provider !== "anthropic" && provider !== "gemini") {
      throw new CommentaryServiceError("INVALID_PROVIDER", "provider \u5FC5\u987B\u662F openai/anthropic/gemini/none");
    }
    const prev = loadLlmConfig();
    const cfg = {
      provider,
      ...payload.baseUrl ?? prev?.baseUrl ? { baseUrl: payload.baseUrl ?? prev?.baseUrl } : {},
      ...payload.model ?? prev?.model ? { model: payload.model ?? prev?.model } : {},
      ...payload.apiKey ?? prev?.apiKey ? { apiKey: payload.apiKey ?? prev?.apiKey } : {},
      ...payload.timeoutMs ?? prev?.timeoutMs ? { timeoutMs: payload.timeoutMs ?? prev?.timeoutMs } : {}
    };
    saveLlmConfig(cfg);
    this.llm = void 0;
    return this.getLlmConfig();
  }
  async testLlm() {
    this.llm = void 0;
    const provider = this.getLlm();
    if (!provider) return { ok: false, provider: "none", message: "\u6CA1\u6709\u53EF\u7528\u7684 LLM \u914D\u7F6E" };
    try {
      const res = await provider.completeStructured({ prompt: '\u53EA\u8F93\u51FA JSON\uFF1A{"ok":true}', maxTokens: 300 }, (raw) => {
        if (typeof raw !== "object" || raw === null) throw new Error("\u4E0D\u662F JSON \u5BF9\u8C61");
        return raw;
      });
      return { ok: res.value.ok === true, provider: provider.name, model: provider.model, message: "\u8FDE\u63A5\u6210\u529F" };
    } catch (e) {
      return { ok: false, provider: provider.name, model: provider.model, message: e instanceof Error ? e.message : String(e) };
    }
  }
  currentDocEpoch() {
    return this.docEpochProvider?.();
  }
  getLlm() {
    if (this.llm === void 0) {
      try {
        this.llm = this.makeLlm();
      } catch {
        this.llm = null;
      }
    }
    return this.llm;
  }
  checkEpoch(expected) {
    const current = this.currentDocEpoch();
    if (expected !== void 0 && current !== void 0 && expected !== current) {
      throw new CommentaryServiceError("STALE_DOC_EPOCH", `docEpoch ${expected} \u5DF2\u8FC7\u671F\uFF08\u5F53\u524D ${current}\uFF09`);
    }
  }
  checkRevision(expected) {
    if (this.game.analysisRevision !== expected) {
      throw new CommentaryServiceError("STALE_ANALYSIS_REVISION", `analysisRevision ${expected} \u5DF2\u8FC7\u671F\uFF08\u5F53\u524D ${this.game.analysisRevision}\uFF09`);
    }
  }
  expectedFor(evidence) {
    return {
      gameId: evidence.gameId,
      nodeId: evidence.nodeId,
      moveNumber: evidence.moveNumber,
      player: evidence.player,
      boardSize: evidence.boardSize,
      analysisRevision: this.game.analysisRevision,
      ...evidence.docEpoch !== void 0 ? { docEpoch: evidence.docEpoch } : {},
      minVisits: 10,
      evalCache: this.game.evalCache
    };
  }
  assembleResult(task, answer) {
    const visits = task.evidence.before?.visits ?? 0;
    return {
      schemaVersion: 1,
      gameId: task.evidence.gameId,
      nodeId: task.evidence.nodeId,
      moveNumber: task.evidence.moveNumber,
      analysisRevision: task.evidence.analysisRevision,
      ...task.evidence.docEpoch !== void 0 ? { docEpoch: task.evidence.docEpoch } : {},
      topic: task.topic,
      severity: task.severity,
      actualMove: task.evidence.actualMoveGtp,
      recommendedMove: task.evidence.recommendedMoveGtp,
      evidenceRef: { source: "KataGo", visits, analysisRevision: task.evidence.analysisRevision },
      explanation: {
        observation: answer.observation,
        reasoning: answer.reasoning,
        alternative: answer.alternative,
        teachingPoint: answer.teachingPoint
      },
      scope: answer.scope,
      confidence: task.confidence,
      limitations: [.../* @__PURE__ */ new Set([...task.limitations, ...answer.limitations, "\u57FA\u4E8E KataGo \u641C\u7D22\u4F30\u7B97\uFF0C\u4EC5\u4F9B\u53C2\u8003\uFF0C\u4E0D\u4EE3\u8868\u7EDD\u5BF9\u7ED3\u8BBA\u3002"])]
    };
  }
  fallbackResult(task, depth) {
    const f = renderNaturalFallback(task, depth);
    const answer = {
      observation: f.observation,
      reasoning: f.reasoning,
      alternative: f.alternative,
      teachingPoint: f.teachingPoint,
      scope: "local",
      limitations: task.limitations
    };
    const result = this.assembleResult(task, answer);
    const validation = validateCommentaryResult(result, task.evidence, this.expectedFor(task.evidence));
    return validation.valid ? { result, validation } : { validation };
  }
  async explainMove(payload = {}) {
    this.checkEpoch(payload.docEpoch);
    const built = await this.engine.buildTask({
      ...payload.nodeId ? { nodeId: payload.nodeId } : {},
      ...payload.docEpoch !== void 0 ? { docEpoch: payload.docEpoch } : {},
      fillMissing: payload.fillMissing ?? true,
      ...payload.minVisits !== void 0 ? { minVisits: payload.minVisits } : {},
      ...payload.scoreLoss !== void 0 ? { scoreLoss: payload.scoreLoss } : {},
      ...payload.winrateLoss !== void 0 ? { winrateLoss: payload.winrateLoss } : {},
      ...payload.reliable !== void 0 ? { reliable: payload.reliable } : {},
      ...payload.tier !== void 0 ? { tier: payload.tier } : {}
    });
    const depth = payload.depth ?? "amateur_dan";
    const llm = this.getLlm();
    if (!llm) {
      const fb2 = this.fallbackResult(built.task, depth);
      return { task: built.task, ...fb2.result ? { result: fb2.result } : {}, validation: fb2.validation.valid ? fb2.validation : built.validation };
    }
    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const natural = buildNaturalCommentaryPrompt({ task: built.task, depth });
        const prompt = attempt === 0 ? natural.prompt : `${natural.prompt}

\u3010\u4E0A\u4E00\u6B21\u8F93\u51FA\u672A\u901A\u8FC7\u8868\u8FBE\u6821\u9A8C\u3011${lastError}
\u8BF7\u6362\u4E00\u79CD\u66F4\u81EA\u7136\u7684\u68CB\u7406\u8868\u8FBE\uFF0C\u4E0D\u8981\u590D\u8BFB\u6570\u636E\u3002`;
        const response = await llm.completeStructured({ system: natural.system, prompt, temperature: attempt === 0 ? 0.2 : 0.1, maxTokens: 1800 }, (raw) => {
          if (!naturalAnswerShapeOk(raw)) throw new Error("LLM \u8FD4\u56DE\u7ED3\u6784\u4E0D\u662F\u81EA\u7136\u8BB2\u89E3 JSON");
          return raw;
        });
        const result = this.assembleResult(built.task, response.value);
        const text = Object.values(result.explanation).join(" ");
        const style = validateNaturalStyle(text);
        const validation = validateCommentaryResult(result, built.evidence, this.expectedFor(built.evidence));
        if (style.ok && validation.valid) return { task: built.task, result, validation };
        lastError = [...style.issues, ...validation.violations.map((x) => x.message)].join("\uFF1B");
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    const fb = this.fallbackResult(built.task, depth);
    return {
      task: built.task,
      ...fb.result ? { result: fb.result } : {},
      validation: fb.validation.valid ? fb.validation : built.validation,
      error: `LLM \u8BB2\u89E3\u672A\u901A\u8FC7\u8868\u8FBE/\u8BC1\u636E\u6821\u9A8C\uFF0C\u5DF2\u964D\u7EA7\uFF1A${lastError}`
    };
  }
  async explainGame(payload = {}) {
    if (!payload.report) throw new CommentaryServiceError("REPORT_REQUIRED", "explainGame \u9700\u8981 EvaluationReport");
    const all = payload.report.timeline.filter((t) => t.color === "B" || t.color === "W");
    const problematic = all.filter((t) => t.tier === "blunder" || t.tier === "mistake" || t.tier === "inaccuracy").sort((a, b) => {
      const wrDiff = b.winrateLoss - a.winrateLoss;
      return Math.abs(wrDiff) > 1e-6 ? wrDiff : b.scoreLoss - a.scoreLoss;
    });
    const timeline = problematic.slice(0, Math.max(1, Math.min(20, payload.maxKeyMoves ?? 8)));
    const moves = [];
    for (const t of timeline) {
      try {
        moves.push(await this.explainMove({
          nodeId: t.nodeId,
          ...payload.docEpoch !== void 0 ? { docEpoch: payload.docEpoch } : {},
          fillMissing: true,
          scoreLoss: t.scoreLoss,
          winrateLoss: t.winrateLoss,
          reliable: t.tier !== "uncertain",
          tier: t.tier
        }));
      } catch {
      }
    }
    return { moves };
  }
  async followUp(payload) {
    this.checkEpoch(payload.docEpoch);
    this.checkRevision(payload.analysisRevision);
    const node = this.game.getNode(payload.nodeId);
    if (!node) throw new CommentaryServiceError("NODE_NOT_FOUND", `\u8282\u70B9 ${payload.nodeId} \u4E0D\u5B58\u5728`);
    const evidence = await extractAnalysisEvidence({
      game: this.game,
      nodeId: payload.nodeId,
      ...payload.docEpoch !== void 0 ? { docEpoch: payload.docEpoch } : {}
    });
    const issue = classifyMoveIssue({ evidence });
    const strategic = analyzeStrategicContext(evidence);
    const task = buildCommentaryTask(evidence, issue, strategic);
    const fallback = renderNaturalFallback(task, "amateur_dan");
    const fallbackText = [fallback.observation, fallback.reasoning, fallback.alternative, fallback.metricsFooter].join("\n");
    const llm = this.getLlm();
    if (!llm) return { answer: fallbackText, task };
    try {
      const natural = buildNaturalCommentaryPrompt({ task, question: payload.question });
      const res = await llm.completeStructured({
        system: natural.system,
        prompt: `${natural.prompt}

\u8BF7\u53EA\u8F93\u51FA JSON\uFF1A{"answer":"\u57FA\u4E8E\u4E0A\u8FF0\u4E8B\u5B9E\u56DE\u7B54\u68CB\u53CB\u8FFD\u95EE\uFF0C\u4E0D\u8981\u590D\u8BFB\u6570\u636E\u3001\u4E0D\u8981\u7F16\u9020"}`,
        temperature: 0.2,
        maxTokens: 900
      }, (raw) => {
        if (typeof raw !== "object" || raw === null || typeof raw.answer !== "string") throw new Error("LLM \u672A\u8FD4\u56DE answer");
        return raw;
      });
      const answer = res.value.answer;
      if (!validateNaturalStyle(answer).ok) return { answer: fallbackText, task };
      return { answer, task };
    } catch {
      return { answer: fallbackText, task };
    }
  }
  async applyPv(payload) {
    this.checkEpoch(payload.docEpoch);
    this.checkRevision(payload.analysisRevision);
    if (!this.applyVariation) throw new CommentaryServiceError("APPLY_UNAVAILABLE", "\u53D8\u5316\u5199\u5165\u5668\u672A\u914D\u7F6E");
    const evidence = await extractAnalysisEvidence({
      game: this.game,
      nodeId: payload.nodeId,
      ...payload.docEpoch !== void 0 ? { docEpoch: payload.docEpoch } : {}
    });
    const candidate = evidence.candidates.find((c) => c.gtp === payload.candidateGtp);
    if (!candidate) throw new CommentaryServiceError("CANDIDATE_NOT_FOUND", `\u5019\u9009 ${payload.candidateGtp} \u4E0D\u5728\u8BC1\u636E\u4E2D`);
    if (candidate.pv.length === 0) throw new CommentaryServiceError("PV_EMPTY", `\u5019\u9009 ${payload.candidateGtp} \u6CA1\u6709 PV`);
    return this.applyVariation({ fromNodeId: evidence.nodeId, moves: candidate.pv, name: `AI \u8BB2\u89E3\uFF1A${payload.candidateGtp}` });
  }
};

// packages/suite/src/game-service.ts
var GoGameService = class {
  game;
  engine;
  coach;
  commentary;
  live;
  rpc;
  constructor(options) {
    this.game = options.game ?? (options.sgf ? Game.fromSgf(options.sgf) : Game.create({ komi: options.komi ?? 7.5 }));
    this.engine = options.engine;
    const liveOptions = { ...DEFAULT_LIVE, ...options.live ?? {} };
    this.commentary = new CommentaryService(this.game, this.engine);
    this.coach = createGoCoachTools({ game: this.game, engine: this.engine, defaults: options.coach, commentary: this.commentary });
    this.commentary.setVariationApplier((input) => this.coach.call("apply_variation_branch", input));
    this.live = new LiveAnalysisController(this.game, this.engine, liveOptions, {
      onError: options.onError,
      onReview: options.onReview
    });
    this.rpc = createGoRpcHost({
      game: this.game,
      engine: this.engine,
      coach: this.coach,
      commentary: this.commentary,
      live: this.live,
      liveOptions: { ...DEFAULT_LIVE_VIEW, ...liveOptions },
      autoAnalyze: options.autoAnalyze !== false,
      ...options.modelLabel ? { modelLabel: options.modelLabel } : {},
      ...options.backendLabel ? { backendLabel: options.backendLabel } : {},
      ...options.library ? { library: options.library } : {},
      ...options.deploy ? { deploy: options.deploy } : {}
    });
  }
  dispose() {
    this.live.dispose();
    this.rpc.close();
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

// packages/board-ui/src/heat.ts
var RANK_COLORS = ["#2aa7c9", "#2fa36b", "#8bd17c", "#7f8ea3", "#7f8ea3", "#7f8ea3"];
var RANK_LABELS = ["\u4E00\u9009", "\u4E8C\u9009", "\u4E09\u9009", "\u56DB\u9009", "\u4E94\u9009", "\u516D\u9009"];
function candidateViews2(cands, toPlay, size, perspective = "black") {
  if (!cands.length) return [];
  const s = toPlay === "B" ? 1 : -1;
  const maxVisits = Math.max(1, ...cands.map((c) => c.visits));
  const best = cands[0];
  const out = [];
  cands.forEach((c, index2) => {
    if (!c.move) return;
    const loss = Math.max(0, s * best.scoreLead - s * c.scoreLead);
    const wr = perspective === "black" ? c.winrate : toPlay === "B" ? c.winrate : 1 - c.winrate;
    const lead = perspective === "black" ? c.scoreLead : s * c.scoreLead;
    out.push({
      index: index2,
      gtp: pointToGtp(c.move, size),
      x: c.move.x,
      y: c.move.y,
      scale: Math.sqrt(c.visits / maxVisits),
      fill: RANK_COLORS[Math.min(index2, RANK_COLORS.length - 1)],
      rankLabel: RANK_LABELS[Math.min(index2, RANK_LABELS.length - 1)],
      winrateText: (wr * 100).toFixed(wr >= 0.995 || wr <= 5e-3 ? 0 : 1).replace(/\.0$/, ""),
      scoreText: `${lead >= 0 ? "+" : "\u2212"}${Math.abs(lead).toFixed(1)}`,
      isBest: index2 === 0,
      showLabel: index2 < 6 && c.visits >= maxVisits * 0.03,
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
  for (const v2 of candidateViews2(s.candidates, s.candidatesToPlay, s.size, s.perspective)) {
    if (s.board[v2.y][v2.x]) continue;
    const r = CELL * (0.3 + 0.18 * v2.scale);
    out += `<g class="gb-cand" data-cand="${v2.index}" data-x="${v2.x}" data-y="${v2.y}"><circle cx="${px(v2.x)}" cy="${px(v2.y)}" r="${r.toFixed(1)}" fill="${v2.fill}" ${v2.isBest ? 'class="best"' : ""}/>` + (v2.showLabel ? `<text class="gb-wr" x="${px(v2.x)}" y="${px(v2.y) - 3}" style="fill:#fff;font-size:11px;font-weight:700;text-anchor:middle">${v2.winrateText}</text><text class="gb-sc" x="${px(v2.x)}" y="${px(v2.y) + 8}" style="fill:#fff;font-size:9px;font-weight:600;text-anchor:middle">${v2.scoreText}</text>` : "") + `<title>${escapeXml(`${v2.rankLabel} ${v2.gtp}  \u80DC\u7387${v2.winrateText}%  \u76EE\u5DEE${v2.scoreText}  \u635F\u5931${v2.loss.toFixed(1)}\u76EE`)}</title></g>`;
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
function renderBoardDynamicLayers(s) {
  return {
    "gb-layer-own": ownershipShapes(s),
    "gb-layer-hit": hitShapes(s),
    "gb-layer-stones": stoneShapes(s),
    "gb-layer-cand": !isPvActive(s) ? candidateShapes(s) : "",
    "gb-layer-marks": markerShapes(s) + deadStoneShapes(s),
    "gb-layer-preview": previewPvShapes(s)
  };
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
function chartModel(line, currentId) {
  const points = line.map((e, index2) => ({
    index: index2,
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
    const v2 = pick(p);
    if (v2 === null) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${xAt(p.index, points.length).toFixed(1)} ${y(v2).toFixed(1)}`;
    pen = true;
  }
  return d;
}
function renderChartSvg(m) {
  const n = m.points.length;
  const S = m.scoreScale;
  const yc = yWin(0.5);
  const win = pathOf(m.points, (p) => p.winrate, yWin);
  const score = pathOf(m.points, (p) => p.scoreLead, (v2) => yScore(Math.max(-S, Math.min(S, v2)), S));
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

// packages/board-ui/src/modes.ts
var MODES = ["review", "research", "kifu"];
var MODE_LABELS = { review: "\u590D\u76D8\u6A21\u5F0F", research: "\u7814\u7A76\u6A21\u5F0F", kifu: "\u6253\u8C31\u6A21\u5F0F" };
var MODE_BEHAVIOR = {
  review: { showCandidates: true, allowPlay: false, autoAnalyze: true, showChart: true, showReviewPanel: true, allowBranchEdit: false, hideAiUntilGuess: false, defaultOwnership: false, defaultMoveNumbers: "last" },
  research: { showCandidates: true, allowPlay: true, autoAnalyze: true, showChart: true, showReviewPanel: false, allowBranchEdit: true, hideAiUntilGuess: false, defaultOwnership: true, defaultMoveNumbers: "last" },
  kifu: { showCandidates: false, allowPlay: true, autoAnalyze: false, showChart: false, showReviewPanel: false, allowBranchEdit: false, hideAiUntilGuess: true, defaultOwnership: false, defaultMoveNumbers: "all" }
};
function gameGuessContext(game) {
  return {
    get current() {
      return game.current;
    },
    next: (variation) => game.next(variation),
    evaluation: () => game.evalCache.get(game.current.id)
  };
}
var KifuGuessSession = class {
  constructor(board) {
    this.board = board;
  }
  stats = { attempts: 0, correct: 0, streak: 0, bestStreak: 0, aiTop3: 0 };
  /** 最近一次猜测的反馈（猜棋前为 null，面板不得提前展示 AI 信息） */
  lastResult = null;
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

// packages/board-ui/src/views.ts
var BoardView = class {
  constructor(el, cb = {}) {
    this.el = el;
    this.cb = cb;
    el.addEventListener("click", this.onClick);
    el.addEventListener("mouseover", this.onOver);
    el.addEventListener("mouseleave", this.onLeave);
  }
  state = null;
  hover = null;
  onClick = (e) => {
    const t = e.target?.closest?.("[data-x]");
    if (t && this.state?.interactive) this.cb.onPlay?.({ x: Number(t.dataset.x), y: Number(t.dataset.y) });
  };
  onOver = (e) => {
    const c = e.target?.closest?.("[data-cand]");
    const idx = c ? Number(c.dataset.cand) : null;
    if (idx !== this.hover) {
      this.hover = idx;
      this.applyPv();
      this.cb.onHoverCandidate?.(idx);
    }
  };
  onLeave = () => {
    if (this.hover !== null) {
      this.hover = null;
      this.applyPv();
      this.cb.onHoverCandidate?.(null);
    }
  };
  staticSig = "";
  update(state) {
    this.state = state;
    if (this.hover !== null && !state.candidates[this.hover]) this.hover = null;
    const staticSig = `${state.size.w}x${state.size.h}|${state.showCoords}|${state.uid}`;
    if (staticSig !== this.staticSig || !this.el.querySelector("svg.gb")) {
      this.el.innerHTML = renderBoardSvg(state);
      this.staticSig = staticSig;
    } else {
      const layers = renderBoardDynamicLayers(state);
      for (const [cls, html] of Object.entries(layers)) {
        const g = this.el.querySelector(`.${cls}`);
        if (g) g.innerHTML = html;
      }
      const cand = this.el.querySelector(".gb-layer-cand");
      if (cand) {
        if (state.dimCandidates) cand.setAttribute("opacity", "0.45");
        else cand.removeAttribute("opacity");
      }
    }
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
  constructor(el, onSeek) {
    this.el = el;
    this.onSeek = onSeek;
    el.addEventListener("pointerdown", this.down);
    el.addEventListener("pointermove", this.move);
    el.addEventListener("pointerup", this.up);
    el.addEventListener("pointercancel", this.up);
  }
  n = 0;
  dragging = false;
  lastIndex = -1;
  seekAt = (e) => {
    const svg = this.el.querySelector("svg");
    if (!svg || this.n === 0) return;
    const rect = svg.getBoundingClientRect();
    const xView = (e.clientX - rect.left) / Math.max(1, rect.width) * chartSize().w;
    const i = xToIndex(xView, this.n);
    if (i !== this.lastIndex) {
      this.lastIndex = i;
      this.onSeek(i);
    }
  };
  down = (e) => {
    if (!e.target.closest?.(".gc-hit")) return;
    this.dragging = true;
    this.lastIndex = -1;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
    }
    this.seekAt(e);
  };
  move = (e) => {
    if (this.dragging) this.seekAt(e);
  };
  up = () => {
    this.dragging = false;
  };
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
  const list = chips.map((chip, index2) => {
    const label = `\u7B2C${chip.moveNumber}\u624B ${chip.color === "B" ? "\u9ED1" : "\u767D"} \u2212${chip.lossScore.toFixed(1)}\u76EE`;
    const rec = chip.recommended ? ` \xB7 \u63A8\u8350${escapeXml(chip.recommended)}` : "";
    return `<button class="gw-btn ${escapeXml(chip.severity)}" data-act="key" data-index="${index2}" aria-pressed="${index2 === selected}">${label}${rec}</button>`;
  }).join("");
  return `<p class="gw-h" style="margin-top:10px">\u5173\u952E\u624B\uFF08\u70B9\u51FB\u5B9A\u4F4D\uFF09</p><div class="gw-keys">${list}</div>`;
}
function variationListHtml(chips, allowEdit) {
  if (chips.length === 0) return "";
  const rows = chips.map((chip) => {
    const name5 = chip.name ? ` <span class="muted">${escapeXml(chip.name)}</span>` : "";
    const edit = allowEdit ? `<button class="gw-btn" data-act="rename-var" data-node="${escapeXml(chip.id)}" aria-label="\u91CD\u547D\u540D\u5206\u652F">\u6539\u540D</button><button class="gw-btn" data-act="delete-var" data-node="${escapeXml(chip.id)}" aria-label="\u5220\u9664\u5206\u652F">\u5220\u9664</button>` : "";
    return `<div class="gw-var-row"><button class="gw-btn" data-act="var" data-node="${escapeXml(chip.id)}">${escapeXml(chip.label)}</button>${name5}${edit}</div>`;
  }).join("");
  return `<p class="gw-h" style="margin-top:10px">\u53D8\u5316\u5206\u652F</p><div class="gw-vars">${rows}</div>`;
}

// packages/board-ui/src/engine-panel.ts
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

// packages/board-ui/src/styles.ts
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
  const el = doc.createElement("style");
  el.setAttribute("data-gw", "");
  el.textContent = STYLES;
  doc.head.appendChild(el);
}

// packages/board-ui/src/workbench.ts
var uidCounter = 0;
var raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (f) => setTimeout(f, 0);
var REASON2 = { occupied: "\u8BE5\u70B9\u5DF2\u6709\u68CB\u5B50", suicide: "\u8FD9\u662F\u81EA\u6740\u624B", ko: "\u6253\u52AB\u7981\u7740\uFF0C\u8BF7\u5148\u5728\u522B\u5904\u8D70\u4E00\u624B", superko: "\u5168\u5C40\u540C\u5F62\u518D\u73B0\uFF08\u4E2D\u56FD\u89C4\u5219 2002 \u7981\u6B62\uFF09", "out-of-bounds": "\u8D85\u51FA\u68CB\u76D8" };
var DEFAULT_LIVE_VIEW2 = { maxVisits: 300, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 };
var fmtInt = (n) => n.toLocaleString("zh-CN");
var fmtScore = (lead) => Math.abs(lead) < 0.05 ? "\u5E73\u5206" : `${lead > 0 ? "\u9ED1" : "\u767D"}+${Math.abs(lead).toFixed(1)}`;
function liveViewModel(input) {
  const { mode, evaluation, lastEval, revision } = input;
  const live = input.live ?? DEFAULT_LIVE_VIEW2;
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
    injectStyles(opts.container.ownerDocument);
    this.game = opts.game;
    this.mode = opts.mode ?? "review";
    this.showOwnership = MODE_BEHAVIOR[this.mode].defaultOwnership;
    this.numbers = MODE_BEHAVIOR[this.mode].defaultMoveNumbers;
    this.guess = new KifuGuessSession({
      get current() {
        const s = opts.game.getSnapshot();
        return { id: s.currentId, children: s.variations.map((v2) => ({ move: v2.move })) };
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
  game;
  mode;
  showOwnership;
  numbers;
  perspective = "black";
  message = "";
  lastRequested = "";
  scheduled = false;
  lastModesHtml = "";
  lastBtnsHtml = "";
  lastInfoHtml = "";
  destroyed = false;
  guess;
  reviewMoves = [];
  selectedKey = null;
  focusCandidate = null;
  engineStatus;
  autoAnalyze = true;
  settings;
  infoSig = "";
  sourceSig = "";
  lastEval;
  engineRendered;
  engineLogsOpen = false;
  liveAdvancedOpen = false;
  consoleCollapsed = false;
  uid = `gw${++uidCounter}`;
  root;
  boardView;
  chartView;
  unsubscribe;
  unsubscribeEngine;
  el;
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
  /* ───────── 事件 ───────── */
  onClick = (e) => {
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
        const index2 = Number(t.dataset.index);
        const chip = this.reviewChips(g.getSnapshot())[index2];
        if (!chip) break;
        this.selectedKey = index2;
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
        const name5 = promptFn.call(view ?? globalThis, "\u5206\u652F\u540D\u79F0", "");
        if (name5 !== null) g.setName?.(nodeId, name5.trim());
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
  };
  onInput = (e) => {
    const t = e.target;
    if (t.dataset?.field === "komi") this.settings = setDraftKomi(this.settings, t.value);
  };
  onChange = (e) => {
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
  };
  onToggle = (e) => {
    const t = e.target;
    if (t.classList?.contains("gw-logs")) this.engineLogsOpen = t.open;
    if (t.classList?.contains("gw-adv")) this.liveAdvancedOpen = t.open;
  };
  onHover = (e) => {
    const t = e.target.closest("[data-cand]");
    if (!t) return;
    const index2 = Number(t.dataset.cand);
    if (Number.isFinite(index2) && index2 !== this.focusCandidate) {
      this.focusCandidate = index2;
      this.updateBoard();
    }
  };
  onHoverEnd = (e) => {
    const t = e.target.closest("[data-cand]");
    if (!t) return;
    if (this.focusCandidate !== null) {
      this.focusCandidate = null;
      this.updateBoard();
    }
  };
  onKey = (e) => {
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
  };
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
      this.setMessage(`\u4E0D\u80FD\u843D\u5B50\uFF1A${REASON2[r.reason ?? ""] ?? r.reason ?? "\u975E\u6CD5"}`, 2500);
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
    const host = this.opts.host;
    if (!host) {
      this.setMessage("\u5F53\u524D\u9875\u9762\u6CA1\u6709\u8FDE\u63A5\u5BBF\u4E3B\u5F15\u64CE");
      return;
    }
    if (action === "start" && this.engineStatus && !["stopped", "failed"].includes(this.engineStatus.state)) {
      this.setMessage("\u5F15\u64CE\u5DF2\u7ECF\u5728\u542F\u52A8/\u8FD0\u884C\u4E2D");
      return;
    }
    const fn = action === "start" ? host.startEngine : action === "stop" ? host.stopEngine : host.restartEngine;
    if (!fn) {
      this.setMessage("\u5BBF\u4E3B\u672A\u63D0\u4F9B\u5F15\u64CE\u63A7\u5236");
      return;
    }
    this.setMessage(action === "start" ? "\u6B63\u5728\u542F\u52A8\u5F15\u64CE\u2026" : action === "stop" ? "\u6B63\u5728\u505C\u6B62\u5F15\u64CE\u2026" : "\u6B63\u5728\u91CD\u542F\u5F15\u64CE\u2026");
    try {
      const ret = fn.call(host);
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
    const modesHtml = MODES.map((m) => `<button role="tab" data-act="mode" data-mode="${m}" aria-selected="${m === this.mode}">${MODE_LABELS[m]}</button>`).join("");
    if (modesHtml !== this.lastModesHtml) {
      this.el.modes.innerHTML = modesHtml;
      this.lastModesHtml = modesHtml;
    }
    const hasPrev = s.currentId !== this.game.root.id, hasNext = this.game.current.children.length > 0;
    const btn = (act, label, text, extra = "", pressed) => `<button class="gw-btn" data-act="${act}" aria-label="${label}" title="${label}" ${pressed === void 0 ? "" : `aria-pressed="${pressed}"`} ${extra}>${text}</button>`;
    const btnsHtml = btn("first", "\u56DE\u5230\u5F00\u5C40", "\u23EE", hasPrev ? "" : "disabled") + btn("prev", "\u4E0A\u4E00\u624B", "\u25C0", hasPrev ? "" : "disabled") + btn("next", "\u4E0B\u4E00\u624B", "\u25B6", hasNext ? "" : "disabled") + btn("last", "\u5230\u672B\u5C3E", "\u23ED", hasNext ? "" : "disabled") + (b.showCandidates ? btn("numbers", "\u5207\u6362\u624B\u6570\u663E\u793A", `\u624B\u6570:${{ off: "\u65E0", last: "\u8FD1", all: "\u5168" }[this.numbers]}`) + btn("ownership", "\u9886\u5730\u663E\u793A", "\u9886\u5730", "", this.showOwnership) + btn("perspective", "\u5207\u6362\u6570\u503C\u89C6\u89D2", this.perspective === "black" ? "\u9ED1\u65B9\u89C6\u89D2" : "\u884C\u68CB\u65B9\u89C6\u89D2") : "") + (this.opts.host?.requestReview && this.mode !== "kifu" ? btn("review", "\u6574\u76D8\u590D\u76D8", "\u6574\u76D8\u590D\u76D8") : "");
    if (btnsHtml !== this.lastBtnsHtml) {
      this.el.btns.innerHTML = btnsHtml;
      this.lastBtnsHtml = btnsHtml;
    }
    this.updateBoard();
    this.el.chartCard.hidden = !b.showChart;
    if (b.showChart) this.chartView.update(chartModel(s.line, s.currentId));
    this.el.status.textContent = s.trusted ? this.message : this.message || "\u26A0 \u5F53\u524D\u5206\u652F\u542B\u975E\u6CD5\u7740\u6CD5\uFF0C\u5C40\u9762\u4E0D\u53EF\u4FE1\uFF0C\u5206\u6790\u5DF2\u505C\u7528";
    this.renderTopbar();
    this.renderLive();
    const infoHtml = this.infoHtml(s);
    if (infoHtml !== this.lastInfoHtml) {
      this.el.info.innerHTML = infoHtml;
      this.lastInfoHtml = infoHtml;
    }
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
    const live = this.engineStatus?.live ?? DEFAULT_LIVE_VIEW2;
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
    const branches = s.variations.map((v2) => ({
      id: v2.id,
      label: v2.move ? `${v2.move.color === "B" ? "\u25CF" : "\u25CB"}${pointToGtp(v2.move.point, size)}` : "\u2014",
      ...v2.name ? { name: v2.name } : {}
    }));
    if (branches.length > 1 || branches.length > 0 && MODE_BEHAVIOR[this.mode].allowBranchEdit) {
      html += variationListHtml(branches, MODE_BEHAVIOR[this.mode].allowBranchEdit);
    }
    if (s.comment) html += `<p class="gw-h" style="margin-top:10px">\u6CE8\u91CA</p><div class="gw-comment">${escapeXml(s.comment)}</div>`;
    return html;
  }
};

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

// packages/suite/src/plugin.ts
import { appendFileSync as appendFileSync2 } from "node:fs";
import { basename, join as join3 } from "node:path";
import { homedir as homedir3 } from "node:os";

// packages/suite/src/library.ts
import { createHash as createHash3, randomUUID as randomUUID2 } from "node:crypto";
import { mkdirSync as mkdirSync2, promises as fs9, renameSync, writeFileSync as writeFileSync2 } from "node:fs";
import os4 from "node:os";
import path9 from "node:path";
var LibraryError = class extends Error {
  constructor(code2, message) {
    super(message);
    this.code = code2;
    this.name = "LibraryError";
  }
};
var ID_RE = /^[0-9a-f-]{36}$/;
var MAX_BYTES = 5 * 1024 * 1024;
var MAX_NAME = 80;
function safeName(input) {
  const text = typeof input === "string" ? input : "";
  const cleaned = text.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_NAME);
  return cleaned || "\u672A\u547D\u540D\u68CB\u8C31";
}
function safeSource(input) {
  const text = typeof input === "string" ? input : "review";
  return text === "study" || text === "review" || text === "import" ? text : "review";
}
var GameLibrary = class {
  dir;
  constructor(options = {}) {
    this.dir = options.dir ?? path9.join(os4.homedir(), ".gosoul", "library");
  }
  file(id, ext) {
    return path9.join(this.dir, `${id}.${ext}`);
  }
  assertId(id) {
    if (!ID_RE.test(id)) throw new LibraryError("INVALID_ID", "\u68CB\u8C31 id \u975E\u6CD5");
  }
  async list() {
    let names;
    try {
      names = await fs9.readdir(this.dir);
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw new LibraryError("IO_ERROR", "\u68CB\u8C31\u5E93\u76EE\u5F55\u4E0D\u53EF\u8BFB");
    }
    const entries = [];
    for (const name5 of names) {
      if (!name5.endsWith(".json")) continue;
      try {
        const raw = await fs9.readFile(path9.join(this.dir, name5), "utf8");
        const parsed = JSON.parse(raw);
        if (typeof parsed.id === "string" && ID_RE.test(parsed.id)) entries.push(parsed);
      } catch {
      }
    }
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async save(payload) {
    const sgf = typeof payload.sgf === "string" ? payload.sgf : "";
    if (!sgf) throw new LibraryError("INVALID_SGF", "SGF \u4E0D\u80FD\u4E3A\u7A7A");
    if (Buffer.byteLength(sgf, "utf8") > MAX_BYTES) throw new LibraryError("TOO_LARGE", "SGF \u8D85\u8FC7 5MB \u4E0A\u9650");
    let game;
    try {
      game = Game.fromSgf(sgf, { mode: "lenient" });
    } catch {
      throw new LibraryError("INVALID_SGF", "SGF \u89E3\u6790\u5931\u8D25");
    }
    const id = randomUUID2();
    const entry = {
      id,
      name: safeName(payload.name),
      source: safeSource(payload.source),
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      size: Buffer.byteLength(sgf, "utf8"),
      moveCount: (() => {
        const count = (node) => (node.move ? 1 : 0) + node.children.reduce((sum, child) => sum + count(child), 0);
        return count(game.getSnapshot().tree);
      })(),
      mainlineCount: game.lineThrough().length - 1,
      boardSize: game.info.size.w,
      black: game.info.playerBlack,
      white: game.info.playerWhite,
      ...typeof payload.cursorNodeId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(payload.cursorNodeId) ? { cursorNodeId: payload.cursorNodeId } : {},
      ...typeof payload.cursorMoveNumber === "number" && Number.isInteger(payload.cursorMoveNumber) && payload.cursorMoveNumber >= 0 ? { cursorMoveNumber: payload.cursorMoveNumber } : {},
      ...Array.isArray(payload.cursorPath) ? { cursorPath: payload.cursorPath.filter((step) => {
        if (!step || typeof step !== "object") return false;
        const s = step;
        if (s.color !== "B" && s.color !== "W") return false;
        if (s.point === null) return true;
        if (!s.point || typeof s.point !== "object") return false;
        const pt = s.point;
        return typeof pt.x === "number" && typeof pt.y === "number" && pt.x >= 0 && pt.y >= 0 && pt.x < 19 && pt.y < 19;
      }).slice(0, 1e3) } : {}
    };
    await fs9.mkdir(this.dir, { recursive: true });
    const sgfTmp = `${this.file(id, "sgf")}.tmp`;
    const jsonTmp = `${this.file(id, "json")}.tmp`;
    try {
      await fs9.writeFile(sgfTmp, sgf, "utf8");
      await fs9.writeFile(jsonTmp, `${JSON.stringify(entry, null, 2)}
`, "utf8");
      await fs9.rename(sgfTmp, this.file(id, "sgf"));
      await fs9.rename(jsonTmp, this.file(id, "json"));
    } catch {
      await fs9.rm(sgfTmp, { force: true }).catch(() => {
      });
      await fs9.rm(jsonTmp, { force: true }).catch(() => {
      });
      throw new LibraryError("IO_ERROR", "\u5199\u5165\u68CB\u8C31\u5E93\u5931\u8D25");
    }
    return entry;
  }
  async load(id) {
    this.assertId(id);
    try {
      const entry = JSON.parse(await fs9.readFile(this.file(id, "json"), "utf8"));
      const sgf = await fs9.readFile(this.file(id, "sgf"), "utf8");
      if (entry.id !== id) throw new Error("id mismatch");
      return { entry, sgf };
    } catch (e) {
      if (e instanceof LibraryError) throw e;
      if (e.code === "ENOENT") throw new LibraryError("NOT_FOUND", "\u68CB\u8C31\u4E0D\u5B58\u5728");
      throw new LibraryError("IO_ERROR", "\u8BFB\u53D6\u68CB\u8C31\u5931\u8D25");
    }
  }
  /** 换局前的单槽自动保存；同步写，保证整局替换前落盘。 */
  autosave(sgf) {
    const dir = path9.join(this.dir, "_autosave");
    mkdirSync2(dir, { recursive: true });
    const target = path9.join(dir, "last-replaced.sgf");
    const temp = `${target}.tmp`;
    writeFileSync2(temp, sgf, "utf8");
    renameSync(temp, target);
    return target;
  }
  async rename(id, nextName) {
    this.assertId(id);
    try {
      const entry = JSON.parse(await fs9.readFile(this.file(id, "json"), "utf8"));
      entry.name = safeName(nextName);
      const tmp = `${this.file(id, "json")}.tmp`;
      await fs9.writeFile(tmp, `${JSON.stringify(entry, null, 2)}
`, "utf8");
      await fs9.rename(tmp, this.file(id, "json"));
      return entry;
    } catch (e) {
      if (e instanceof LibraryError) throw e;
      if (e.code === "ENOENT") throw new LibraryError("NOT_FOUND", "\u68CB\u8C31\u4E0D\u5B58\u5728");
      throw new LibraryError("IO_ERROR", "\u91CD\u547D\u540D\u68CB\u8C31\u5931\u8D25");
    }
  }
  async delete(id) {
    this.assertId(id);
    try {
      await fs9.unlink(this.file(id, "json"));
      await fs9.unlink(this.file(id, "sgf"));
    } catch (e) {
      if (e.code === "ENOENT") throw new LibraryError("NOT_FOUND", "\u68CB\u8C31\u4E0D\u5B58\u5728");
      throw new LibraryError("IO_ERROR", "\u5220\u9664\u68CB\u8C31\u5931\u8D25");
    }
  }
};

// packages/suite/src/deploy-service.ts
import { randomUUID as randomUUID3 } from "node:crypto";
import { promises as fs10 } from "node:fs";
import os5 from "node:os";
import path10 from "node:path";
var LOCK_STALE_MS = 30 * 60 * 1e3;
var DeployService = class {
  constructor(options) {
    this.options = options;
    this.destDir = options.destDir ?? path10.join(os5.homedir(), ".gosoul", "runtime");
    this.cacheDir = options.cacheDir ?? path10.join(os5.homedir(), ".gosoul", "cache");
    this.registryPath = options.registryPath ?? path10.join(os5.homedir(), ".gosoul", "engines.json");
  }
  destDir;
  cacheDir;
  registryPath;
  get lockPath() {
    return path10.join(this.destDir, ".install.lock");
  }
  async status() {
    const lock = await this.readLock();
    if (lock) return { status: "INSTALLING", task_id: lock.taskId, message: "\u5B89\u88C5\u4EFB\u52A1\u8FDB\u884C\u4E2D" };
    const registry = await readRegistry(this.registryPath).catch(() => ({ schemaVersion: 1, engines: [] }));
    const instance = registry.engines[0];
    if (!instance) return { status: "NOT_INSTALLED", task_id: null, message: "\u5C1A\u672A\u5B89\u88C5 KataGo \u5F15\u64CE" };
    try {
      const record = JSON.parse(await fs10.readFile(path10.join(instance.installDir, "installation-manifest.json"), "utf8"));
      for (const file of record.files) {
        const stat = await fs10.stat(path10.join(instance.installDir, file.path));
        if (stat.size !== file.size) throw new Error(`\u6587\u4EF6\u5927\u5C0F\u4E0D\u7B26\uFF1A${file.path}`);
      }
      return {
        status: "INSTALLED",
        task_id: null,
        version: instance.engineVersion,
        installDir: instance.installDir,
        executable: instance.executable,
        modelPath: instance.modelPath,
        message: "KataGo \u5DF2\u5C31\u7EEA"
      };
    } catch (e) {
      return {
        status: "REPAIR_REQUIRED",
        task_id: null,
        version: instance.engineVersion,
        installDir: instance.installDir,
        error: e instanceof Error ? e.message : String(e),
        message: "\u5F15\u64CE\u6587\u4EF6\u5F02\u5E38\uFF0C\u9700\u8981\u4FEE\u590D"
      };
    }
  }
  /** 幂等安装：已安装返回 already；安装中返回当前任务；失败不覆盖旧版本。 */
  async install() {
    const before = await this.status();
    if (before.status === "INSTALLED") return { ...before, message: "KataGo \u5DF2\u5B89\u88C5\uFF0C\u65E0\u9700\u91CD\u590D\u4E0B\u8F7D" };
    if (before.status === "INSTALLING") return { ...before, message: "\u5DF2\u6709\u5B89\u88C5\u4EFB\u52A1\u6B63\u5728\u6267\u884C" };
    await fs10.mkdir(this.destDir, { recursive: true });
    const taskId = randomUUID3();
    if (!await this.acquireLock(taskId)) return { ...await this.status(), message: "\u5DF2\u6709\u5B89\u88C5\u4EFB\u52A1\u6B63\u5728\u6267\u884C" };
    try {
      const platform = detectPlatform({ probeDir: this.destDir });
      const engine = await createManifestFromFile({
        file: this.options.sourceExecutable,
        id: "katago",
        version: "1.18.2",
        kind: "engine",
        platform: { os: platform.os, arch: platform.arch, abi: platform.abi },
        backend: platform.backend === "unknown" ? "cpu" : platform.backend,
        license: "MPL-2.0",
        compatibility: "verified",
        provenance: { project: "KataGo", upstream: "https://github.com/lightvector/KataGo", buildNotes: "one-click local source", acquiredAt: (/* @__PURE__ */ new Date()).toISOString() }
      });
      const model = await createManifestFromFile({
        file: this.options.sourceModel,
        id: path10.basename(this.options.sourceModel).replace(/\.bin\.gz$/i, ""),
        version: "local",
        kind: "model",
        license: "KataGo model (see upstream)",
        compatibility: "verified",
        provenance: { project: "KataGo models", upstream: "https://katagotraining.org/", acquiredAt: (/* @__PURE__ */ new Date()).toISOString() }
      });
      const result = await installKataGo({
        destDir: this.destDir,
        cacheDir: this.cacheDir,
        registryPath: this.registryPath,
        engine,
        model,
        platform,
        gtpSelfTest: true,
        maxVisits: 64
      });
      return {
        status: "INSTALLED",
        task_id: taskId,
        version: result.instance.engineVersion,
        installDir: result.instance.installDir,
        executable: result.instance.executable,
        modelPath: result.instance.modelPath,
        message: "KataGo \u5B89\u88C5\u5B8C\u6210"
      };
    } catch (e) {
      return { status: "FAILED", task_id: taskId, error: e instanceof Error ? e.message : String(e), message: "\u5B89\u88C5\u5931\u8D25" };
    } finally {
      await fs10.rm(this.lockPath, { force: true }).catch(() => {
      });
    }
  }
  async acquireLock(taskId) {
    try {
      const handle = await fs10.open(this.lockPath, "wx");
      await handle.writeFile(JSON.stringify({ taskId, startedAt: (/* @__PURE__ */ new Date()).toISOString() }), "utf8");
      await handle.close();
      return true;
    } catch {
      return false;
    }
  }
  async readLock() {
    try {
      const raw = JSON.parse(await fs10.readFile(this.lockPath, "utf8"));
      const age = Date.now() - new Date(raw.startedAt ?? 0).getTime();
      if (age > LOCK_STALE_MS) {
        await fs10.rm(this.lockPath, { force: true });
        return null;
      }
      return { taskId: raw.taskId ?? "unknown" };
    } catch {
      return null;
    }
  }
};

// packages/suite/src/rpc/bridge.ts
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";
import { appendFileSync } from "node:fs";

// packages/suite/src/rpc/navigation-pages.ts
import { randomBytes } from "node:crypto";
var PAGE_COUNT = 8;
var IDLE_MS = 15 * 6e4;
var NAVIGATION_HEADER = "x-gosoul-navigation";
var NAVIGATION_OPEN_HEADER = "x-gosoul-navigation-open";
var NAVIGATION_RECOVER_HEADER = "x-gosoul-navigation-recover";
var NAVIGATION_REAP_HEADER = "x-gosoul-navigation-reap";
var aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted").get;
function peerTerminated(signal) {
  return aborted.call(signal) === true;
}
var registries = /* @__PURE__ */ new WeakMap();
function existingNavigationPages(host) {
  return registries.get(host);
}
function navigationPages(host) {
  let pages = registries.get(host);
  if (!pages) {
    pages = new NavigationPages(host);
    registries.set(host, pages);
  }
  return pages;
}
var NavigationPages = class {
  constructor(host, now = Date.now) {
    this.host = host;
    this.now = now;
    this.windows = host.configureNavigationWindows(this.owners, 1, 4);
  }
  owners = Array.from({ length: PAGE_COUNT }, (_, i) => `web-page-${i}`);
  windows;
  pages = /* @__PURE__ */ new Map();
  seal(p) {
    p.sealed = true;
    const empty = this.windows.seal(p.owner, p.prefix);
    if (empty) this.pages.delete(p.token);
    return empty;
  }
  open(peer) {
    if (peerTerminated(peer.signal)) return void 0;
    for (const p of this.pages.values()) {
      if (p.sealed || this.now() - p.touched >= IDLE_MS) this.seal(p);
    }
    const busy = new Set([...this.pages.values()].map((p) => p.owner));
    const owner = this.owners.find((o) => !busy.has(o));
    if (!owner) return void 0;
    const grant = this.windows.openEval(owner);
    const token = randomBytes(32).toString("hex");
    this.pages.set(token, { peer, owner, prefix: grant.prefix, token, touched: this.now(), sealed: false });
    return { ...grant, token, bootId: this.host.streamBoot, idleMs: IDLE_MS };
  }
  // Explicit same-Peer recovery, only when capacity is exhausted. A clock
  // never confirms a command. Recent or notification-pinned pages survive.
  recover(peer) {
    const result = { released: 0, abandoned: 0 };
    if (peerTerminated(peer.signal) || !this.windows.canRecover() || this.pages.size < PAGE_COUNT) return result;
    const now = this.now();
    const expired = [...this.pages.values()].filter((p) => p.peer.id === peer.id && p.peer.signal === peer.signal && now - p.touched >= IDLE_MS);
    for (const p of expired) if (this.seal(p)) result.released++;
    if (result.released) return result;
    for (const p of expired) {
      const n = this.windows.abandon(p.owner, p.prefix);
      if (n === void 0) continue;
      this.pages.delete(p.token);
      result.released++;
      result.abandoned += n;
    }
    return result;
  }
  // Pressure-driven, two-step host reclamation. The hint is read-only; the
  // caller cannot name a target and does not acquire the dead Peer's rights.
  canReapTerminated() {
    const now = this.now();
    return this.pages.size >= PAGE_COUNT && this.windows.canRecover() && [...this.pages.values()].some((p) => this.expiredTerminated(p, now) && this.windows.canAbandon(p.owner, p.prefix));
  }
  expiredTerminated(p, now) {
    return peerTerminated(p.peer.signal) && now - p.touched >= IDLE_MS;
  }
  reapTerminated() {
    const result = { released: 0, abandoned: 0 };
    if (!this.canReapTerminated()) return result;
    const now = this.now();
    const expired = [...this.pages.values()].filter((p) => this.expiredTerminated(p, now));
    for (const p of this.pages.values()) {
      if ((p.sealed || now - p.touched >= IDLE_MS) && this.seal(p)) result.released++;
    }
    if (result.released) return result;
    for (const p of expired) {
      const n = this.windows.abandon(p.owner, p.prefix);
      if (n === void 0) continue;
      this.pages.delete(p.token);
      result.released++;
      result.abandoned += n;
    }
    return result;
  }
  subject(req, peer) {
    const p = this.get(req, peer);
    if (!p) return void 0;
    p.touched = this.now();
    return p.owner;
  }
  close(req, peer) {
    const p = this.get(req, peer);
    return p ? this.seal(p) : void 0;
  }
  sealAll() {
    for (const p of this.pages.values()) this.seal(p);
  }
  get(req, peer) {
    const token = req.headers[NAVIGATION_HEADER];
    const page = typeof token === "string" && /^[0-9a-f]{64}$/.test(token) ? this.pages.get(token) : void 0;
    return page?.peer.id === peer.id && page.peer.signal === peer.signal && !peerTerminated(peer.signal) ? page : void 0;
  }
};

// packages/suite/src/rpc/bridge.ts
var GO_RPC_PATH = "/api/go-katago/rpc";
var GO_DIAG_PATH = "/api/go-katago/diag";
var GO_SOUL_RPC_PATH = "/api/gosoul/rpc";
var GO_NAVIGATION_PATH = "/api/gosoul/navigation";
var DIAG_LOG = process.env.DSH_GO_BOOT_LOG ?? join2(homedir2(), ".dsh-gosoul-boot.log");
function sameOriginOk(req) {
  try {
    const host = String(req.headers.host || "");
    if (!host) return true;
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) return false;
    const pick = String(req.headers.origin || req.headers.referer || "");
    if (!pick) return true;
    try {
      const url = new URL(pick);
      const authority = String(url.host || "").toLowerCase();
      if (authority && authority === host.toLowerCase()) return true;
      const defaultPort = url.protocol === "https:" ? "443" : "80";
      return `${url.hostname}:${url.port || defaultPort}`.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}
function navigationOriginOk(req) {
  const peer = req.socket.remoteAddress;
  const origin = req.headers.origin;
  if (!peer || !/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(peer) || typeof origin !== "string" || !req.headers.host || !sameOriginOk(req)) return false;
  const site = req.headers["sec-fetch-site"];
  if (site !== void 0 && site !== "same-origin") return false;
  try {
    const u = new URL(origin);
    return ["http:", "https:"].includes(u.protocol) && u.origin === origin;
  } catch {
    return false;
  }
}
function findService(ctx, name5) {
  const c = ctx;
  try {
    const found = c.get?.(name5);
    if (found) return found;
  } catch {
  }
  try {
    return c[name5];
  } catch {
    return void 0;
  }
}
function mountGoRpcBridge(ctx, host) {
  const webServer = findService(ctx, "webServer");
  if (!webServer || typeof webServer.register !== "function") return void 0;
  const connection = findService(ctx, "connection");
  const handler = createNodeHttpHandler(host, { path: GO_RPC_PATH, pollTimeoutMs: 2e4 });
  let pages = existingNavigationPages(host);
  const soulHandler = createNodeHttpHandler(host, {
    path: GO_SOUL_RPC_PATH,
    pollTimeoutMs: 2e4,
    navigationSubject: (req) => {
      if (!navigationOriginOk(req)) return void 0;
      const admission = navigationAdmission(req);
      return "peer" in admission ? pages?.subject(req, admission.peer) : void 0;
    }
  });
  const rejectOrStatus = (req) => {
    try {
      if (!connection || typeof connection.requestRejection !== "function") return 503;
      const rejection = connection.requestRejection({ headers: req.headers });
      if (rejection === void 0) return 0;
      if (rejection === 401 || rejection === 403) return rejection;
      return 503;
    } catch {
      return 503;
    }
  };
  function navigationAdmission(req) {
    try {
      if (!connection || typeof connection.admit !== "function") return { status: 503 };
      const admission = connection.admit({ headers: req.headers });
      if (!admission || typeof admission !== "object") return { status: 503 };
      if ("rejection" in admission) {
        if ("peer" in admission) return { status: 503 };
        return { status: admission.rejection === 401 || admission.rejection === 403 ? admission.rejection : 503 };
      }
      if (!("peer" in admission)) return { status: 503 };
      const peer = admission.peer;
      if (!peer || typeof peer.id !== "string" || !peer.id || peer.id.length > 256 || typeof peer.principal?.kind !== "string") return { status: 503 };
      if (peer.principal.kind !== "owner") return { status: 403 };
      if (!(peer.signal instanceof AbortSignal)) return { status: 503 };
      if (peerTerminated(peer.signal)) return { status: 401 };
      return { peer: { id: peer.id, signal: peer.signal } };
    } catch {
      return { status: 503 };
    }
  }
  const send = (res, status, body) => {
    const text = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(text);
  };
  const diag = webServer.register({
    kind: "exact",
    path: GO_DIAG_PATH,
    handler: async (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0 || !sameOriginOk(req)) {
        send(res, status || 403, { ok: false, error: "\u65E0\u6743\u8BBF\u95EE" });
        return;
      }
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        if (body.length < 4e3) body += chunk;
      });
      req.on("end", () => {
        try {
          appendFileSync(DIAG_LOG, `${(/* @__PURE__ */ new Date()).toISOString()} [client] ${body}
`);
        } catch {
        }
        res.statusCode = 204;
        res.end();
      });
    }
  });
  const unmountNavigation = webServer.register({
    kind: "exact",
    path: GO_NAVIGATION_PATH,
    handler: (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0) {
        send(res, status, { ok: false, error: "\u65E0\u6743\u8BBF\u95EE" });
        return;
      }
      if (!navigationOriginOk(req)) {
        send(res, 403, { ok: false, error: "\u5BFC\u822A\u9700\u8981\u672C\u673A\u540C\u6E90\u9875\u9762" });
        return;
      }
      const admission = navigationAdmission(req);
      if ("status" in admission) {
        send(res, admission.status, { ok: false, error: "\u65E0\u6CD5\u786E\u8BA4\u5BFC\u822A\u8EAB\u4EFD\u6216\u6743\u9650" });
        return;
      }
      if (req.method === "POST" && req.headers[NAVIGATION_REAP_HEADER] !== void 0) {
        if (req.headers[NAVIGATION_RECOVER_HEADER] !== void 0 || req.headers[NAVIGATION_OPEN_HEADER] !== void 0 || req.headers[NAVIGATION_HEADER] !== void 0) {
          send(res, 400, { ok: false, error: "\u65E0\u6548\u56DE\u6536\u8BF7\u6C42" });
          return;
        }
        if (req.headers[NAVIGATION_REAP_HEADER] !== host.streamBoot) {
          send(res, 409, { ok: false, error: "\u5BBF\u4E3B\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u540C\u6B65" });
          return;
        }
        try {
          const result = pages?.reapTerminated();
          if (!result?.released) send(res, 409, { ok: false, error: "\u6682\u65E0\u53EF\u5B89\u5168\u56DE\u6536\u7684\u5DF2\u7EC8\u6B62\u9875\u9762" });
          else send(res, 200, { ok: true, ...result });
        } catch {
          send(res, 503, { ok: false, error: "\u9875\u9762\u56DE\u6536\u6682\u4E0D\u53EF\u7528" });
        }
      } else if (req.method === "POST" && req.headers[NAVIGATION_RECOVER_HEADER] !== void 0) {
        if (req.headers[NAVIGATION_OPEN_HEADER] !== void 0 || req.headers[NAVIGATION_HEADER] !== void 0) {
          send(res, 400, { ok: false, error: "\u65E0\u6548\u6062\u590D\u8BF7\u6C42" });
          return;
        }
        if (req.headers[NAVIGATION_RECOVER_HEADER] !== host.streamBoot) {
          send(res, 409, { ok: false, error: "\u5BBF\u4E3B\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u540C\u6B65" });
          return;
        }
        try {
          const result = pages?.recover(admission.peer);
          if (!result?.released) send(res, 409, { ok: false, error: "\u5F53\u524D\u8EAB\u4EFD\u6682\u65E0\u53EF\u5B89\u5168\u91CA\u653E\u7684\u8D85\u671F\u9875\u9762" });
          else send(res, 200, { ok: true, ...result });
        } catch {
          send(res, 503, { ok: false, error: "\u9875\u9762\u6062\u590D\u6682\u4E0D\u53EF\u7528" });
        }
      } else if (req.method === "POST" && req.headers[NAVIGATION_OPEN_HEADER] === "1") {
        try {
          pages ??= navigationPages(host);
          const grant = pages.open(admission.peer);
          send(res, grant ? 200 : 409, grant ?? { ok: false, error: "\u5BFC\u822A\u9875\u9762\u5BB9\u91CF\u5DF2\u6EE1\uFF0C\u672A\u786E\u8BA4\u8BB0\u5F55\u4E0D\u4F1A\u81EA\u52A8\u6E05\u9664", reapTerminated: pages.canReapTerminated() });
        } catch {
          send(res, 503, { ok: false, error: "\u53EF\u9760\u5BFC\u822A\u6682\u4E0D\u53EF\u7528" });
        }
      } else if (req.method === "DELETE") {
        const empty = pages?.close(req, admission.peer);
        send(res, empty === void 0 ? 404 : 200, { ok: empty !== void 0, empty });
      } else send(res, 400, { ok: false, error: "\u65E0\u6548\u5BFC\u822A\u9875\u9762\u8BF7\u6C42" });
    }
  });
  const unmountSoul = webServer.register({
    kind: "exact",
    path: GO_SOUL_RPC_PATH,
    handler: async (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0) {
        send(res, status, { ok: false, error: "\u65E0\u6743\u8BBF\u95EE" });
        return;
      }
      if (!sameOriginOk(req)) {
        send(res, 403, { ok: false, error: "\u53EA\u63A5\u53D7\u672C\u673A\u540C\u6E90\u8BF7\u6C42" });
        return;
      }
      const handled = await soulHandler(req, res);
      if (!handled) send(res, 404, { ok: false, error: "\u6CA1\u6709\u8FD9\u6761 RPC \u8DEF\u5F84" });
    }
  });
  const unmount = webServer.register({
    kind: "exact",
    path: GO_RPC_PATH,
    handler: async (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0) {
        send(res, status, { ok: false, error: "\u65E0\u6743\u8BBF\u95EE" });
        return;
      }
      if (!sameOriginOk(req)) {
        send(res, 403, { ok: false, error: "\u53EA\u63A5\u53D7\u672C\u673A\u540C\u6E90\u8BF7\u6C42" });
        return;
      }
      const handled = await handler(req, res);
      if (!handled) send(res, 404, { ok: false, error: "\u6CA1\u6709\u8FD9\u6761 RPC \u8DEF\u5F84" });
    }
  });
  return () => {
    pages?.sealAll();
    unmountNavigation();
    diag();
    unmountSoul();
    unmount();
  };
}

// packages/suite/src/plugin.ts
var bootLog = (message) => {
  try {
    appendFileSync2(process.env.DSH_GO_BOOT_LOG ?? join3(homedir3(), ".dsh-gosoul-boot.log"), `${(/* @__PURE__ */ new Date()).toISOString()} ${message}
`);
  } catch {
  }
};
var name3 = "gosoul-suite";
var inject3 = [];
var using3 = [];
var Config3 = {
  type: "object",
  properties: {
    katago: Config,
    coach: Config2,
    live: { type: "object", properties: { maxVisits: { type: "integer", default: 300 }, debounceMs: { type: "integer", default: 120 } } },
    autoAnalyze: { type: "boolean", default: true },
    komi: { type: "number", default: 7.5 },
    initialSgf: { type: "string" },
    libraryDir: { type: "string" },
    deployDir: { type: "string" }
  }
};
async function apply3(ctx, config = {}) {
  const logger = getLogger(ctx, name3);
  bootLog(`apply start pid=${process.pid}`);
  const cfg = mergeConfig({ katago: {}, coach: {}, live: {}, autoAnalyze: true, komi: 7.5, initialSgf: void 0, libraryDir: void 0, deployDir: void 0 }, config);
  await apply(ctx, cfg.katago);
  let game;
  try {
    game = cfg.initialSgf ? Game.fromSgf(cfg.initialSgf) : Game.create({ komi: cfg.komi ?? 7.5 });
  } catch (e) {
    logger.error(`initialSgf \u89E3\u6790\u5931\u8D25\uFF0C\u4F7F\u7528\u7A7A\u68CB\u76D8: ${e.message}`);
    game = Game.create({ komi: cfg.komi ?? 7.5 });
  }
  const engine = ctx.katago;
  if (!engine) {
    logger.error("katago \u670D\u52A1\u4E0D\u53EF\u7528\uFF0C\u5DE5\u4F5C\u53F0\u672A\u542F\u7528");
    return;
  }
  const modelPath = engine.config?.modelPath;
  let gs;
  gs = new GoGameService({
    engine,
    game,
    coach: cfg.coach,
    live: cfg.live,
    autoAnalyze: cfg.autoAnalyze !== false,
    ...modelPath ? { modelLabel: basename(modelPath) } : {},
    library: new GameLibrary(cfg.libraryDir ? { dir: cfg.libraryDir } : {}),
    ...engine.config?.executable && engine.config?.modelPath ? {
      deploy: new DeployService({
        sourceExecutable: engine.config.executable,
        sourceModel: engine.config.modelPath,
        ...cfg.deployDir ? { destDir: cfg.deployDir } : {}
      })
    } : {},
    onError: (e) => logger.warn(`\u5B9E\u65F6\u5206\u6790\u5931\u8D25: ${e.message}`),
    onReview: () => {
      void gs.coach.call("batch_review_game", {}).then((r) => logger.info(r.ok ? "\u6574\u76D8\u590D\u76D8\u5B8C\u6210" : `\u6574\u76D8\u590D\u76D8\u5931\u8D25: ${r.error.message}`));
    }
  });
  provideService(ctx, "goGame", gs.game);
  provideService(ctx, "goCoach", gs.coach);
  const service = {
    live: gs.live,
    mount: (container, opts = {}) => new GoWorkbench({ container, game: gs.game, host: gs.live, ...opts })
  };
  provideService(ctx, "goWorkbench", service, () => gs.dispose());
  provideService(ctx, "goRpc", gs.rpc);
  const mount = (c) => {
    try {
      const unmount = mountGoRpcBridge(c, gs.rpc);
      bootLog(`mount result=${typeof unmount}`);
      if (unmount) logger.info("\u56F4\u68CB RPC \u5DF2\u6302\u5230 Web\uFF1APOST /api/go-katago/rpc");
      return unmount;
    } catch (error) {
      bootLog(`mount error: ${error.message}`);
      logger.error(`\u56F4\u68CB RPC \u8DEF\u7531\u6302\u8F7D\u5931\u8D25: ${error.message}`);
      return void 0;
    }
  };
  const injectFn = ctx.inject;
  if (typeof injectFn === "function") {
    try {
      injectFn.call(ctx, ["webServer", "connection"], (c) => {
        const effect = c.effect;
        if (typeof effect === "function") effect.call(c, () => mount(c));
        else mount(c);
      });
    } catch (error) {
      logger.warn(`\u7B49\u5F85 Web/\u8BA4\u8BC1\u670D\u52A1\u5931\u8D25\uFF0C\u5C1D\u8BD5\u5B89\u5168\u6302\u8F7D\uFF1A${error.message}`);
      mount(ctx);
    }
  } else {
    const unmount = mount(ctx);
    if (!unmount) logger.warn("\u5BBF\u4E3B\u6CA1\u6709 Web \u8DEF\u7531\uFF0C\u56F4\u68CB\u5DE5\u4F5C\u53F0\u53EA\u80FD\u901A\u8FC7\u5BF9\u8BDD\u5DE5\u5177\u4F7F\u7528");
  }
}
var plugin3 = { name: name3, inject: inject3, using: using3, Config: Config3, apply: apply3 };

// plugin-host/src/index.ts
var name4 = name3;
var inject4 = Array.from(/* @__PURE__ */ new Set([...inject3, "tools"]));
var using4 = using3;
function registerCoachTools(ctx) {
  const coach = ctx.get?.("goCoach") ?? ctx.goCoach;
  if (!coach || !ctx.tools || typeof ctx.tools.register !== "function") return;
  for (const def of coach.definitions) {
    ctx.effect(() => ctx.tools.register({
      name: def.name,
      description: def.description,
      parameters: def.inputSchema,
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }]
      },
      execute: async (args, exec) => {
        const result = await coach.call(def.name, args, { signal: exec?.signal });
        if (!result.ok) throw new Error(result.error.message);
        return JSON.parse(JSON.stringify(result.data ?? null));
      }
    }));
  }
}
function registerExtraTools(ctx) {
  const rpc = ctx.get?.("goRpc") ?? ctx.goRpc;
  if (!rpc || typeof rpc.handle !== "function" || !ctx.tools || typeof ctx.tools.register !== "function") return;
  const register = (def) => {
    ctx.effect(() => ctx.tools.register({
      name: def.name,
      description: def.description,
      parameters: def.parameters,
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }]
      },
      execute: def.execute
    }));
  };
  register({
    name: "import_kifu_url",
    description: "\u5BFC\u5165\u68CB\u8C31\u94FE\u63A5\u5E76\u8F7D\u5165\u5F53\u524D\u68CB\u76D8\u3002\u5DF2\u63A5\u5165 OGS \u516C\u5F00 SGF \u63A5\u53E3\u4E0E\u91CE\u72D0 chessid\uFF1B\u91CE\u72D0\u5DF2\u5B9E\u6D4B\uFF0C\u76F4\u94FE SGF/GIB/NGF/\u5206\u4EAB\u9875\u4E3A\u5B9E\u9A8C\u6027\u3002\u4EC5\u8BBF\u95EE\u516C\u7F51\u5730\u5740\uFF0C\u81EA\u52A8\u505A SSRF \u9632\u62A4\u4E0E 5MB \u4E0A\u9650\uFF1B\u5931\u8D25\u4F1A\u660E\u786E\u62A5\u9519\uFF0C\u4E0D\u4F2A\u9020\u68CB\u8C31\u3002",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "\u68CB\u8C31\u6216\u5206\u4EAB\u9875\u94FE\u63A5\uFF08http/https\uFF09" },
        load: { type: "boolean", description: "\u662F\u5426\u8F7D\u5165\u5F53\u524D\u68CB\u76D8\uFF0C\u9ED8\u8BA4 true" }
      },
      required: ["url"],
      additionalProperties: false
    },
    execute: async (args, exec) => {
      if (!args?.url) throw new Error("url \u5FC5\u586B");
      const adapted = await fetchAndAdaptKifu(args.url, { signal: exec?.signal });
      let loaded = false;
      if (args.load !== false) {
        const res = await rpc.handle({ requestId: randomUUID4(), type: "loadSgf", payload: { sgf: adapted.sgf } });
        if (!res?.ok) throw new Error(res?.error?.message ?? "\u8F7D\u5165\u68CB\u8C31\u5931\u8D25");
        loaded = true;
      }
      return { platform: adapted.platform, title: adapted.title, loaded, metadata: adapted.metadata };
    }
  });
  register({
    name: "list_library_games",
    description: "\u5217\u51FA\u672C\u673A\u68CB\u8C31\u5E93\u4E2D\u5DF2\u4FDD\u5B58\u7684\u68CB\u8C31\uFF08\u6700\u591A 50 \u6761\uFF09\uFF0C\u8FD4\u56DE id\u3001\u540D\u79F0\u3001\u9ED1\u767D\u68CB\u624B\u3001\u624B\u6570\u3001\u6765\u6E90\u4E0E\u65F6\u95F4\u3002\u4E0D\u4F1A\u6253\u5F00\u6216\u4FEE\u6539\u68CB\u8C31\u3002",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      const res = await rpc.handle({ requestId: randomUUID4(), type: "libraryList", payload: {} });
      if (!res?.ok) throw new Error(res?.error?.message ?? "\u68CB\u8C31\u5E93\u4E0D\u53EF\u7528");
      const entries = Array.isArray(res.data?.entries) ? res.data.entries.slice(0, 50) : [];
      return { count: res.data?.entries?.length ?? entries.length, entries };
    }
  });
  register({
    name: "list_tsumego_packs",
    description: "\u5217\u51FA\u901A\u8FC7 Release/\u955C\u50CF\u5B89\u88C5\u5668\u88C5\u5230 ~/.gosoul/tsumego \u4E0B\u7684\u79BB\u7EBF\u6B7B\u6D3B\u9898\u5E93\uFF08id\u3001\u7248\u672C\u3001\u9898\u6570\u3001\u7EA7\u522B\u533A\u95F4\uFF09\uFF0C\u7528\u4E8E\u51B3\u5B9A\u662F\u5426\u52A0\u8F7D\u3002",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      const res = await rpc.handle({ requestId: randomUUID4(), type: "tsumegoPackList", payload: {} });
      if (!res?.ok) throw new Error(res?.error?.message ?? "\u9898\u5E93\u5B89\u88C5\u5668\u4E0D\u53EF\u7528");
      return { packs: res.data?.packs ?? [] };
    }
  });
}
async function apply4(ctx, config) {
  await apply3(ctx, config);
  registerCoachTools(ctx);
  registerExtraTools(ctx);
  const reportPath = process.env.DSH_GO_REPORT;
  if (!reportPath) return;
  setTimeout(async () => {
    const engine = ctx.get?.("katago") ?? ctx.katago;
    const coach = ctx.get?.("goCoach") ?? ctx.goCoach;
    const tool = coach ? await coach.call("get_current_board_state", {}) : null;
    const health = engine?.state === "ready" ? await engine.health().catch(() => null) : null;
    const tools = ctx.get?.("tools") ?? ctx.tools;
    const list = typeof tools?.list === "function" ? tools.list().map((t) => t.name ?? t.id) : null;
    fs11.writeFileSync(reportPath, JSON.stringify({ engineState: engine?.state, health, toolOk: tool?.ok, agentTools: list }, null, 2));
  }, 2500);
}
var plugin4 = plugin3;
export {
  apply4 as apply,
  inject4 as inject,
  name4 as name,
  plugin4 as plugin,
  registerExtraTools,
  using4 as using
};
