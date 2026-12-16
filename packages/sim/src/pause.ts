// Experiment «Перерва бази» (TZ-07): the global base stops for P days from day S, then goes on as usual.
// Each (S, P) is compared with the control run (P = 0) of the same seed, in calendar and in active days (TZ-07 §4).
import { ALGORITHM_VERSION, isDue } from '@lexjab/core';
import type { Base } from '@lexjab/core';
import { runBase } from './baseRun.ts';
import type { DayReport } from './baseRun.ts';
import { R_PROFILES } from './memory.ts';
import { validateValues } from './registry.ts';
import type { ConstantValues } from './registry.ts';
import { RunError } from './run.ts';
import type { JournalEvent } from './run.ts';
import { R_PROFILE_IDS, profileValues } from './series.ts';
import type { RProfileId } from './series.ts';
import { SIM_VERSION } from './version.ts';

/** One value of a metric in one run (TZ-07 §5.1): a number, out of the year, did not happen, not applicable. */
export type Cell = number | 'out' | 'none' | 'na';

/** A metric over the runs (TZ-07 §5.1). */
export interface Agg {
  /** Mean over the runs with a number; null if there are none. */
  readonly mean: number | null;
  /** Value not worse than which came out in PERCENTILE % of runs; 'none' counts as the worst value. */
  readonly guaranteed: number | 'none' | 'out' | null;
  /** Runs where the awaited event did not happen by the end of the year. */
  readonly none: number;
  /** Runs where the metric does not apply. */
  readonly na: number;
  /** The point is out of the year for this (S, P). */
  readonly out: boolean;
}

/** Points of metrics 5 and 6: days after the return, or the last day of the run. */
export type PointId = 'r0' | 'r30' | 'r60' | 'end';

export interface MedianPoint {
  /** Median S of all tested units / of units tested before S. */
  readonly all: Agg;
  readonly b: Agg;
  /** Variant minus control: calendar (same day) and active (control day − P). */
  readonly allCal: Agg;
  readonly allAct: Agg;
  readonly bCal: Agg;
  readonly bAct: Agg;
}

export interface PauseMetrics {
  /** 1: share of «3»/«5» among first tests in R … R + 6; units tested; control share in S … S + 6. */
  readonly m1Share: Agg;
  readonly m1Tested: Agg;
  readonly m1Control: Agg;
  /** 2: earlier tested units out of a round at S that got «1» on the first test after the return. */
  readonly m2Count: Agg;
  readonly m2Share: Agg;
  /** 3: due units out of a round on the morning of R; units in a round at the start of S. */
  readonly m3Backlog: Agg;
  readonly m3Rounds: Agg;
  /** 4: days from R until overdue ≤ control after as many active days. */
  readonly m4Days: Agg;
  /** 5: median S at R, R + 30, R + 60 and the last day. */
  readonly m5: Readonly<Record<PointId, MedianPoint>>;
  /** 6: mastered lag (control − variant) at R + 30, R + 60 and the last day. */
  readonly m6: Readonly<Record<Exclude<PointId, 'r0'>, { readonly cal: Agg; readonly act: Agg }>>;
  /** 7: days from R to the first new unit introduced. */
  readonly m7Days: Agg;
  /** 8: extra tests on earlier tested units in the first 30 / 60 active days after the return. */
  readonly m8k30: Agg;
  readonly m8k60: Agg;
}

/** Mean over the runs of a daily series; null where no run has a value. */
export type Series = readonly (number | null)[];

export interface PauseCell {
  readonly start: number;
  readonly length: number;
  /** Return day R = S + P. */
  readonly ret: number;
  readonly metrics: PauseMetrics;
  /** Days S … last day: mean over the runs. */
  readonly series: { readonly medAll: Series; readonly medB: Series; readonly mastered: Series; readonly overdue: Series };
}

export interface PauseProfileResult {
  readonly profile: RProfileId;
  readonly label: string;
  readonly cells: readonly PauseCell[];
  /** Control run, days 0 … last day; medB by start day S from S on. */
  readonly control: {
    readonly medAll: Series;
    readonly mastered: Series;
    readonly overdue: Series;
    readonly medB: Readonly<Record<string, Series>>;
  };
}

