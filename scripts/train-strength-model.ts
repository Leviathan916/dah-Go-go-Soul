/**
 * 用真实对局库的原始校准样本训练棋力回归权重。
 *
 * 输入：CALIBRATION_SAMPLES=/path/a.json,/path/b.json（每个文件是 CalibrationSample[]）
 * 输出：CALIBRATION_OUT（默认 reports/strength-calibration-v2.json）
 *
 * 不伪造样本；少于 MIN_CALIBRATION_SAMPLES 时直接失败。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { calibrateStrengthProfile, type CalibrationSample } from '@gosoul/evaluator';

const input = process.env.CALIBRATION_SAMPLES;
if (!input) {
  console.error('请设置 CALIBRATION_SAMPLES（逗号分隔的 JSON 文件）');
  process.exit(2);
}
const out = process.env.CALIBRATION_OUT ?? 'reports/strength-calibration-v2.json';
const minSamples = Number(process.env.MIN_CALIBRATION_SAMPLES ?? 30);
const files = input.split(',').map((s) => s.trim()).filter(Boolean);
const samples: CalibrationSample[] = [];
for (const file of files) {
  const list = JSON.parse(await fs.readFile(file, 'utf8')) as CalibrationSample[];
  if (!Array.isArray(list)) throw new Error(`${file} 不是样本数组`);
  samples.push(...list);
}
const profile = calibrateStrengthProfile(process.env.CORPUS_NAME ?? path.basename(path.dirname(files[0]!)), samples, Date.now(), minSamples);
await fs.mkdir(path.dirname(out), { recursive: true });
await fs.writeFile(out, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
const m = profile.model;
console.log(`训练完成：${samples.length} 个样本 -> ${out}`);
console.log(`桶：${profile.buckets.map((b) => `${b.rankRange}:${b.maxAvgScoreLoss.toFixed(2)}/${b.minGoodRate.toFixed(2)}(n=${b.sampleCount})`).join(' ')}`);
if (m) console.log(`回归：MAE ${m.validation.mae.toFixed(2)} 级，±1级 ${(m.validation.withinOne * 100).toFixed(1)}%，权重 ${m.weights.map((w) => w.toFixed(3)).join(',')}`);
else console.log('回归：样本缺少 top1Rate，未训练');
