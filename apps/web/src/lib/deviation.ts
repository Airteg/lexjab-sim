import { BUTTON_MAP_OPTIONS, DEFAULT_VALUES, LEARNER_METHODS, ROUND_MODE_OPTIONS, SPLIT_OPTIONS } from '@lexjab/sim';
import type { ConstantKey, ConstantValues } from '@lexjab/sim';

export function valueText(v: ConstantValues[ConstantKey]): string {
  if (typeof v === 'number') return String(v).replace('.', ',');
  // String constants are choices (learner method, success split, buttons, round): show their Ukrainian names.
  return [...LEARNER_METHODS, ...SPLIT_OPTIONS, ...BUTTON_MAP_OPTIONS, ...ROUND_MODE_OPTIONS].find((m) => m.id === v)?.label ?? String(v);
}

export function isChanged(key: ConstantKey, values: ConstantValues): boolean {
  return valueText(values[key]) !== valueText(DEFAULT_VALUES[key]);
}
