// FSRS module tests: rules of TZ-03 §2–§6 and control examples of TZ-03 §8.
import { describe, expect, it } from 'vitest';
import {
  ALGORITHM_VERSION,
  CoreError,
  DEFAULT_FSRS_PARAMS,
  FSRS_DEFAULT_W,
  FSRS_W_LOWER,
  FSRS_W_UPPER,
  createFsrsUnit,
  fsrsCurve,
  fsrsInterval,
  fsrsRetrievability,
  fsrsReview,
} from '../src/index.ts';
import type { FsrsParams, FsrsRating, FsrsUnit, Moment } from '../src/index.ts';

const at = (day: number, lesson = 1): Moment => ({ day, lesson });

/** Applies ratings in order, each at its own moment. */
function play(events: ReadonlyArray<readonly [FsrsRating, number, number]>, unit = createFsrsUnit()) {
  let u = unit;
  for (const [g, day, lesson] of events) u = fsrsReview(u, g, at(day, lesson));
  return u;
}

/** Round presses on day 0, lessons 1, 2, ... */
function round(ratings: readonly FsrsRating[]): FsrsUnit {
  return play(ratings.map((g, i) => [g, 0, i + 1] as const));
}

/** Good on each due day (lesson 1); returns the due days seen and the final unit. */
function goodOnDue(unit: FsrsUnit, times: number): { days: number[]; unit: FsrsUnit } {
  const days: number[] = [];
  let u = unit;
  for (let i = 0; i < times; i++) {
    const day = u.dueDay as number;
    days.push(day);
    u = fsrsReview(u, 3, at(day));
  }
  return { days, unit: u };
}

const fix = (x: number | null, n: number) => Number((x as number).toFixed(n));

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof CoreError ? e.code : 'not CoreError';
  }
  return undefined;
}

describe('TZ-03 §4 constants', () => {
  it('algorithm version', () => {
    expect(ALGORITHM_VERSION).toBe('0.4.0');
  });

  it('defaults match py-fsrs 6.3.3 and TZ-03 §4.2', () => {
    expect(FSRS_DEFAULT_W).toEqual([
      0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
      0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
    ]);
    expect(FSRS_W_LOWER).toHaveLength(21);
    expect(FSRS_W_UPPER).toHaveLength(21);
    expect(FSRS_W_LOWER[4]).toBe(1);
    expect(FSRS_W_UPPER[20]).toBe(0.8);
    expect(DEFAULT_FSRS_PARAMS).toEqual({
      w: FSRS_DEFAULT_W,
      desiredRetention: 0.9,
      learningSteps: 2,
      relearningSteps: 1,
      maxInterval: 36500,
      fuzz: false,
      roundDigits: 4,
    });
  });
});

describe('TZ-03 §5 start state', () => {
  it('createFsrsUnit', () => {
    expect(createFsrsUnit()).toEqual({
      state: 'learning',
      step: 0,
      d: null,
      s: null,
      lastReview: null,
      dueDay: null,
    });
  });
});

describe('TZ-03 §6.2 review: D and S', () => {
  it('first test uses start formulas S0, D0', () => {
    expect(round([1]).s).toBe(0.212);
    expect(round([3]).s).toBe(2.3065);
    expect(round([4]).s).toBe(8.2956);
    expect(round([1]).d).toBe(6.4133);
  });

  it('only day numbers count: lesson 5 then next-day lesson 1 = lesson 1 then next-day lesson 5', () => {
    const a = play([[3, 0, 5], [3, 1, 1]]);
    const b = play([[3, 0, 1], [3, 1, 5]]);
    expect(a.s).toBe(b.s);
    expect(a.d).toBe(b.d);
    // Same day uses the short-term formula, so S differs from the next-day case.
    expect(play([[3, 0, 1], [3, 0, 5]]).s).not.toBe(a.s);
  });

  it('D and S are rounded to 4 digits', () => {
    const u = play([[1, 0, 1], [3, 0, 2], [3, 3, 1], [2, 9, 1]]);
    for (const x of [u.d, u.s]) {
      expect(Number((x as number).toFixed(4))).toBe(x);
    }
  });

  it('does not mutate the input', () => {
    const u = Object.freeze(round([3]));
    const copy = JSON.stringify(u);
    fsrsReview(u, 1, at(0, 2));
    expect(JSON.stringify(u)).toBe(copy);
  });
});

