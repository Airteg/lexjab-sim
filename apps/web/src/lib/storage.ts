import { DEFAULT_VALUES, REGISTRY } from '@lexjab/sim';
import type { ConstantValues } from '@lexjab/sim';

const KEY = 'lexjab-sim/values/v1';

/** Current constants survive a page reload. Storage may be unavailable; then defaults are used. */
export function loadValues(): ConstantValues {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      // Keep only known keys: values saved by older versions may hold removed constants (SM-2, 04.12).
      const saved = JSON.parse(raw) as Record<string, unknown>;
      // Choice values removed from the options (e.g. «5» = Good, 08.12) fall back to the norm.
      const stale = (k: string, v: unknown) => {
        const def = REGISTRY.find((d) => d.key === k);
        if (def?.kind === 'choice') return !def.options.some((o) => o.id === v);
        if (def?.kind === 'intChoice') return !def.options.includes(v as number);
        return false;
      };
      const known = Object.fromEntries(Object.entries(saved).filter(([k, v]) => k in DEFAULT_VALUES && !stale(k, v)));
      return { ...DEFAULT_VALUES, ...(known as Partial<ConstantValues>) };
    }
  } catch {
    // ignore: private mode, quota, malformed JSON
  }
  return { ...DEFAULT_VALUES };
}

export function saveValues(values: ConstantValues): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(values));
  } catch {
    // ignore
  }
}
