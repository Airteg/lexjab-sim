// Base and deck together: rules of TZ-08 §2–§12 and control examples of TZ-08 §15.
import { describe, expect, it } from 'vitest';
import {
  CoreError,
  DEFAULT_BASE_SETTINGS,
  DEFAULT_DECK_SETTINGS,
  STATE_VERSION,
  addUnits,
  applyBaseGrade,
  applyGrade,
  changeBasePlan,
  changeDeckPlan,
  createBase,
  createDeck,
  createDeckFromBase,
  deadlineDay,
  deadlineR,
  deckReport,
  extraLesson,
  flawlessReport,
  fsrsRetrievability,
  introduceUnit,
  loadBase,
  loadDeck,
  nextBaseLesson,
  nextLesson,
  replayDeckLesson,
  replayLesson,
  returnDeckToBase,
  setUnitActive,
  setUnitSuspended,
} from '../src/index.ts';
import type { Base, BaseUnit, Deck, DeckSettings, DeckUnit, Grade } from '../src/index.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `U${i}`);
const bUnit = (b: Base, id: string) => b.units.find((u) => u.itemId === id) as BaseUnit;
const dUnit = (d: Deck, id: string) => d.units.find((u) => u.itemId === id) as DeckUnit;
const base = (n: number, unitsPerLesson: number, lessonsPerDay = 2) => createBase(ids(n), { ...DEFAULT_BASE_SETTINGS, unitsPerLesson, lessonsPerDay });
const deckSettings = (s: Partial<DeckSettings>): DeckSettings => ({ ...DEFAULT_DECK_SETTINGS, ...s });

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof CoreError ? e.code : 'not CoreError';
  }
  return undefined;
}

/** What happened in a lesson: shown new units and graded units. Buttons default to «5»; null = the lesson broke off before the unit. */
interface Play {
  readonly buttons?: Readonly<Record<string, Grade | null>>;
  readonly shown?: readonly string[];
}

function playBase(b: Base, day: number, lesson: number, p: Play = {}): { base: Base; intro: string; tests: string } {
  let cur = nextBaseLesson(b, { day, lesson });
  for (const id of cur.introItems) if (p.shown === undefined || p.shown.includes(id)) cur = introduceUnit(cur, id);
  for (const id of cur.lessonItems) {
    const g = p.buttons?.[id];
    if (g !== null) cur = applyBaseGrade(cur, id, g ?? 5);
  }
  return { base: cur, intro: cur.introItems.join(' '), tests: cur.lessonItems.join(' ') };
}

function playDeck(d: Deck, day: number, lesson: number): { deck: Deck; intro: string; tests: string } {
  let cur = nextLesson(d, { day, lesson });
  for (const id of cur.introItems) cur = introduceUnit(cur, id);
  for (const id of cur.lessonItems) cur = applyGrade(cur, id, 5);
  return { deck: cur, intro: cur.introItems.join(' '), tests: cur.lessonItems.join(' ') };
}

/** Plays base lessons one after another and returns the state and «intro | tests» lines. */
function run(b: Base, moments: readonly (readonly [number, number, Play?])[]): { base: Base; log: string[] } {
  const log: string[] = [];
  let cur = b;
  for (const [day, lesson, p] of moments) {
    const r = playBase(cur, day, lesson, p);
    cur = r.base;
    log.push(`${r.intro} | ${r.tests}`);
  }
  return { base: cur, log };
}

/** Example 1 up to the end of the deck. */
function example1() {
  const b1 = run(base(3, 2), [[0, 1], [0, 2], [1, 1], [1, 2]]);
  const grown = addUnits(b1.base, ['U3']);
  let deck = createDeckFromBase(grown, ['U1', 'U2', 'U3'], 10, deckSettings({ unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 2 }));
  const log: string[] = [];
  const u1AfterDay: { r: number; successDays: number; ready: boolean }[] = [];
  for (let day = 10; day <= 12; day++) {
    for (let lesson = 1; lesson <= 2; lesson++) {
      const r = playDeck(deck, day, lesson);
      deck = r.deck;
      log.push(`${r.intro} | ${r.tests}`);
    }
    const line = deckReport(deck).units.find((u) => u.itemId === 'U1');
    u1AfterDay.push({ r: line?.rDeadline ?? -1, successDays: line?.successDays ?? -1, ready: line?.ready ?? false });
  }
  return { baseLog: b1.log, before: b1.base, grown, deck, log, u1AfterDay };
}

