// Deck engine tests: rules of TZ-05 §6–§10 and control examples of TZ-05 §13.
import { describe, expect, it } from 'vitest';
import {
  CoreError,
  DEFAULT_DECK_SETTINGS,
  applyGrade,
  createDeck,
  deckReport,
  nextLesson,
} from '../src/index.ts';
import type { Deck, DeckSettings, DeckUnit, Grade } from '../src/index.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `U${i}`);
const unit = (deck: Deck, id: string) => deck.units.find((u) => u.itemId === id) as DeckUnit;

/** Button for a test: unit id and how many tests the unit had before this one. */
type Script = (itemId: string, testsBefore: number) => Grade;

interface LessonLog {
  readonly at: string;
  readonly intro: string;
  readonly tests: string;
}

/** Runs a whole deck to the deadline (like TZ-05 §11 without a learner model) and logs every lesson. */
function play(n: number, settings: Partial<DeckSettings>, script: Script): { deck: Deck; log: LessonLog[] } {
  let deck = createDeck(ids(n), { ...DEFAULT_DECK_SETTINGS, ...settings });
  const log: LessonLog[] = [];
  for (let day = 0; day < deck.settings.deadlineDays; day++) {
    for (let lesson = 1; lesson <= deck.settings.lessonsPerDay; lesson++) {
      deck = nextLesson(deck, { day, lesson });
      const tests: string[] = [];
      for (const id of deck.lessonItems) {
        const b = script(id, unit(deck, id).tests);
        deck = applyGrade(deck, id, b);
        tests.push(`${id} ${b}`);
      }
      log.push({ at: `д${day} у${lesson}`, intro: deck.introItems.join(' ') || '—', tests: tests.join(', ') || '—' });
    }
  }
  return { deck, log };
}

const row = (at: string, intro: string, tests: string): LessonLog => ({ at, intro, tests });
const all5: Script = () => 5;

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof CoreError ? e.code : 'not CoreError';
  }
  return undefined;
}

describe('TZ-05 §4 constants', () => {
  it('norm', () => {
    expect(DEFAULT_DECK_SETTINGS).toEqual({
      unitsPerLesson: 5,
      lessonsPerDay: 5,
      deadlineDays: 21,
      deckGoal: 90,
      readyR: 0.9,
      newPerDay: 8,
      newMinDays: 0,
      buttonMap: '1.1',
      roundMode: 'a',
      exitStreak: 2,
    });
  });
});

