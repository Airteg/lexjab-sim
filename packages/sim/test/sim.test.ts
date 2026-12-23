// Tests for spec 02 §8.
import { describe, expect, it } from 'vitest';
import {
  CONSTANT_DETAILS,
  GROUP_INFO,
  GROUP_LABELS,
  SIM_VERSION,
  DEFAULT_VALUES,
  REGISTRY,
  assignDifficulty,
  chanceTable,
  dice,
  exp2,
  forget,
  ideal,
  learnerSpec,
  mulberry32,
  validateValues,
} from '../src/index.ts';
import type { GradeFn, LearnerContext } from '../src/index.ts';

function chiSquare(xs: readonly number[], bins = 100): number {
  const c = new Array<number>(bins).fill(0);
  for (const x of xs) c[Math.floor(x * bins)]! += 1;
  const e = xs.length / bins;
  return c.reduce((s, o) => s + (o - e) ** 2 / e, 0);
}

function correlation(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i]! - ma) * (b[i]! - mb);
    saa += (a[i]! - ma) ** 2;
    sbb += (b[i]! - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

/** Frequencies of grades over many draws. */
function freqOf(fn: GradeFn, ctx: LearnerContext, total = 200_000, seed = 7) {
  const rand = mulberry32(seed);
  const count = { 1: 0, 3: 0, 5: 0 };
  for (let i = 0; i < total; i++) count[fn(ctx, rand)] += 1;
  return { 1: count[1] / total, 3: count[3] / total, 5: count[5] / total };
}

const ctx0: LearnerContext = { itemId: 'U0', successes: 0, fives: 0 };

describe('§2 PRNG', () => {
  it('is deterministic and in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  // Spec 02 §8: thresholds are about 5 standard errors; the generator is deterministic, so no flakiness.
  it('is uniform: chi-square of 1 000 000 numbers in 100 bins < 148', () => {
    const r = mulberry32(1);
    expect(chiSquare(Array.from({ length: 1_000_000 }, r))).toBeLessThan(148);
  });

  it('has no lag-1 correlation within one stream', () => {
    const r = mulberry32(1);
    const xs = Array.from({ length: 1_000_001 }, r);
    expect(Math.abs(correlation(xs.slice(0, -1), xs.slice(1)))).toBeLessThan(0.005);
  });

  it.each([1, 2, 11])('adjacent seeds are independent at number #%i', (k) => {
    const a: number[] = [];
    const b: number[] = [];
    for (let s = 1; s <= 100_000; s++) {
      const g = mulberry32(s);
      const h = mulberry32(s + 1);
      let x = 0;
      let y = 0;
      for (let i = 0; i < k; i++) {
        x = g();
        y = h();
      }
      a.push(x);
      b.push(y);
    }
    expect(Math.abs(correlation(a, b))).toBeLessThan(0.016);
    expect(chiSquare(a)).toBeLessThan(148);
  });
});

describe('§3 learner exp2', () => {
  const freq = (ctx: Omit<LearnerContext, 'itemId'>, p: { c1: number; d1: number; e1: number }) =>
    freqOf(exp2(p), { itemId: 'U0', ...ctx });

  it('before the first success: P(1)=C1, P(3)=D1, rest 5', () => {
    const f = freq({ successes: 0, fives: 0 }, { c1: 0.3, d1: 0.5, e1: 0.7 });
    expect(f[1]).toBeCloseTo(0.3, 2);
    expect(f[3]).toBeCloseTo(0.5, 2);
    expect(f[5]).toBeCloseTo(0.2, 2);
  });

  it('after a success: no 1, P(3)=D1×E1^k', () => {
    const f = freq({ successes: 3, fives: 2 }, { c1: 0.3, d1: 0.5, e1: 0.7 });
    expect(f[1]).toBe(0);
    expect(f[3]).toBeCloseTo(0.5 * 0.49, 2);
  });

  it('P(3) is capped by 1 − C1 (weak learner)', () => {
    const f = freq({ successes: 0, fives: 0 }, { c1: 0.6, d1: 0.7, e1: 0.85 });
    expect(f[1]).toBeCloseTo(0.6, 2);
    expect(f[3]).toBeCloseTo(0.4, 2);
    expect(f[5]).toBe(0);
  });
});

describe('§3 other learners', () => {
  it('ideal: always 5', () => {
    const f = freqOf(ideal(), ctx0, 1000);
    expect(f[5]).toBe(1);
  });

  it('dice: P(1)=P1, P(3)=P3 regardless of history', () => {
    for (const ctx of [ctx0, { itemId: 'U0', successes: 9, fives: 9 }]) {
      const f = freqOf(dice({ p1: 0.2, p3: 0.4 }), ctx);
      expect(f[1]).toBeCloseTo(0.2, 2);
      expect(f[3]).toBeCloseTo(0.4, 2);
      expect(f[5]).toBeCloseTo(0.4, 2);
    }
  });

  it('forget: before the first success like exp2, after it P(1)=F taken from 5', () => {
    const p = { c1: 0.3, d1: 0.5, e1: 0.7 };
    const before = freqOf(forget(p, 0.05), ctx0);
    expect(before[1]).toBeCloseTo(0.3, 2);
    expect(before[3]).toBeCloseTo(0.5, 2);
    const after = freqOf(forget(p, 0.05), { itemId: 'U0', successes: 2, fives: 1 });
    expect(after[1]).toBeCloseTo(0.05, 2);
    expect(after[3]).toBeCloseTo(0.35, 2);
    expect(after[5]).toBeCloseTo(0.6, 2);
  });

  it('mixed: difficulty shares match Л and С', () => {
    const ids = Array.from({ length: 100_000 }, (_, i) => `U${i}`);
    const d = assignDifficulty(ids, { easy: 0.3, medium: 0.5 }, mulberry32(3));
    const count = { easy: 0, medium: 0, hard: 0 };
    for (const v of d.values()) count[v] += 1;
    expect(count.easy / ids.length).toBeCloseTo(0.3, 2);
    expect(count.medium / ids.length).toBeCloseTo(0.5, 2);
    expect(count.hard / ids.length).toBeCloseTo(0.2, 2);
  });

  it('chance table of exp2 matches spec 02 §3.3 (average learner)', () => {
    const t = chanceTable({ method: 'exp2', c1: 0.3, d1: 0.5, e1: 0.7 });
    const pct = t.rows[0]!.cells.map((c) => [c[1], c[3], c[5]].map((x) => Math.round(x * 100)));
    expect(pct).toEqual([
      [30, 50, 20],
      [0, 50, 50],
      [0, 35, 65],
      [0, 24, 76],
      [0, 17, 83],
    ]);
  });
});

describe('§7 registry', () => {
  it('has every constant with a default value', () => {
    expect(REGISTRY.map((d) => d.key).sort()).toEqual(Object.keys(DEFAULT_VALUES).sort());
    expect(validateValues({ ...DEFAULT_VALUES })).toEqual([]);
  });

  it('rejects invalid values', () => {
    const errors = validateValues({ ...DEFAULT_VALUES, C1: 1.5, DECK_SIZE: 0 });
    expect(errors).toHaveLength(2);
    expect(validateValues({ ...DEFAULT_VALUES, DICE_P1: 0.7, DICE_P3: 0.4 })).toHaveLength(1);
    expect(validateValues({ ...DEFAULT_VALUES, MIX_EASY: 0.3, MIX_MEDIUM: 0.7 })).toEqual([]);
  });

  it('has no SM-2 constants (FSRS spec, decision 1 of 04.12)', () => {
    for (const k of ['EF_DELTA_1', 'EF_DELTA_3', 'EF_DELTA_5', 'EF_MIN', 'EF_START', 'FILLER_RETURN_GRADES', 'ROUNDS_PER_RUN', 'MAX_TESTS_PER_UNIT']) {
      expect(Object.keys(DEFAULT_VALUES)).not.toContain(k);
    }
  });

  it('learnerSpec takes the parameters of the selected method', () => {
    expect(learnerSpec({ ...DEFAULT_VALUES, LEARNER_METHOD: 'dice' })).toEqual({ method: 'dice', p1: 0.2, p3: 0.4 });
  });

  it('version', () => {
    expect(SIM_VERSION).toBe('0.10.3');
  });

  it('every constant and group has an explanation (info dialog)', () => {
    for (const d of REGISTRY) expect(CONSTANT_DETAILS[d.key].length).toBeGreaterThan(20);
    for (const g of Object.keys(GROUP_LABELS) as (keyof typeof GROUP_INFO)[]) {
      expect(GROUP_INFO[g].purpose.length).toBeGreaterThan(20);
      expect(GROUP_INFO[g].adding.length).toBeGreaterThan(20);
    }
  });
});
