// Base engine tests: rules of TZ-06 §6–§8 and control examples of TZ-06 §12.
import { describe, expect, it } from 'vitest';
import {
  CoreError,
  DEFAULT_BASE_SETTINGS,
  DEFAULT_FSRS_PARAMS,
  applyBaseGrade,
  createBase,
  fsrsRetrievability,
  introduceUnit,
  isDue,
  nextBaseLesson as composeBaseLesson,
} from '../src/index.ts';
import type { Base, BaseSettings, BaseUnit, Grade, Moment } from '../src/index.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `U${i}`);
/** A lesson whose new units are all shown (TZ-08 §5): the examples of TZ-06 never break a lesson off. */
const nextBaseLesson = (b: Base, now: Moment): Base => {
  const next = composeBaseLesson(b, now);
  return next.introItems.reduce((acc, id) => introduceUnit(acc, id), next);
};
const unit = (b: Base, id: string) => b.units.find((u) => u.itemId === id) as BaseUnit;

/** Button for a test: unit id and how many tests the unit had before this one. */
type Script = (itemId: string, testsBefore: number) => Grade;

interface LessonLog {
  readonly at: string;
  readonly intro: string;
  readonly tests: string;
}

/** Plays the given lessons (days may be skipped) and logs every lesson. */
function play(n: number, settings: Partial<BaseSettings>, moments: readonly Moment[], script: Script): { base: Base; log: LessonLog[] } {
  let base = createBase(ids(n), { ...DEFAULT_BASE_SETTINGS, ...settings });
  const log: LessonLog[] = [];
  for (const m of moments) {
    base = nextBaseLesson(base, m);
    const tests: string[] = [];
    for (const id of base.lessonItems) {
      const b = script(id, unit(base, id).tests);
      base = applyBaseGrade(base, id, b);
      tests.push(`${id} ${b}`);
    }
    log.push({ at: `д${m.day} у${m.lesson}`, intro: base.introItems.join(' ') || '—', tests: tests.join(', ') || '—' });
  }
  return { base, log };
}

/** Every lesson of days from .. to (inclusive). */
function days(from: number, to: number, lessonsPerDay: number): Moment[] {
  const out: Moment[] = [];
  for (let day = from; day <= to; day++) for (let lesson = 1; lesson <= lessonsPerDay; lesson++) out.push({ day, lesson });
  return out;
}

const row = (at: string, intro: string, tests: string): LessonLog => ({ at, intro, tests });
const busy = (log: LessonLog[]) => log.filter((l) => l.intro !== '—' || l.tests !== '—');
const all5: Script = () => 5;

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof CoreError ? e.code : 'not CoreError';
  }
  return undefined;
}

describe('TZ-06 §4 constants', () => {
  it('norm of the shared constants', () => {
    expect(DEFAULT_BASE_SETTINGS).toEqual({ unitsPerLesson: 5, lessonsPerDay: 5, newPerDay: 8, buttonMap: 'hard', roundMode: 'a', exitStreak: 2 });
  });

  it('rejects invalid settings, fuzz, a bad desired retention and duplicates', () => {
    expect(codeOf(() => createBase(ids(2), { ...DEFAULT_BASE_SETTINGS, newPerDay: 9 }))).toBe('INVALID_BASE');
    expect(codeOf(() => createBase(ids(2), { ...DEFAULT_BASE_SETTINGS, unitsPerLesson: 0 }))).toBe('INVALID_BASE');
    expect(codeOf(() => createBase(ids(2), DEFAULT_BASE_SETTINGS, { ...DEFAULT_FSRS_PARAMS, fuzz: true }))).toBe('INVALID_BASE');
    expect(codeOf(() => createBase(ids(2), DEFAULT_BASE_SETTINGS, { ...DEFAULT_FSRS_PARAMS, desiredRetention: 1 }))).toBe('INVALID_BASE');
    expect(codeOf(() => createBase(['U0', 'U0']))).toBe('INVALID_BASE');
  });
});

describe('TZ-06 §12, example 1: FSRS due days, new units on free slots, empty slots', () => {
  const { base, log } = play(3, { unitsPerLesson: 2, lessonsPerDay: 2 }, days(0, 29, 2), all5);

  it('lesson composition', () => {
    expect(busy(log)).toEqual([
      row('д0 у1', 'U0 U1', '—'),
      row('д0 у2', '—', 'U0 5, U1 5'),
      row('д1 у1', '—', 'U0 5, U1 5'),
      row('д1 у2', 'U2', '—'),
      row('д2 у1', '—', 'U2 5'),
      row('д2 у2', '—', 'U2 5'),
      row('д15 у1', '—', 'U2 5'),
      row('д19 у1', '—', 'U0 5, U1 5'),
    ]);
  });

  it('S and due days', () => {
    for (const id of ['U0', 'U1']) {
      expect(unit(base, id).fsrs.s).toBe(130.2426);
      expect(unit(base, id).fsrs.dueDay).toBe(149);
    }
    expect(unit(base, 'U2').fsrs.s).toBe(98.6425);
    expect(unit(base, 'U2').fsrs.dueDay).toBe(114);
  });

  it('intermediate S: first Easy, round exits', () => {
    const at = (moments: Moment[]) => play(3, { unitsPerLesson: 2, lessonsPerDay: 2 }, moments, all5).base;
    expect(unit(at(days(0, 0, 2)), 'U0').fsrs.s).toBe(8.2956);
    const d1 = at(days(0, 1, 2));
    expect(unit(d1, 'U0').fsrs.s).toBe(18.0149);
    expect(unit(d1, 'U0').fsrs.dueDay).toBe(19);
    const d2 = at(days(0, 2, 2));
    expect(unit(d2, 'U2').fsrs.s).toBe(13.0461);
    expect(unit(d2, 'U2').fsrs.dueDay).toBe(15);
  });
});

