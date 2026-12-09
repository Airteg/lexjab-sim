// Deadline deck engine (spec: doc/tz-05-core-deck.md; lesson composition as changed on 07.12 evening, version 0.5.0).
// Pure: no Date, no Math.random. Moments come from the caller; FSRS fuzz must stay off (TZ-05 §1).
import { CoreError } from './errors.ts';
import { DEFAULT_FSRS_PARAMS, createFsrsUnit, fsrsRetrievability, fsrsReview } from './fsrs.ts';
import type { FsrsParams, FsrsRating, FsrsUnit, Moment } from './fsrs.ts';
import type { Grade } from './types.ts';

/**
 * Button → FSRS mapping (TZ-05 §6.1, decision 08.12): «1» = Again, «5» = Easy; «3» = Hard (norm) or Good.
 * The «3» = Good variant is a temporary switch for one experiment and will be removed.
 */
export type ButtonMap = 'hard' | 'good';

/** Round processing variants а / б / в (TZ-05 §6.3); ids are latin a / b / c. */
export type RoundMode = 'a' | 'b' | 'c';

/** Deck goal options, percent of ready units (TZ-05 §4). */
export const DECK_GOAL_OPTIONS: readonly number[] = Object.freeze([100, 90, 85, 80]);

/** Upper bound of NEW_PER_DAY (TZ-05 §4; FSRS spec §5). */
export const NEW_PER_DAY_MAX = 8;

export const BUTTON_MAPS: Readonly<Record<ButtonMap, Readonly<Record<Grade, FsrsRating>>>> = Object.freeze({
  hard: Object.freeze({ 1: 1, 3: 2, 5: 4 }),
  good: Object.freeze({ 1: 1, 3: 3, 5: 4 }),
});

/** Settings of a deck: learner settings plus algorithm constants of TZ-05 §4. */
export interface DeckSettings {
  readonly unitsPerLesson: number;
  readonly lessonsPerDay: number;
  /** Deadline day number; lessons run on days 0 .. deadlineDays − 1 (TZ-05 §3). */
  readonly deadlineDays: number;
  /** Goal: percent of ready units, one of DECK_GOAL_OPTIONS. */
  readonly deckGoal: number;
  /** Ready threshold for R(deadline). */
  readonly readyR: number;
  readonly newPerDay: number;
  /** N: new units are introduced only while days to deadline >= N. */
  readonly newMinDays: number;
  readonly buttonMap: ButtonMap;
  readonly roundMode: RoundMode;
  /** «5» in a row that end a round. */
  readonly exitStreak: number;
}

/** Norm of TZ-05 §4 and TZ-02 §7. */
export const DEFAULT_DECK_SETTINGS: DeckSettings = Object.freeze({
  unitsPerLesson: 5,
  lessonsPerDay: 5,
  deadlineDays: 21,
  deckGoal: 90,
  readyR: 0.9,
  newPerDay: 8,
  newMinDays: 0,
  buttonMap: 'hard',
  roundMode: 'a',
  exitStreak: 2,
});

/** Unit of a deck (TZ-05 §5.1). */
export interface DeckUnit {
  readonly itemId: string;
  /** Scheduler FSRS state (TZ-03 §5). */
  readonly fsrs: FsrsUnit;
  /** Moment of introduction; null = new unit. */
  readonly introduced: Moment | null;
  /** Unit is in a round. Set on introduction, so an introduced, not yet tested unit is in step 1 of TZ-05 §7. */
  readonly inRound: boolean;
  readonly streak5: number;
  /** «1» presses within the current round (variant б). */
  readonly roundFails: number;
  readonly lastTest: Moment | null;
  readonly tests: number;
}

/** Last grade applied by applyGrade, for the journal (TZ-05 §11). */
export interface AppliedGrade {
  readonly itemId: string;
  readonly button: Grade;
  /** FSRS rating applied to the scheduler state; null when the press only goes to the journal (variants б, в). */
  readonly rating: FsrsRating | null;
}