describe('TZ-08 §15 control examples', () => {
  it('example 1: base → deck → base', () => {
    const x = example1();
    expect(x.baseLog).toEqual(['U0 U1 | ', ' | U0 U1', ' | U0 U1', 'U2 | ']);
    for (const id of ['U0', 'U1']) expect(bUnit(x.before, id).fsrs).toMatchObject({ s: 18.0149, dueDay: 19 });
    expect(x.log).toEqual(['U3 | U2', ' | U3 U2', ' | U3 U1', ' | U2 U3', ' | U2 U3', ' | U1 U2']);
    // A known unit with R above the threshold is not ready before a success in this deck.
    expect(x.u1AfterDay[0]).toEqual({ r: 0.9302, successDays: 0, ready: false });
    expect(dUnit(x.deck, 'U1')).toMatchObject({ successDays: 2, fsrs: { s: 96.6521, dueDay: 109 } });
    expect(dUnit(x.deck, 'U2')).toMatchObject({ successDays: 3, fsrs: { s: 26.8227, dueDay: 39 } });
    expect(dUnit(x.deck, 'U3')).toMatchObject({ successDays: 2, fsrs: { s: 26.8227, dueDay: 39 } });

    const back = returnDeckToBase(x.grown, x.deck);
    expect(back.units.map((u) => u.itemId)).toEqual(['U0', 'U1', 'U2', 'U3']);
    expect(bUnit(back, 'U0')).toEqual(bUnit(x.grown, 'U0'));
    expect(bUnit(back, 'U1').fsrs).toEqual(dUnit(x.deck, 'U1').fsrs);
    expect(back.now).toEqual({ day: 12, lesson: 2 });
    const after = run(back, [[13, 1], [19, 1]]);
    expect(after.log).toEqual([' | ', ' | U0']);
    expect(bUnit(after.base, 'U0').fsrs).toMatchObject({ s: 130.2426, dueDay: 149 });
  });

  it('example 2: a broken-off lesson', () => {
    const r = run(base(4, 3), [
      [0, 1, { shown: ['U0', 'U1'] }],
      [0, 2, { buttons: { U1: null } }],
      [0, 3],
      [0, 4],
    ]);
    expect(r.log).toEqual(['U0 U1 U2 | ', 'U2 | U0 U1', ' | U1 U2 U0', 'U3 | U1 U2']);
    for (const id of ['U0', 'U1', 'U2']) {
      expect(bUnit(r.base, id)).toMatchObject({ inRound: false, fsrs: { s: 13.0461, dueDay: 13 } });
    }
    expect(r.base.introducedToday).toBe(4);
    const first = playBase(base(4, 3), 0, 1, { shown: ['U0', 'U1'] }).base;
    expect(first.introducedToday).toBe(2);
    expect(bUnit(first, 'U2').introduced).toBeNull();
  });

  it('example 3: archive', () => {
    const a = run(base(3, 2), [[0, 1], [0, 2], [1, 1]]);
    const archived = setUnitActive(a.base, 'U0', false);
    expect(bUnit(archived, 'U0').fsrs).toMatchObject({ s: 18.0149, dueDay: 19 });
    const b = run(archived, [[1, 2], [2, 1], [2, 2], [19, 1]]);
    expect(b.log).toEqual(['U2 | ', ' | U2', ' | U2', ' | U1 U2']);
    const back = setUnitActive(b.base, 'U0', true);
    expect(fsrsRetrievability(bUnit(back, 'U0').fsrs, 60)).toBe(0.8012);
    const c = run(back, [[60, 1]]);
    expect(c.log).toEqual([' | U0']);
    expect(bUnit(c.base, 'U0').fsrs).toMatchObject({ s: 250.428, dueDay: 310 });
  });

  it('example 4: extra lessons go in a circle and change nothing', () => {
    const start = run(base(5, 5), [[0, 1], [0, 2, { buttons: { U0: 1, U1: 3, U4: 3 } }]]).base;
    expect(start.units.map((u) => u.fsrs.s)).toEqual([0.212, 1.2931, 8.2956, 8.2956, 1.2931]);
    const b = changeBasePlan(start, { unitsPerLesson: 3 });
    const snapshot = JSON.stringify(b);
    const shown: Record<string, number> = {};
    const lessons = [1, 2, 3, 4].map(() => {
      const items = extraLesson(b, 0, shown);
      for (const id of items) shown[id] = (shown[id] ?? 0) + 1;
      return items.join(' ');
    });
    expect(lessons).toEqual(['U0 U1 U4', 'U2 U3 U0', 'U1 U4 U2', 'U3 U0 U1']);
    expect(JSON.stringify(b)).toBe(snapshot);
  });

  it('example 5: extending the deadline', () => {
    const { deck } = example1();
    expect(codeOf(() => nextLesson(deck, { day: 13, lesson: 1 }))).toBe('INVALID_MOMENT');
    const longer = changeDeckPlan(deck, { deadlineDays: 3 });
    expect(deadlineDay(longer)).toBe(13);
    expect(['U1', 'U2', 'U3'].map((id) => deadlineR(longer, dUnit(longer, id)))).toEqual([0.9984, 0.9945, 0.9945]);
    expect(nextLesson(longer, { day: 13, lesson: 1 }).lessonItems).toHaveLength(2);
    // Only R(deadline) is counted anew.
    expect(longer.units.map((u) => u.fsrs)).toEqual(deck.units.map((u) => u.fsrs));
  });

  it('example 6: a unit already tested in the base today', () => {
    const b = run(base(2, 2), [[0, 1], [1, 1]]).base;
    const d0 = createDeckFromBase(b, ['U0'], 1, deckSettings({ unitsPerLesson: 1, deadlineDays: 4 }));
    const d1 = playDeck(d0, 1, 2).deck;
    expect(d1.lastApplied).toEqual({ itemId: 'U0', button: 5, rating: null, sameDay: true });
    expect(dUnit(d1, 'U0')).toMatchObject({ successDays: 0, fsrs: { s: 8.2956 } });
    const d2 = playDeck(d1, 2, 1).deck;
    expect(dUnit(d2, 'U0')).toMatchObject({ successDays: 1, fsrs: { s: 18.0149 } });
  });

  it('example 7: everything an operation changed must be saved', () => {
    const b = addUnits(run(base(3, 2), [[0, 1], [0, 2], [1, 1], [1, 2]]).base, ['U3']);
    let d = createDeckFromBase(b, ['U1', 'U2', 'U3'], 10, deckSettings({ unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 2 }));
    d = playDeck(playDeck(d, 10, 1).deck, 10, 2).deck;
    const next = nextLesson(d, { day: 11, lesson: 1 });
    // Unchanged units are the same objects, so the app can find the changed ones by reference.
    const changed = next.units.filter((u, i) => u !== d.units[i]);
    expect(changed.map((u) => u.itemId)).toEqual(['U2', 'U3']);
    const stored = { ...next, units: d.units.map((u) => changed.find((c) => c.itemId === u.itemId) ?? u) };
    expect(stored).toEqual(next);
    expect({ ...next, units: d.units }).not.toEqual(next);
  });
});

