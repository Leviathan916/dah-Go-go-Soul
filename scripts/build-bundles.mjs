// 构建 GoSoul 插件包：宿主（无 client）+ UI（含 client）
// 用法：node scripts/build-bundles.mjs
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const only = process.argv.includes('--host-only') ? 'host' : process.argv.includes('--ui-only') ? 'ui' : 'all';

// 发布的双插件已内联工作区依赖，禁止意外引入离线安装时需解析的依赖。
const targets = only === 'all' ? ['plugin-host', 'plugin-ui'] : [`plugin-${only}`];
for (const dir of targets) {
  const manifest = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const value = manifest[field];
    if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 0)) {
      throw new Error(`${dir}/package.json: ${field} must be empty for standalone offline installation`);
    }
  }
}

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