export interface PauseExperimentResult {
  readonly algorithmVersion: string;
  readonly simVersion: string;
  readonly values: ConstantValues;
  readonly runs: number;
  readonly baseSeed: number;
  readonly percentile: number;
  readonly starts: readonly number[];
  /** Lengths with 0 (control) always included, ascending. */
  readonly lengths: readonly number[];
  readonly profiles: readonly PauseProfileResult[];
}

/** One run with what the metrics need. */
interface Trace {
  readonly days: readonly DayReport[];
  readonly journal: readonly JournalEvent[];
  /** Base at the start of day S, for each traced S. */
  readonly snap: Map<number, Base>;
  readonly medAll: Float64Array;
  /** Median S of the units tested before S, by S, days ≥ S. */
  readonly medB: Map<number, Float64Array>;
}

const med = (xs: Float64Array, n: number): number => {
  if (n === 0) return Number.NaN;
  const a = xs.subarray(0, n).sort();
  return n % 2 === 1 ? (a[(n - 1) / 2] as number) : ((a[n / 2 - 1] as number) + (a[n / 2] as number)) / 2;
};

function trace(values: ConstantValues, seed: number, starts: readonly number[], fromDay: number, pause?: { start: number; length: number }): Trace {
  const n = values.BASE_DAYS;
  const snap = new Map<number, Base>();
  const groups = new Map<number, Set<string>>();
  const medAll = new Float64Array(n).fill(Number.NaN);
  const medB = new Map(starts.map((s) => [s, new Float64Array(n).fill(Number.NaN)]));
  const buf = new Float64Array(values.BASE_SIZE);
  const bufB = new Float64Array(values.BASE_SIZE);
  const run = runBase(values, seed, {
    ...(pause ? { pause } : {}),
    onDayStart: (day, base) => {
      if (!medB.has(day)) return;
      snap.set(day, base);
      groups.set(day, new Set(base.units.filter((u) => u.tests > 0).map((u) => u.itemId)));
    },
    onDayEnd: (day, base) => {
      if (day < fromDay) return;
      let k = 0;
      for (const u of base.units) if (u.tests > 0 && u.fsrs.s !== null) buf[k++] = u.fsrs.s;
      medAll[day] = med(buf, k);
      for (const [s, arr] of medB) {
        const g = groups.get(s);
        if (g === undefined || day < s) continue;
        let m = 0;
        for (const u of base.units) if (g.has(u.itemId) && u.fsrs.s !== null) bufB[m++] = u.fsrs.s;
        arr[day] = med(bufB, m);
      }
    },
  });
  return { days: run.days, journal: run.journal, snap, medAll, medB };
}

/** First test of each unit in days from … to (inclusive), journal order. */
function firstTests(journal: readonly JournalEvent[], from: number, to: number): Map<string, JournalEvent> {
  const m = new Map<string, JournalEvent>();
  for (const e of journal) if (e.type === 'test' && e.day >= from && e.day <= to && !m.has(e.itemId)) m.set(e.itemId, e);
  return m;
}

function testsOn(journal: readonly JournalEvent[], group: Set<string>, from: number, to: number): number {
  let n = 0;
  for (const e of journal) if (e.type === 'test' && e.day >= from && e.day <= to && group.has(e.itemId)) n++;
  return n;
}

type RunCells = {
  m1Share: Cell; m1Tested: Cell; m1Control: Cell; m2Count: Cell; m2Share: Cell; m3Backlog: Cell; m3Rounds: Cell; m4Days: Cell;
  m5: Record<PointId, Record<keyof MedianPoint, Cell>>;
  m6: Record<Exclude<PointId, 'r0'>, { cal: Cell; act: Cell }>;
  m7Days: Cell; m8k30: Cell; m8k60: Cell;
};

const POINTS: readonly PointId[] = ['r0', 'r30', 'r60', 'end'];
const num = (x: number): Cell => (Number.isNaN(x) ? 'na' : x);

