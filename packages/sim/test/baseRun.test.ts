// Base run tests (TZ-06 §9–§10).
import { describe, expect, it } from 'vitest';
import { DEFAULT_VALUES, RunError, runAny, runBase } from '../src/index.ts';
import type { ConstantValues } from '../src/index.ts';

const v = (over: Partial<ConstantValues>): ConstantValues => ({ ...DEFAULT_VALUES, RUN_MODE: 'base', ...over });

describe('TZ-06 §9–§10 base run', () => {
  it('ideal learner reproduces the daily report of control example 1 (TZ-06 §12)', () => {
    const r = runBase(v({ LEARNER_METHOD: 'ideal', BASE_SIZE: 3, UNITS_PER_LESSON: 2, LESSONS_PER_DAY: 2, BASE_DAYS: 30 }));
    expect(r.days).toHaveLength(30);
    expect(r.days[1]).toMatchObject({ tests: 2, empty: 1, introduced: 3, newLeft: 0 });
    expect(r.days[14]).toMatchObject({ mastered: 0 });
    expect(r.days[15]).toMatchObject({ mastered: 1, due: 1, done: 1, success: 1, overdue: 0 });
    expect(r.days[19]).toMatchObject({ mastered: 3, due: 2, done: 2 });
    expect(r.days[29]).toMatchObject({ tests: 0, empty: 4, due: 0 });
    const tests = r.journal.filter((e) => e.type === 'test').map((e) => `д${e.day} у${e.lesson} ${e.itemId}`);
    expect(tests).toEqual([
      'д0 у2 U0', 'д0 у2 U1', 'д1 у1 U0', 'д1 у1 U1', 'д2 у1 U2', 'д2 у2 U2', 'д15 у1 U2', 'д19 у1 U0', 'д19 у1 U1',
    ]);
    expect(r.base.units.map((u) => u.fsrs.s)).toEqual([130.2426, 130.2426, 98.6425]);
  });

  it('overdue: due reviews that did not fit the lessons', () => {
    // 6 slots a day and rounds of «1» / «3» from the dice: reviews pile up.
    const r = runBase(v({ LEARNER_METHOD: 'dice', BASE_SIZE: 100, UNITS_PER_LESSON: 3, LESSONS_PER_DAY: 2, BASE_DAYS: 60 }));
    const withOverdue = r.days.filter((d) => d.overdue > 0);
    expect(withOverdue.length).toBeGreaterThan(0);
    for (const d of withOverdue) expect(d.overdue).toBe(d.due - d.done);
    expect(r.days.every((d) => d.done <= d.due)).toBe(true);
  });

  it('same values and seed give the same run; RUN_MODE picks the engine', () => {
    const values = v({ LEARNER_METHOD: 'rLearner', BASE_SIZE: 60, BASE_DAYS: 40 });
    const a = runBase(values, 5);
    expect(runBase(values, 5)).toEqual(a);
    expect(runAny(values, 5)).toEqual(a);
    expect(runAny({ ...values, RUN_MODE: 'deck' }, 5).mode).toBe('deck');
  });

  it('R-learner: planner and true-memory shares; other models: none', () => {
    const r = runBase(v({ LEARNER_METHOD: 'rLearner', BASE_SIZE: 60, BASE_DAYS: 40 }));
    for (const d of r.days) {
      expect(d.plannerShare).toBeGreaterThanOrEqual(0);
      expect(d.trueShare).toBeLessThanOrEqual(1);
    }
    const e = runBase(v({ LEARNER_METHOD: 'exp2', BASE_SIZE: 60, BASE_DAYS: 10 }));
    expect(e.days.every((d) => d.plannerShare === null && d.trueShare === null)).toBe(true);
  });

  it('journal rows carry the rules version; no more than NEW_PER_DAY introductions a day', () => {
    const r = runBase(v({ BASE_SIZE: 100, BASE_DAYS: 20 }));
    const introByDay = new Map<number, number>();
    for (const e of r.journal) if (e.type === 'intro') introByDay.set(e.day, (introByDay.get(e.day) ?? 0) + 1);
    expect(Math.max(...introByDay.values())).toBeLessThanOrEqual(8);
    expect(r.journal[0]?.rules).toBe('0.7.0/hard/а');
  });

  it('desired retention changes the FSRS due day', () => {
    const at = (DESIRED_RETENTION: number) =>
      runBase(v({ LEARNER_METHOD: 'ideal', BASE_SIZE: 1, BASE_DAYS: 3, DESIRED_RETENTION })).base.units[0]?.fsrs.dueDay;
    expect(at(0.95)).toBeLessThan(at(0.9) as number);
  });

  it('rejects invalid constants', () => {
    expect(() => runBase(v({ DESIRED_RETENTION: 0.5 }))).toThrow(RunError);
    expect(() => runBase(v({ MASTERED_S: 25 }))).toThrow(RunError);
  });
});
