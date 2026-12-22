// One run of the global base (TZ-06 §9–§10): base engine of core + a learner model, days 0 .. BASE_DAYS − 1.
import { ALGORITHM_VERSION, applyBaseGrade, createBase, fsrsRetrievability, introduceUnit, isDue, nextBaseLesson } from '@lexjab/core';
import type { Base, Moment } from '@lexjab/core';
import { baseFsrsParams, baseSettings, learnerSpec, validateValues } from './registry.ts';
import type { ConstantValues } from './registry.ts';
import { mulberry32 } from './rng.ts';
import { ROUND_LABEL, RunError, createLearner } from './run.ts';
import { runDeck } from './run.ts';
import type { JournalEvent, RunParams, RunResult } from './run.ts';
import { SIM_VERSION } from './version.ts';

/** Daily report of a base run (TZ-06 §9). */
export interface DayReport {
  readonly day: number;
  /** S ≥ MASTERED_S at the end of the day. */
  readonly mastered: number;
  /** Introduced so far. */
  readonly introduced: number;
  /** Still new at the end of the day. */
  readonly newLeft: number;
  /** Due reviews at the start of the day. */
  readonly due: number;
  /** Due reviews tested this day. */
  readonly done: number;
  /** Of `done`, answered «3» or «5». */
  readonly success: number;
  /** Due and not tested at the end of the day. */
  readonly overdue: number;
  readonly tests: number;
  /** Empty slots of the day's lessons. */
  readonly empty: number;
  /** R-learner only: share of introduced units with planner R today ≥ DESIRED_RETENTION. */
  readonly plannerShare: number | null;
  /** R-learner only: share of introduced units with true memory R ≥ DESIRED_RETENTION after the last lesson of the day. */
  readonly trueShare: number | null;
}

/** Unit at the end of a base run: planner R on the last day, D, S. */
export interface BaseUnitReport {
  readonly itemId: string;
  readonly r: number;
  readonly s: number | null;
  readonly d: number | null;
  readonly introduced: boolean;
  readonly inRound: boolean;
  readonly mastered: boolean;
  readonly tests: number;
}

export interface BaseRunResult {
  readonly mode: 'base';
  readonly params: RunParams;
  readonly journal: readonly JournalEvent[];
  readonly base: Base;
  readonly days: readonly DayReport[];
  /** Units on the last day, in base order. */
  readonly units: readonly BaseUnitReport[];
}

/** Options of a base run for the pause experiment (TZ-07). Without them the run is the plain TZ-06 run. */
export interface BaseRunOptions {
  /** No lessons on days start … start + length − 1; time goes on, memory forgets (TZ-07 §3). */
  readonly pause?: { readonly start: number; readonly length: number };
  /** Called before the first lesson of a day (also on pause days). */
  readonly onDayStart?: (day: number, base: Base) => void;
  /** Called after the day report is made (also on pause days). */
  readonly onDayEnd?: (day: number, base: Base) => void;
}