/** Deck state (TZ-05 §5.2). Plain JSON-friendly object; operations never mutate it. */
export interface Deck {
  readonly units: readonly DeckUnit[];
  readonly settings: DeckSettings;
  readonly fsrsParams: FsrsParams;
  readonly now: Moment | null;
  readonly introItems: readonly string[];
  readonly lessonItems: readonly string[];
  readonly graded: readonly string[];
  readonly introducedToday: number;
  readonly lastApplied: AppliedGrade | null;
}

/** Creates a deck of new units (TZ-05 §5). */
export function createDeck(
  itemIds: readonly string[],
  settings: DeckSettings = DEFAULT_DECK_SETTINGS,
  fsrsParams: FsrsParams = DEFAULT_FSRS_PARAMS,
): Deck {
  checkSettings(settings);
  if (fsrsParams.fuzz) throw new CoreError('INVALID_DECK', 'Deck engine needs FSRS fuzz off (TZ-05 §1)');
  if (itemIds.length === 0) throw new CoreError('INVALID_DECK', 'Deck is empty');
  if (new Set(itemIds).size !== itemIds.length) throw new CoreError('INVALID_DECK', 'Duplicate item ids');
  return {
    units: itemIds.map((itemId) => ({
      itemId,
      fsrs: createFsrsUnit(),
      introduced: null,
      inRound: false,
      streak5: 0,
      roundFails: 0,
      lastTest: null,
      tests: 0,
    })),
    settings,
    fsrsParams,
    now: null,
    introItems: [],
    lessonItems: [],
    graded: [],
    introducedToday: 0,
    lastApplied: null,
  };
}

/** R(deadline) of a unit (TZ-05 §2). */
export function deadlineR(deck: Deck, unit: DeckUnit): number {
  return fsrsRetrievability(unit.fsrs, deck.settings.deadlineDays, deck.fsrsParams);
}

/** Composes the lesson at `now` (TZ-05 §7). */
export function nextLesson(deck: Deck, now: Moment): Deck {
  const st = deck.settings;
  if (
    !Number.isInteger(now.day) ||
    !Number.isInteger(now.lesson) ||
    now.day < 0 ||
    now.day >= st.deadlineDays ||
    now.lesson < 1 ||
    now.lesson > st.lessonsPerDay
  ) {
    throw new CoreError(
      'INVALID_MOMENT',
      `Lesson must be on days 0..${st.deadlineDays - 1}, lessons 1..${st.lessonsPerDay}; got day ${now.day}, lesson ${now.lesson}`,
    );
  }
  const prev = deck.now;
  if (prev !== null && (now.day < prev.day || (now.day === prev.day && now.lesson <= prev.lesson))) {
    throw new CoreError('TIME_REVERSED', 'Lesson moment must be later than the previous lesson');
  }
  const introducedToday = prev !== null && prev.day === now.day ? deck.introducedToday : 0;

  const r = new Map(deck.units.map((u) => [u.itemId, deadlineR(deck, u)]));
  const pos = new Map(deck.units.map((u, i) => [u.itemId, i]));
  const order = (a: DeckUnit, b: DeckUnit) => compareQueue(a, b, r, pos);
  const testedToday = (u: DeckUnit) => u.lastTest !== null && u.lastTest.day === now.day;
  const ready = (u: DeckUnit) => (r.get(u.itemId) as number) >= st.readyR;
  const outOfRound = (u: DeckUnit) => !u.inRound && u.introduced !== null;
  let free = st.unitsPerLesson;

  // Step 1: new units from the first lesson of the day until the daily limit; an introduction takes a slot
  // (decisions 07.12 evening: 3, 4А). None in the last lesson before the deadline (decision 9) or when fewer than N days are left.
  const lastLesson = now.day === st.deadlineDays - 1 && now.lesson === st.lessonsPerDay;
  const daysLeft = st.deadlineDays - now.day;
  let intro: DeckUnit[] = [];
  if (!lastLesson && daysLeft >= st.newMinDays) {
    const k = Math.min(free, st.newPerDay - introducedToday);
    if (k > 0) intro = deck.units.filter((u) => u.introduced === null).slice(0, k);
  }
  free -= intro.length;

  // Step 2: round units introduced before this lesson. Step 3: review units, not ready, not tested today.
  const round = deck.units.filter((u) => u.inRound && u.introduced !== null).sort(order);
  const review = deck.units.filter((u) => outOfRound(u) && !ready(u) && !testedToday(u)).sort(order);
  const taken = [...round, ...review].slice(0, free);
  free -= taken.length;

  // Step 4: ready units not tested today.
  const readyFill = deck.units.filter((u) => outOfRound(u) && ready(u) && !testedToday(u)).sort(order).slice(0, free);
  free -= readyFill.length;

  // Step 5: units already tested today fill what is left, so slots do not stay empty (decision 07.12 evening: 2).
  // Step 6: otherwise the lesson is shorter.
  const repeats = deck.units.filter((u) => outOfRound(u) && testedToday(u)).sort(order).slice(0, free);

  const introIds = new Set(intro.map((u) => u.itemId));
  const at: Moment = { day: now.day, lesson: now.lesson };
  return {
    ...deck,
    units: deck.units.map((u) => (introIds.has(u.itemId) ? { ...u, introduced: at, inRound: true, streak5: 0, roundFails: 0 } : u)),
    now: at,
    introItems: intro.map((u) => u.itemId),
    lessonItems: [...taken, ...readyFill, ...repeats].map((u) => u.itemId),
    graded: [],
    introducedToday: introducedToday + intro.length,
    lastApplied: null,
  };
}

