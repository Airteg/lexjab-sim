// R-learner tests: rules of TZ-04 §3–§8 and control examples of TZ-04 §9.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VALUES,
  R_PROFILES,
  chanceTable,
  createMemory,
  daySchedule,
  gradeFromR,
  gradeMemory,
  learnerSpec,
  lessonHour,
  memoryRetrievability,
  mulberry32,
  validateValues,
  isRelevant,
  REGISTRY,
} from '../src/index.ts';
import type { MemoryState, RLearnerParams } from '../src/index.ts';

const schedule = daySchedule(DEFAULT_VALUES);
const params = (over: Partial<RLearnerParams> = {}): RLearnerParams => ({
  pFirst: 0.3,
  sMult: 1,
  unitSpread: 0,
  split: 'threshold',
  r5: 0.9,
  share5: 0.6,
  ...over,
});
const at = (day: number, lesson: number) => ({ day, lesson });
const fixed = (x: number) => () => x;

/** Memory of one unit U0 that got its first test at d0 l1 with the given x. */
function afterFirst(p: RLearnerParams, x: number): MemoryState {
  const m = createMemory(['U0'], p, fixed(0.5));
  return gradeMemory(m, 'U0', at(0, 1), p, schedule, fixed(x)).state;
}

describe('TZ-04 §3 time', () => {
  it('lessons at 10, 12, 14, 16, 18 by default', () => {
    expect([1, 2, 3, 4, 5].map((l) => lessonHour(l, schedule))).toEqual([10, 12, 14, 16, 18]);
  });
  it('lesson outside 1..LESSONS_PER_DAY is an error', () => {
    const m = createMemory(['U0'], params(), fixed(0));
    expect(() => memoryRetrievability(m, 'U0', at(0, 0), params(), schedule)).toThrow();
    expect(() => memoryRetrievability(m, 'U0', at(0, 6), params(), schedule)).toThrow();
    expect(() => memoryRetrievability(m, 'U9', at(0, 1), params(), schedule)).toThrow();
  });
});

describe('TZ-04 §9 example 1: R after a first «5» at d0 l1', () => {
  const moments = [at(0, 2), at(0, 5), at(1, 1), at(2, 1), at(7, 1)];
  const rows: [keyof typeof R_PROFILES, number[]][] = [
    ['strong', [0.9964, 0.9862, 0.9623, 0.9331, 0.8449]],
    ['average', [0.9946, 0.9798, 0.9468, 0.9095, 0.8083]],
    ['weak', [0.9912, 0.9678, 0.9207, 0.8728, 0.7594]],
    ['veryWeak', [0.987, 0.9543, 0.8944, 0.8389, 0.7197]],
  ];
  for (const [profile, expected] of rows) {
    it(profile, () => {
      const p = params({ sMult: R_PROFILES[profile].sMult, pFirst: 0 });
      const m = afterFirst(p, 0.99);
      expect(m.units.U0!.fsrs.s).toBe(2.3065);
      expect(moments.map((t) => memoryRetrievability(m, 'U0', t, p, schedule))).toEqual(expected);
    });
  }
});

describe('TZ-04 §9 example 2: R after a first «1» at d0 l1', () => {
  it('S = 0.212; R 0.951 after 2 h, 0.7662 next day', () => {
    const m = afterFirst(params(), 0.1);
    expect(m.units.U0!.fsrs.s).toBe(0.212);
    expect(memoryRetrievability(m, 'U0', at(0, 2), params(), schedule)).toBe(0.951);
    expect(memoryRetrievability(m, 'U0', at(1, 1), params(), schedule)).toBe(0.7662);
  });
});

describe('TZ-04 §9 example 3: grade by x, R = 0.8083', () => {
  it('threshold and shares', () => {
    const t = params();
    const s = params({ split: 'shares' });
    expect([0.1, 0.5, 0.9].map((x) => gradeFromR(0.8083, x, t))).toEqual([1, 3, 3]);
    expect([0.1, 0.5, 0.9].map((x) => gradeFromR(0.8083, x, s))).toEqual([1, 5, 3]);
  });
  it('the same through gradeMemory at d7 l1', () => {
    const m = afterFirst(params(), 0.99);
    expect(gradeMemory(m, 'U0', at(7, 1), params(), schedule, fixed(0.5)).grade).toBe(3);
    expect(gradeMemory(m, 'U0', at(7, 1), params({ split: 'shares' }), schedule, fixed(0.5)).grade).toBe(5);
  });
});

describe('TZ-04 §9 example 4: first test', () => {
  it('R = 1 − pFirst = 0.7; x = 0.2 → «1», x = 0.5 → «3»', () => {
    const m = createMemory(['U0'], params(), fixed(0.5));
    expect(memoryRetrievability(m, 'U0', at(0, 1), params(), schedule)).toBeCloseTo(0.7, 12);
    expect(gradeMemory(m, 'U0', at(0, 1), params(), schedule, fixed(0.2)).grade).toBe(1);
    expect(gradeMemory(m, 'U0', at(0, 1), params(), schedule, fixed(0.5)).grade).toBe(3);
  });
});