/** Metrics of one (S, P) in one run (TZ-07 §5). */
function cells(s: number, p: number, control: Trace, variant: Trace, last: number): RunCells {
  const r = s + p;
  const snap = variant.snap.get(s) as Base;
  const tested = new Set(snap.units.filter((u) => u.tests > 0).map((u) => u.itemId));

  // 1. First tests in R … R + 6 vs control S … S + 6 (active days).
  let m1Share: Cell = 'out';
  let m1Tested: Cell = 'out';
  let m1Control: Cell = 'out';
  if (r + 6 <= last) {
    const share = (t: Map<string, JournalEvent>): Cell => (t.size === 0 ? 'na' : [...t.values()].filter((e) => e.button !== 1).length / t.size);
    const v = firstTests(variant.journal, r, r + 6);
    m1Share = share(v);
    m1Tested = v.size;
    m1Control = share(firstTests(control.journal, s, s + 6));
  }

  // 2. Earlier tested units out of a round at S: «1» on the first test after the return.
  const outRound = new Set(snap.units.filter((u) => u.tests > 0 && !u.inRound).map((u) => u.itemId));
  const after = firstTests(variant.journal, r, last);
  let denom = 0;
  let ones = 0;
  for (const id of outRound) {
    const e = after.get(id);
    if (e === undefined) continue;
    denom++;
    if (e.button === 1) ones++;
  }

  // 3. Backlog on the morning of R: the state did not change during the pause.
  const backlog = snap.units.filter((u) => u.introduced !== null && !u.inRound && isDue(u, r)).length;
  const rounds = snap.units.filter((u) => u.introduced !== null && u.inRound).length;

  // 4. Days until overdue at the end of a day ≤ control after as many active days.
  let m4: Cell = 'none';
  for (let k = 0; r + k <= last; k++) {
    if ((variant.days[r + k] as DayReport).overdue <= (control.days[s + k] as DayReport).overdue) {
      m4 = k;
      break;
    }
  }

  // 5, 6. Points R, R + 30, R + 60, last day.
  const pointDay: Record<PointId, number> = { r0: r, r30: r + 30, r60: r + 60, end: last };
  const cb = control.medB.get(s) as Float64Array;
  const vb = variant.medB.get(s) as Float64Array;
  const m5 = {} as RunCells['m5'];
  const m6 = {} as RunCells['m6'];
  for (const id of POINTS) {
    const d = pointDay[id];
    if (d > last) {
      m5[id] = { all: 'out', b: 'out', allCal: 'out', allAct: 'out', bCal: 'out', bAct: 'out' };
      if (id !== 'r0') m6[id] = { cal: 'out', act: 'out' };
      continue;
    }
    const a = variant.medAll[d] as number;
    const b = vb[d] as number;
    m5[id] = {
      all: num(a),
      b: num(b),
      allCal: num(a - (control.medAll[d] as number)),
      allAct: num(a - (control.medAll[d - p] as number)),
      bCal: num(b - (cb[d] as number)),
      bAct: num(b - (cb[d - p] as number)),
    };
    if (id !== 'r0') {
      const vm = (variant.days[d] as DayReport).mastered;
      m6[id] = { cal: (control.days[d] as DayReport).mastered - vm, act: (control.days[d - p] as DayReport).mastered - vm };
    }
  }

  // 7. New units again: none left on the morning of R, or the first introduction from R on.
  let m7: Cell;
  if (snap.units.every((u) => u.introduced !== null)) m7 = 'na';
  else {
    const e = variant.journal.find((x) => x.type === 'intro' && x.day >= r);
    m7 = e === undefined ? 'none' : e.day - r;
  }

  // 8. Extra tests on earlier tested units, 30 and 60 active days.
  const m8 = (k: number): Cell => (r + k - 1 > last ? 'out' : testsOn(variant.journal, tested, r, r + k - 1) - testsOn(control.journal, tested, s, s + k - 1));

  return {
    m1Share, m1Tested, m1Control,
    m2Count: outRound.size === 0 ? 'na' : ones,
    m2Share: denom === 0 ? 'na' : ones / denom,
    m3Backlog: backlog, m3Rounds: rounds, m4Days: m4, m5, m6, m7Days: m7, m8k30: m8(30), m8k60: m8(60),
  };
}