/** Queue order (TZ-05 §8): lower R(deadline), then earlier last test (never tested first), then deck position. */
function compareQueue(
  a: DeckUnit,
  b: DeckUnit,
  r: ReadonlyMap<string, number>,
  pos: ReadonlyMap<string, number>,
): number {
  const dr = (r.get(a.itemId) as number) - (r.get(b.itemId) as number);
  if (dr !== 0) return dr;
  const dt = compareMoments(a.lastTest, b.lastTest);
  if (dt !== 0) return dt;
  return (pos.get(a.itemId) as number) - (pos.get(b.itemId) as number);
}

export function compareMoments(a: Moment | null, b: Moment | null): number {
  if (a === null) return b === null ? 0 : -1;
  if (b === null) return 1;
  return a.day - b.day || a.lesson - b.lesson;
}

/** Settings that decide how a button changes a unit: shared by the deck (TZ-05 §6) and the base (TZ-06 §6). */
export interface GradeRules {
  readonly buttonMap: ButtonMap;
  readonly roundMode: RoundMode;
  readonly exitStreak: number;
}

/** One button on one unit at `now` (TZ-05 §6, §9): FSRS rating, round, last test. */
export function gradeUnit(
  unit: DeckUnit,
  button: Grade,
  now: Moment,
  st: GradeRules,
  params: FsrsParams,
): { unit: DeckUnit; rating: FsrsRating | null } {
  const mapped = BUTTON_MAPS[st.buttonMap][button];
  let fsrs = unit.fsrs;
  let rating: FsrsRating | null = null;
  let { inRound, streak5, roundFails } = unit;

  if (!unit.inRound) {
    // Test outside a round: a normal FSRS review in every variant (TZ-05 §6.3).
    fsrs = fsrsReview(fsrs, mapped, now, params);
    rating = mapped;
    if (button === 1) {
      // «1» outside a round starts a new round (TZ-05 §6.2, decision 5А).
      inRound = true;
      streak5 = 0;
      roundFails = 0;
    }
  } else {
    if (st.roundMode === 'a') {
      fsrs = fsrsReview(fsrs, mapped, now, params);
      rating = mapped;
    }
    streak5 = button === 5 ? streak5 + 1 : 0;
    if (button === 1) roundFails += 1;
    if (streak5 >= st.exitStreak) {
      inRound = false;
      if (st.roundMode !== 'a') {
        // Variants б, в: one FSRS rating on exit, with no learning steps, so the unit becomes Review (TZ-05 §6.3).
        const exitRating: FsrsRating = st.roundMode === 'c' ? 3 : roundFails === 0 ? 3 : roundFails === 1 ? 2 : 1;
        fsrs = fsrsReview(fsrs, exitRating, now, { ...params, learningSteps: 0, relearningSteps: 0 });
        rating = exitRating;
      }
    }
  }

  return {
    unit: { ...unit, fsrs, inRound, streak5, roundFails, lastTest: { day: now.day, lesson: now.lesson }, tests: unit.tests + 1 },
    rating,
  };
}

