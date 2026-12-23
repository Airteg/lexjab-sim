// Global base engine (spec: doc/tz-06-core-base.md; doc/tz-08-core-base-and-deck.md: growing base, archive, plan change, units shown one by one).
// Long-term learning without a deadline: FSRS decides when a unit is shown. Units, buttons and the round are the deck's (TZ-06 §5, §6).
// Pure: no Date, no Math.random. Moments come from the caller; FSRS fuzz must stay off (TZ-06 §4).
import { BUTTON_MAPS, NEW_PER_DAY_MAX, compareMoments, gradeUnit, withoutPending } from './deck.ts';
import type { AppliedGrade, ButtonMap, RoundMode, RoundUnit } from './deck.ts';
import { CoreError } from './errors.ts';
import { DEFAULT_FSRS_PARAMS, createFsrsUnit, fsrsRetrievability } from './fsrs.ts';
import type { FsrsParams, Moment } from './fsrs.ts';
import type { Grade } from './types.ts';
import { STATE_VERSION } from './version.ts';

/** Settings of a base (TZ-06 §4). The desired retention is FsrsParams.desiredRetention. */
export interface BaseSettings {
  readonly unitsPerLesson: number;
  /** The caller's daily norm; it does not change the composition of lessons (TZ-08 §10). */
  readonly lessonsPerDay: number;
  readonly newPerDay: number;
  readonly buttonMap: ButtonMap;
  readonly roundMode: RoundMode;
  /** «5» in a row that end a round. */
  readonly exitStreak: number;
}

/** Norm of TZ-06 §4: shared constants have the deck's norm. */
export const DEFAULT_BASE_SETTINGS: BaseSettings = Object.freeze({
  unitsPerLesson: 5,
  lessonsPerDay: 5,
  newPerDay: 8,
  buttonMap: 'hard',
  roundMode: 'a',
  exitStreak: 2,
});

/** Unit of a base: the round unit shared with the deck (TZ-06 §5) plus the participation flag. */
export interface BaseUnit extends RoundUnit {
  /** Takes part in learning; false = archived (TZ-08 §4). Who archived it is known to the app only. */
  readonly active: boolean;
}

/** Base state. Plain JSON-friendly object; operations never mutate it. */
export interface Base {
  /** Format version of the saved state (TZ-08 §12). */
  readonly stateVersion: number;
  readonly units: readonly BaseUnit[];
  readonly settings: BaseSettings;
  readonly fsrsParams: FsrsParams;
  readonly now: Moment | null;
  /** New units to show in this lesson; a unit becomes introduced only by introduceUnit (TZ-08 §5). */
  readonly introItems: readonly string[];
  /** Units tested in the current lesson, in lesson order. */
  readonly lessonItems: readonly string[];
  readonly graded: readonly string[];
  readonly introducedToday: number;
  readonly lastApplied: AppliedGrade | null;
}