describe('TZ-05 §13 control examples', () => {
  it('example 1: the run of 07.12 — new units first, introductions take slots, no empty slots', () => {
    // 25 units, 5 × 5, deadline 2 days, ideal learner (always «5»), NEW_PER_DAY 8.
    const { deck, log } = play(25, { unitsPerLesson: 5, lessonsPerDay: 5, deadlineDays: 2 }, all5);
    expect(log).toEqual([
      row('д0 у1', 'U0 U1 U2 U3 U4', '—'),
      row('д0 у2', 'U5 U6 U7', 'U0 5, U1 5'),
      row('д0 у3', '—', 'U2 5, U3 5, U4 5, U5 5, U6 5'),
      row('д0 у4', '—', 'U7 5, U0 5, U1 5, U2 5, U3 5'),
      row('д0 у5', '—', 'U4 5, U5 5, U6 5, U7 5, U0 5'),
      row('д1 у1', 'U8 U9 U10 U11 U12', '—'),
      row('д1 у2', 'U13 U14 U15', 'U8 5, U9 5'),
      row('д1 у3', '—', 'U10 5, U11 5, U12 5, U13 5, U14 5'),
      row('д1 у4', '—', 'U15 5, U8 5, U9 5, U10 5, U11 5'),
      row('д1 у5', '—', 'U12 5, U13 5, U14 5, U15 5, U1 5'),
    ]);
    const rep = deckReport(deck);
    expect(rep.units.slice(0, 2).map((u) => [u.itemId, u.s, u.rDeadline, u.tests])).toEqual([
      ['U0', 2.3065, 0.9095, 3],
      ['U1', 7.3192, 0.9808, 3],
    ]);
    expect(rep.units.slice(2, 8).every((u) => u.s === 2.3065 && u.rDeadline === 0.9095)).toBe(true);
    expect(rep.units.slice(8, 16).every((u) => u.s === 2.3065 && u.rDeadline === 0.9468)).toBe(true);
    expect(rep.units.slice(16).every((u) => !u.introduced && u.rDeadline === 0)).toBe(true);
    expect(rep.readyCount).toBe(16);
    expect(rep.goalReached).toBe(false); // 64% < 90%
  });

  it('example 2: introduction takes a slot, same-day repeats, «1» outside a round', () => {
    const script: Script = (id, before) => (id === 'U0' && before === 2 ? 1 : 5);
    const { deck, log } = play(3, { unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 4 }, script);
    expect(log).toEqual([
      row('д0 у1', 'U0 U1', '—'),
      row('д0 у2', 'U2', 'U0 5'),
      row('д1 у1', '—', 'U1 5, U2 5'),
      row('д1 у2', '—', 'U0 5, U1 5'),
      row('д2 у1', '—', 'U2 5, U1 5'),
      row('д2 у2', '—', 'U0 1, U2 5'),
      row('д3 у1', '—', 'U0 5, U2 5'),
      row('д3 у2', '—', 'U0 5, U1 5'),
    ]);
    const rep = deckReport(deck);
    expect(rep.units.map((u) => [u.itemId, u.d, u.s, u.rDeadline, u.tests])).toEqual([
      ['U0', 7.3678, 3.0523, 0.958, 5],
      ['U1', 2.0974, 11.9983, 0.988, 4],
      ['U2', 2.0974, 11.9947, 0.988, 4],
    ]);
    expect(rep.readyCount).toBe(3);
    expect(rep.goalReached).toBe(true);
  });

  describe('example 3: round variants', () => {
    // U0: 1, 1, 5, 5, then 5; U1: 5, 5, then 5.
    const script: Script = (id, before) => (id === 'U0' && before < 2 ? 1 : 5);
    const settings = { unitsPerLesson: 2, lessonsPerDay: 5, deadlineDays: 2 };
    // Same lessons in every variant: after the rounds, same-day repeats keep both slots busy (decision 07.12 evening: 2).
    const lessons = [
      row('д0 у1', 'U0 U1', '—'),
      row('д0 у2', '—', 'U0 1, U1 5'),
      row('д0 у3', '—', 'U0 1, U1 5'),
      ...[4, 5].map((l) => row(`д0 у${l}`, '—', 'U0 5, U1 5')),
      ...[1, 2, 3, 4, 5].map((l) => row(`д1 у${l}`, '—', 'U0 5, U1 5')),
    ];
    const finalOf = (deck: Deck) => deckReport(deck).units.map((u) => [u.itemId, u.d, u.s, u.rDeadline]);

    it('а', () => {
      const { deck, log } = play(2, { ...settings, roundMode: 'a' }, script);
      expect(log).toEqual(lessons);
      expect(finalOf(deck)).toEqual([
        ['U0', 8.7115, 0.9892, 0.8993],
        ['U1', 2.0631, 7.327, 0.9808],
      ]);
      expect(deckReport(deck).units[0]?.ready).toBe(false);
    });

    it('б', () => {
      const { deck, log } = play(2, { ...settings, roundMode: 'b' }, script);
      expect(log).toEqual(lessons);
      expect(finalOf(deck)).toEqual([
        ['U0', 6.3574, 1.9401, 0.9389],
        ['U1', 2.0699, 7.3231, 0.9808],
      ]);
    });

    it('в', () => {
      const { deck, log } = play(2, { ...settings, roundMode: 'c' }, script);
      expect(log).toEqual(lessons);
      expect(finalOf(deck)).toEqual([
        ['U0', 2.0836, 7.3153, 0.9808],
        ['U1', 2.0699, 7.3231, 0.9808],
      ]);
    });

    it('б, в: state at the round exit (U1 — д0 у3, U0 — д0 у5)', () => {
      const atExit = (roundMode: DeckSettings['roundMode']) => {
        let deck = createDeck(ids(2), { ...DEFAULT_DECK_SETTINGS, ...settings, roundMode });
        const out: Record<string, [string, number | null, number | null]> = {};
        for (let lesson = 1; lesson <= 5; lesson++) {
          deck = nextLesson(deck, { day: 0, lesson });
          for (const id of deck.lessonItems) {
            const wasIn = unit(deck, id).inRound;
            deck = applyGrade(deck, id, script(id, unit(deck, id).tests));
            const u = unit(deck, id);
            if (wasIn && !u.inRound) out[id] = [u.fsrs.state, u.fsrs.d, u.fsrs.s];
          }
        }
        return [out.U0, out.U1];
      };
      expect(atExit('b')).toEqual([
        ['review', 6.4133, 0.212],
        ['review', 2.1181, 2.3065],
      ]);
      expect(atExit('c')).toEqual([
        ['review', 2.1181, 2.3065],
        ['review', 2.1181, 2.3065],
      ]);
    });
  });

  it('example 4: deadline in 1 day; a unit in a round can be ready', () => {
    const { deck, log } = play(3, { unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 1 }, all5);
    expect(log).toEqual([row('д0 у1', 'U0 U1', '—'), row('д0 у2', '—', 'U0 5, U1 5')]);
    const rep = deckReport(deck);
    expect(rep.units.map((u) => [u.itemId, u.inRound, u.s, u.rDeadline, u.ready])).toEqual([
      ['U0', true, 2.3065, 0.9468, true],
      ['U1', true, 2.3065, 0.9468, true],
      ['U2', false, null, 0, false],
    ]);
    expect(rep.readyCount).toBe(2);
  });
});