describe('TZ-08 §3 growing base', () => {
  it('starts empty: the lesson is empty', () => {
    const b = createBase([]);
    const l = nextBaseLesson(b, { day: 0, lesson: 1 });
    expect([l.introItems, l.lessonItems]).toEqual([[], []]);
  });

  it('adds units to the end, known units keep their state', () => {
    const b = run(base(2, 2), [[0, 1], [0, 2]]).base;
    const grown = addUnits(b, ['X', 'Y']);
    expect(grown.units.map((u) => u.itemId)).toEqual(['U0', 'U1', 'X', 'Y']);
    expect(grown.units.slice(0, 2)).toEqual(b.units);
    expect(bUnit(grown, 'X')).toMatchObject({ introduced: null, active: true, tests: 0 });
  });

  it('rejects known and repeated ids', () => {
    expect(codeOf(() => addUnits(base(2, 2), ['U1']))).toBe('INVALID_BASE');
    expect(codeOf(() => addUnits(base(2, 2), ['X', 'X']))).toBe('INVALID_BASE');
  });
});

describe('TZ-08 §4 archive', () => {
  it('an archived new unit is not introduced; the next one takes its place', () => {
    const b = setUnitActive(base(3, 2), 'U0', false);
    expect(nextBaseLesson(b, { day: 0, lesson: 1 }).introItems).toEqual(['U1', 'U2']);
  });

  it('a pending unit leaves the current lesson, a graded or shown one stays in the lists', () => {
    const l = nextBaseLesson(run(base(3, 3), [[0, 1]]).base, { day: 0, lesson: 2 });
    const graded = applyBaseGrade(l, 'U0', 5);
    expect(setUnitActive(graded, 'U1', false).lessonItems).toEqual(['U0', 'U2']);
    expect(setUnitActive(graded, 'U0', false).lessonItems).toEqual(['U0', 'U1', 'U2']);
    const intro = nextBaseLesson(base(2, 2), { day: 0, lesson: 1 });
    expect(setUnitActive(intro, 'U1', false).introItems).toEqual(['U0']);
    expect(setUnitActive(introduceUnit(intro, 'U1'), 'U1', false).introItems).toEqual(['U0', 'U1']);
  });

  it('unknown unit', () => {
    expect(codeOf(() => setUnitActive(base(1, 1), 'X', false))).toBe('INVALID_BASE');
  });
});

describe('TZ-08 §5 introduction', () => {
  it('composing a lesson does not introduce units, in the base and in the deck', () => {
    const b = nextBaseLesson(base(2, 2), { day: 0, lesson: 1 });
    const d = nextLesson(createDeck(ids(2)), { day: 0, lesson: 1 });
    for (const s of [b, d]) {
      expect(s.introItems).toEqual(['U0', 'U1']);
      expect(s.introducedToday).toBe(0);
      expect(s.units.every((u) => u.introduced === null && !u.inRound)).toBe(true);
    }
  });

  it('introduceUnit marks the unit at the current moment', () => {
    const d = introduceUnit(nextLesson(createDeck(ids(2)), { day: 0, lesson: 1 }), 'U1');
    expect(dUnit(d, 'U1')).toMatchObject({ introduced: { day: 0, lesson: 1 }, inRound: true });
    expect(dUnit(d, 'U0').introduced).toBeNull();
    expect(d.introducedToday).toBe(1);
  });

  it('errors', () => {
    const l = nextBaseLesson(base(3, 2), { day: 0, lesson: 1 });
    expect(codeOf(() => introduceUnit(l, 'U2'))).toBe('NOT_IN_LESSON');
    expect(codeOf(() => introduceUnit(base(1, 1), 'U0'))).toBe('NOT_IN_LESSON');
    expect(codeOf(() => introduceUnit(introduceUnit(l, 'U0'), 'U0'))).toBe('ALREADY_INTRODUCED');
  });
});

