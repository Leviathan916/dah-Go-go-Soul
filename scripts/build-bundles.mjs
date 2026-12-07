// 构建 GoSoul 插件包：宿主（无 client）+ UI（含 client）
// 用法：node scripts/build-bundles.mjs
import { build } from 'esbuild';

const only = process.argv.includes('--host-only') ? 'host' : process.argv.includes('--ui-only') ? 'ui' : 'all';

if (only !== 'ui') await build({
  entryPoints: ['plugin-host/src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outfile: 'plugin-host/index.js',
  legalComments: 'none',
  logLevel: 'info',
});

if (only !== 'host') await build({
  entryPoints: ['plugin-ui/src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outfile: 'plugin-ui/index.js',
  legalComments: 'none',
  logLevel: 'info',
});

if (only !== 'host') await build({
  entryPoints: ['plugin-ui/src/client.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  outfile: 'plugin-ui/client.js',
  legalComments: 'none',
  logLevel: 'info',
});
