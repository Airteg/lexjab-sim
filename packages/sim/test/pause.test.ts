import { describe, expect, it } from 'vitest';
import { ConditionsError, DEFAULT_VALUES, RunError, parseConditions, aggregate, pausePlan, pauseRunsPerSeed, profileValues, runBase, runPauseProfile, validateValues } from '../src/index.ts';
import type { Base } from '@lexjab/core';
import type { ConstantValues } from '../src/index.ts';

const small: ConstantValues = { ...DEFAULT_VALUES, BASE_SIZE: 12, BASE_DAYS: 40, PAUSE_STARTS: [6], PAUSE_LENGTHS: [3], RUNS: 3, BASE_SEED: 5 };
const base = (v: ConstantValues): ConstantValues => ({ ...profileValues(v, 'average', 'current'), RUN_MODE: 'base' });

describe('TZ-07 pause in the base run', () => {
  it('no lessons in the pause; identical to the control before it; lessons again on the return day', () => {
    const v = base(small);
    const control = runBase(v, 5);
    const paused = runBase(v, 5, { pause: { start: 6, length: 3 } });
    expect(paused.journal.filter((e) => e.day >= 6 && e.day <= 8)).toEqual([]);
    expect(paused.journal.some((e) => e.day === 9)).toBe(true);
    expect(paused.journal.filter((e) => e.day < 6)).toEqual(control.journal.filter((e) => e.day < 6));
    expect(paused.days.slice(6, 9).map((d) => d.tests)).toEqual([0, 0, 0]);
    // A pause of length 0 is the control itself.
    expect(runBase(v, 5, { pause: { start: 6, length: 0 } }).journal).toEqual(control.journal);
  });

  it('day hooks see every day, pause days included', () => {
    const seen: number[] = [];
    runBase(base(small), 5, { pause: { start: 6, length: 3 }, onDayStart: (d) => seen.push(d) });
    expect(seen).toEqual(Array.from({ length: 40 }, (_, i) => i));
  });
});

describe('TZ-07 §5.1 aggregation', () => {
  it('out, none as the worst value, na excluded', () => {
    expect(aggregate(['out', 'out'], true, 90)).toEqual({ mean: null, guaranteed: 'out', none: 0, na: 0, out: true });
    // 10 runs, lower is better: one «не сталося» is within the worst 10% → the guarantee is still a number.
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'none'] as const;
    expect(aggregate([...xs], false, 90)).toEqual({ mean: 5, guaranteed: 9, none: 1, na: 0, out: false });
    // Two «не сталося» of 10: rank 9 falls on one of them.
    expect(aggregate([1, 2, 3, 4, 5, 6, 7, 8, 'none', 'none'], false, 90).guaranteed).toBe('none');
    expect(aggregate([0.5, 'na', 0.9], true, 90)).toEqual({ mean: 0.7, guaranteed: 0.5, none: 0, na: 1, out: false });
    expect(aggregate(['na'], true, 90).guaranteed).toBeNull();
  });
});

