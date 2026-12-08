// Deck run tests (TZ-05 §11, §10 true readiness).
import { ALGORITHM_VERSION } from '@lexjab/core';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VALUES, RunError, SIM_VERSION, runDeck } from '../src/index.ts';
import type { ConstantValues } from '../src/index.ts';

const v = (over: Partial<ConstantValues>): ConstantValues => ({ ...DEFAULT_VALUES, ...over });

describe('TZ-05 §11 run', () => {
  it('ideal learner reproduces control example 1 of TZ-05 §13 (the run of 07.12)', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'ideal', DECK_SIZE: 25, DEADLINE_DAYS: 2 }));
    const byLesson = new Map<string, string[]>();
    for (const e of r.journal) {
      const k = `д${e.day} у${e.lesson}`;
      byLesson.set(k, [...(byLesson.get(k) ?? []), `${e.type === 'intro' ? 'о' : ''}${e.itemId}`]);
    }
    expect([...byLesson].map(([k, x]) => `${k}: ${x.join(' ')}`)).toEqual([
      'д0 у1: оU0 оU1 оU2 оU3 оU4',
      'д0 у2: оU5 оU6 оU7 U0 U1',
      'д0 у3: U2 U3 U4 U5 U6',
      'д0 у4: U7 U0 U1 U2 U3',
      'д0 у5: U4 U5 U6 U7 U0',
      'д1 у1: оU8 оU9 оU10 оU11 оU12',
      'д1 у2: оU13 оU14 оU15 U8 U9',
      'д1 у3: U10 U11 U12 U13 U14',
      'д1 у4: U15 U8 U9 U10 U11',
      'д1 у5: U12 U13 U14 U15 U1',
    ]);
    expect(r.report.readyCount).toBe(16);
    expect(r.trueReadiness).toBeNull();
  });

  it('stop at the goal (decision 08.12): the setup of run 2026-12-08_01 with «5» = Easy reaches 100% on day 6, lesson 7', () => {
    const values = v({
      LEARNER_METHOD: 'exp2', C1: 0.6, D1: 0.7, E1: 0.85,
      DECK_SIZE: 25, UNITS_PER_LESSON: 10, LESSONS_PER_DAY: 10, DEADLINE_DAYS: 100, DECK_GOAL: 100,
    });
    const stop = runDeck(values, 1);
    expect(stop.goalReached).toEqual({ day: 6, lesson: 7, tests: 625 });
    expect(stop.stoppedAtGoal).toBe(true);
    const last = stop.journal[stop.journal.length - 1];
    expect([last?.day, last?.lesson]).toEqual([6, 7]);
    expect(stop.report.readyCount).toBe(25);

    const go = runDeck({ ...values, STOP_AT_GOAL: 'no' }, 1);
    expect(go.goalReached).toEqual({ day: 6, lesson: 7, tests: 625 });
    expect(go.stoppedAtGoal).toBe(false);
    expect(go.journal.filter((e) => e.type === 'test')).toHaveLength(9955);
    expect(go.journal.slice(0, stop.journal.length)).toEqual(stop.journal);

    // Temporary «3» = Good switch (decision 08.12): goal on day 5, lesson 9.
    expect(runDeck({ ...values, BUTTON_MAP: 'good' }, 1).goalReached).toEqual({ day: 5, lesson: 9, tests: 545 });
  });

  it('goal not reached: the run goes to the deadline', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'ideal', DECK_SIZE: 25, DEADLINE_DAYS: 2 }));
    expect(r.goalReached).toBeNull();
    expect(r.stoppedAtGoal).toBe(false);
    expect(r.journal[r.journal.length - 1]?.day).toBe(1);
  });

  it('journal rows carry rules version, FSRS rating, D and S', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'ideal', DECK_SIZE: 2, UNITS_PER_LESSON: 2, LESSONS_PER_DAY: 3, DEADLINE_DAYS: 1 }));
    const first = r.journal.find((e) => e.type === 'test');
    expect(first).toEqual({ itemId: 'U0', type: 'test', button: 5, day: 0, lesson: 2, rules: `${ALGORITHM_VERSION}/hard/а`, rating: 4, d: 1, s: 8.2956 });
    const intro = r.journal[0];
    expect(intro).toMatchObject({ type: 'intro', button: null, rating: null, d: null, s: null });
  });

  it('stores everything needed to repeat the run', () => {
    const values = v({ LEARNER_METHOD: 'dice', DECK_SIZE: 10 });
    const r = runDeck(values, 7);
    expect(r.params).toEqual({ algorithmVersion: ALGORITHM_VERSION, simVersion: SIM_VERSION, seed: 7, learner: { method: 'dice', p1: 0.2, p3: 0.4 }, values });
    const again = runDeck(r.params.values, r.params.seed);
    expect(again.journal).toEqual(r.journal);
  });

  it('same values and seed give the same run; another seed gives another run', () => {
    for (const method of ['dice', 'exp2', 'forget', 'mixed', 'rLearner'] as const) {
      const values = v({ LEARNER_METHOD: method, DECK_SIZE: 30 });
      const a = runDeck(values, 1);
      expect(runDeck(values, 1).journal).toEqual(a.journal);
      expect(runDeck(values, 2).journal).not.toEqual(a.journal);
    }
  });

  it('introductions and tests together fill at most UNITS_PER_LESSON slots; no repeated unit', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'dice', DECK_SIZE: 40, UNITS_PER_LESSON: 5, LESSONS_PER_DAY: 5 }), 3);
    const byLesson = new Map<string, string[]>();
    for (const e of r.journal) {
      const k = `${e.day}/${e.lesson}`;
      byLesson.set(k, [...(byLesson.get(k) ?? []), e.itemId]);
    }
    for (const [k, items] of byLesson) {
      expect(new Set(items).size, k).toBe(items.length);
      expect(items.length, k).toBeLessThanOrEqual(5);
    }
  });

  it('new units per day never exceed NEW_PER_DAY; nothing is introduced in the last lesson', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'ideal', DECK_SIZE: 200, NEW_PER_DAY: 8 }));
    const perDay = new Map<number, number>();
    for (const e of r.journal.filter((e) => e.type === 'intro')) perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(8);
    expect(r.journal.some((e) => e.type === 'intro' && e.day === 20 && e.lesson === 5)).toBe(false);
  });

  it('R-learner: true readiness at «deadline day, lesson 1» next to the planner (TZ-05 §10)', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'rLearner', DECK_SIZE: 20 }));
    const t = r.trueReadiness;
    expect(t).not.toBeNull();
    if (!t) return;
    expect(t.units).toHaveLength(20);
    expect(t.readyCount).toBe(t.units.filter((u) => u.rTrue >= 0.9).length);
    expect(t.plannerOnly).toBe(t.units.filter((u) => u.readyPlanner && !u.readyTrue).length);
    expect(t.memoryOnly).toBe(t.units.filter((u) => !u.readyPlanner && u.readyTrue).length);
    expect(t.units.map((u) => u.readyPlanner)).toEqual(r.report.units.map((u) => u.ready));
  });

  it('invalid constants stop the run', () => {
    expect(() => runDeck(v({ DECK_GOAL: 70 }))).toThrow(RunError);
    expect(() => runDeck(v({ NEW_PER_DAY: 9 }))).toThrow(RunError);
  });
});
