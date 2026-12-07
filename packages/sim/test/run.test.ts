// Deck run tests (TZ-05 §11, §10 true readiness).
import { ALGORITHM_VERSION } from '@lexjab/core';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VALUES, RunError, SIM_VERSION, runDeck } from '../src/index.ts';
import type { ConstantValues } from '../src/index.ts';

const v = (over: Partial<ConstantValues>): ConstantValues => ({ ...DEFAULT_VALUES, ...over });

describe('TZ-05 §11 run', () => {
  it('ideal learner reproduces control example 1 of TZ-05 §13', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'ideal', DECK_SIZE: 5, UNITS_PER_LESSON: 3, LESSONS_PER_DAY: 3, DEADLINE_DAYS: 2, NEW_PER_DAY: 2 }));
    const lessons = r.journal.map((e) => `${e.type === 'intro' ? 'о' : 'т'} д${e.day} у${e.lesson} ${e.itemId}${e.button ?? ''}`);
    expect(lessons).toEqual([
      'о д0 у1 U0',
      'о д0 у1 U1',
      'т д0 у2 U05',
      'т д0 у2 U15',
      'т д0 у3 U05',
      'т д0 у3 U15',
      'о д1 у1 U2',
      'о д1 у1 U3',
      'т д1 у1 U05',
      'т д1 у1 U15',
      'т д1 у2 U25',
      'т д1 у2 U35',
      'т д1 у3 U25',
      'т д1 у3 U35',
    ]);
    expect(r.report.readyCount).toBe(4);
    expect(r.trueReadiness).toBeNull();
  });

  it('journal rows carry rules version, FSRS rating, D and S', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'ideal', DECK_SIZE: 2, UNITS_PER_LESSON: 2, LESSONS_PER_DAY: 3, DEADLINE_DAYS: 1 }));
    const first = r.journal.find((e) => e.type === 'test');
    expect(first).toEqual({ itemId: 'U0', type: 'test', button: 5, day: 0, lesson: 2, rules: `${ALGORITHM_VERSION}/1.1/а`, rating: 3, d: 2.1181, s: 2.3065 });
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

  it('every lesson has at most UNITS_PER_LESSON tests and no repeated unit', () => {
    const r = runDeck(v({ LEARNER_METHOD: 'dice', DECK_SIZE: 40, UNITS_PER_LESSON: 5, LESSONS_PER_DAY: 5 }), 3);
    const byLesson = new Map<string, string[]>();
    for (const e of r.journal) {
      const k = `${e.day}/${e.lesson}`;
      byLesson.set(k, [...(byLesson.get(k) ?? []), e.itemId]);
    }
    for (const [k, items] of byLesson) {
      expect(new Set(items).size, k).toBe(items.length);
      expect(r.journal.filter((e) => `${e.day}/${e.lesson}` === k && e.type === 'test').length).toBeLessThanOrEqual(5);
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
