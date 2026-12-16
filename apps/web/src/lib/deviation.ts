import { DEFAULT_VALUES, REGISTRY, isRelevant } from '@lexjab/sim';
import type { ConstantKey, ConstantValues } from '@lexjab/sim';

export function valueText(v: ConstantValues[ConstantKey]): string {
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (Array.isArray(v)) return v.join(', ');
  // String constants are choices: show the Ukrainian name from the registry options.
  for (const d of REGISTRY) {
    if (d.kind !== 'choice' && d.kind !== 'method') continue;
    const o = (d.options as readonly { id: string; label: string }[]).find((x) => x.id === v);
    if (o) return o.label;
  }
  return String(v);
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