describe('TZ-04 §9 example 5 and §4.2: spread', () => {
  it('k_u = k × (1 − Δ + 2Δx)', () => {
    const p = params({ unitSpread: 0.3 });
    expect(createMemory(['U0'], p, fixed(0)).units.U0!.k).toBeCloseTo(0.7, 12);
    expect(createMemory(['U0'], p, fixed(0.5)).units.U0!.k).toBeCloseTo(1, 12);
  });
  it('one random number per unit, in deck order', () => {
    const p = params({ unitSpread: 0.3 });
    const r = mulberry32(7);
    const xs = [r(), r(), r()];
    const m = createMemory(['U0', 'U1', 'U2'], p, mulberry32(7));
    expect(['U0', 'U1', 'U2'].map((id) => m.units[id]!.k)).toEqual(xs.map((x) => 0.7 + 0.6 * x));
  });
});

describe('TZ-04 §6 true memory update', () => {
  it('success → Good, failure → Again; k does not change S', () => {
    const strong = params({ sMult: 1.5 });
    expect(afterFirst(strong, 0.99).units.U0!.fsrs.s).toBe(2.3065); // «3» or «5» → Good
    expect(afterFirst(strong, 0.0).units.U0!.fsrs.s).toBe(0.212); // «1» → Again (x < 0.3)
  });
  it('does not mutate the input; same seed → same grades', () => {
    const p = params({ unitSpread: 0.3 });
    const run = () => {
      const r = mulberry32(3);
      let m = createMemory(['U0', 'U1'], p, r);
      const grades: number[] = [];
      for (const [d, l] of [[0, 1], [0, 2], [1, 1], [3, 4]] as const) {
        for (const id of ['U0', 'U1']) {
          const before = JSON.stringify(m);
          const res = gradeMemory(m, id, at(d, l), p, schedule, r);
          expect(JSON.stringify(m)).toBe(before);
          m = res.state;
          grades.push(res.grade);
        }
      }
      return grades;
    };
    expect(run()).toEqual(run());
  });
  it('a moment earlier than the previous test is an error', () => {
    const m = afterFirst(params(), 0.99);
    const later = gradeMemory(m, 'U0', at(2, 3), params(), schedule, fixed(0.99)).state;
    expect(() => gradeMemory(later, 'U0', at(2, 1), params(), schedule, fixed(0.99))).toThrow();
  });
});

describe('TZ-04 §7 constants and chances', () => {
  it('defaults', () => {
    expect(learnerSpec({ ...DEFAULT_VALUES, LEARNER_METHOD: 'rLearner' })).toEqual({
      method: 'rLearner',
      pFirst: 0.3,
      sMult: 1,
      unitSpread: 0.3,
      split: 'threshold',
      r5: 0.9,
      share5: 0.6,
    });
    expect(DEFAULT_VALUES.LEARNER_METHOD).toBe('exp2');
    expect([DEFAULT_VALUES.DAY_START_HOUR, DEFAULT_VALUES.DAY_END_HOUR]).toEqual([10, 20]);
  });
  it('R5 is shown only for the threshold rule, share of «5» only for shares', () => {
    const shown = (v: typeof DEFAULT_VALUES) => REGISTRY.filter((d) => isRelevant(d, v)).map((d) => d.key);
    const base = { ...DEFAULT_VALUES, LEARNER_METHOD: 'rLearner' as const };
    expect(shown(base)).toContain('MEM_R5');
    expect(shown(base)).not.toContain('MEM_SHARE5');
    expect(shown({ ...base, MEM_SPLIT: 'shares' })).toContain('MEM_SHARE5');
    expect(shown({ ...base, MEM_SPLIT: 'shares' })).not.toContain('MEM_R5');
    expect(shown(DEFAULT_VALUES)).not.toContain('MEM_P_FIRST');
  });
  it('validation', () => {
    expect(validateValues({ ...DEFAULT_VALUES, MEM_S_MULT: 0 })).toHaveLength(1);
    expect(validateValues({ ...DEFAULT_VALUES, MEM_UNIT_SPREAD: 0.95 })).toHaveLength(1);
    expect(validateValues({ ...DEFAULT_VALUES, DAY_START_HOUR: 20, DAY_END_HOUR: 10 })).toHaveLength(1);
  });
  it('chance table: first test, then R after a first «5»', () => {
    const t = chanceTable(learnerSpec({ ...DEFAULT_VALUES, LEARNER_METHOD: 'rLearner' }));
    expect(t.columns).toHaveLength(5);
    const cells = t.rows[0]!.cells;
    expect(cells[0]![1]).toBeCloseTo(0.3, 12); // first test: «1» = pFirst
    expect(cells[0]![3]).toBeCloseTo(0.7, 12); // R 0.7 < 0.9 → «3»
    expect(cells[1]![5]).toBe(0.9946); // 2 h, R ≥ 0.9 → «5»
    expect(cells[4]![3]).toBe(0.8083); // 7 days, R < 0.9 → «3»
  });
});
