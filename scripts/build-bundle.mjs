// 构建 DSH 插件包：宿主入口（ESM）+ 浏览器入口（IIFE，交给 DSH 的 __ModuleLoader__）
// 用法：node scripts/build-bundle.mjs
import { build } from 'esbuild';

await build({
  entryPoints: ['plugin-bundle/src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outfile: 'plugin-bundle/index.js',
  legalComments: 'none',
  logLevel: 'info',
});

await build({
  entryPoints: ['plugin-bundle/src/client.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  outfile: 'plugin-bundle/client.js',
  legalComments: 'none',
  logLevel: 'info',
});