describe('TZ-06 §12, example 2: pause, backlog, higher R first, new units after reviews', () => {
  // First test of U1 — «3», first test of U2 — «1», the rest «5».
  const script: Script = (id, before) => (before === 0 && id === 'U1' ? 3 : before === 0 && id === 'U2' ? 1 : 5);
  // Day 0: lessons 1–5; then a 19-day pause; day 20: lessons 1–3 (the example ends there).
  const moments = [...days(0, 0, 5), { day: 20, lesson: 1 }, { day: 20, lesson: 2 }, { day: 20, lesson: 3 }];
  const { base, log } = play(4, { unitsPerLesson: 2, newPerDay: 3 }, moments, script);

  it('lesson composition', () => {
    expect(busy(log)).toEqual([
      row('д0 у1', 'U0 U1', '—'),
      row('д0 у2', '—', 'U0 5, U1 3'),
      row('д0 у3', '—', 'U0 5, U1 5'),
      row('д0 у4', 'U2', 'U1 5'),
      row('д0 у5', '—', 'U2 1'),
      row('д20 у1', '—', 'U2 5, U0 5'),
      row('д20 у2', '—', 'U2 5, U1 5'),
      row('д20 у3', 'U3', '—'),
    ]);
  });

  it('R of the backlog on day 20 decides the order', () => {
    const before = play(4, { unitsPerLesson: 2, newPerDay: 3 }, days(0, 0, 5), script).base;
    expect(fsrsRetrievability(unit(before, 'U0').fsrs, 20)).toBe(0.8681);
    expect(fsrsRetrievability(unit(before, 'U1').fsrs, 20)).toBe(0.7589);
  });

  it('state after day 20', () => {
    expect(unit(base, 'U0').fsrs).toMatchObject({ s: 127.7202, dueDay: 148 });
    expect(unit(base, 'U1').fsrs).toMatchObject({ s: 82.4628, dueDay: 102 });
    expect(unit(base, 'U2').fsrs).toMatchObject({ d: 3.5813, s: 12.2691, dueDay: 32 });
    expect(unit(base, 'U3').inRound).toBe(true);
  });
});

describe('TZ-06 §7 rules', () => {
  it('no review before the FSRS due day: the lesson is shorter', () => {
    const { base } = play(1, { unitsPerLesson: 3, lessonsPerDay: 2 }, days(0, 1, 2), all5);
    const next = nextBaseLesson(base, { day: 2, lesson: 1 });
    expect(next.lessonItems).toEqual([]);
    expect(next.introItems).toEqual([]);
    expect(isDue(unit(base, 'U0'), 2)).toBe(false);
  });

  it('new units are limited by NEW_PER_DAY per day', () => {
    const { log } = play(10, { unitsPerLesson: 5, lessonsPerDay: 3, newPerDay: 3 }, days(0, 1, 3), all5);
    const introduced = (day: number) => log.filter((l) => l.at.startsWith(`д${day} `)).flatMap((l) => (l.intro === '—' ? [] : l.intro.split(' ')));
    expect(introduced(0)).toEqual(['U0', 'U1', 'U2']);
    expect(introduced(1)).toEqual(['U3', 'U4', 'U5']);
  });

  it('an introduced unit is tested not earlier than the next lesson', () => {
    const b = nextBaseLesson(createBase(ids(2)), { day: 0, lesson: 1 });
    expect(b.introItems).toEqual(['U0', 'U1']);
    expect(b.lessonItems).toEqual([]);
    expect(codeOf(() => applyBaseGrade(b, 'U0', 5))).toBe('NOT_IN_LESSON');
  });

  it('«1» on a due review starts a round; the unit comes back in the next lesson', () => {
    const script: Script = (_id, before) => (before === 2 ? 1 : 5);
    const { base, log } = play(1, { unitsPerLesson: 1, lessonsPerDay: 2 }, [...days(0, 1, 2), ...days(20, 20, 2)], script);
    expect(log.slice(-2)).toEqual([row('д20 у1', '—', 'U0 1'), row('д20 у2', '—', 'U0 5')]);
    expect(unit(base, 'U0').inRound).toBe(true);
  });

  it('time must move forward; lesson number within the day', () => {
    const b = nextBaseLesson(createBase(ids(1)), { day: 3, lesson: 2 });
    expect(codeOf(() => nextBaseLesson(b, { day: 3, lesson: 2 }))).toBe('TIME_REVERSED');
    expect(codeOf(() => nextBaseLesson(b, { day: 2, lesson: 5 }))).toBe('TIME_REVERSED');
    expect(codeOf(() => nextBaseLesson(b, { day: 4, lesson: 0 }))).toBe('INVALID_MOMENT');
  });

  it('does not mutate the input', () => {
    const b0 = createBase(ids(2));
    const snapshot = JSON.stringify(b0);
    nextBaseLesson(b0, { day: 0, lesson: 1 });
    expect(JSON.stringify(b0)).toBe(snapshot);
  });
});
