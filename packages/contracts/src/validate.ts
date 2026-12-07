import { validateArgs, type Schema } from '@dsh-go/go-coach-bridge';

export interface ContractValidation {
  ok: boolean;
  errors: string[];
}

/** 用现有轻量校验器验证契约；不新增依赖 */
export function validateContract(schema: Schema, value: unknown, name = '$'): ContractValidation {
  const errors = validateArgs(schema, value, name);
  return { ok: errors.length === 0, errors };
}
