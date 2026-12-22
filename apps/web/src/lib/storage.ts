import { DEFAULT_VALUES, REGISTRY } from '@lexjab/sim';
import type { ConstantValues } from '@lexjab/sim';

const KEY = 'lexjab-sim/values/v1';
/** Marks values saved since algorithm 0.9.0; not a constant, so loading drops it. */
const NORM_MARK = 'NORM_0_9_0';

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
      // Algorithm 0.8.0 changed the norm of STOP_AT_GOAL from «так» to «ні» (decision 15.12). Values saved before it
      // (no SAME_DAY_FSRS key yet) hold the old norm, not an experiment: drop it so the new norm applies.
      if (!('SAME_DAY_FSRS' in saved) && saved.STOP_AT_GOAL === 'yes') delete saved.STOP_AT_GOAL;
      // Algorithm 0.9.0 changed the norm of DEADLINE_DAYS from 21 to 14 (TZ-08 §11): 21 saved before it is the old norm too.
      if (!(NORM_MARK in saved) && saved.DEADLINE_DAYS === 21) delete saved.DEADLINE_DAYS;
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
    localStorage.setItem(KEY, JSON.stringify({ ...values, [NORM_MARK]: true }));
  } catch {
    // ignore
  }
}