describe('TZ-03 §6.2 review: state and step', () => {
  it('learning: Again → step 0, Hard keeps step, Good +1, last Good → review', () => {
    let u = round([3]);
    expect([u.state, u.step]).toEqual(['learning', 1]);
    u = fsrsReview(u, 2, at(0, 2));
    expect([u.state, u.step]).toEqual(['learning', 1]);
    u = fsrsReview(u, 1, at(0, 3));
    expect([u.state, u.step]).toEqual(['learning', 0]);
    u = fsrsReview(u, 3, at(0, 4));
    u = fsrsReview(u, 3, at(0, 5));
    expect([u.state, u.step]).toEqual(['review', null]);
  });

  it('learning: Easy → review at once', () => {
    expect(round([4]).state).toBe('review');
  });

  it('review: Again → relearning step 0; Good → review (1 relearning step)', () => {
    let u = round([3, 3]);
    u = fsrsReview(u, 1, at(2));
    expect([u.state, u.step, u.dueDay]).toEqual(['relearning', 0, 2]);
    u = fsrsReview(u, 3, at(2, 2));
    expect([u.state, u.step]).toEqual(['review', null]);
  });

  it('relearning: Hard keeps step, Again resets to 0', () => {
    let u = fsrsReview(round([3, 3]), 1, at(2));
    u = fsrsReview(u, 2, at(2, 2));
    expect([u.state, u.step]).toEqual(['relearning', 0]);
    u = fsrsReview(u, 1, at(2, 3));
    expect([u.state, u.step]).toEqual(['relearning', 0]);
  });

  it('0 learning steps → review after any first rating; 0 relearning steps → Again stays review', () => {
    const p: FsrsParams = { ...DEFAULT_FSRS_PARAMS, learningSteps: 0, relearningSteps: 0 };
    const u = fsrsReview(createFsrsUnit(), 1, at(0), p);
    expect(u.state).toBe('review');
    const v = fsrsReview(u, 1, at(1), p);
    expect([v.state, v.dueDay]).toEqual(['review', 1 + fsrsInterval(v.s as number, p)]);
  });

  it('dueDay: learning / relearning — same day; review — day + I(S)', () => {
    expect(round([1]).dueDay).toBe(0);
    const u = round([3, 3]);
    expect(u.dueDay).toBe(fsrsInterval(u.s as number));
    expect(u.lastReview).toEqual(at(0, 2));
  });
});

describe('TZ-03 §6.1 interval I(S)', () => {
  it('≈ S at 90%, at least 1, at most MAX_INTERVAL', () => {
    expect(fsrsInterval(10.9643)).toBe(11);
    expect(fsrsInterval(0.03)).toBe(1);
    expect(fsrsInterval(100000)).toBe(36500);
  });

  it('half rounds to even, as Python round()', () => {
    expect(fsrsInterval(2.5)).toBe(2);
    expect(fsrsInterval(3.5)).toBe(4);
  });
});

describe('TZ-03 §6.3 retrievability', () => {
  it('untested → 0; on the review day → 1; after S days → 0.9', () => {
    expect(fsrsRetrievability(createFsrsUnit(), 5)).toBe(0);
    const u = play([[3, 0, 1], [3, 2, 1]]);
    expect(fsrsRetrievability(u, 2)).toBe(1);
    expect(fsrsRetrievability(u, 1)).toBe(1);
    const v = { ...u, s: 10 };
    expect(fsrsRetrievability(v, 12)).toBe(0.9);
  });

  it('is rounded to 4 digits', () => {
    const r = fsrsRetrievability(round([3]), 20);
    expect(Number(r.toFixed(4))).toBe(r);
  });
});

