// Deck series (TZ-05 §12, TZ-02 §6): RUNS runs of the deadline deck for each R-learner profile, seeds BASE_SEED, BASE_SEED + 1, …
// Optionally the same series under the rules of algorithm 0.7.0, to compare (decision 15.12).
import { ALGORITHM_VERSION } from '@lexjab/core';
import { R_PROFILES } from './memory.ts';
import { RULES_0_7_0, validateValues } from './registry.ts';
import type { ConstantValues } from './registry.ts';
import { RunError, runDeck } from './run.ts';
import { SIM_VERSION } from './version.ts';

export type RProfileId = keyof typeof R_PROFILES;

export const R_PROFILE_IDS: readonly RProfileId[] = ['strong', 'average', 'weak', 'veryWeak'];

/** Which rules a series runs under: the constants as they are, or with the 15.12 switches as in 0.7.0. */
export type SeriesRules = 'current' | 'v070';

/** Mean and the value guaranteed in PERCENTILE % of runs (TZ-02 §6, nearest rank). */
export interface SeriesStat {
  readonly mean: number;
  readonly guaranteed: number;
}

export interface SeriesProfileResult {
  readonly profile: RProfileId;
  readonly label: string;
  /** Share of truly ready units: the R-learner's memory at the check moment (TZ-05 §10). */
  readonly trueReady: SeriesStat;
  /** Share of ready units by the planner. */
  readonly plannerReady: SeriesStat;
  /** Tests per unit. */
  readonly testsPerUnit: SeriesStat;
  /** Runs where the planner reached the deck goal. */
  readonly goalRuns: number;
  /** Introduced units with no test on the last lesson day; null if every run stopped earlier. */
  readonly controlMissed: SeriesStat | null;
}

export interface SeriesResult {
  readonly algorithmVersion: string;
  readonly simVersion: string;
  readonly rules: SeriesRules;
  /** Effective constants of the series (with the 0.7.0 switches for `v070`); the learner parameters are replaced by each profile. */
  readonly values: ConstantValues;
  readonly runs: number;
  readonly baseSeed: number;
  readonly percentile: number;
  readonly profiles: readonly SeriesProfileResult[];
}

/**
 * Value at rank ⌈P / 100 × n⌉ of the series sorted from best to worst (TZ-02 §6):
 * not worse than it in P % of runs.
 */
export function guaranteed(values: readonly number[], percentile: number, higherIsBetter: boolean): number {
  if (values.length === 0) throw new RunError('Series has no values');
  const sorted = [...values].sort((a, b) => (higherIsBetter ? b - a : a - b));
  const rank = Math.max(1, Math.ceil((percentile / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

function stat(values: readonly number[], percentile: number, higherIsBetter: boolean): SeriesStat {
  return { mean: values.reduce((a, x) => a + x, 0) / values.length, guaranteed: guaranteed(values, percentile, higherIsBetter) };
}

/** Constants of one profile: the R-learner with the profile's numbers, everything else from `values`. */
export function profileValues(values: ConstantValues, profile: RProfileId, rules: SeriesRules): ConstantValues {
  const p = R_PROFILES[profile];
  return {
    ...values,
    ...(rules === 'v070' ? RULES_0_7_0 : {}),
    RUN_MODE: 'deck',
    LEARNER_METHOD: 'rLearner',
    MEM_P_FIRST: p.pFirst,
    MEM_S_MULT: p.sMult,
    MEM_SHARE5: p.share5,
  };
}

/** Runs the series; `onProgress(done, total)` is called after every run. */
export function runDeckSeries(
  values: ConstantValues,
  rules: SeriesRules = 'current',
  onProgress?: (done: number, total: number) => void,
): SeriesResult {
  const errors = validateValues(values);
  if (errors.length > 0) throw new RunError(errors.join('; '));
  const total = values.RUNS * R_PROFILE_IDS.length;
  let done = 0;
  const profiles = R_PROFILE_IDS.map((profile) => {
    const pv = profileValues(values, profile, rules);
    const trueReady: number[] = [];
    const plannerReady: number[] = [];
    const tests: number[] = [];
    const missed: number[] = [];
    let goalRuns = 0;
    for (let i = 0; i < values.RUNS; i++) {
      const r = runDeck(pv, values.BASE_SEED + i);
      const n = r.report.units.length;
      trueReady.push((r.trueReadiness?.readyCount ?? 0) / n);
      plannerReady.push(r.report.readyShare);
      tests.push(r.journal.filter((e) => e.type === 'test').length / n);
      if (r.controlMissed !== null) missed.push(r.controlMissed);
      if (r.goalReached !== null) goalRuns++;
      onProgress?.(++done, total);
    }
    return {
      profile,
      label: R_PROFILES[profile].label,
      trueReady: stat(trueReady, values.PERCENTILE, true),
      plannerReady: stat(plannerReady, values.PERCENTILE, true),
      testsPerUnit: stat(tests, values.PERCENTILE, false),
      goalRuns,
      controlMissed: missed.length > 0 ? stat(missed, values.PERCENTILE, false) : null,
    };
  });
  return {
    algorithmVersion: ALGORITHM_VERSION,
    simVersion: SIM_VERSION,
    rules,
    values: rules === 'v070' ? { ...values, ...RULES_0_7_0 } : { ...values },
    runs: values.RUNS,
    baseSeed: values.BASE_SEED,
    percentile: values.PERCENTILE,
    profiles,
  };
}
