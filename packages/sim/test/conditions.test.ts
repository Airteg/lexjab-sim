import { describe, expect, it } from 'vitest';
import { ConditionsError, DEFAULT_VALUES, parseConditions, runDeck, runDeckSeries } from '../src/index.ts';
import type { ConstantValues } from '../src/index.ts';

const problems = (json: unknown): readonly string[] => {
  try {
    parseConditions(json);
  } catch (e) {
    if (e instanceof ConditionsError) return e.problems;
    throw e;
  }
  return [];
};

describe('TZ-02 §7.1 conditions file', () => {
  it('conditions file: given keys set, the rest at the norm', () => {
    const r = parseConditions({ name: 'Серія 3', description: 'Застосунок 5 × 5', values: { DECK_SIZE: 20, DEADLINE_DAYS: 5, DEADLINE_DAY_LESSONS: 'none' } });
    expect(r.values).toEqual({ ...DEFAULT_VALUES, DECK_SIZE: 20, DEADLINE_DAYS: 5, DEADLINE_DAY_LESSONS: 'none' });
    expect([r.name, r.description, r.skipped]).toEqual(['Серія 3', 'Застосунок 5 × 5', []]);
  });

  it('bare object of constants', () => {
    expect(parseConditions({ RUNS: 300 }).values).toEqual({ ...DEFAULT_VALUES, RUNS: 300 });
  });

  it('unknown key or invalid value: error, nothing applied', () => {
    expect(problems({ values: { DECK_SIZ: 20 } })).toEqual(['Невідомі константи: DECK_SIZ']);
    expect(problems({ DECK_SIZE: 0 })).toEqual(['Юнітів у колоді: не менше 1']);
    expect(problems({ values: { DEADLINE_DAY_LESSONS: 'some' } })).toEqual(['Уроки в день дедлайну: невідомий варіант']);
    expect(problems([1, 2])).toEqual(['Файл не є JSON-об’єктом']);
    expect(problems({ values: 5 })).toEqual(['Поле values має бути об’єктом']);
  });

  it('run file and series file reproduce their conditions; removed constants are skipped', () => {
    const v: ConstantValues = { ...DEFAULT_VALUES, DECK_SIZE: 6, UNITS_PER_LESSON: 3, LESSONS_PER_DAY: 3, DEADLINE_DAYS: 2, RUNS: 2 };
    const run = JSON.parse(JSON.stringify(runDeck(v))) as { params: { values: Record<string, unknown> } };
    expect(parseConditions(run).values).toEqual(v);
    run.params.values.SM2_EF = 2.5;
    expect(parseConditions(run).skipped).toEqual(['SM2_EF']);
    const series = { mode: 'deckSeries', series: [runDeckSeries(v, 'current'), runDeckSeries(v, 'v070')].reverse() };
    expect(parseConditions(JSON.parse(JSON.stringify(series))).values).toEqual(v);
    expect(parseConditions(series).name).toBe('умови серії');
  });
});