describe('TZ-03 §6.3 fsrsCurve (real-valued pause)', () => {
  it('equals retrievability for whole days and accepts hours', () => {
    const u = play([[3, 0, 1], [3, 2, 1]]);
    expect(fsrsCurve(u.s as number, 18)).toBe(fsrsRetrievability(u, 20));
    expect(fsrsCurve(2.3065, 2 / 24)).toBe(0.9946);
    expect(fsrsCurve(0.212, 2 / 24)).toBe(0.951);
  });
  it('rejects S <= 0 or t < 0', () => {
    expect(codeOf(() => fsrsCurve(0, 1))).toBe('INVALID_MOMENT');
    expect(codeOf(() => fsrsCurve(1, -0.1))).toBe('INVALID_MOMENT');
  });
});

describe('TZ-03 §6.4 fuzz', () => {
  const p: FsrsParams = { ...DEFAULT_FSRS_PARAMS, fuzz: true };

  it('interval 8 → range 6..10 by the generator', () => {
    // Easy first: S0 = 8.2956, I = 8, delta = 1.775 → [6, 10].
    expect(fsrsReview(createFsrsUnit(), 4, at(0), p, () => 0).dueDay).toBe(6);
    expect(fsrsReview(createFsrsUnit(), 4, at(0), p, () => 0.99).dueDay).toBe(10);
    expect(fsrsReview(createFsrsUnit(), 4, at(0), p, () => 0.5).dueDay).toBe(8);
  });

  it('interval < 2.5 is not fuzzed and the generator is not called', () => {
    const never = () => {
      throw new Error('rng called');
    };
    let u = fsrsReview(createFsrsUnit(), 3, at(0), p, never);
    u = fsrsReview(u, 3, at(0, 2), p, never);
    expect(u.dueDay).toBe(2);
  });

  it('is off by default', () => {
    expect(round([4]).dueDay).toBe(8);
  });
});

describe('TZ-03 §6.2 errors', () => {
  const u = round([3]);
  it('rating not 1..4', () => {
    expect(codeOf(() => fsrsReview(u, 0 as FsrsRating, at(1)))).toBe('INVALID_RATING');
    expect(codeOf(() => fsrsReview(u, 5 as FsrsRating, at(1)))).toBe('INVALID_RATING');
  });
  it('moment not integers >= 0', () => {
    expect(codeOf(() => fsrsReview(u, 3, { day: 1.5, lesson: 1 }))).toBe('INVALID_MOMENT');
    expect(codeOf(() => fsrsReview(u, 3, { day: 1, lesson: -1 }))).toBe('INVALID_MOMENT');
    expect(codeOf(() => fsrsRetrievability(u, -1))).toBe('INVALID_MOMENT');
  });
  it('moment earlier than the last review', () => {
    const v = fsrsReview(u, 3, at(3, 3));
    expect(codeOf(() => fsrsReview(v, 3, at(2, 5)))).toBe('TIME_REVERSED');
    expect(codeOf(() => fsrsReview(v, 3, at(3, 2)))).toBe('TIME_REVERSED');
    expect(codeOf(() => fsrsReview(v, 3, at(3, 3)))).toBeUndefined();
  });
  it('parameters: not 21 numbers or out of bounds', () => {
    const short = { ...DEFAULT_FSRS_PARAMS, w: FSRS_DEFAULT_W.slice(0, 20) };
    expect(codeOf(() => fsrsReview(u, 3, at(1), short))).toBe('INVALID_FSRS_PARAMS');
    const w = [...FSRS_DEFAULT_W];
    w[4] = 0.5;
    expect(codeOf(() => fsrsReview(u, 3, at(1), { ...DEFAULT_FSRS_PARAMS, w }))).toBe(
      'INVALID_FSRS_PARAMS',
    );
  });
  it('fuzz on without a generator', () => {
    const p = { ...DEFAULT_FSRS_PARAMS, fuzz: true };
    expect(codeOf(() => fsrsReview(u, 3, at(1), p))).toBe('FUZZ_WITHOUT_RNG');
  });
});