describe('TZ-05 §7 lesson composition', () => {
  it('new units come first and take slots; never tested in the lesson of their introduction', () => {
    let deck = createDeck(ids(5), { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 2, lessonsPerDay: 5, deadlineDays: 3, newPerDay: 3 });
    deck = nextLesson(deck, { day: 0, lesson: 1 });
    expect(deck.introItems).toEqual(['U0', 'U1']);
    expect(deck.lessonItems).toEqual([]);
    expect(codeOf(() => applyGrade(deck, 'U0', 5))).toBe('NOT_IN_LESSON');
    deck = nextLesson(deck, { day: 0, lesson: 2 });
    expect(deck.introItems).toEqual(['U2']); // daily limit 3
    expect(deck.lessonItems).toEqual(['U0']);
    expect(codeOf(() => applyGrade(deck, 'U2', 5))).toBe('NOT_IN_LESSON');
    deck = nextLesson(applyGrade(deck, 'U0', 5), { day: 0, lesson: 3 });
    expect(deck.introItems).toEqual([]);
    expect(deck.lessonItems).toEqual(['U1', 'U2']); // never tested (R = 0) before U0
  });

  it('same-day repeats fill slots only after every other candidate', () => {
    // 1 unit, 1 slot: after the round exit the unit is tested again the same day instead of an empty slot.
    let deck = createDeck(['U0'], { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 1, lessonsPerDay: 5, deadlineDays: 2 });
    deck = nextLesson(deck, { day: 0, lesson: 1 });
    for (let lesson = 2; lesson <= 5; lesson++) {
      deck = nextLesson(deck, { day: 0, lesson });
      expect(deck.lessonItems).toEqual(['U0']);
      deck = applyGrade(deck, 'U0', 5);
    }
    expect(unit(deck, 'U0').tests).toBe(4);
  });

  it('a unit appears at most once per lesson', () => {
    const { log } = play(12, { unitsPerLesson: 4, lessonsPerDay: 5, deadlineDays: 6 }, (id, b) => ((Number(id.slice(1)) + b) % 3 === 0 ? 1 : 5));
    for (const l of log) {
      const items = [...l.intro.split(' '), ...l.tests.split(', ').map((t) => t.split(' ')[0])].filter((x) => x && x !== '—');
      expect(new Set(items).size).toBe(items.length);
    }
  });

  it('NEW_MIN_DAYS: no new units when fewer days are left', () => {
    let deck = createDeck(ids(4), { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 3, newMinDays: 3 });
    deck = nextLesson(deck, { day: 0, lesson: 1 });
    expect(deck.introItems).toEqual(['U0', 'U1']); // 3 days left
    deck = nextLesson(deck, { day: 1, lesson: 1 });
    expect(deck.introItems).toEqual([]); // 2 days left < N
  });

  it('newPerDay 0: nothing is ever introduced', () => {
    const { log } = play(3, { unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 2, newPerDay: 0 }, all5);
    expect(log.every((l) => l.intro === '—' && l.tests === '—')).toBe(true);
  });

  it('lesson moments: range and order', () => {
    const deck = createDeck(ids(2), { ...DEFAULT_DECK_SETTINGS, lessonsPerDay: 2, deadlineDays: 2 });
    expect(codeOf(() => nextLesson(deck, { day: 2, lesson: 1 }))).toBe('INVALID_MOMENT');
    expect(codeOf(() => nextLesson(deck, { day: 0, lesson: 0 }))).toBe('INVALID_MOMENT');
    expect(codeOf(() => nextLesson(deck, { day: 0, lesson: 3 }))).toBe('INVALID_MOMENT');
    const d1 = nextLesson(deck, { day: 1, lesson: 1 });
    expect(codeOf(() => nextLesson(d1, { day: 1, lesson: 1 }))).toBe('TIME_REVERSED');
    expect(codeOf(() => nextLesson(d1, { day: 0, lesson: 2 }))).toBe('TIME_REVERSED');
  });
});