/** Applies a raw button to a unit of the current lesson (TZ-05 §9). */
export function applyGrade(deck: Deck, itemId: string, button: Grade): Deck {
  if (button !== 1 && button !== 3 && button !== 5) {
    throw new CoreError('INVALID_BUTTON', `Button must be 1, 3 or 5, got ${String(button)}`);
  }
  if (deck.now === null || !deck.lessonItems.includes(itemId)) {
    throw new CoreError('NOT_IN_LESSON', `Unit ${itemId} is not in the current lesson`);
  }
  if (deck.graded.includes(itemId)) {
    throw new CoreError('ALREADY_GRADED', `Unit ${itemId} is already graded in this lesson`);
  }
  const unit = deck.units.find((u) => u.itemId === itemId) as DeckUnit;
  const { unit: updated, rating } = gradeUnit(unit, button, deck.now, deck.settings, deck.fsrsParams);
  return {
    ...deck,
    units: deck.units.map((u) => (u.itemId === itemId ? updated : u)),
    graded: [...deck.graded, itemId],
    lastApplied: { itemId, button, rating },
  };
}

/** Per-unit line of the readiness report (TZ-05 §10). */
export interface UnitReport {
  readonly itemId: string;
  readonly rDeadline: number;
  readonly s: number | null;
  readonly d: number | null;
  readonly inRound: boolean;
  readonly ready: boolean;
  readonly introduced: boolean;
  readonly tests: number;
}

export interface DeckReport {
  readonly units: readonly UnitReport[];
  readonly readyCount: number;
  readonly readyShare: number;
  readonly goalReached: boolean;
}

/** Readiness report (TZ-05 §10). Ready = R(deadline) >= readyR, whatever the round state (TZ-05 §13, example 4). */
export function deckReport(deck: Deck): DeckReport {
  const units = deck.units.map((u) => {
    const r = deadlineR(deck, u);
    return {
      itemId: u.itemId,
      rDeadline: r,
      s: u.fsrs.s,
      d: u.fsrs.d,
      inRound: u.inRound,
      ready: r >= deck.settings.readyR,
      introduced: u.introduced !== null,
      tests: u.tests,
    };
  });
  const readyCount = units.filter((u) => u.ready).length;
  const readyShare = readyCount / units.length;
  return { units, readyCount, readyShare, goalReached: readyShare * 100 >= deck.settings.deckGoal - 1e-9 };
}

function checkSettings(s: DeckSettings): void {
  const int = (v: number, min: number, max = Infinity) => Number.isInteger(v) && v >= min && v <= max;
  const bad: string[] = [];
  if (!int(s.unitsPerLesson, 1)) bad.push('unitsPerLesson');
  if (!int(s.lessonsPerDay, 1)) bad.push('lessonsPerDay');
  if (!int(s.deadlineDays, 1)) bad.push('deadlineDays');
  if (!DECK_GOAL_OPTIONS.includes(s.deckGoal)) bad.push('deckGoal');
  if (!(s.readyR >= 0 && s.readyR <= 1)) bad.push('readyR');
  if (!int(s.newPerDay, 0, NEW_PER_DAY_MAX)) bad.push('newPerDay');
  if (!int(s.newMinDays, 0)) bad.push('newMinDays');
  if (!(s.buttonMap in BUTTON_MAPS)) bad.push('buttonMap');
  if (s.roundMode !== 'a' && s.roundMode !== 'b' && s.roundMode !== 'c') bad.push('roundMode');
  if (!int(s.exitStreak, 1)) bad.push('exitStreak');
  if (bad.length > 0) throw new CoreError('INVALID_DECK', `Invalid deck settings: ${bad.join(', ')}`);
}
