/** 棋谱库：把打谱/复盘产生的 SGF 持久化到宿主私有目录，UI 只通过 RPC 访问。 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, promises as fs, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Game } from '@gosoul/core';

export interface CursorStep { color: 'B' | 'W'; point: { x: number; y: number } | null }

export interface LibraryEntry {
  id: string;
  name: string;
  source: string;
  createdAt: string;
  size: number;
  moveCount: number;
  mainlineCount?: number;
  boardSize: number;
  black: string;
  white: string;
  /** 保存时所在的节点 id；载入后恢复到同一手/同一分支 */
  cursorNodeId?: string;
  /** 根到保存节点的着法序列；节点 id 在重新导出后会漂移，这个不会 */
  cursorPath?: CursorStep[];
  /** 保存时当前路径的手数，用于诊断落点恢复是否成功 */
  cursorMoveNumber?: number;
}

export type LibraryErrorCode = 'INVALID_ID' | 'INVALID_SGF' | 'TOO_LARGE' | 'NOT_FOUND' | 'IO_ERROR';

export class LibraryError extends Error {
  constructor(public readonly code: LibraryErrorCode, message: string) { super(message); this.name = 'LibraryError'; }
}

const ID_RE = /^[0-9a-f-]{36}$/;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_NAME = 80;

function safeName(input: unknown): string {
  const text = typeof input === 'string' ? input : '';
  const cleaned = text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME);
  return cleaned || '未命名棋谱';
}

function safeSource(input: unknown): string {
  const text = typeof input === 'string' ? input : 'review';
  return text === 'study' || text === 'review' || text === 'import' ? text : 'review';
}

export interface GameLibraryOptions { dir?: string }

export class GameLibrary {
  readonly dir: string;
  constructor(options: GameLibraryOptions = {}) {
    this.dir = options.dir ?? path.join(os.homedir(), '.gosoul', 'library');
  }

  private file(id: string, ext: 'json' | 'sgf'): string { return path.join(this.dir, `${id}.${ext}`); }

  private assertId(id: string): void {
    if (!ID_RE.test(id)) throw new LibraryError('INVALID_ID', '棋谱 id 非法');
  }