describe('TZ-05 §6 buttons and rounds', () => {
  const lesson2 = (settings: Partial<DeckSettings>) => {
    let deck = createDeck(['U0'], { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 1, lessonsPerDay: 5, deadlineDays: 3, ...settings });
    deck = nextLesson(deck, { day: 0, lesson: 1 });
    return nextLesson(deck, { day: 0, lesson: 2 });
  };

  it('button map 1.1 and 1.2 (TZ-05 §6.1)', () => {
    const r11 = (b: Grade) => applyGrade(lesson2({ buttonMap: '1.1' }), 'U0', b).lastApplied?.rating;
    const r12 = (b: Grade) => applyGrade(lesson2({ buttonMap: '1.2' }), 'U0', b).lastApplied?.rating;
    expect([r11(1), r11(3), r11(5)]).toEqual([1, 2, 3]);
    expect([r12(1), r12(3), r12(5)]).toEqual([1, 3, 4]);
  });

  it('round «5 5» with 1.2 gives S = 13.0461 (TZ-05 §6.1)', () => {
    let deck = applyGrade(lesson2({ buttonMap: '1.2' }), 'U0', 5);
    deck = applyGrade(nextLesson(deck, { day: 0, lesson: 3 }), 'U0', 5);
    expect(unit(deck, 'U0').fsrs.s).toBe(13.0461);
    expect(unit(deck, 'U0').inRound).toBe(false);
  });

  it('«3» and «1» reset the streak; EXIT_STREAK «5» in a row end the round', () => {
    let deck = lesson2({ exitStreak: 2 });
    const step = (lesson: number, b: Grade) => {
      deck = applyGrade(deck, 'U0', b);
      deck = nextLesson(deck, { day: 0, lesson });
    };
    step(3, 5);
    expect(unit(deck, 'U0').streak5).toBe(1);
    step(4, 3);
    expect(unit(deck, 'U0').streak5).toBe(0);
    step(5, 5);
    deck = applyGrade(deck, 'U0', 5);
    expect(unit(deck, 'U0').inRound).toBe(false);
  });

  it('variants б, в: round presses only go to the journal', () => {
    for (const roundMode of ['b', 'c'] as const) {
      const deck = applyGrade(lesson2({ roundMode }), 'U0', 1);
      expect(deck.lastApplied).toEqual({ itemId: 'U0', button: 1, rating: null });
      expect(unit(deck, 'U0').fsrs.s).toBeNull();
      expect(unit(deck, 'U0').roundFails).toBe(1);
    }
  });

  it('variant б exit rating: 0 / 1 / ≥ 2 fails → Good / Hard / Again (D 2.1181 / 5.1122 / 6.4133)', () => {
    const exitD = (presses: Grade[]) => {
      let deck = lesson2({ roundMode: 'b' });
      presses.forEach((b, i) => {
        if (i > 0) deck = nextLesson(deck, { day: 0, lesson: 2 + i });
        deck = applyGrade(deck, 'U0', b);
      });
      return [deck.lastApplied?.rating, unit(deck, 'U0').fsrs.d, unit(deck, 'U0').fsrs.state];
    };
    expect(exitD([5, 5])).toEqual([3, 2.1181, 'review']);
    expect(exitD([1, 5, 5])).toEqual([2, 5.1122, 'review']);
    expect(exitD([1, 1, 5, 5])).toEqual([1, 6.4133, 'review']);
  });

  it('«1» outside a round: FSRS Again, then a new round (decision 5А)', () => {
    const { deck } = play(1, { unitsPerLesson: 1, lessonsPerDay: 3, deadlineDays: 2 }, (_id, before) => (before === 2 ? 1 : 5));
    // Tests: д0 у2 5, д0 у3 5 (exit), д1 у1 1 (outside the round → round), д1 у2 5, д1 у3 5 (exit).
    expect(unit(deck, 'U0').tests).toBe(5);
    expect(unit(deck, 'U0').inRound).toBe(false);
  });

  it('variants б, в: the «1» outside a round is a normal review', () => {
    for (const roundMode of ['b', 'c'] as const) {
      let deck = createDeck(['U0'], { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 1, lessonsPerDay: 3, deadlineDays: 3, roundMode });
      deck = nextLesson(deck, { day: 0, lesson: 1 });
      deck = applyGrade(nextLesson(deck, { day: 0, lesson: 2 }), 'U0', 5);
      deck = applyGrade(nextLesson(deck, { day: 0, lesson: 3 }), 'U0', 5);
      deck = nextLesson(deck, { day: 1, lesson: 1 });
      expect(deck.lessonItems).toEqual(['U0']);
      deck = applyGrade(deck, 'U0', 1);
      expect(deck.lastApplied?.rating).toBe(1);
      expect(unit(deck, 'U0').inRound).toBe(true);
      expect(unit(deck, 'U0').roundFails).toBe(0);
    }
  });
});

