import { DEFAULT_VALUES, LEARNER_METHODS } from '@lexjab/sim';
import type { ConstantKey, ConstantValues } from '@lexjab/sim';

export function valueText(v: ConstantValues[ConstantKey]): string {
  if (typeof v === 'number') return String(v).replace('.', ',');
  // The only string constant is the learner method: show its Ukrainian name.
  return LEARNER_METHODS.find((m) => m.id === v)?.label ?? String(v);
}

export function isChanged(key: ConstantKey, values: ConstantValues): boolean {
  return valueText(values[key]) !== valueText(DEFAULT_VALUES[key]);
}
