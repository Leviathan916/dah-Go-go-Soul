// 用 esbuild 把 UI 演示打成单个浏览器脚本：node scripts/build-demo.mjs
import { build } from 'esbuild';
await build({
  entryPoints: ['packages/go-board-ui/demo/main.ts'],
  bundle: true, format: 'iife', platform: 'browser', target: 'es2020',
  outfile: 'packages/go-board-ui/demo/dist/demo.js', logLevel: 'info',
  tsconfig: 'tsconfig.json',
});