describe('TZ-08 §6 deck from the base', () => {
  it('errors: empty, repeated, unknown, archived, start day in the past', () => {
    const b = run(base(3, 3), [[4, 1]]).base;
    const make = (list: string[], day = 4) => codeOf(() => createDeckFromBase(b, list, day));
    expect(make([])).toBe('INVALID_DECK');
    expect(make(['U0', 'U0'])).toBe('INVALID_DECK');
    expect(make(['X'])).toBe('INVALID_DECK');
    expect(codeOf(() => createDeckFromBase(setUnitActive(b, 'U0', false), ['U0'], 4))).toBe('INVALID_DECK');
    expect(make(['U0'], 3)).toBe('TIME_REVERSED');
    expect(make(['U0'], 4.5)).toBe('INVALID_MOMENT');
    expect(make(['U0'])).toBeUndefined();
  });

  it('the daily limit of new units is shared with the base on the same day', () => {
    const b = playBase(base(20, 5, 5), 0, 1).base; // 5 new units today
    const d = createDeckFromBase(b, ids(20).slice(5), 0, deckSettings({ unitsPerLesson: 5 }));
    expect(nextLesson(d, { day: 0, lesson: 2 }).introItems).toEqual(['U5', 'U6', 'U7']); // 8 − 5
    expect(nextLesson(d, { day: 1, lesson: 1 }).introItems).toHaveLength(5);
    expect(codeOf(() => nextLesson(d, { day: 0, lesson: 1 }))).toBe('TIME_REVERSED');
  });

  it('lessons run from the start day to the deadline day', () => {
    const d = createDeckFromBase(base(2, 2), ['U0'], 5, deckSettings({ deadlineDays: 2 }));
    expect(deadlineDay(d)).toBe(7);
    expect(codeOf(() => nextLesson(d, { day: 4, lesson: 1 }))).toBe('INVALID_MOMENT');
    expect(codeOf(() => nextLesson(d, { day: 7, lesson: 1 }))).toBeUndefined();
    expect(codeOf(() => nextLesson(d, { day: 8, lesson: 1 }))).toBe('INVALID_MOMENT');
  });

  it('the start day does not change the course of a deck of new units', () => {
    const settings = deckSettings({ unitsPerLesson: 2, lessonsPerDay: 3, deadlineDays: 3 });
    const course = (d0: Deck, from: number) => {
      let d = d0;
      const log: string[] = [];
      for (let day = from; day <= from + 3; day++) for (let lesson = 1; lesson <= 3; lesson++) {
        const r = playDeck(d, day, lesson);
        d = r.deck;
        log.push(`${r.intro} | ${r.tests}`);
      }
      return { log, s: d.units.map((u) => u.fsrs.s) };
    };
    const plain = course(createDeck(ids(5), settings), 0);
    const shifted = course(createDeckFromBase(createBase(ids(5)), ids(5), 100, settings), 100);
    expect(shifted).toEqual(plain);
  });

  it('while the deck is active the base may grow and archive; the return keeps both', () => {
    const b = createBase(ids(3));
    const d = playDeck(createDeckFromBase(b, ['U0', 'U1'], 0), 0, 1).deck;
    const changed = setUnitActive(addUnits(b, ['X']), 'U1', false);
    const back = returnDeckToBase(changed, d);
    expect(back.units.map((u) => u.itemId)).toEqual(['U0', 'U1', 'U2', 'X']);
    expect(bUnit(back, 'U1')).toMatchObject({ active: false, introduced: { day: 0, lesson: 1 } });
    expect(Object.keys(bUnit(back, 'U0')).sort()).toEqual(Object.keys(bUnit(b, 'U0')).sort());
    expect(back.introducedToday).toBe(2);
    expect(codeOf(() => returnDeckToBase(createBase(['U0']), d))).toBe('INVALID_BASE');
  });

  it('a deck without lessons returns nothing new', () => {
    const b = run(base(2, 2), [[0, 1], [0, 2]]).base;
    const back = returnDeckToBase(b, createDeckFromBase(b, ['U0'], 3));
    expect(back.units).toEqual(b.units);
    expect(back.now).toEqual(b.now);
  });
});

