import { BUTTON_MAP_OPTIONS, DEFAULT_VALUES, LEARNER_METHODS, REGISTRY, ROUND_MODE_OPTIONS, SPLIT_OPTIONS, isRelevant } from '@lexjab/sim';
import type { ConstantKey, ConstantValues } from '@lexjab/sim';

export function valueText(v: ConstantValues[ConstantKey]): string {
  if (typeof v === 'number') return String(v).replace('.', ',');
  // String constants are choices (learner method, success split, buttons, round): show their Ukrainian names.
  return [...LEARNER_METHODS, ...SPLIT_OPTIONS, ...BUTTON_MAP_OPTIONS, ...ROUND_MODE_OPTIONS].find((m) => m.id === v)?.label ?? String(v);
}

export function isChanged(key: ConstantKey, values: ConstantValues): boolean {
  return valueText(values[key]) !== valueText(DEFAULT_VALUES[key]);
}

/** Constants that differ from the norm (spec defaults); parameters of other learner models are skipped. */
export function deviations(values: ConstantValues): { label: string; value: string; norm: string }[] {
  return REGISTRY.filter((d) => isRelevant(d, values) && isChanged(d.key, values)).map((d) => ({
    label: d.label,
    value: valueText(values[d.key]),
    norm: valueText(DEFAULT_VALUES[d.key]),
  }));
}