describe('TZ-05 §9 errors', () => {
  it('button, unit not in lesson, grading twice', () => {
    let deck = createDeck(ids(2), { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 1, lessonsPerDay: 2, deadlineDays: 2, newPerDay: 1 });
    expect(codeOf(() => applyGrade(deck, 'U0', 5))).toBe('NOT_IN_LESSON');
    deck = nextLesson(nextLesson(deck, { day: 0, lesson: 1 }), { day: 0, lesson: 2 });
    expect(deck.lessonItems).toEqual(['U0']);
    expect(codeOf(() => applyGrade(deck, 'U0', 2 as Grade))).toBe('INVALID_BUTTON');
    expect(codeOf(() => applyGrade(deck, 'U1', 5))).toBe('NOT_IN_LESSON');
    deck = applyGrade(deck, 'U0', 5);
    expect(codeOf(() => applyGrade(deck, 'U0', 5))).toBe('ALREADY_GRADED');
  });

  it('deck settings', () => {
    expect(codeOf(() => createDeck([]))).toBe('INVALID_DECK');
    expect(codeOf(() => createDeck(['U0', 'U0']))).toBe('INVALID_DECK');
    expect(codeOf(() => createDeck(['U0'], { ...DEFAULT_DECK_SETTINGS, deckGoal: 70 }))).toBe('INVALID_DECK');
    expect(codeOf(() => createDeck(['U0'], { ...DEFAULT_DECK_SETTINGS, newPerDay: 9 }))).toBe('INVALID_DECK');
  });

  it('operations do not mutate the input deck', () => {
    const deck = createDeck(ids(2), { ...DEFAULT_DECK_SETTINGS, unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 2 });
    const snap = JSON.stringify(deck);
    const d1 = nextLesson(deck, { day: 0, lesson: 1 });
    expect(JSON.stringify(deck)).toBe(snap);
    const snap1 = JSON.stringify(d1);
    const d2 = nextLesson(d1, { day: 0, lesson: 2 });
    applyGrade(d2, 'U0', 5);
    expect(JSON.stringify(d1)).toBe(snap1);
  });
});