/** Creates a base of new units (TZ-06 §1); it may start empty and grow by addUnits (TZ-08 §3). `fsrsParams.desiredRetention` is DESIRED_RETENTION. */
export function createBase(
  itemIds: readonly string[],
  settings: BaseSettings = DEFAULT_BASE_SETTINGS,
  fsrsParams: FsrsParams = DEFAULT_FSRS_PARAMS,
): Base {
  checkBaseSettings(settings);
  if (fsrsParams.fuzz) throw new CoreError('INVALID_BASE', 'Base engine needs FSRS fuzz off (TZ-06 §4)');
  if (!(fsrsParams.desiredRetention > 0 && fsrsParams.desiredRetention < 1)) {
    throw new CoreError('INVALID_BASE', `Desired retention must be in (0, 1), got ${fsrsParams.desiredRetention}`);
  }
  if (new Set(itemIds).size !== itemIds.length) throw new CoreError('INVALID_BASE', 'Duplicate item ids');
  return {
    stateVersion: STATE_VERSION,
    units: itemIds.map(newUnit),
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

function newUnit(itemId: string): BaseUnit {
  return { itemId, fsrs: createFsrsUnit(), introduced: null, inRound: false, streak5: 0, roundFails: 0, lastTest: null, tests: 0, active: true };
}

/** Adds new units to the end of the base, in the given order (TZ-08 §3). */
export function addUnits(base: Base, itemIds: readonly string[]): Base {
  const known = new Set(base.units.map((u) => u.itemId));
  for (const id of itemIds) {
    if (known.has(id)) throw new CoreError('INVALID_BASE', `Unit ${id} is already in the base`);
    known.add(id);
  }
  return itemIds.length === 0 ? base : { ...base, units: [...base.units, ...itemIds.map(newUnit)] };
}

/** Archives a unit or brings it back (TZ-08 §4). Nothing is recalculated: after a return FSRS sees the whole pause. */
export function setUnitActive(base: Base, itemId: string, active: boolean): Base {
  const i = base.units.findIndex((u) => u.itemId === itemId);
  const unit = base.units[i];
  if (unit === undefined) throw new CoreError('INVALID_BASE', `Unit ${itemId} is not in the base`);
  if (unit.active === active) return base;
  const units = base.units.slice();
  units[i] = { ...unit, active };
  return { ...base, units, ...(active ? {} : withoutPending(base, itemId)) };
}

/** Learner's plan of the base (TZ-08 §8). */
export interface BasePlan {
  readonly unitsPerLesson?: number;
  readonly lessonsPerDay?: number;
}

/** Changes the plan from the next composed lesson on; the current lesson stays (TZ-08 §8). */
export function changeBasePlan(base: Base, plan: BasePlan): Base {
  const settings: BaseSettings = {
    ...base.settings,
    unitsPerLesson: plan.unitsPerLesson ?? base.settings.unitsPerLesson,
    lessonsPerDay: plan.lessonsPerDay ?? base.settings.lessonsPerDay,
  };
  checkBaseSettings(settings);
  return { ...base, settings };
}

/** Review is due on `day`: out of a round, introduced, FSRS due day ≤ day (TZ-06 §2). */
export function isDue(unit: BaseUnit, day: number): boolean {
  return !unit.inRound && unit.introduced !== null && unit.fsrs.dueDay !== null && unit.fsrs.dueDay <= day;
}

/**
 * Composes the lesson at `now` (TZ-06 §7). Days may be skipped: the learner can pause. Archived units take no part (TZ-08 §4).
 * New units are only listed in introItems; introduceUnit marks them when shown (TZ-08 §5). The lesson number has no upper bound (TZ-08 §10).
 */
export function nextBaseLesson(base: Base, now: Moment): Base {
  const st = base.settings;
  checkLessonMoment(base, now);
  const introducedToday = introducedOn(base, now);

  // R today is needed only for the candidates of steps 1–2; a base can hold thousands of units.
  const pos = new Map<string, number>();
  const round: BaseUnit[] = [];
  const due: BaseUnit[] = [];
  base.units.forEach((u, i) => {
    if (!u.active) return;
    pos.set(u.itemId, i);
    if (u.inRound && u.introduced !== null) round.push(u);
    else if (isDue(u, now.day) && !(u.lastTest !== null && u.lastTest.day === now.day)) due.push(u);
  });
  const r = new Map<string, number>();
  for (const u of [...round, ...due]) r.set(u.itemId, fsrsRetrievability(u.fsrs, now.day, base.fsrsParams));
  const tie = (a: BaseUnit, b: BaseUnit) => compareMoments(a.lastTest, b.lastTest) || (pos.get(a.itemId) as number) - (pos.get(b.itemId) as number);
  const rOf = (u: BaseUnit) => r.get(u.itemId) as number;

  let free = st.unitsPerLesson;
  // Step 1: round units introduced before this lesson; lower R today first (TZ-06 §7).
  const takeRound = round.sort((a, b) => rOf(a) - rOf(b) || tie(a, b)).slice(0, free);
  free -= takeRound.length;
  // Step 2: due reviews not tested today; higher R today first (decision 09.12, 5Б).
  const takeDue = due.sort((a, b) => rOf(b) - rOf(a) || tie(a, b)).slice(0, free);
  free -= takeDue.length;
  // Step 3: new units only on the slots left (decision 09.12, 4Б); an introduction takes a slot.
  const intro: BaseUnit[] = [];
  const k = Math.min(free, st.newPerDay - introducedToday);
  if (k > 0) {
    for (const u of base.units) {
      if (intro.length >= k) break;
      if (u.active && u.introduced === null) intro.push(u);
    }
  }
  // Step 4: empty slots stay empty, the lesson is shorter (decision 09.12, 6А).

  return {
    ...base,
    now: { day: now.day, lesson: now.lesson },
    introItems: intro.map((u) => u.itemId),
    lessonItems: [...takeRound, ...takeDue].map((u) => u.itemId),
    graded: [],
    introducedToday,
    lastApplied: null,
  };
}

/**
 * Opens a lesson that has already taken place, with its known units, without composing it (TZ-08 §10.1).
 * For rebuilding the state from the journal; grades and introductions then go through the usual operations.
 */
export function replayLesson(base: Base, now: Moment, introItems: readonly string[], lessonItems: readonly string[]): Base {
  checkLessonMoment(base, now);
  const ids = [...introItems, ...lessonItems];
  if (new Set(ids).size !== ids.length) throw new CoreError('INVALID_BASE', 'Duplicate item ids in the lesson');
  const byId = new Map(base.units.map((u) => [u.itemId, u]));
  ids.forEach((id, i) => {
    const u = byId.get(id);
    if (u === undefined) throw new CoreError('INVALID_BASE', `Unit ${id} is not in the base`);
    if (!u.active) throw new CoreError('INVALID_BASE', `Unit ${id} is archived`);
    const isNew = i < introItems.length;
    if (isNew && u.introduced !== null) throw new CoreError('ALREADY_INTRODUCED', `Unit ${id} is already introduced`);
    if (!isNew && u.introduced === null) throw new CoreError('INVALID_BASE', `Unit ${id} is tested before its introduction`);
  });
  return {
    ...base,
    now: { day: now.day, lesson: now.lesson },
    introItems: [...introItems],
    lessonItems: [...lessonItems],
    graded: [],
    introducedToday: introducedOn(base, now),
    lastApplied: null,
  };
}

/** A lesson moment is valid and later than the previous lesson (TZ-06 §7). */
function checkLessonMoment(base: Base, now: Moment): void {
  if (!Number.isInteger(now.day) || !Number.isInteger(now.lesson) || now.day < 0 || now.lesson < 1) {
    throw new CoreError(
      'INVALID_MOMENT',
      `Lesson must be on a day >= 0, lesson >= 1; got day ${now.day}, lesson ${now.lesson}`,
    );
  }
  const prev = base.now;
  if (prev !== null && (now.day < prev.day || (now.day === prev.day && now.lesson <= prev.lesson))) {
    throw new CoreError('TIME_REVERSED', 'Lesson moment must be later than the previous lesson');
  }
}

/** New units already shown on the day of the lesson. */
function introducedOn(base: Base, now: Moment): number {
  return base.now !== null && base.now.day === now.day ? base.introducedToday : 0;
}

/** Applies a raw button to a unit of the current lesson (TZ-06 §8): the same as in the deck (TZ-05 §9). */
export function applyBaseGrade(base: Base, itemId: string, button: Grade): Base {
  if (button !== 1 && button !== 3 && button !== 5) {
    throw new CoreError('INVALID_BUTTON', `Button must be 1, 3 or 5, got ${String(button)}`);
  }
  if (base.now === null || !base.lessonItems.includes(itemId)) {
    throw new CoreError('NOT_IN_LESSON', `Unit ${itemId} is not in the current lesson`);
  }
  if (base.graded.includes(itemId)) {
    throw new CoreError('ALREADY_GRADED', `Unit ${itemId} is already graded in this lesson`);
  }
  const i = base.units.findIndex((u) => u.itemId === itemId);
  const before = base.units[i] as BaseUnit;
  const { unit, rating } = gradeUnit(before, button, base.now, base.settings, base.fsrsParams);
  const units = base.units.slice();
  units[i] = unit;
  // Informational only: the base applies every press to FSRS (TZ-06 §8).
  const sameDay = before.lastTest !== null && before.lastTest.day === base.now.day;
  return { ...base, units, graded: [...base.graded, itemId], lastApplied: { itemId, button, rating, sameDay } };
}

export function checkBaseSettings(s: BaseSettings): void {
  const int = (v: number, min: number, max = Infinity) => Number.isInteger(v) && v >= min && v <= max;
  const bad: string[] = [];
  if (!int(s.unitsPerLesson, 1)) bad.push('unitsPerLesson');
  if (!int(s.lessonsPerDay, 1)) bad.push('lessonsPerDay');
  if (!int(s.newPerDay, 0, NEW_PER_DAY_MAX)) bad.push('newPerDay');
  if (!(s.buttonMap in BUTTON_MAPS)) bad.push('buttonMap');
  if (s.roundMode !== 'a' && s.roundMode !== 'b' && s.roundMode !== 'c') bad.push('roundMode');
  if (!int(s.exitStreak, 1)) bad.push('exitStreak');
  if (bad.length > 0) throw new CoreError('INVALID_BASE', `Invalid base settings: ${bad.join(', ')}`);
}