describe('TZ-08 §7 suspended units', () => {
  const settings = deckSettings({ unitsPerLesson: 2, lessonsPerDay: 2, deadlineDays: 1 });

  it('are in no lesson, on the control day too, and come back unchanged', () => {
    let d = playDeck(createDeck(ids(3), settings), 0, 1).deck; // U0, U1 shown
    d = playDeck(d, 0, 2).deck; // U2 shown, U0 tested
    const s = setUnitSuspended(d, 'U0', true);
    const l1 = playDeck(s, 1, 1); // the control day: units not tested today go first
    const l2 = playDeck(l1.deck, 1, 2);
    expect(`${l1.tests} ${l2.tests}`.includes('U0')).toBe(false);
    expect(dUnit(l2.deck, 'U0').fsrs).toEqual(dUnit(d, 'U0').fsrs);
    const back = setUnitSuspended(l1.deck, 'U0', false);
    expect(nextLesson(back, { day: 1, lesson: 2 }).lessonItems[0]).toBe('U0');
  });

  it('a pending unit leaves the current lesson', () => {
    const d = nextLesson(playDeck(createDeck(ids(2), settings), 0, 1).deck, { day: 0, lesson: 2 });
    expect(d.lessonItems).toEqual(['U0', 'U1']);
    const s = setUnitSuspended(d, 'U0', true);
    expect(s.lessonItems).toEqual(['U1']);
    expect(codeOf(() => applyGrade(s, 'U0', 5))).toBe('NOT_IN_LESSON');
  });

  it('are not counted in the goal: 2 of 20 suspended, 16 ready — no, 17 — yes', () => {
    // The report reads only the FSRS state and the success days, so ready units are set directly.
    const fsrs = { ...dUnit(example1().deck, 'U1').fsrs };
    const fresh = createDeck(ids(20), deckSettings({ deadlineDays: 12 }));
    const reach = (ready: number) => {
      const units = fresh.units.map((u, i) => (i < ready ? { ...u, fsrs, introduced: { day: 0, lesson: 1 }, successDays: 1 } : u));
      return deckReport(setUnitSuspended(setUnitSuspended({ ...fresh, units }, 'U18', true), 'U19', true));
    };
    expect(reach(16)).toMatchObject({ suspendedCount: 2, readyCount: 16, readyShare: 16 / 18, goalReached: false });
    expect(reach(17)).toMatchObject({ suspendedCount: 2, readyCount: 17, goalReached: true });
  });

  it('all suspended: empty lesson, nothing ready, no goal', () => {
    const d = setUnitSuspended(createDeck(['U0'], settings), 'U0', true);
    const l = nextLesson(d, { day: 0, lesson: 1 });
    expect([l.introItems, l.lessonItems]).toEqual([[], []]);
    expect(deckReport(d)).toMatchObject({ readyShare: 0, goalReached: false, suspendedCount: 1 });
    expect(codeOf(() => setUnitSuspended(d, 'X', true))).toBe('INVALID_DECK');
  });

  it('a suspended unit returns to the base as an ordinary one', () => {
    const b = createBase(ids(2));
    const d = setUnitSuspended(createDeckFromBase(b, ids(2), 0), 'U0', true);
    expect(bUnit(returnDeckToBase(b, d), 'U0')).toEqual(bUnit(b, 'U0'));
  });
});

describe('TZ-08 §8 plan', () => {
  it('acts from the next lesson of the same day; the current lesson stays', () => {
    const b = nextBaseLesson(base(10, 2), { day: 0, lesson: 1 });
    const more = changeBasePlan(b, { unitsPerLesson: 4, lessonsPerDay: 7 });
    expect(more.introItems).toEqual(['U0', 'U1']);
    expect(more.settings).toMatchObject({ unitsPerLesson: 4, lessonsPerDay: 7, newPerDay: 8 });
    expect(nextBaseLesson(more, { day: 0, lesson: 2 }).introItems).toHaveLength(4);
    const d = changeDeckPlan(createDeck(ids(10), deckSettings({ unitsPerLesson: 2 })), { unitsPerLesson: 3 });
    expect(nextLesson(d, { day: 0, lesson: 1 }).introItems).toHaveLength(3);
  });

  it('the deadline can only be extended; bad values are rejected', () => {
    const d = createDeck(ids(2));
    expect(codeOf(() => changeDeckPlan(d, { deadlineDays: 13 }))).toBe('INVALID_DECK');
    expect(changeDeckPlan(d, { deadlineDays: 15 }).settings.deadlineDays).toBe(15);
    expect(codeOf(() => changeDeckPlan(d, { unitsPerLesson: 0 }))).toBe('INVALID_DECK');
    expect(codeOf(() => changeBasePlan(base(1, 1), { lessonsPerDay: 0 }))).toBe('INVALID_BASE');
  });

  it('days after the deadline: only an extension to today or later opens lessons', () => {
    const d = createDeck(ids(2), deckSettings({ deadlineDays: 4 }));
    expect(codeOf(() => nextLesson(changeDeckPlan(d, { deadlineDays: 5 }), { day: 9, lesson: 1 }))).toBe('INVALID_MOMENT');
    expect(codeOf(() => nextLesson(changeDeckPlan(d, { deadlineDays: 9 }), { day: 9, lesson: 1 }))).toBeUndefined();
  });

  it('the plan of a deck does not reach the base', () => {
    const b = base(3, 7, 5);
    const d = changeDeckPlan(createDeckFromBase(b, ids(3), 0), { unitsPerLesson: 8, lessonsPerDay: 6 });
    expect(returnDeckToBase(b, d).settings).toEqual(b.settings);
  });
});

describe('TZ-08 §9 extra lesson', () => {
  it('only units tested that day that take part; shorter or empty when there are few', () => {
    const b = run(base(4, 2), [[0, 1], [0, 2]]).base; // U0, U1 tested on day 0
    expect(extraLesson(b, 0)).toEqual(['U0', 'U1']);
    expect(extraLesson(b, 1)).toEqual([]);
    expect(extraLesson(setUnitActive(b, 'U0', false), 0)).toEqual(['U1']);
    let d = playDeck(createDeck(ids(3), deckSettings({ unitsPerLesson: 3 })), 0, 1).deck;
    d = playDeck(d, 0, 2).deck;
    expect(extraLesson(setUnitSuspended(d, 'U1', true), 0)).toEqual(['U0', 'U2']);
  });

  it('does not touch the next day', () => {
    const b = run(base(4, 2), [[0, 1], [0, 2]]).base;
    const before = nextBaseLesson(b, { day: 1, lesson: 1 });
    extraLesson(b, 0, { U0: 3 });
    expect(nextBaseLesson(b, { day: 1, lesson: 1 })).toEqual(before);
  });
});

