/** 工具参数的 JSON Schema 子集校验（LLM 给的参数不可信，必须校验后再执行） */
export interface Schema {
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: unknown[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
}

/** 返回错误列表；空数组表示通过 */
export function validateArgs(schema: Schema, value: unknown, path = '$'): string[] {
  const errs: string[] = [];
  const t = schema.type;
  const fail = (m: string) => errs.push(`${path}: ${m}`);
  if (t === 'string') {
    if (typeof value !== 'string') return [`${path}: 应为字符串`];
    if (schema.minLength !== undefined && value.length < schema.minLength) fail(`长度不能小于 ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) fail(`长度不能大于 ${schema.maxLength}`);
  } else if (t === 'number' || t === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return [`${path}: 应为数字`];
    if (t === 'integer' && !Number.isInteger(value)) fail('应为整数');
    if (schema.minimum !== undefined && value < schema.minimum) fail(`不能小于 ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) fail(`不能大于 ${schema.maximum}`);
  } else if (t === 'boolean') {
    if (typeof value !== 'boolean') return [`${path}: 应为布尔值`];
  } else if (t === 'array') {
    if (!Array.isArray(value)) return [`${path}: 应为数组`];
    if (schema.minItems !== undefined && value.length < schema.minItems) fail(`至少 ${schema.minItems} 项`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) fail(`至多 ${schema.maxItems} 项`);
    if (schema.items) value.forEach((v, i) => errs.push(...validateArgs(schema.items!, v, `${path}[${i}]`)));
  } else if (t === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${path}: 应为对象`];
    const obj = value as Record<string, unknown>;
    for (const k of schema.required ?? []) if (obj[k] === undefined) fail(`缺少必填字段 ${k}`);
    for (const [k, v] of Object.entries(obj)) {
      const sub = schema.properties?.[k];
      if (v === undefined) continue;
      if (sub) errs.push(...validateArgs(sub, v, `${path}.${k}`));
      else if (schema.additionalProperties === false) fail(`未知字段 ${k}`);
    }
  }
  if (schema.enum && !schema.enum.includes(value)) fail(`取值必须是 ${schema.enum.join(' | ')}`);
  return errs;
}
