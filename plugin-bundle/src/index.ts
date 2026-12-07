/** DSH bundle 入口：转出 go-suite 插件，并把教练工具注册进 DSH 工具系统。 */
import fs from 'node:fs';
import * as suite from '@dsh-go/go-suite';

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

export async function apply(ctx: any, config: any): Promise<void> {
  await suite.apply(ctx, config);
  registerCoachTools(ctx);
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