describe('TZ-08 §10 lesson number', () => {
  it('has no upper bound; in the last day of a deck no new units from lesson LESSONS_PER_DAY on', () => {
    expect(codeOf(() => nextBaseLesson(base(1, 1), { day: 0, lesson: 30 }))).toBeUndefined();
    const d = createDeck(ids(9), deckSettings({ lessonsPerDay: 2, deadlineDays: 1 }));
    expect(nextLesson(d, { day: 0, lesson: 9 }).introItems).not.toEqual([]);
    expect(nextLesson(d, { day: 1, lesson: 1 }).introItems).not.toEqual([]);
    expect(nextLesson(d, { day: 1, lesson: 2 }).introItems).toEqual([]);
    expect(nextLesson(d, { day: 1, lesson: 3 }).introItems).toEqual([]);
  });
});

describe('TZ-08 §12 saved state', () => {
  const json = (x: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(x)) as Record<string, unknown>;

  it('a base and a deck survive JSON and go on the same way', () => {
    const { grown, deck } = example1();
    const b = loadBase(json(grown));
    expect(b).toEqual(grown);
    expect(nextBaseLesson(b, { day: 19, lesson: 1 })).toEqual(nextBaseLesson(grown, { day: 19, lesson: 1 }));
    const d = loadDeck(json(deck));
    expect(d).toEqual(deck);
    expect(returnDeckToBase(b, d)).toEqual(returnDeckToBase(grown, deck));
    expect([b.stateVersion, d.stateVersion]).toEqual([STATE_VERSION, STATE_VERSION]);
    expect(loadBase(json(createBase([]))).units).toEqual([]);
  });

  it('unknown versions and damaged states are rejected', () => {
    const b = json(base(2, 2));
    const d = json(createDeck(ids(2)));
    expect(codeOf(() => loadBase({ ...b, stateVersion: 2 }))).toBe('UNSUPPORTED_STATE');
    expect(codeOf(() => loadBase({ ...b, stateVersion: undefined }))).toBe('UNSUPPORTED_STATE');
    expect(codeOf(() => loadDeck({ ...d, stateVersion: 0 }))).toBe('UNSUPPORTED_STATE');
    expect(codeOf(() => loadBase(null))).toBe('INVALID_BASE');
    expect(codeOf(() => loadBase({ ...b, units: [{ itemId: 'U0' }] }))).toBe('INVALID_BASE');
    expect(codeOf(() => loadBase({ ...b, units: [...(b.units as unknown[]), ...(b.units as unknown[])] }))).toBe('INVALID_BASE');
    expect(codeOf(() => loadBase({ ...b, settings: {} }))).toBe('INVALID_BASE');
    expect(codeOf(() => loadDeck(b))).toBe('INVALID_DECK');
    expect(codeOf(() => loadBase(d))).toBe('INVALID_BASE');
    expect(codeOf(() => loadDeck({ ...d, startDay: -1 }))).toBe('INVALID_DECK');
  });
});

describe('TZ-08 purity', () => {
  it('operations do not mutate the input', () => {
    const freeze = <T>(x: T): T => {
      if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
        Object.freeze(x);
        Object.values(x).forEach(freeze);
      }
      return x;
    };
    const b = freeze(run(base(4, 2), [[0, 1], [0, 2]]).base);
    addUnits(b, ['X']);
    setUnitActive(b, 'U0', false);
    changeBasePlan(b, { unitsPerLesson: 3 });
    introduceUnit(freeze(nextBaseLesson(freeze(base(2, 2)), { day: 0, lesson: 1 })), 'U0');
    const d = freeze(createDeckFromBase(b, ['U0', 'U1', 'U2'], 1));
    const l = freeze(nextLesson(d, { day: 1, lesson: 1 }));
    const shown = freeze(introduceUnit(l, 'U2'));
    setUnitSuspended(shown, 'U0', true);
    changeDeckPlan(shown, { deadlineDays: 20 });
    extraLesson(shown, 1);
    returnDeckToBase(b, shown);
  });
});

