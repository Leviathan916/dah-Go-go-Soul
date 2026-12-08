/** 把训练出的 profile JSON 生成可被 evaluator 打包的 TS 常量。 */
import fs from 'node:fs/promises';
const input = process.env.CALIBRATION_OUT ?? 'reports/strength-calibration-v2.json';
const out = process.env.PROFILE_TS ?? 'packages/evaluator/src/default-strength-profile.ts';
const profile = JSON.parse(await fs.readFile(input, 'utf8')) as Record<string, unknown>;
const body = `import type { StrengthCalibrationProfile } from './types';\n\n/** 由 scripts/train-strength-model.ts 生成；不要手改。 */\nexport const DEFAULT_STRENGTH_PROFILE = ${JSON.stringify(profile, null, 2)} as StrengthCalibrationProfile;\n`;
await fs.writeFile(out, body, 'utf8');
console.log(`写入 ${out}（样本 ${String(profile.sampleCount)}，model=${profile.model ? 'yes' : 'no'}）`);
