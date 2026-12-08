/** DSH bundle 入口：转出 go-suite 插件，并把教练工具注册进 DSH 工具系统。 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fetchAndAdaptKifu } from '@gosoul/kifu-adapter';
import * as suite from '@gosoul/suite';

export const name = suite.name;
export const inject = Array.from(new Set([...suite.inject, 'tools']));
export const using = suite.using;

function registerCoachTools(ctx: any): void {
  const coach = ctx.get?.('goCoach') ?? ctx.goCoach;
  if (!coach || !ctx.tools || typeof ctx.tools.register !== 'function') return;
  for (const def of coach.definitions) {
    ctx.effect(() => ctx.tools.register({
      name: def.name,
      description: def.description,
      parameters: def.inputSchema,
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args: unknown, value: unknown) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      execute: async (args: Record<string, unknown>, exec?: { signal?: AbortSignal }) => {
        const result = await coach.call(def.name, args, { signal: exec?.signal } as never);
        if (!result.ok) throw new Error(result.error.message);
        return JSON.parse(JSON.stringify(result.data ?? null));
      },
    }));
  }
}

export 
function registerExtraTools(ctx: any): void {
  const rpc = ctx.get?.('goRpc') ?? ctx.goRpc;
  if (!rpc || typeof rpc.handle !== 'function' || !ctx.tools || typeof ctx.tools.register !== 'function') return;
  const register = (def: { name: string; description: string; parameters: unknown; execute: (args: any, exec?: { signal?: AbortSignal }) => Promise<unknown> }) => {
    ctx.effect(() => ctx.tools.register({
      name: def.name,
      description: def.description,
      parameters: def.parameters,
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args: unknown, value: unknown) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      execute: def.execute,
    }));
  };

  register({
    name: 'import_kifu_url',
    description: '导入棋谱链接并载入当前棋盘。已接入 OGS 公开 SGF 接口与野狐 chessid；野狐已实测，直链 SGF/GIB/NGF/分享页为实验性。仅访问公网地址，自动做 SSRF 防护与 5MB 上限；失败会明确报错，不伪造棋谱。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '棋谱或分享页链接（http/https）' },
        load: { type: 'boolean', description: '是否载入当前棋盘，默认 true' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    execute: async (args: { url?: string; load?: boolean }, exec?: { signal?: AbortSignal }) => {
      if (!args?.url) throw new Error('url 必填');
      const adapted = await fetchAndAdaptKifu(args.url, { signal: exec?.signal });
      let loaded = false;
      if (args.load !== false) {
        const res = await rpc.handle({ requestId: randomUUID(), type: 'loadSgf', payload: { sgf: adapted.sgf } });
        if (!res?.ok) throw new Error(res?.error?.message ?? '载入棋谱失败');
        loaded = true;
      }
      return { platform: adapted.platform, title: adapted.title, loaded, metadata: adapted.metadata };
    },
  });

  register({
    name: 'list_library_games',
    description: '列出本机棋谱库中已保存的棋谱（最多 50 条），返回 id、名称、黑白棋手、手数、来源与时间。不会打开或修改棋谱。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    execute: async () => {
      const res = await rpc.handle({ requestId: randomUUID(), type: 'libraryList', payload: {} });
      if (!res?.ok) throw new Error(res?.error?.message ?? '棋谱库不可用');
      const entries = Array.isArray(res.data?.entries) ? res.data.entries.slice(0, 50) : [];
      return { count: res.data?.entries?.length ?? entries.length, entries };
    },
  });

  register({
    name: 'list_tsumego_packs',
    description: '列出通过 Release/镜像安装器装到 ~/.gosoul/tsumego 下的离线死活题库（id、版本、题数、级别区间），用于决定是否加载。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    execute: async () => {
      const res = await rpc.handle({ requestId: randomUUID(), type: 'tsumegoPackList', payload: {} });
      if (!res?.ok) throw new Error(res?.error?.message ?? '题库安装器不可用');
      return { packs: res.data?.packs ?? [] };
    },
  });
}

export async function apply(ctx: any, config: any): Promise<void> {
  await suite.apply(ctx, config);
  registerCoachTools(ctx);
  registerExtraTools(ctx);
  const reportPath = process.env.DSH_GO_REPORT;
  if (!reportPath) return;
  setTimeout(async () => {
    const engine = ctx.get?.('katago') ?? ctx.katago;
    const coach = ctx.get?.('goCoach') ?? ctx.goCoach;
    const tool = coach ? await coach.call('get_current_board_state', {}) : null;
    const health = engine?.state === 'ready' ? await engine.health().catch(() => null) : null;
    const tools = ctx.get?.('tools') ?? ctx.tools;
    const list = typeof tools?.list === 'function' ? tools.list().map((t: any) => t.name ?? t.id) : null;
    fs.writeFileSync(reportPath, JSON.stringify({ engineState: engine?.state, health, toolOk: tool?.ok, agentTools: list }, null, 2));
  }, 2500);
}

export const plugin = suite.plugin;
