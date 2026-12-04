import { DEFAULT_VALUES } from '@lexjab/sim';
import type { ConstantValues } from '@lexjab/sim';

const KEY = 'lexjab-sim/values/v1';

/** Current constants survive a page reload. Storage may be unavailable; then defaults are used. */
export function loadValues(): ConstantValues {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      // Keep only known keys: values saved by older versions may hold removed constants (SM-2, 04.12).
      const saved = JSON.parse(raw) as Record<string, unknown>;
      const known = Object.fromEntries(Object.entries(saved).filter(([k]) => k in DEFAULT_VALUES));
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