describe('TZ-07 experiment', () => {
  it('plan: 0 is always a length; a return day after the last day is an error', () => {
    expect(pausePlan({ ...small, PAUSE_LENGTHS: [3] }).lengths).toEqual([0, 3]);
    expect(pauseRunsPerSeed(small)).toBe(2);
    expect(() => pausePlan({ ...small, PAUSE_STARTS: [30], PAUSE_LENGTHS: [10] })).toThrow(RunError);
    expect(() => pausePlan({ ...small, PAUSE_STARTS: [30], PAUSE_LENGTHS: [10] })).toThrow('день повернення пізніше дня 39 (30 + 10)');
  });

  it('control row: no backlog cost, no lag, no extra tests', () => {
    const r = runPauseProfile(small, 'average');
    const c0 = r.cells.find((c) => c.length === 0);
    expect(c0?.metrics.m4Days).toMatchObject({ mean: 0, guaranteed: 0 });
    expect(c0?.metrics.m6.end.act).toMatchObject({ mean: 0, guaranteed: 0 });
    expect(c0?.metrics.m8k30).toMatchObject({ mean: 0, guaranteed: 0 });
    expect(c0?.metrics.m1Share.mean).toBe(c0?.metrics.m1Control.mean);
  });

  it('pause row: return day, out-of-year points, series length; runs counted; reproducible', () => {
    let runs = 0;
    const r = runPauseProfile(small, 'average', () => runs++);
    expect(runs).toBe(6);
    const c = r.cells.find((x) => x.length === 3);
    expect(c?.ret).toBe(9);
    // R + 30 = 39 is the last day; R + 60 is out of the year.
    expect(c?.metrics.m6.r30.act.out).toBe(false);
    expect(c?.metrics.m6.r60.act.out).toBe(true);
    expect(c?.metrics.m8k60.out).toBe(true);
    expect(c?.series.mastered).toHaveLength(40 - 6);
    expect(r.control.mastered).toHaveLength(40);
    expect(runPauseProfile(small, 'average')).toEqual(r);
  });

  it('metrics 3 and 8 recomputed from the runs themselves', () => {
    const v = base(small);
    let snap: Base | null = null;
    const control = runBase(v, 5);
    const paused = runBase(v, 5, { pause: { start: 6, length: 3 }, onDayStart: (d, b) => (d === 6 ? (snap = b) : undefined) });
    const s = snap as unknown as Base;
    const backlog = s.units.filter((u) => u.introduced !== null && !u.inRound && u.fsrs.dueDay !== null && u.fsrs.dueDay <= 9).length;
    const tested = new Set(s.units.filter((u) => u.tests > 0).map((u) => u.itemId));
    const count = (j: typeof control.journal, from: number, to: number) => j.filter((e) => e.type === 'test' && e.day >= from && e.day <= to && tested.has(e.itemId)).length;
    const extra30 = count(paused.journal, 9, 38) - count(control.journal, 6, 35);
    const r = runPauseProfile({ ...small, RUNS: 1 }, 'average');
    const c = r.cells.find((x) => x.length === 3);
    expect(c?.metrics.m3Backlog.mean).toBe(backlog);
    expect(c?.metrics.m8k30.mean).toBe(extra30);
  });
});

describe('TZ-07 §6 constants', () => {
  it('integer lists: non-empty, integers ≥ 0, no repeats', () => {
    expect(validateValues(DEFAULT_VALUES)).toEqual([]);
    expect(validateValues({ ...DEFAULT_VALUES, PAUSE_STARTS: [] })).toEqual(['Початок перерви, дні: список цілих чисел через кому']);
    expect(validateValues({ ...DEFAULT_VALUES, PAUSE_LENGTHS: [3, Number.NaN] })).toEqual(['Тривалість перерви, днів: цілі числа не менше 0']);
    expect(validateValues({ ...DEFAULT_VALUES, PAUSE_LENGTHS: [3, 3] })).toEqual(['Тривалість перерви, днів: числа не повинні повторюватися']);
  });
});

describe('TZ-07 conditions', () => {
  it('lists load from a conditions file and from an experiment file; wrong lists are rejected', () => {
    const c = parseConditions({ values: { RUNS: 100, PAUSE_STARTS: [10, 20], PAUSE_LENGTHS: [5] } });
    expect(c.values.PAUSE_STARTS).toEqual([10, 20]);
    expect(c.values.PAUSE_LENGTHS).toEqual([5]);
    const e = parseConditions({ mode: 'basePause', experiment: { values: { ...DEFAULT_VALUES, PAUSE_STARTS: [7] } } });
    expect(e.name).toBe('умови експерименту');
    expect(e.values.PAUSE_STARTS).toEqual([7]);
    expect(() => parseConditions({ values: { PAUSE_STARTS: 30 } })).toThrow(ConditionsError);
    expect(() => parseConditions({ values: { PAUSE_LENGTHS: [3, -1] } })).toThrow(ConditionsError);
  });
});