/** Runs one base (TZ-06 §10). Same values and seed give the same result. */
export function runBase(values: ConstantValues, seed: number = values.BASE_SEED, opts: BaseRunOptions = {}): BaseRunResult {
  const errors = validateValues(values);
  if (errors.length > 0) throw new RunError(errors.join('; '));

  const ids = Array.from({ length: values.BASE_SIZE }, (_, i) => `U${i}`);
  const rand = mulberry32(seed);
  const settings = baseSettings(values);
  const params = baseFsrsParams(values);
  const rules = `${ALGORITHM_VERSION}/${settings.buttonMap}/${ROUND_LABEL[settings.roundMode]}`;
  const retention = values.DESIRED_RETENTION;

  // Step 1: the learner model draws its start numbers before the first lesson (TZ-02 §3.5, TZ-04 §4.2).
  const learner = createLearner(values, ids, rand);
  const index = new Map(ids.map((id, i) => [id, i]));

  let base = createBase(ids, settings, params);
  const journal: JournalEvent[] = [];
  const days: DayReport[] = [];

  // Step 2: every lesson of every day; stop after the last lesson of day BASE_DAYS − 1 (TZ-06 §10).
  const pause = opts.pause;
  for (let day = 0; day < values.BASE_DAYS; day++) {
    opts.onDayStart?.(day, base);
    const due = base.units.reduce((n, u) => n + (isDue(u, day) ? 1 : 0), 0);
    let done = 0;
    let success = 0;
    let tests = 0;
    let empty = 0;
    const paused = pause !== undefined && day >= pause.start && day < pause.start + pause.length;
    for (let lesson = 1; lesson <= (paused ? 0 : settings.lessonsPerDay); lesson++) {
      const now: Moment = { day, lesson };
      base = nextBaseLesson(base, now);
      empty += settings.unitsPerLesson - base.introItems.length - base.lessonItems.length;
      // The simulated learner never breaks a lesson off: every new unit is shown (TZ-08 §13).
      for (const id of base.introItems) {
        base = introduceUnit(base, id);
        journal.push({ itemId: id, type: 'intro', button: null, day, lesson, rules, rating: null, d: null, s: null });
      }
      for (const id of base.lessonItems) {
        // Out of a round, a unit gets into a lesson only as a due review (TZ-06 §7, step 2).
        const review = !(base.units[index.get(id) as number]?.inRound ?? false);
        const button = learner.grade(id, now);
        base = applyBaseGrade(base, id, button);
        tests++;
        if (review) {
          done++;
          if (button !== 1) success++;
        }
        const u = base.units[index.get(id) as number];
        journal.push({ itemId: id, type: 'test', button, day, lesson, rules, rating: base.lastApplied?.rating ?? null, d: u?.fsrs.d ?? null, s: u?.fsrs.s ?? null });
      }
    }

    let mastered = 0;
    let introduced = 0;
    let overdue = 0;
    let plannerOk = 0;
    let trueOk = 0;
    // After the last lesson of the day (TZ-06 §9, invented moment).
    const end: Moment = { day, lesson: settings.lessonsPerDay };
    for (const u of base.units) {
      if (u.introduced === null) continue;
      introduced++;
      if (u.fsrs.s !== null && u.fsrs.s >= values.MASTERED_S) mastered++;
      if (isDue(u, day)) overdue++;
      if (learner.trueR !== null) {
        if (fsrsRetrievability(u.fsrs, day, params) >= retention) plannerOk++;
        // Introduced, never tested: true R is 1 − «1» chance on the first test (TZ-04 §5).
        if (learner.trueR(u.itemId, end) >= retention) trueOk++;
      }
    }
    days.push({
      day,
      mastered,
      introduced,
      newLeft: base.units.length - introduced,
      due,
      done,
      success,
      overdue,
      tests,
      empty,
      plannerShare: learner.trueR !== null && introduced > 0 ? plannerOk / introduced : null,
      trueShare: learner.trueR !== null && introduced > 0 ? trueOk / introduced : null,
    });
    opts.onDayEnd?.(day, base);
  }

  return {
    mode: 'base',
    params: { algorithmVersion: ALGORITHM_VERSION, simVersion: SIM_VERSION, seed, learner: learnerSpec(values), values: { ...values } },
    journal,
    base,
    days,
    units: base.units.map((u) => ({
      itemId: u.itemId,
      r: fsrsRetrievability(u.fsrs, values.BASE_DAYS - 1, params),
      s: u.fsrs.s,
      d: u.fsrs.d,
      introduced: u.introduced !== null,
      inRound: u.inRound,
      mastered: u.fsrs.s !== null && u.fsrs.s >= values.MASTERED_S,
      tests: u.tests,
    })),
  };
}

/** A run of either mode (TZ-06 §11). */
export type AnyRunResult = RunResult | BaseRunResult;

/** Runs the engine chosen by RUN_MODE. */
export function runAny(values: ConstantValues, seed: number = values.BASE_SEED): AnyRunResult {
  return values.RUN_MODE === 'base' ? runBase(values, seed) : runDeck(values, seed);
}
