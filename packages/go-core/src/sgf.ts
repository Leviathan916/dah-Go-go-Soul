/**
 * SGF 原始层：只负责文本 <-> 原始节点树（保留全部分支与未知属性）。
 * 解析器是迭代式的（显式栈），长棋谱/深层分支不会爆栈；容忍截断文件。
 */
export interface RawNode {
  props: Record<string, string[]>;
  children: RawNode[];
}

export class SgfParseError extends Error {
  readonly offset: number;
  constructor(message: string, offset: number) {
    super(`${message} (offset ${offset})`);
    this.name = 'SgfParseError';
    this.offset = offset;
  }
}

const isAlpha = (c: string | undefined): boolean => !!c && ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'));
const isSpace = (c: string | undefined): boolean => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f';

interface Frame { head: RawNode | null; tail: RawNode | null; anchor: RawNode | null }

/** 解析 SGF 集合（一个文件可含多盘棋），返回每盘的根节点 */
export function parseSgfCollection(text: string): RawNode[] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const n = src.length;
  const roots: RawNode[] = [];
  const stack: Frame[] = [];
  let i = 0;

  const closeFrame = () => {
    const f = stack.pop()!;
    if (stack.length === 0 && f.head) roots.push(f.head);
  };

  while (i < n) {
    const ch = src[i]!;
    if (ch === '(') {
      stack.push({ head: null, tail: null, anchor: stack.length ? stack[stack.length - 1]!.tail : null });
      i++;
    } else if (ch === ')') {
      if (stack.length) closeFrame();
      i++;
    } else if (ch === ';') {
      i++;
      if (stack.length === 0) stack.push({ head: null, tail: null, anchor: null }); // 缺少 "(" 的宽容处理
      const node: RawNode = { props: {}, children: [] };
      for (;;) {
        while (i < n && isSpace(src[i])) i++;
        const c = src[i];
        if (c === undefined || c === ';' || c === '(' || c === ')') break;
        if (!isAlpha(c)) { i++; continue; }
        let j = i;
        while (j < n && isAlpha(src[j])) j++;
        const id = src.slice(i, j).replace(/[a-z]/g, ''); // FF3 允许小写字母，丢弃
        i = j;
        const values: string[] = [];
        for (;;) {
          let k = i;
          while (k < n && isSpace(src[k])) k++;
          if (src[k] !== '[') break;
          i = k + 1;
          let v = '';
          for (;;) {
            if (i >= n) throw new SgfParseError('unterminated property value', i);
            const d = src[i]!;
            if (d === '\\') {
              const e = src[i + 1];
              if (e === undefined) throw new SgfParseError('dangling escape', i);
              if (e === '\n') i += 2; // 软换行
              else if (e === '\r') i += src[i + 2] === '\n' ? 3 : 2;
              else { v += e; i += 2; }
              continue;
            }
            if (d === ']') { i++; break; }
            v += d; i++;
          }
          values.push(v);
        }
        if (id) (node.props[id] ??= []).push(...values);
      }
      const f = stack[stack.length - 1]!;
      if (f.tail) f.tail.children.push(node);
      else if (f.anchor) f.anchor.children.push(node);
      f.tail = node;
      if (!f.head) f.head = node;
    } else i++;
  }
  while (stack.length) closeFrame(); // 文件被截断：自动补全括号
  if (roots.length === 0) throw new SgfParseError('no game tree found', 0);
  return roots;
}

export function parseSgfRaw(text: string): RawNode {
  return parseSgfCollection(text)[0]!;
}

const escapeValue = (v: string): string => v.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');

export function propsToString(props: Record<string, string[]>): string {
  let s = '';
  for (const [k, vs] of Object.entries(props)) {
    if (vs.length) s += k + vs.map((v) => `[${escapeValue(v)}]`).join('');
  }
  return s;
}

/** 序列化：单子链迭代输出，仅在分叉处递归 */
export function serializeRaw(root: RawNode): string {
  const chain = (start: RawNode): string => {
    let out = '';
    let node: RawNode = start;
    let first = true;
    for (;;) {
      out += ';' + propsToString(node.props);
      if (first) { out += '\n'; first = false; }
      if (node.children.length === 1) { node = node.children[0]!; continue; }
      for (const c of node.children) out += '(' + chain(c) + ')';
      return out;
    }
  };
  return '(' + chain(root) + ')\n';
}

/**
 * 把 SGF 字节解码成字符串：读取前 512 字节中的 CA[...] 选择字符集
 * （中文棋谱常见 GBK / GB2312 / GB18030），失败时依次回退 UTF-8、GB18030，最后宽松 UTF-8。
 */
export function decodeSgfBytes(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 512));
  const label = (/CA\[([^\]]+)\]/i.exec(head)?.[1] ?? 'utf-8').trim().toLowerCase();
  const declared = label === 'gb2312' ? 'gbk' : label;
  const attempts: [string, boolean][] = [[declared, true], ['utf-8', true], ['gb18030', true], ['utf-8', false]];
  for (const [enc, fatal] of attempts) {
    try { return new TextDecoder(enc, { fatal }).decode(bytes); } catch { /* 换下一个 */ }
  }
  return '';
}