/** Aggregates a metric over the runs (TZ-07 §5.1, TZ-02 §6). */
export function aggregate(xs: readonly Cell[], higherIsBetter: boolean, percentile: number): Agg {
  if (xs.length > 0 && xs.every((x) => x === 'out')) return { mean: null, guaranteed: 'out', none: 0, na: 0, out: true };
  const nums = xs.filter((x): x is number => typeof x === 'number');
  const none = xs.filter((x) => x === 'none').length;
  const na = xs.filter((x) => x === 'na').length;
  const mean = nums.length > 0 ? nums.reduce((a, x) => a + x, 0) / nums.length : null;
  const ranked: (number | 'none')[] = [...nums].sort((a, b) => (higherIsBetter ? b - a : a - b));
  for (let i = 0; i < none; i++) ranked.push('none');
  const guaranteed = ranked.length === 0 ? null : (ranked[Math.max(1, Math.ceil((percentile / 100) * ranked.length)) - 1] as number | 'none');
  return { mean, guaranteed, none, na, out: false };
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** Running mean of a daily series over the runs, days from … to; runs are not kept in memory. */
class MeanSeries {
  private readonly from: number;
  private readonly sum: Float64Array;
  private readonly count: Uint32Array;
  constructor(from: number, to: number) {
    this.from = from;
    this.sum = new Float64Array(to - from + 1);
    this.count = new Uint32Array(to - from + 1);
  }
  add(a: ArrayLike<number>): void {
    for (let i = 0; i < this.sum.length; i++) {
      const x = a[this.from + i] as number;
      if (!Number.isNaN(x)) {
        this.sum[i] = (this.sum[i] as number) + x;
        this.count[i] = (this.count[i] as number) + 1;
      }
    }
  }
  result(): Series {
    return Array.from(this.sum, (x, i) => ((this.count[i] as number) === 0 ? null : round4(x / (this.count[i] as number))));
  }
}

const daysOf = (t: Trace, f: (d: DayReport) => number) => t.days.map(f);

/** Start days and lengths of the experiment; 0 is always a length (the control). Throws if a return day is out of the run. */
export function pausePlan(values: ConstantValues): { starts: number[]; lengths: number[] } {
  const errors = validateValues(values);
  if (errors.length > 0) throw new RunError(errors.join('; '));
  const starts = [...values.PAUSE_STARTS].sort((a, b) => a - b);
  const lengths = [...new Set([0, ...values.PAUSE_LENGTHS])].sort((a, b) => a - b);
  const last = values.BASE_DAYS - 1;
  const bad = starts.flatMap((s) => lengths.filter((p) => s + p > last).map((p) => `${s} + ${p}`));
  if (bad.length > 0) throw new RunError(`Перерва бази: день повернення пізніше дня ${last} (${bad.join(', ')})`);
  return { starts, lengths };
}

/** Runs of one profile per seed: the control and every (S, P > 0). */
export function pauseRunsPerSeed(values: ConstantValues): number {
  const { starts, lengths } = pausePlan(values);
  return 1 + starts.length * (lengths.length - 1);
}

/** The experiment for one R-learner profile (one worker on the site). `onRun` is called after every base run. */
export function runPauseProfile(values: ConstantValues, profile: RProfileId, onRun?: () => void): PauseProfileResult {
  const { starts, lengths } = pausePlan(values);
  const pv: ConstantValues = { ...profileValues(values, profile, 'current'), RUN_MODE: 'base' };
  const last = values.BASE_DAYS - 1;
  const P = values.PERCENTILE;
  type Acc = { cells: RunCells[]; medAll: MeanSeries; medB: MeanSeries; mastered: MeanSeries; overdue: MeanSeries };
  const perCell = new Map<string, Acc>();
  const key = (s: number, p: number) => `${s}/${p}`;
  for (const s of starts) {
    for (const p of lengths) {
      perCell.set(key(s, p), { cells: [], medAll: new MeanSeries(s, last), medB: new MeanSeries(s, last), mastered: new MeanSeries(s, last), overdue: new MeanSeries(s, last) });
    }
  }
  const ctl = {
    medAll: new MeanSeries(0, last),
    mastered: new MeanSeries(0, last),
    overdue: new MeanSeries(0, last),
    medB: new Map(starts.map((s) => [s, new MeanSeries(0, last)])),
  };

  for (let i = 0; i < values.RUNS; i++) {
    const seed = values.BASE_SEED + i;
    const control = trace(pv, seed, starts, 0);
    ctl.medAll.add(control.medAll);
    ctl.mastered.add(daysOf(control, (d) => d.mastered));
    ctl.overdue.add(daysOf(control, (d) => d.overdue));
    for (const s of starts) ctl.medB.get(s)?.add(control.medB.get(s) as Float64Array);
    onRun?.();
    for (const s of starts) {
      for (const p of lengths) {
        let variant = control;
        if (p > 0) {
          variant = trace(pv, seed, [s], s, { start: s, length: p });
          onRun?.();
        }
        const c = perCell.get(key(s, p)) as Acc;
        c.cells.push(cells(s, p, control, variant, last));
        c.medAll.add(variant.medAll);
        c.medB.add(variant.medB.get(s) as Float64Array);
        c.mastered.add(daysOf(variant, (d) => d.mastered));
        c.overdue.add(daysOf(variant, (d) => d.overdue));
      }
    }
  }

  const agg = (xs: Cell[], higher: boolean) => aggregate(xs, higher, P);
  const result: PauseCell[] = [];
  for (const s of starts) {
    for (const p of lengths) {
      const acc = perCell.get(key(s, p)) as Acc;
      const cs = acc.cells;
      const pick = <K extends keyof RunCells>(k: K) => cs.map((c) => c[k] as Cell);
      const m5 = {} as Record<PointId, MedianPoint>;
      const m6 = {} as Record<Exclude<PointId, 'r0'>, { cal: Agg; act: Agg }>;
      for (const id of POINTS) {
        const f = (k: keyof MedianPoint) => agg(cs.map((c) => c.m5[id][k]), true);
        m5[id] = { all: f('all'), b: f('b'), allCal: f('allCal'), allAct: f('allAct'), bCal: f('bCal'), bAct: f('bAct') };
        if (id !== 'r0') m6[id] = { cal: agg(cs.map((c) => c.m6[id].cal), false), act: agg(cs.map((c) => c.m6[id].act), false) };
      }
      result.push({
        start: s,
        length: p,
        ret: s + p,
        metrics: {
          m1Share: agg(pick('m1Share'), true),
          m1Tested: agg(pick('m1Tested'), true),
          m1Control: agg(pick('m1Control'), true),
          m2Count: agg(pick('m2Count'), false),
          m2Share: agg(pick('m2Share'), false),
          m3Backlog: agg(pick('m3Backlog'), false),
          m3Rounds: agg(pick('m3Rounds'), false),
          m4Days: agg(pick('m4Days'), false),
          m5,
          m6,
          m7Days: agg(pick('m7Days'), false),
          m8k30: agg(pick('m8k30'), false),
          m8k60: agg(pick('m8k60'), false),
        },
        series: { medAll: acc.medAll.result(), medB: acc.medB.result(), mastered: acc.mastered.result(), overdue: acc.overdue.result() },
      });
    }
  }
  return {
    profile,
    label: R_PROFILES[profile].label,
    cells: result,
    control: {
      medAll: ctl.medAll.result(),
      mastered: ctl.mastered.result(),
      overdue: ctl.overdue.result(),
      medB: Object.fromEntries(starts.map((s) => [String(s), (ctl.medB.get(s) as MeanSeries).result()])),
    },
  };
}

/** Puts the profiles together (the site runs them in parallel workers). */
export function pauseExperimentResult(values: ConstantValues, profiles: readonly PauseProfileResult[]): PauseExperimentResult {
  const { starts, lengths } = pausePlan(values);
  return {
    algorithmVersion: ALGORITHM_VERSION,
    simVersion: SIM_VERSION,
    values: { ...values },
    runs: values.RUNS,
    baseSeed: values.BASE_SEED,
    percentile: values.PERCENTILE,
    starts,
    lengths,
    profiles: R_PROFILE_IDS.map((id) => profiles.find((p) => p.profile === id)).filter((p): p is PauseProfileResult => p !== undefined),
  };
}

/** The whole experiment in one thread (tests, scripts). */
export function runPauseExperiment(values: ConstantValues, onRun?: () => void): PauseExperimentResult {
  return pauseExperimentResult(values, R_PROFILE_IDS.map((id) => runPauseProfile(values, id, onRun)));
}
