import type { CalibrationSample } from './types';

export interface StrengthModelFeatures {
  avgScoreLoss: number;
  goodRate: number;
  top1Rate: number;
  avgWinrateLoss: number;
  blunderRate: number;
  mistakeRate: number;
  inaccuracyRate: number;
  bestRate: number;
  avgComplexity: number;
  avgPrecisionPressure: number;
  avgTacticalVolatility: number;
}

export interface StrengthCalibrationModel {
  version: 1;
  featureNames: Array<keyof StrengthModelFeatures>;
  weights: number[];
  bias: number;
  mean: number[];
  scale: number[];
  validation: {
    method: '5-fold';
    sampleCount: number;
    mae: number;
    withinOne: number;
  };
}

export function featuresOf(sample: CalibrationSample): StrengthModelFeatures {
  return {
    avgScoreLoss: sample.avgScoreLoss,
    goodRate: sample.goodRate,
    top1Rate: sample.top1Rate ?? 0,
    avgWinrateLoss: sample.avgWinrateLoss ?? 0,
    blunderRate: sample.blunderRate ?? 0,
    mistakeRate: sample.mistakeRate ?? 0,
    inaccuracyRate: sample.inaccuracyRate ?? 0,
    bestRate: sample.bestRate ?? 0,
    avgComplexity: sample.avgComplexity ?? 0,
    avgPrecisionPressure: sample.avgPrecisionPressure ?? 0,
    avgTacticalVolatility: sample.avgTacticalVolatility ?? 0,
  };
}

function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    if (Math.abs(m[pivot]![col]!) < 1e-12) continue;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    const div = m[col]![col]!;
    for (let c = col; c <= n; c++) m[col]![c] = m[col]![c]! / div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r]![col]!;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) m[r]![c] = m[r]![c]! - factor * m[col]![c]!;
    }
  }
  return m.map((row) => row[n]!);
}

function fit(targets: number[], rows: number[][], lambda = 1): { weights: number[]; bias: number } {
  const n = rows.length;
  const d = rows[0]?.length ?? 0;
  const bias = targets.reduce((s, y) => s + y, 0) / Math.max(1, n);
  // Features are already standardized to mean ~0; ridge only penalizes weights.
  const x = rows;
  const y = targets.map((t) => t - bias);
  const xtx = Array.from({ length: d }, () => Array<number>(d).fill(0));
  const xty = Array<number>(d).fill(0);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < d; a++) {
      xty[a] += x[i]![a]! * y[i]!;
      for (let b = 0; b < d; b++) xtx[a]![b] += x[i]![a]! * x[i]![b]!;
    }
  }
  for (let a = 0; a < d; a++) xtx[a]![a] += lambda;
  const weights = solve(xtx, xty);
  return { weights, bias };
}

function predict(model: StrengthCalibrationModel, features: StrengthModelFeatures): number {
  let y = model.bias;
  model.featureNames.forEach((name, i) => {
    y += model.weights[i]! * ((features[name] - model.mean[i]!) / (model.scale[i]! || 1));
  });
  return y;
}

export function trainStrengthModel(
  samples: CalibrationSample[],
  rankOf: (rank: string) => number,
): StrengthCalibrationModel | undefined {
  const valid = samples.filter((s) => Number.isFinite(s.avgScoreLoss) && s.effectiveMoves >= 30);
  if (valid.length < 20) return undefined;
  const features = valid.map(featuresOf);
  const names: Array<keyof StrengthModelFeatures> = ['avgScoreLoss', 'goodRate', 'top1Rate', 'avgWinrateLoss', 'blunderRate', 'mistakeRate', 'inaccuracyRate', 'bestRate', 'avgComplexity', 'avgPrecisionPressure', 'avgTacticalVolatility'];
  const raw = features.map((f) => names.map((n) => f[n]));
  const mean = names.map((_, i) => raw.reduce((s, r) => s + r[i]!, 0) / raw.length);
  const scale = names.map((_, i) => {
    const variance = raw.reduce((s, r) => s + (r[i]! - mean[i]!) ** 2, 0) / raw.length;
    return Math.sqrt(variance) || 1;
  });
  const normalized = raw.map((r) => r.map((v, i) => (v - mean[i]!) / scale[i]!));
  const targets = valid.map((s) => rankOf(s.actualRank));

  // deterministic 5-fold cross validation for a traceable validation metric
  const fold = valid.length >= 50 ? 5 : 3;
  const errors: number[] = [];
  let within = 0;
  for (let k = 0; k < fold; k++) {
    const trainRows: number[][] = [], trainY: number[] = [];
    const testRows: number[][] = [], testY: number[] = [];
    normalized.forEach((row, i) => {
      if (i % fold === k) { testRows.push(row); testY.push(targets[i]!); }
      else { trainRows.push(row); trainY.push(targets[i]!); }
    });
    if (trainRows.length < 5 || testRows.length === 0) continue;
    const tmp = fit(trainY, trainRows);
    testRows.forEach((row, i) => {
      const y = tmp.weights.reduce((s, w, j) => s + w * row[j]!, tmp.bias);
      const err = Math.abs(y - testY[i]!);
      errors.push(err);
      if (err <= 1) within++;
    });
  }
  if (errors.length === 0) return undefined;
  const model: StrengthCalibrationModel = {
    version: 1,
    featureNames: names,
    weights: [],
    bias: 0,
    mean,
    scale,
    validation: {
      method: '5-fold',
      sampleCount: valid.length,
      mae: errors.reduce((s, e) => s + e, 0) / errors.length,
      withinOne: within / errors.length,
    },
  };
  const full = fit(targets, normalized);
  model.weights = full.weights;
  model.bias = full.bias;
  return model;
}

export function isStrengthModelReliable(model: StrengthCalibrationModel | undefined): boolean {
  return !!model && model.validation.sampleCount >= 50 && model.validation.mae <= 1.5 && model.validation.withinOne >= 0.6;
}

export function predictRankOrdinal(model: StrengthCalibrationModel, sample: CalibrationSample): number {
  return predict(model, featuresOf(sample));
}
