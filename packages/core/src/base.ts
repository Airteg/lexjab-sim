// Global base engine (spec: doc/tz-06-core-base.md, version 0.7.0).
// Long-term learning without a deadline: FSRS decides when a unit is shown. Units, buttons and the round are the deck's (TZ-06 §5, §6).
// Pure: no Date, no Math.random. Moments come from the caller; FSRS fuzz must stay off (TZ-06 §4).
import { BUTTON_MAPS, NEW_PER_DAY_MAX, compareMoments, gradeUnit } from './deck.ts';
import type { AppliedGrade, ButtonMap, RoundMode, RoundUnit } from './deck.ts';
import { CoreError } from './errors.ts';
import { DEFAULT_FSRS_PARAMS, createFsrsUnit, fsrsRetrievability } from './fsrs.ts';
import type { FsrsParams, Moment } from './fsrs.ts';
import type { Grade } from './types.ts';

/** Settings of a base (TZ-06 §4). The desired retention is FsrsParams.desiredRetention. */
export interface BaseSettings {
  readonly unitsPerLesson: number;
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

/** Unit of a base: the round unit shared with the deck (TZ-06 §5); the deck adds its queue state on top. */
export type BaseUnit = RoundUnit;

/** Base state. Plain JSON-friendly object; operations never mutate it. */
export interface Base {
  readonly units: readonly BaseUnit[];
  readonly settings: BaseSettings;
  readonly fsrsParams: FsrsParams;
  readonly now: Moment | null;
  /** Units introduced in the current lesson. */
  readonly introItems: readonly string[];
  /** Units tested in the current lesson, in lesson order. */
  readonly lessonItems: readonly string[];
  readonly graded: readonly string[];
  readonly introducedToday: number;
  readonly lastApplied: AppliedGrade | null;
}

/** Creates a base of new units (TZ-06 §1). `fsrsParams.desiredRetention` is DESIRED_RETENTION. */
export function createBase(
  itemIds: readonly string[],
  settings: BaseSettings = DEFAULT_BASE_SETTINGS,
  fsrsParams: FsrsParams = DEFAULT_FSRS_PARAMS,
): Base {
  checkSettings(settings);
  if (fsrsParams.fuzz) throw new CoreError('INVALID_BASE', 'Base engine needs FSRS fuzz off (TZ-06 §4)');
  if (!(fsrsParams.desiredRetention > 0 && fsrsParams.desiredRetention < 1)) {
    throw new CoreError('INVALID_BASE', `Desired retention must be in (0, 1), got ${fsrsParams.desiredRetention}`);
  }
  if (itemIds.length === 0) throw new CoreError('INVALID_BASE', 'Base is empty');
  if (new Set(itemIds).size !== itemIds.length) throw new CoreError('INVALID_BASE', 'Duplicate item ids');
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

/** Review is due on `day`: out of a round, introduced, FSRS due day ≤ day (TZ-06 §2). */
export function isDue(unit: BaseUnit, day: number): boolean {
  return !unit.inRound && unit.introduced !== null && unit.fsrs.dueDay !== null && unit.fsrs.dueDay <= day;
}

/** Composes the lesson at `now` (TZ-06 §7). Days may be skipped: the learner can pause. */
export function nextBaseLesson(base: Base, now: Moment): Base {
  const st = base.settings;
  if (!Number.isInteger(now.day) || !Number.isInteger(now.lesson) || now.day < 0 || now.lesson < 1 || now.lesson > st.lessonsPerDay) {
    throw new CoreError(
      'INVALID_MOMENT',
      `Lesson must be on a day >= 0, lessons 1..${st.lessonsPerDay}; got day ${now.day}, lesson ${now.lesson}`,
    );
  }
  const prev = base.now;
  if (prev !== null && (now.day < prev.day || (now.day === prev.day && now.lesson <= prev.lesson))) {
    throw new CoreError('TIME_REVERSED', 'Lesson moment must be later than the previous lesson');
  }
  const introducedToday = prev !== null && prev.day === now.day ? base.introducedToday : 0;

  // R today is needed only for the candidates of steps 1–2; a base can hold thousands of units.
  const pos = new Map<string, number>();
  const round: BaseUnit[] = [];
  const due: BaseUnit[] = [];
  base.units.forEach((u, i) => {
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
      if (u.introduced === null) intro.push(u);
    }
  }
  // Step 4: empty slots stay empty, the lesson is shorter (decision 09.12, 6А).

  const introIds = new Set(intro.map((u) => u.itemId));
  const at: Moment = { day: now.day, lesson: now.lesson };
  return {
    ...base,
    units: intro.length === 0 ? base.units : base.units.map((u) => (introIds.has(u.itemId) ? { ...u, introduced: at, inRound: true, streak5: 0, roundFails: 0 } : u)),
    now: at,
    introItems: intro.map((u) => u.itemId),
    lessonItems: [...takeRound, ...takeDue].map((u) => u.itemId),
    graded: [],
    introducedToday: introducedToday + intro.length,
    lastApplied: null,
  };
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

function checkSettings(s: BaseSettings): void {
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