describe('TZ-03 §8 example 1: round and difficulty D', () => {
  const rows: Array<[FsrsRating[], number, number, number[]]> = [
    [[3, 3], 2.11, 2.31, [2, 13, 59, 222, 720]],
    [[1, 3, 3], 6.39, 0.28, [1, 3, 10, 29, 77]],
    [[1, 1, 3, 3], 8.78, 0.13, [1, 2, 4, 8, 16]],
    [[1, 1, 1, 1, 3, 3], 9.82, 0.03, [1, 2, 3, 4, 6]],
  ];
  for (const [ratings, d, s, days] of rows) {
    it(`round ${ratings.join(' ')}`, () => {
      const u = round(ratings);
      expect(u.state).toBe('review');
      expect(fix(u.d, 2)).toBe(d);
      expect(fix(u.s, 2)).toBe(s);
      expect(goodOnDue(u, 5).days).toEqual(days);
    });
  }

  it('always Good: pauses 2, 11, 46, 163, 498', () => {
    const days = [0, ...goodOnDue(round([3, 3]), 5).days];
    expect(days.slice(1).map((d, i) => d - (days[i] as number))).toEqual([2, 11, 46, 163, 498]);
  });
});

// R for A after lessons 2 and 5 differs from the source spec (0.694, 0.702): py-fsrs counted
// 14 full days there; by TZ-03 §3 (day-number difference) t = 15. See TZ-03 §8 example 2.
describe('TZ-03 §8 example 2: daily limit (deadline day 20, today day 5)', () => {
  const B = play([[3, 0, 1], [3, 2, 1]]);
  const R20 = (u: FsrsUnit) => fix(fsrsRetrievability(u, 20), 3);

  it('B: Good d0, Good d2', () => {
    expect(fix(B.s, 2)).toBe(10.96);
    expect(R20(B)).toBe(0.863);
  });

  it('new unit: Good d5', () => {
    const n = play([[3, 5, 1]]);
    expect(fix(n.s, 2)).toBe(2.31);
    expect(R20(n)).toBe(0.735);
  });

  it('A: as B, Again d5 l1, then Good in lessons 2..5', () => {
    let a = fsrsReview(B, 1, at(5, 1));
    expect([fix(a.s, 2), R20(a)]).toEqual([1.38, 0.685]);
    const expected: Array<[number, number | null]> = [
      [1.42, 0.688],
      [1.46, null],
      [1.5, null],
      [1.53, 0.695],
    ];
    expected.forEach(([s, r], i) => {
      a = fsrsReview(a, 3, at(5, i + 2));
      expect(fix(a.s, 2)).toBe(s);
      if (r !== null) expect(R20(a)).toBe(r);
    });
  });
});

describe('TZ-03 §8 example 3: stability towards the mastery threshold', () => {
  it('Good once a day from day 0: after tests 5, 10, 21', () => {
    let u = createFsrsUnit();
    const seen: Record<number, number> = {};
    for (let t = 1; t <= 21; t++) {
      u = fsrsReview(u, 3, at(t - 1));
      if (t === 5 || t === 10 || t === 21) seen[t] = fix(u.s, 1);
    }
    expect(seen).toEqual({ 5: 20.6, 10: 40.3, 21: 79.4 });
  });

  it('FSRS schedule: Good d0 l1, d0 l2, d2, d13 → S 46.3', () => {
    const u = play([[3, 0, 1], [3, 0, 2], [3, 2, 1], [3, 13, 1]]);
    expect(fix(u.s, 1)).toBe(46.3);
  });

  it('FSRS schedule, Again on day 720 (S 497.88) → 6.89', () => {
    const { days, unit } = goodOnDue(round([3, 3]), 4);
    expect(days).toEqual([2, 13, 59, 222]);
    expect(fix(unit.s, 2)).toBe(497.88);
    expect(unit.dueDay).toBe(720);
    expect(fix(fsrsReview(unit, 1, at(720)).s, 2)).toBe(6.89);
  });
});