  async list(): Promise<LibraryEntry[]> {
    let names: string[];
    try { names = await fs.readdir(this.dir); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new LibraryError('IO_ERROR', '棋谱库目录不可读');
    }
    const entries: LibraryEntry[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(this.dir, name), 'utf8');
        const parsed = JSON.parse(raw) as LibraryEntry;
        if (typeof parsed.id === 'string' && ID_RE.test(parsed.id)) entries.push(parsed);
      } catch { /* 损坏的单条不阻塞列表 */ }
    }
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async save(payload: { name?: unknown; sgf?: unknown; source?: unknown; cursorNodeId?: unknown; cursorPath?: unknown; cursorMoveNumber?: unknown }): Promise<LibraryEntry> {
    const sgf = typeof payload.sgf === 'string' ? payload.sgf : '';
    if (!sgf) throw new LibraryError('INVALID_SGF', 'SGF 不能为空');
    if (Buffer.byteLength(sgf, 'utf8') > MAX_BYTES) throw new LibraryError('TOO_LARGE', 'SGF 超过 5MB 上限');
    let game: Game;
    try { game = Game.fromSgf(sgf, { mode: 'lenient' }); }
    catch { throw new LibraryError('INVALID_SGF', 'SGF 解析失败'); }
    const id = randomUUID();
    const entry: LibraryEntry = {
      id,
      name: safeName(payload.name),
      source: safeSource(payload.source),
      createdAt: new Date().toISOString(),
      size: Buffer.byteLength(sgf, 'utf8'),
      moveCount: (() => {
        const count = (node: { move: unknown; children: Array<typeof node> }): number =>
          (node.move ? 1 : 0) + node.children.reduce((sum, child) => sum + count(child), 0);
        return count(game.getSnapshot().tree);
      })(),
      mainlineCount: game.lineThrough().length - 1,
      boardSize: game.info.size.w,
      black: game.info.playerBlack,
      white: game.info.playerWhite,
      ...(typeof payload.cursorNodeId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(payload.cursorNodeId)
        ? { cursorNodeId: payload.cursorNodeId }
        : {}),
      ...(typeof payload.cursorMoveNumber === 'number' && Number.isInteger(payload.cursorMoveNumber) && payload.cursorMoveNumber >= 0
        ? { cursorMoveNumber: payload.cursorMoveNumber }
        : {}),
      ...(Array.isArray(payload.cursorPath)
        ? { cursorPath: payload.cursorPath.filter((step): step is CursorStep => {
            if (!step || typeof step !== 'object') return false;
            const s = step as Record<string, unknown>;
            if (s.color !== 'B' && s.color !== 'W') return false;
            if (s.point === null) return true;
            if (!s.point || typeof s.point !== 'object') return false;
            const pt = s.point as Record<string, unknown>;
            return typeof pt.x === 'number' && typeof pt.y === 'number' && pt.x >= 0 && pt.y >= 0 && pt.x < 19 && pt.y < 19;
          }).slice(0, 1000) }
        : {}),
    };
    await fs.mkdir(this.dir, { recursive: true });
    const sgfTmp = `${this.file(id, 'sgf')}.tmp`;
    const jsonTmp = `${this.file(id, 'json')}.tmp`;
    try {
      await fs.writeFile(sgfTmp, sgf, 'utf8');
      await fs.writeFile(jsonTmp, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
      await fs.rename(sgfTmp, this.file(id, 'sgf'));
      await fs.rename(jsonTmp, this.file(id, 'json'));
    } catch {
      await fs.rm(sgfTmp, { force: true }).catch(() => {});
      await fs.rm(jsonTmp, { force: true }).catch(() => {});
      throw new LibraryError('IO_ERROR', '写入棋谱库失败');
    }
    return entry;
  }

  async load(id: string): Promise<{ entry: LibraryEntry; sgf: string }> {
    this.assertId(id);
    try {
      const entry = JSON.parse(await fs.readFile(this.file(id, 'json'), 'utf8')) as LibraryEntry;
      const sgf = await fs.readFile(this.file(id, 'sgf'), 'utf8');
      if (entry.id !== id) throw new Error('id mismatch');
      return { entry, sgf };
    } catch (e) {
      if (e instanceof LibraryError) throw e;
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new LibraryError('NOT_FOUND', '棋谱不存在');
      throw new LibraryError('IO_ERROR', '读取棋谱失败');
    }
  }

  /** 换局前的单槽自动保存；同步写，保证整局替换前落盘。 */
  autosave(sgf: string): string {
    const dir = path.join(this.dir, '_autosave');
    mkdirSync(dir, { recursive: true });
    const target = path.join(dir, 'last-replaced.sgf');
    const temp = `${target}.tmp`;
    writeFileSync(temp, sgf, 'utf8');
    renameSync(temp, target);
    return target;
  }

  async rename(id: string, nextName: unknown): Promise<LibraryEntry> {
    this.assertId(id);
    try {
      const entry = JSON.parse(await fs.readFile(this.file(id, 'json'), 'utf8')) as LibraryEntry;
      entry.name = safeName(nextName);
      const tmp = `${this.file(id, 'json')}.tmp`;
      await fs.writeFile(tmp, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
      await fs.rename(tmp, this.file(id, 'json'));
      return entry;
    } catch (e) {
      if (e instanceof LibraryError) throw e;
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new LibraryError('NOT_FOUND', '棋谱不存在');
      throw new LibraryError('IO_ERROR', '重命名棋谱失败');
    }
  }

  async delete(id: string): Promise<void> {
    this.assertId(id);
    try {
      await fs.unlink(this.file(id, 'json'));
      await fs.unlink(this.file(id, 'sgf'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new LibraryError('NOT_FOUND', '棋谱不存在');
      throw new LibraryError('IO_ERROR', '删除棋谱失败');
    }
  }
}

/** Offline upgrade check. Do not auto-discover any other home or expose over RPC. */
export async function preflightLibrarySwitch(root: string, sourceDir: string, targetDir: string) {
  const base = await fs.realpath(root);
  if (base !== path.resolve(root) || base === path.parse(base).root) throw Error('需要独立的环境根目录');
  const inventory = async (dir: string) => {
    const rel = path.relative(base, path.resolve(dir));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('目录越界');
    let current = base;
    for (const part of rel.split(path.sep)) {
      current = path.join(current, part);
      const stat = await fs.lstat(current).catch(e => {
        if (e.code === 'ENOENT') return undefined;
        throw e;
      });
      if (!stat) return [];
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('需要无链接的独立目录');
    }
    const rows: { name: string; sha256: string }[] = [];
    for (const name of (await fs.readdir(current)).sort()) {
      if (!/\.(sgf|json)$/i.test(name)) continue;
      const file = path.join(current, name);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_BYTES) throw Error('需人工核对库文件');
      rows.push({ name, sha256: createHash('sha256').update(await fs.readFile(file)).digest('hex') });
    }
    return rows;
  };
  const a = await inventory(sourceDir);
  const b = await inventory(targetDir);
  const byName = new Map(b.map(x => [x.name, x.sha256]));
  const conflicts = a.filter(x => byName.has(x.name) && byName.get(x.name) !== x.sha256).map(x => x.name);
  const hold = path.resolve(sourceDir) !== path.resolve(targetDir) && a.some(x => x.sha256 !== byName.get(x.name));
  return { decision: hold ? 'hold' : 'unchanged', conflicts,
    source: a.filter(x => x.name.endsWith('.sgf')), target: b.filter(x => x.name.endsWith('.sgf')),
    sourceManifest: a, targetManifest: b };
}
