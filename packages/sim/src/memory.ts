// R-learner (TZ-04): grades depend on the pause since the unit's previous test.
// Keeps its own "true memory" FSRS state per unit, separate from any scheduler state.
import { DEFAULT_FSRS_PARAMS, createFsrsUnit, fsrsCurve, fsrsReview } from '@lexjab/core';
import type { FsrsUnit, Grade, Moment } from '@lexjab/core';
import type { Rand } from './rng.ts';

/** How a success is split into «3» and «5» (TZ-04 §5). */
export type SuccessSplit = 'threshold' | 'shares';

/** Parameters of the R-learner (TZ-04 §4, §5, §7). */
export interface RLearnerParams {
  /** Chance of «1» on the unit's first test. */
  readonly pFirst: number;
  /** Stability multiplier of the learner (k). */
  readonly sMult: number;
  /** Per-unit spread Δ of the multiplier: k_u = k × (1 − Δ + 2Δx). */
  readonly unitSpread: number;
  readonly split: SuccessSplit;
  /** Threshold mode: R ≥ r5 → «5». */
  readonly r5: number;
  /** Shares mode: share of «5» among successes. */
  readonly share5: number;
}

/** Working day split into equal lessons (FSRS spec §5; TZ-04 §3). */
export interface DaySchedule {
  readonly dayStartHour: number;
  readonly dayEndHour: number;
  readonly lessonsPerDay: number;
}

/**
 * Working day of the learner (FSRS spec §5 [вирішено]: 10:00–20:00; TZ-04 §3).
 * Fixed: not a site constant since 08.12.2026 (Vitaliy: the stand does not test it).
 */
export const WORK_DAY = { startHour: 10, endHour: 20 } as const;

/** Learner profiles (TZ-04 §4.1). pFirst = C1 of experiment 2; the rest are invented except sMult = 1 for average. */
export const R_PROFILES = {
  strong: { label: 'сильний', pFirst: 0.1, sMult: 1.5, share5: 0.8 },
  average: { label: 'середній', pFirst: 0.3, sMult: 1.0, share5: 0.6 },
  weak: { label: 'слабкий', pFirst: 0.6, sMult: 0.6, share5: 0.4 },
  veryWeak: { label: 'дуже слабкий', pFirst: 0.7, sMult: 0.4, share5: 0.3 },
} as const;

export interface MemoryUnit {
  /** Stability multiplier of this unit, k_u. */
  readonly k: number;
  /** True-memory FSRS state (standard parameters, Good / Again only). */
  readonly fsrs: FsrsUnit;
}

/** State of the R-learner for one deck. Plain JSON-friendly object. */
export interface MemoryState {
  readonly units: Readonly<Record<string, MemoryUnit>>;
}

export class MemoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MemoryError';
  }
}

/** Start hour of lesson ℓ (1-based), TZ-04 §3. */
export function lessonHour(lesson: number, s: DaySchedule): number {
  return s.dayStartHour + ((lesson - 1) * (s.dayEndHour - s.dayStartHour)) / s.lessonsPerDay;
}

/** Moment in days, TZ-04 §3: day + h(ℓ) / 24. */
export function momentInDays(m: Moment, s: DaySchedule): number {
  return m.day + lessonHour(m.lesson, s) / 24;
}

/** TZ-04 §4.2: one random number per unit, in deck order, before the first grade. */
export function createMemory(unitIds: readonly string[], p: RLearnerParams, rand: Rand): MemoryState {
  const units: Record<string, MemoryUnit> = {};
  for (const id of unitIds) {
    const x = rand();
    units[id] = { k: p.sMult * (1 - p.unitSpread + 2 * p.unitSpread * x), fsrs: createFsrsUnit() };
  }
  return { units };
}

function unitOf(state: MemoryState, unitId: string): MemoryUnit {
  const u = state.units[unitId];
  if (!u) throw new MemoryError(`Unknown unit ${unitId}`);
  return u;
}

function checkMoment(now: Moment, s: DaySchedule): void {
  if (!Number.isInteger(now.lesson) || now.lesson < 1 || now.lesson > s.lessonsPerDay) {
    throw new MemoryError(`Lesson must be 1..${s.lessonsPerDay}, got ${now.lesson}`);
  }
}

/** R of the unit at `now` (TZ-04 §5), without drawing a random number. */
export function memoryRetrievability(
  state: MemoryState,
  unitId: string,
  now: Moment,
  p: RLearnerParams,
  s: DaySchedule,
): number {
  const u = unitOf(state, unitId);
  checkMoment(now, s);
  const last = u.fsrs.lastReview;
  if (u.fsrs.s === null || last === null) return 1 - p.pFirst;
  const t = momentInDays(now, s) - momentInDays(last, s);
  if (t < 0) throw new MemoryError('Test moment is earlier than the previous test of the unit');
  return fsrsCurve(u.k * u.fsrs.s, t);
}

/** R of the unit at a moment given in days (day + hour / 24), e.g. after the last lesson of a day (TZ-05 §10). */
export function memoryRetrievabilityAtDays(state: MemoryState, unitId: string, atDays: number, p: RLearnerParams, s: DaySchedule): number {
  const u = unitOf(state, unitId);
  const last = u.fsrs.lastReview;
  if (u.fsrs.s === null || last === null) return 1 - p.pFirst;
  const t = atDays - momentInDays(last, s);
  if (t < 0) throw new MemoryError('Check moment is earlier than the last test of the unit');
  return fsrsCurve(u.k * u.fsrs.s, t);
}

/** Grade from R and one random number x (TZ-04 §5). */
export function gradeFromR(r: number, x: number, p: RLearnerParams): Grade {
  if (x < 1 - r) return 1;
  if (p.split === 'threshold') return r >= p.r5 ? 5 : 3;
  const u = (x - (1 - r)) / r;
  return u < p.share5 ? 5 : 3;
}

/** One test of a unit: grade and the unit's updated true memory (TZ-04 §5–§6). Draws exactly one random number. */
export function testMemoryUnit(
  state: MemoryState,
  unitId: string,
  now: Moment,
  p: RLearnerParams,
  s: DaySchedule,
  rand: Rand,
): { grade: Grade; unit: MemoryUnit } {
  const r = memoryRetrievability(state, unitId, now, p, s);
  const grade = gradeFromR(r, rand(), p);
  const u = unitOf(state, unitId);
  // TZ-04 §6: success → Good, failure → Again; standard parameters; time by day numbers (TZ-03 §3).
  const fsrs = fsrsReview(u.fsrs, grade === 1 ? 1 : 3, now, DEFAULT_FSRS_PARAMS);
  return { grade, unit: { ...u, fsrs } };
}

/** One test of a unit: grade and updated true memory (TZ-04 §5–§6). Draws exactly one random number. */
export function gradeMemory(
  state: MemoryState,
  unitId: string,
  now: Moment,
  p: RLearnerParams,
  s: DaySchedule,
  rand: Rand,
): { grade: Grade; state: MemoryState } {
  const { grade, unit } = testMemoryUnit(state, unitId, now, p, s, rand);
  return { grade, state: { units: { ...state.units, [unitId]: unit } } };
}
