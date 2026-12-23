// Deadline deck engine (spec: doc/tz-05-core-deck.md; doc/tz-08-core-base-and-deck.md: start day, suspended units, plan change, units shown one by one).
// Pure: no Date, no Math.random. Moments come from the caller; FSRS fuzz must stay off (TZ-05 §1).
import { CoreError } from './errors.ts';
import { DEFAULT_FSRS_PARAMS, createFsrsUnit, fsrsRetrievability, fsrsReview } from './fsrs.ts';
import type { FsrsParams, FsrsRating, FsrsUnit, Moment } from './fsrs.ts';
import type { Grade } from './types.ts';
import { STATE_VERSION } from './version.ts';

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
  /** The caller's daily norm. The engine uses it only for «no new units in the last lesson of the last day» (TZ-08 §10). */
  readonly lessonsPerDay: number;
  /** Days from the start day of the deck to the deadline day (TZ-05 §3, TZ-08 §2). */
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
  /** Same-day repeats change the scheduler FSRS state too (TZ-05 §6.4). Norm false: only the first test of a day does. */
  readonly sameDayFsrs: boolean;
  /** Control day: on the last lesson day units not tested today go before units already tested today (TZ-05 §7). */
  readonly finalCheck: boolean;
  /** Lessons on the deadline day: none, or all lessons of the day (TZ-05 §3). */
  readonly deadlineDayLessons: DeadlineDayLessons;
  /** Ready also needs this many days with a successful first test of the day after the introduction day (TZ-05 §2). */
  readonly readyDays: number;
}

/** Lessons on the deadline day (TZ-05 §3, decision 15.12). */
export type DeadlineDayLessons = 'none' | 'all';

/** Norm of TZ-05 §4 and TZ-02 §7. */
export const DEFAULT_DECK_SETTINGS: DeckSettings = Object.freeze({
  unitsPerLesson: 5,
  lessonsPerDay: 5,
  deadlineDays: 14,
  deckGoal: 90,
  readyR: 0.9,
  newPerDay: 8,
  newMinDays: 0,
  buttonMap: 'hard',
  roundMode: 'a',
  exitStreak: 2,
  sameDayFsrs: false,
  finalCheck: true,
  deadlineDayLessons: 'all',
  readyDays: 1,
});

/** Unit of the base engine and the common part of a deck unit (TZ-05 §5.1, TZ-06 §5). */
export interface RoundUnit {
  readonly itemId: string;
  /** Scheduler FSRS state (TZ-03 §5). */
  readonly fsrs: FsrsUnit;
  /** Moment the learner saw the unit for the first time (TZ-08 §5); null = new unit. */
  readonly introduced: Moment | null;
  /** Unit is in a round. Set on introduction, so an introduced, not yet tested unit is in step 1 of TZ-05 §7. */
  readonly inRound: boolean;
  readonly streak5: number;
  /** «1» presses within the current round (variant б). */
  readonly roundFails: number;
  readonly lastTest: Moment | null;
  readonly tests: number;
}

/** Unit of a deck (TZ-05 §5.1): a round unit plus the queue state and the success days. */
export interface DeckUnit extends RoundUnit {
  /** Shadow FSRS state for the queue only: also takes same-day repeats; equals `fsrs` at the start of each day (TZ-05 §6.4). */
  readonly queueFsrs: FsrsUnit;
  /** Days after the introduction day whose first test was «3» or «5» (TZ-05 §2, READY_DAYS). */
  readonly successDays: number;
  /** Suspended by the learner until the deadline: in no lesson, not in the goal (TZ-08 §7). */
  readonly suspended: boolean;
}

/** Last grade applied by applyGrade, for the journal (TZ-05 §11). */
export interface AppliedGrade {
  readonly itemId: string;
  readonly button: Grade;
  /** FSRS rating applied to the scheduler state; null when the press only goes to the journal (variants б, в; same-day repeats). */
  readonly rating: FsrsRating | null;
  /** Not the first test of the unit on this day (TZ-05 §6.4). */
  readonly sameDay: boolean;
}