describe('TZ-08 §10.1 replaying a lesson', () => {
  const code = (f: () => unknown): string | undefined => {
    try {
      f();
    } catch (e) {
      return e instanceof CoreError ? e.code : 'not CoreError';
    }
    return undefined;
  };
  const prng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /** One journal event; `day` of a lesson is mapped when the journal is replayed. */
  type Ev = { day: number; lesson: number; run: (b: Base, day: number) => Base };
  const history = (seed: number): { base: Base; log: Ev[] } => {
    const rnd = prng(seed);
    const log: Ev[] = [];
    let base = createBase([]);
    let added = 0;
    const apply = (day: number, lesson: number, run: Ev['run']) => {
      base = run(base, day);
      log.push({ day, lesson, run });
    };
    for (let day = 0; day < 40; day++) {
      if (rnd() < 0.15 && day > 0) continue;
      if (day % 10 === 0 || added === 0) {
        const ids = Array.from({ length: 15 }, () => `p:${++added}`);
        apply(day, 0, (b) => addUnits(b, ids));
      }
      if (rnd() < 0.2) {
        const id = `p:${1 + Math.floor(rnd() * added)}`;
        const active = !(base.units.find((u) => u.itemId === id) as BaseUnit).active;
        apply(day, 0, (b) => setUnitActive(b, id, active));
      }
      for (let lesson = 1; lesson <= 5; lesson++) {
        const next = nextBaseLesson(base, { day, lesson });
        const { introItems, lessonItems } = next;
        apply(day, lesson, (b, d) => replayLesson(b, { day: d, lesson }, introItems, lessonItems));
        expect(base).toEqual(next);
        let left = rnd() < 0.15 ? Math.floor(rnd() * 5) : 99;
        for (const id of introItems) if (left-- > 0) apply(day, lesson, (b) => introduceUnit(b, id));
        for (const id of lessonItems) {
          const x = rnd();
          const g: Grade = x < 0.12 ? 1 : x < 0.3 ? 3 : 5;
          if (left-- > 0) apply(day, lesson, (b) => applyBaseGrade(b, id, g));
        }
      }
    }
    return { base, log };
  };

  it('a replayed journal gives the same base', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { base, log } = history(seed);
      expect(log.reduce((b, e) => e.run(b, e.day), createBase([]))).toEqual(base);
    }
  });

  it('a clock one year ahead is repaired by replaying the right days', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { base, log } = history(seed);
      const wrong = log.reduce((b, e) => e.run(b, e.day >= 20 ? e.day + 365 : e.day), createBase([]));
      expect(wrong).not.toEqual(base);
      expect(log.reduce((b, e) => e.run(b, e.day), createBase([]))).toEqual(base);
    }
  });

  /** A base, then a deck of its units with suspensions, plan changes and broken lessons, then back to the base. */
  type St = { base: Base; deck: Deck | null };
  type DeckEv = { day: number; run: (s: St, day: number) => St };
  const deckHistory = (seed: number): { end: St; mid: St; log: DeckEv[] } => {
    const rnd = prng(seed);
    const log: DeckEv[] = [];
    const ids = Array.from({ length: 30 }, (_, i) => `p:${i + 1}`);
    let s: St = { base: createBase(ids), deck: null };
    const apply = (day: number, run: DeckEv['run']) => {
      s = run(s, day);
      log.push({ day, run });
    };
    const press = (): Grade => {
      const x = rnd();
      return x < 0.15 ? 1 : x < 0.35 ? 3 : 5;
    };
    for (let lesson = 1; lesson <= 4; lesson++) {
      const next = nextBaseLesson(s.base, { day: 0, lesson });
      const { introItems, lessonItems } = next;
      apply(0, (x, d) => ({ ...x, base: replayLesson(x.base, { day: d, lesson }, introItems, lessonItems) }));
      for (const id of introItems) apply(0, (x) => ({ ...x, base: introduceUnit(x.base, id) }));
      for (const id of lessonItems) {
        const g = press();
        apply(0, (x) => ({ ...x, base: applyBaseGrade(x.base, id, g) }));
      }
    }
    const chosen = ids.slice(2, 22);
    apply(1, (x, d) => ({ ...x, deck: createDeckFromBase(x.base, chosen, d, { ...DEFAULT_DECK_SETTINGS, deadlineDays: 6 }) }));
    const onDeck = (day: number, f: (k: Deck, d: number) => Deck) => apply(day, (x, d) => ({ ...x, deck: f(x.deck as Deck, d) }));
    let mid = s;
    for (let day = 1; day <= 7; day++) {
      if (rnd() < 0.15 && day > 1) continue;
      if (rnd() < 0.5) {
        const id = chosen[Math.floor(rnd() * chosen.length)] as string;
        const suspended = !((s.deck as Deck).units.find((u) => u.itemId === id) as DeckUnit).suspended;
        onDeck(day, (k) => setUnitSuspended(k, id, suspended));
      }
      if (rnd() < 0.2) onDeck(day, (k) => changeDeckPlan(k, { unitsPerLesson: 7 }));
      for (let lesson = 1; lesson <= 5; lesson++) {
        const next = nextLesson(s.deck as Deck, { day, lesson });
        const { introItems, lessonItems } = next;
        onDeck(day, (k, d) => replayDeckLesson(k, { day: d, lesson }, introItems, lessonItems));
        expect(s.deck).toEqual(next);
        let left = rnd() < 0.15 ? Math.floor(rnd() * 5) : 99;
        for (const id of introItems) if (left-- > 0) onDeck(day, (k) => introduceUnit(k, id));
        for (const id of lessonItems) {
          const g = press();
          if (left-- > 0) onDeck(day, (k) => applyGrade(k, id, g));
        }
      }
      mid = s;
    }
    apply(8, (x) => ({ base: returnDeckToBase(x.base, x.deck as Deck), deck: null }));
    return { end: s, mid, log };
  };

  it('a replayed journal with a deck gives the same base and deck', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { end, mid, log } = deckHistory(seed);
      const start: St = { base: createBase(Array.from({ length: 30 }, (_, i) => `p:${i + 1}`)), deck: null };
      expect(log.slice(0, -1).reduce((s, e) => e.run(s, e.day), start)).toEqual(mid);
      expect(log.reduce((s, e) => e.run(s, e.day), start)).toEqual(end);
      // A clock that jumps a year ahead in the middle of the deck: the wrong days break the state, the right ones repair it.
      const wrong = log.reduce((s, e) => e.run(s, e.day >= 4 ? e.day + 365 : e.day), start);
      expect(wrong).not.toEqual(end);
    }
  });

  it('a deck lesson behind the deadline can be replayed and reported', () => {
    let deck = createDeckFromBase(createBase(['a', 'b']), ['a', 'b'], 0, { ...DEFAULT_DECK_SETTINGS, deadlineDays: 1 });
    deck = introduceUnit(replayDeckLesson(deck, { day: 0, lesson: 1 }, ['a'], []), 'a');
    expect(code(() => nextLesson(deck, { day: 3, lesson: 1 }))).toBe('INVALID_MOMENT');
    deck = applyGrade(replayDeckLesson(deck, { day: 3, lesson: 1 }, [], ['a']), 'a', 5);
    expect(deckReport(deck).units[0]?.tests).toBe(1);
    expect(code(() => replayDeckLesson(deck, { day: 2, lesson: 1 }, [], ['a']))).toBe('TIME_REVERSED');
    expect(code(() => replayDeckLesson(deck, { day: 4, lesson: 1 }, [], ['b']))).toBe('INVALID_DECK');
    expect(code(() => replayDeckLesson(deck, { day: 4, lesson: 1 }, ['a'], []))).toBe('ALREADY_INTRODUCED');
    expect(code(() => replayDeckLesson(deck, { day: 4, lesson: 1 }, [], ['x']))).toBe('INVALID_DECK');
    expect(code(() => replayDeckLesson(setUnitSuspended(deck, 'a', true), { day: 4, lesson: 1 }, [], ['a']))).toBe('INVALID_DECK');
  });

  it('rejects a lesson that could not take place', () => {
    const b0 = createBase(['a', 'b', 'c']);
    let b = replayLesson(b0, { day: 3, lesson: 1 }, ['a', 'b'], []);
    b = introduceUnit(b, 'a');
    expect(code(() => replayLesson(b, { day: 2, lesson: 1 }, [], ['a']))).toBe('TIME_REVERSED');
    expect(code(() => replayLesson(b, { day: 3, lesson: 1 }, [], ['a']))).toBe('TIME_REVERSED');
    expect(code(() => replayLesson(b, { day: 3, lesson: 0 }, [], ['a']))).toBe('INVALID_MOMENT');
    const next = { day: 3, lesson: 2 };
    expect(code(() => replayLesson(b, next, ['a'], []))).toBe('ALREADY_INTRODUCED');
    expect(code(() => replayLesson(b, next, [], ['b']))).toBe('INVALID_BASE');
    expect(code(() => replayLesson(b, next, [], ['x']))).toBe('INVALID_BASE');
    expect(code(() => replayLesson(b, next, ['b', 'b'], []))).toBe('INVALID_BASE');
    expect(code(() => replayLesson(setUnitActive(b, 'a', false), next, [], ['a']))).toBe('INVALID_BASE');
    expect(replayLesson(b, next, ['b'], ['a']).introducedToday).toBe(1);
    expect(replayLesson(b, { day: 4, lesson: 1 }, ['b'], ['a']).introducedToday).toBe(0);
  });
});

describe('TZ-08 §6.4 a learner without mistakes', () => {
  const deckOf = (n: number, deadlineDays: number): Deck =>
    createDeck(Array.from({ length: n }, (_, i) => `u${i}`), { ...DEFAULT_DECK_SETTINGS, deadlineDays, unitsPerLesson: 5, lessonsPerDay: 5 });

  it('a deck too large for its deadline gives fewer ready units than a smaller one', () => {
    expect([93, 94, 100, 150].map((n) => flawlessReport(deckOf(n, 14)).readyCount)).toEqual([93, 90, 73, 22]);
  });

  it('broken lessons do not take the lessons of the day', () => {
    let base = createBase(Array.from({ length: 40 }, (_, i) => `u${i}`));
    for (let lesson = 1; lesson <= 5; lesson++) base = nextBaseLesson(base, { day: 0, lesson });
    const deck = createDeckFromBase(base, base.units.map((u) => u.itemId), 0, { ...DEFAULT_DECK_SETTINGS, deadlineDays: 1 });
    expect(flawlessReport(deck).readyCount).toBe(0);
    expect(flawlessReport(deck, 0).readyCount).toBe(8);
    expect(flawlessReport(deck, 5)).toEqual(flawlessReport(deck));
    expect(() => flawlessReport(deck, -1)).toThrow(CoreError);
  });

  it('counts from the last lesson and leaves the deck as it was', () => {
    let deck = deckOf(20, 3);
    for (let lesson = 1; lesson <= 5; lesson++) {
      deck = nextLesson(deck, { day: 0, lesson });
      for (const id of deck.introItems) deck = introduceUnit(deck, id);
      for (const id of deck.lessonItems) deck = applyGrade(deck, id, 5);
    }
    const before = JSON.stringify(deck);
    expect(flawlessReport(deck)).toEqual(flawlessReport(deckOf(20, 3)));
    expect(JSON.stringify(deck)).toBe(before);
  });
});