/** Deck state (TZ-05 §5.2). Plain JSON-friendly object; operations never mutate it. */
export interface Deck {
  /** Format version of the saved state (TZ-08 §12). */
  readonly stateVersion: number;
  /** Learner day the deck was created on; days are counted from day 0 of the learner, not of the deck (TZ-08 §2). */
  readonly startDay: number;
  readonly units: readonly DeckUnit[];
  readonly settings: DeckSettings;
  readonly fsrsParams: FsrsParams;
  readonly now: Moment | null;
  /** New units to show in this lesson; a unit becomes introduced only by introduceUnit (TZ-08 §5). */
  readonly introItems: readonly string[];
  readonly lessonItems: readonly string[];
  readonly graded: readonly string[];
  readonly introducedToday: number;
  readonly lastApplied: AppliedGrade | null;
}

/** Creates a deck of new units with day 0 as the start day (TZ-05 §5): the simulator's deck. The app uses createDeckFromBase (TZ-08 §6). */
export function createDeck(
  itemIds: readonly string[],
  settings: DeckSettings = DEFAULT_DECK_SETTINGS,
  fsrsParams: FsrsParams = DEFAULT_FSRS_PARAMS,
): Deck {
  checkDeckSettings(settings);
  if (fsrsParams.fuzz) throw new CoreError('INVALID_DECK', 'Deck engine needs FSRS fuzz off (TZ-05 §1)');
  if (itemIds.length === 0) throw new CoreError('INVALID_DECK', 'Deck is empty');
  if (new Set(itemIds).size !== itemIds.length) throw new CoreError('INVALID_DECK', 'Duplicate item ids');
  return {
    stateVersion: STATE_VERSION,
    startDay: 0,
    units: itemIds.map((itemId) => ({
      itemId,
      fsrs: createFsrsUnit(),
      introduced: null,
      inRound: false,
      streak5: 0,
      roundFails: 0,
      lastTest: null,
      tests: 0,
      queueFsrs: createFsrsUnit(),
      successDays: 0,
      suspended: false,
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

/** Deadline day in learner days (TZ-08 §2). */
export function deadlineDay(deck: Deck): number {
  return deck.startDay + deck.settings.deadlineDays;
}

/** R(deadline) of a unit by the scheduler state (TZ-05 §2). */
export function deadlineR(deck: Deck, unit: DeckUnit): number {
  return fsrsRetrievability(unit.fsrs, deadlineDay(deck), deck.fsrsParams);
}

/** R(deadline) by the shadow state: the queue key (TZ-05 §6.4, §8). */
export function queueR(deck: Deck, unit: DeckUnit): number {
  return fsrsRetrievability(unit.queueFsrs, deadlineDay(deck), deck.fsrsParams);
}

/** Ready: R(deadline) >= READY_R and at least READY_DAYS success days (TZ-05 §2). */
export function isReady(deck: Deck, unit: DeckUnit): boolean {
  return deadlineR(deck, unit) >= deck.settings.readyR && unit.successDays >= deck.settings.readyDays;
}

/** Last day with lessons, counted from the start day: the deadline day itself when it has lessons (TZ-05 §3). */
export function lastLessonDay(st: DeckSettings): number {
  return st.deadlineDayLessons === 'all' ? st.deadlineDays : st.deadlineDays - 1;
}

/**
 * Composes the lesson at `now` (TZ-05 §7). New units are only listed in introItems; introduceUnit marks them when shown (TZ-08 §5).
 * The lesson number has no upper bound: the daily norm belongs to the caller (TZ-08 §10).
 */
export function nextLesson(deck: Deck, now: Moment): Deck {
  const st = deck.settings;
  const lastDay = deck.startDay + lastLessonDay(st);
  if (!Number.isInteger(now.day) || !Number.isInteger(now.lesson) || now.day < deck.startDay || now.day > lastDay || now.lesson < 1) {
    throw new CoreError(
      'INVALID_MOMENT',
      `Lesson must be on days ${deck.startDay}..${lastDay}, lesson >= 1; got day ${now.day}, lesson ${now.lesson}`,
    );
  }
  const cur = enterDay(deck, now);
  const { units, introducedToday } = cur;
  // Suspended units take part in no step (TZ-08 §7).
  const live = units.filter((u) => !u.suspended);

  const r = new Map(live.map((u) => [u.itemId, queueR(cur, u)]));
  const pos = new Map(units.map((u, i) => [u.itemId, i]));
  const order = (a: DeckUnit, b: DeckUnit) => compareQueue(a, b, r, pos);
  const testedToday = (u: DeckUnit) => u.lastTest !== null && u.lastTest.day === now.day;
  const ready = (u: DeckUnit) => isReady(cur, u);
  const outOfRound = (u: DeckUnit) => !u.inRound && u.introduced !== null;
  let free = st.unitsPerLesson;

  // Step 1: new units from the first lesson of the day until the daily limit; an introduction takes a slot
  // (decisions 07.12 evening: 3, 4А). None in the last lesson before the deadline (decision 9) or when fewer than N days are left.
  const lastLesson = now.day === lastDay && now.lesson >= st.lessonsPerDay;
  const daysLeft = deadlineDay(deck) - now.day;
  let intro: DeckUnit[] = [];
  if (!lastLesson && daysLeft >= st.newMinDays) {
    const k = Math.min(free, st.newPerDay - introducedToday);
    if (k > 0) intro = live.filter((u) => u.introduced === null).slice(0, k);
  }
  free -= intro.length;

  let picked: DeckUnit[];
  if (st.finalCheck && now.day === lastDay) {
    // Control day (TZ-05 §7, decision 15.12): every introduced unit not tested today, ready or not, in or out of a round,
    // goes first, by the queue; then round units already tested today; then same-day repeats.
    const notToday = live.filter((u) => u.introduced !== null && !testedToday(u)).sort(order).slice(0, free);
    free -= notToday.length;
    const roundToday = live.filter((u) => u.inRound && u.introduced !== null && testedToday(u)).sort(order).slice(0, free);
    free -= roundToday.length;
    const repeats = live.filter((u) => outOfRound(u) && testedToday(u)).sort(order).slice(0, free);
    picked = [...notToday, ...roundToday, ...repeats];
  } else {
    // Step 2: round units introduced before this lesson. Step 3: review units, not ready, not tested today.
    const round = live.filter((u) => u.inRound && u.introduced !== null).sort(order);
    const review = live.filter((u) => outOfRound(u) && !ready(u) && !testedToday(u)).sort(order);
    const taken = [...round, ...review].slice(0, free);
    free -= taken.length;

    // Step 4: ready units not tested today.
    const readyFill = live.filter((u) => outOfRound(u) && ready(u) && !testedToday(u)).sort(order).slice(0, free);
    free -= readyFill.length;

    // Step 5: units already tested today fill what is left, so slots do not stay empty (decision 07.12 evening: 2).
    // Step 6: otherwise the lesson is shorter.
    const repeats = live.filter((u) => outOfRound(u) && testedToday(u)).sort(order).slice(0, free);
    picked = [...taken, ...readyFill, ...repeats];
  }

  return {
    ...cur,
    units,
    now: { day: now.day, lesson: now.lesson },
    introItems: intro.map((u) => u.itemId),
    lessonItems: picked.map((u) => u.itemId),
    graded: [],
    introducedToday,
    lastApplied: null,
  };
}

/** Checks that a lesson is later than the previous one and opens its day: the daily count and the shadow queue state start anew (TZ-05 §6.4, §7). */
function enterDay(deck: Deck, now: Moment): Deck {
  const prev = deck.now;
  if (prev !== null && (now.day < prev.day || (now.day === prev.day && now.lesson <= prev.lesson))) {
    throw new CoreError('TIME_REVERSED', 'Lesson moment must be later than the previous lesson');
  }
  if (prev !== null && prev.day === now.day) return deck;
  return { ...deck, introducedToday: 0, units: deck.units.map((u) => (u.queueFsrs === u.fsrs ? u : { ...u, queueFsrs: u.fsrs })) };
}

/**
 * Opens a deck lesson that has already taken place, with its known units, without composing it (TZ-08 §10.1).
 * The deadline is not checked: after a clock repair a lesson may fall behind it.
 */
export function replayDeckLesson(deck: Deck, now: Moment, introItems: readonly string[], lessonItems: readonly string[]): Deck {
  if (!Number.isInteger(now.day) || !Number.isInteger(now.lesson) || now.day < deck.startDay || now.lesson < 1) {
    throw new CoreError('INVALID_MOMENT', `Lesson must be on a day >= ${deck.startDay}, lesson >= 1; got day ${now.day}, lesson ${now.lesson}`);
  }
  const cur = enterDay(deck, now);
  const ids = [...introItems, ...lessonItems];
  if (new Set(ids).size !== ids.length) throw new CoreError('INVALID_DECK', 'Duplicate item ids in the lesson');
  const byId = new Map(cur.units.map((u) => [u.itemId, u]));
  ids.forEach((id, i) => {
    const u = byId.get(id);
    if (u === undefined) throw new CoreError('INVALID_DECK', `Unit ${id} is not in the deck`);
    if (u.suspended) throw new CoreError('INVALID_DECK', `Unit ${id} is suspended`);
    const isNew = i < introItems.length;
    if (isNew && u.introduced !== null) throw new CoreError('ALREADY_INTRODUCED', `Unit ${id} is already introduced`);
    if (!isNew && u.introduced === null) throw new CoreError('INVALID_DECK', `Unit ${id} is tested before its introduction`);
  });
  return {
    ...cur,
    now: { day: now.day, lesson: now.lesson },
    introItems: [...introItems],
    lessonItems: [...lessonItems],
    graded: [],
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
export function gradeUnit<U extends RoundUnit>(
  unit: U,
  button: Grade,
  now: Moment,
  st: GradeRules,
  params: FsrsParams,
): { unit: U; rating: FsrsRating | null } {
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
  const now = deck.now;
  const st = deck.settings;
  const sameDay = unit.lastTest !== null && unit.lastTest.day === now.day;

  // Shadow state: every press, as the queue sees it (TZ-05 §6.4). Round fields follow the raw button in both states.
  const shadow = gradeUnit({ ...unit, fsrs: unit.queueFsrs }, button, now, st, deck.fsrsParams);
  // Scheduler state: the first test of the day; a same-day repeat only with SAME_DAY_FSRS = так.
  // In variants б, в a round press never reaches FSRS except the round summary on exit, which is not a repeat grade
  // and is always applied (TZ-05 §6.4).
  const toScheduler = st.sameDayFsrs || !sameDay || (unit.inRound && st.roundMode !== 'a');
  const real = toScheduler ? gradeUnit(unit, button, now, st, deck.fsrsParams) : null;
  const fsrs = real !== null ? real.unit.fsrs : unit.fsrs;
  const rating = real !== null ? real.rating : null;
  // Shadow equals the scheduler state whenever same-day repeats reach FSRS.
  const queueFsrs = st.sameDayFsrs ? fsrs : shadow.unit.fsrs;
  const success =
    !sameDay && button !== 1 && unit.introduced !== null && now.day > unit.introduced.day;
  const updated: DeckUnit = {
    ...shadow.unit,
    fsrs,
    queueFsrs,
    successDays: unit.successDays + (success ? 1 : 0),
  };
  return {
    ...deck,
    units: deck.units.map((u) => (u.itemId === itemId ? updated : u)),
    graded: [...deck.graded, itemId],
    lastApplied: { itemId, button, rating, sameDay },
  };
}

/** Suspends a unit until the deadline or brings it back to the deck (TZ-08 §7). Its state does not change. */
export function setUnitSuspended(deck: Deck, itemId: string, suspended: boolean): Deck {
  const i = deck.units.findIndex((u) => u.itemId === itemId);
  const unit = deck.units[i];
  if (unit === undefined) throw new CoreError('INVALID_DECK', `Unit ${itemId} is not in the deck`);
  if (unit.suspended === suspended) return deck;
  const units = deck.units.slice();
  units[i] = { ...unit, suspended };
  return { ...deck, units, ...(suspended ? withoutPending(deck, itemId) : {}) };
}

/** Lesson lists without a unit that left the lesson before it was shown or graded, so the lesson can be finished (TZ-08 §4, §7). */
export function withoutPending(
  state: { readonly units: readonly RoundUnit[]; readonly introItems: readonly string[]; readonly lessonItems: readonly string[]; readonly graded: readonly string[] },
  itemId: string,
): { readonly introItems: readonly string[]; readonly lessonItems: readonly string[] } {
  const isNew = state.units.some((u) => u.itemId === itemId && u.introduced === null);
  return {
    introItems: isNew ? state.introItems.filter((id) => id !== itemId) : state.introItems,
    lessonItems: state.graded.includes(itemId) ? state.lessonItems : state.lessonItems.filter((id) => id !== itemId),
  };
}

/** Learner's plan of a deck (TZ-08 §8). */
export interface DeckPlan {
  readonly unitsPerLesson?: number;
  readonly lessonsPerDay?: number;
  /** Can only grow: the deadline may be extended, not brought closer. */
  readonly deadlineDays?: number;
}

/** Changes the plan from the next composed lesson on; the current lesson stays (TZ-08 §8). */
export function changeDeckPlan(deck: Deck, plan: DeckPlan): Deck {
  const settings: DeckSettings = {
    ...deck.settings,
    unitsPerLesson: plan.unitsPerLesson ?? deck.settings.unitsPerLesson,
    lessonsPerDay: plan.lessonsPerDay ?? deck.settings.lessonsPerDay,
    deadlineDays: plan.deadlineDays ?? deck.settings.deadlineDays,
  };
  checkDeckSettings(settings);
  if (settings.deadlineDays < deck.settings.deadlineDays) {
    throw new CoreError('INVALID_DECK', `Deadline can only be extended: ${deck.settings.deadlineDays} -> ${settings.deadlineDays} days`);
  }
  return { ...deck, settings };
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
  /** Days with a successful first test after the introduction day (TZ-05 §2). */
  readonly successDays: number;
  readonly suspended: boolean;
}

/** Counts and the share cover units that are not suspended (TZ-08 §7). */
export interface DeckReport {
  readonly units: readonly UnitReport[];
  readonly suspendedCount: number;
  readonly readyCount: number;
  readonly readyShare: number;
  readonly goalReached: boolean;
}

/** Readiness report (TZ-05 §10). Ready = R(deadline) >= readyR and success days >= readyDays, whatever the round state. */
export function deckReport(deck: Deck): DeckReport {
  const units = deck.units.map((u) => {
    const r = deadlineR(deck, u);
    return {
      itemId: u.itemId,
      rDeadline: r,
      s: u.fsrs.s,
      d: u.fsrs.d,
      inRound: u.inRound,
      ready: r >= deck.settings.readyR && u.successDays >= deck.settings.readyDays,
      introduced: u.introduced !== null,
      tests: u.tests,
      successDays: u.successDays,
      suspended: u.suspended,
    };
  });
  const live = units.filter((u) => !u.suspended);
  const readyCount = live.filter((u) => u.ready).length;
  // All units suspended: nothing is ready, the goal is not reached.
  const readyShare = live.length === 0 ? 0 : readyCount / live.length;
  return { units, suspendedCount: units.length - live.length, readyCount, readyShare, goalReached: readyShare * 100 >= deck.settings.deckGoal - 1e-9 };
}

export function checkDeckSettings(s: DeckSettings): void {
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
  if (typeof s.sameDayFsrs !== 'boolean') bad.push('sameDayFsrs');
  if (typeof s.finalCheck !== 'boolean') bad.push('finalCheck');
  if (s.deadlineDayLessons !== 'none' && s.deadlineDayLessons !== 'all') bad.push('deadlineDayLessons');
  if (!int(s.readyDays, 0)) bad.push('readyDays');
  if (bad.length > 0) throw new CoreError('INVALID_DECK', `Invalid deck settings: ${bad.join(', ')}`);
}
