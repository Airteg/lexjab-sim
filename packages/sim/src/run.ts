// One run of a deadline deck (TZ-05 §11): deck engine of core + a learner model, from the first lesson to the deadline.
import { ALGORITHM_VERSION, applyGrade, createDeck, deckReport, nextLesson } from '@lexjab/core';
import type { Deck, DeckReport, FsrsRating, Grade, Moment } from '@lexjab/core';
import { learnerFromSpec } from './learners.ts';
import type { GradeFn, LearnerSpec } from './learners.ts';
import { createMemory, memoryRetrievability, testMemoryUnit } from './memory.ts';
import type { MemoryState, MemoryUnit } from './memory.ts';
import { daySchedule, deckSettings, learnerSpec, validateValues } from './registry.ts';
import type { ConstantValues } from './registry.ts';
import { mulberry32 } from './rng.ts';
import type { Rand } from './rng.ts';
import { SIM_VERSION } from './version.ts';

/** One journal row (TZ-05 §11; FSRS spec §3). */
export interface JournalEvent {
  readonly itemId: string;
  readonly type: 'test' | 'intro';
  /** Raw button 1 / 3 / 5; null for an introduction. */
  readonly button: Grade | null;
  readonly day: number;
  readonly lesson: number;
  /** Rules version: algorithm version / BUTTON_MAP / ROUND_MODE. */
  readonly rules: string;
  /** FSRS rating applied to the scheduler state, if any. */
  readonly rating: FsrsRating | null;
  /** Scheduler D and S after the event. */
  readonly d: number | null;
  readonly s: number | null;
}

/** Everything needed to repeat the run (TZ-05 §11). */
export interface RunParams {
  readonly algorithmVersion: string;
  readonly simVersion: string;
  readonly seed: number;
  readonly learner: LearnerSpec;
  readonly values: ConstantValues;
}

/** Planner readiness vs the R-learner's true memory at the deadline (TZ-05 §10). */
export interface TrueReadiness {
  readonly units: readonly { readonly itemId: string; readonly rTrue: number; readonly readyTrue: boolean; readonly readyPlanner: boolean }[];
  readonly readyCount: number;
  /** Ready by the planner, not by the true memory. */
  readonly plannerOnly: number;
  /** Ready by the true memory, not by the planner. */
  readonly memoryOnly: number;
}

/** First moment the deck goal was reached (TZ-05 §11, decision 08.12). */
export interface GoalReached {
  readonly day: number;
  readonly lesson: number;
  /** Tests up to and including that lesson. */
  readonly tests: number;
}

export interface RunResult {
  readonly mode: 'deck';
  readonly params: RunParams;
  readonly journal: readonly JournalEvent[];
  readonly deck: Deck;
  readonly report: DeckReport;
  /** Null if the goal was not reached before the deadline. */
  readonly goalReached: GoalReached | null;
  /** True if the run stopped at the goal (STOP_AT_GOAL = так), before the deadline. */
  readonly stoppedAtGoal: boolean;
  /** Only for the R-learner. */
  readonly trueReadiness: TrueReadiness | null;
}

export class RunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunError';
  }
}

/** Runs one deck (TZ-05 §11). Same values and seed give the same result. */
export function runDeck(values: ConstantValues, seed: number = values.BASE_SEED): RunResult {
  const errors = validateValues(values);
  if (errors.length > 0) throw new RunError(errors.join('; '));

  const ids = Array.from({ length: values.DECK_SIZE }, (_, i) => `U${i}`);
  const rand = mulberry32(seed);
  const spec = learnerSpec(values);
  const settings = deckSettings(values);
  const rules = `${ALGORITHM_VERSION}/${settings.buttonMap}/${ROUND_LABEL[settings.roundMode]}`;

  // Step 1: the learner model draws its start numbers before the first lesson (TZ-02 §3.5, TZ-04 §4.2).
  const learner = createLearner(values, ids, rand);

  let deck = createDeck(ids, settings);
  const journal: JournalEvent[] = [];
  const unitOf = (d: Deck, id: string) => d.units.find((u) => u.itemId === id);

  // Step 2: every lesson of days 0 .. deadline − 1; the goal is checked after each lesson (decision 08.12).
  let goalReached: GoalReached | null = null;
  let tests = 0;
  lessons: for (let day = 0; day < settings.deadlineDays; day++) {
    for (let lesson = 1; lesson <= settings.lessonsPerDay; lesson++) {
      const now: Moment = { day, lesson };
      deck = nextLesson(deck, now);
      for (const id of deck.introItems) {
        const u = unitOf(deck, id);
        journal.push({ itemId: id, type: 'intro', button: null, day, lesson, rules, rating: null, d: u?.fsrs.d ?? null, s: u?.fsrs.s ?? null });
      }
      for (const id of deck.lessonItems) {
        const button = learner.grade(id, now);
        deck = applyGrade(deck, id, button);
        tests++;
        const u = unitOf(deck, id);
        journal.push({ itemId: id, type: 'test', button, day, lesson, rules, rating: deck.lastApplied?.rating ?? null, d: u?.fsrs.d ?? null, s: u?.fsrs.s ?? null });
      }
      if (goalReached === null && deckReport(deck).goalReached) {
        goalReached = { day, lesson, tests };
        // The app offers to stop the deck; the simulated learner agrees when STOP_AT_GOAL = так.
        if (values.STOP_AT_GOAL === 'yes') break lessons;
      }
    }
  }
  const stoppedAtGoal = goalReached !== null && values.STOP_AT_GOAL === 'yes';

  // Step 3: stop after the last lesson of the day before the deadline, or at the goal. Readiness is still R on the deadline day.
  const report = deckReport(deck);
  let trueReadiness: TrueReadiness | null = null;
  if (learner.trueR !== null) {
    // True R at «deadline day, lesson 1» (TZ-05 §10, invented moment).
    const at: Moment = { day: settings.deadlineDays, lesson: 1 };
    const trueR = learner.trueR;
    const units = report.units.map((u) => {
      const rTrue = trueR(u.itemId, at);
      return { itemId: u.itemId, rTrue, readyTrue: rTrue >= settings.readyR, readyPlanner: u.ready };
    });
    trueReadiness = {
      units,
      readyCount: units.filter((u) => u.readyTrue).length,
      plannerOnly: units.filter((u) => u.readyPlanner && !u.readyTrue).length,
      memoryOnly: units.filter((u) => !u.readyPlanner && u.readyTrue).length,
    };
  }

  return {
    mode: 'deck',
    params: { algorithmVersion: ALGORITHM_VERSION, simVersion: SIM_VERSION, seed, learner: spec, values: { ...values } },
    journal,
    deck,
    report,
    goalReached,
    stoppedAtGoal,
    trueReadiness,
  };
}

/** Ukrainian letters of the round variants, for the journal and the UI. */
export const ROUND_LABEL: Record<'a' | 'b' | 'c', string> = { a: 'а', b: 'б', c: 'в' };

/** A learner model bound to one run: grades a unit at a moment; the R-learner also tells its true R (TZ-04). */
export interface Learner {
  readonly grade: (itemId: string, now: Moment) => Grade;
  /** True memory R of a unit at a moment; null for models that do not depend on the pause. */
  readonly trueR: ((itemId: string, at: Moment) => number) | null;
}

/** Creates the learner model of the constants; draws its start numbers from `rand` (TZ-02 §3.5, TZ-04 §4.2). */
export function createLearner(values: ConstantValues, ids: readonly string[], rand: Rand): Learner {
  const spec = learnerSpec(values);
  if (spec.method === 'rLearner') {
    const schedule = daySchedule(values);
    // The learner owns its memory, so a test updates it in place: copying 2 000 units per test is too slow for the base.
    const units: Record<string, MemoryUnit> = { ...createMemory(ids, spec, rand).units };
    const memory: MemoryState = { units };
    return {
      grade: (id, now) => {
        const g = testMemoryUnit(memory, id, now, spec, schedule, rand);
        units[id] = g.unit;
        return g.grade;
      },
      trueR: (id, at) => memoryRetrievability(memory, id, at, spec, schedule),
    };
  }
  const gradeFn: GradeFn = learnerFromSpec(spec, ids, rand);
  const successes = new Map<string, number>();
  const fives = new Map<string, number>();
  return {
    grade: (id) => {
      const button = gradeFn({ itemId: id, successes: successes.get(id) ?? 0, fives: fives.get(id) ?? 0 }, rand);
      if (button !== 1) successes.set(id, (successes.get(id) ?? 0) + 1);
      if (button === 5) fives.set(id, (fives.get(id) ?? 0) + 1);
      return button;
    },
    trueR: null,
  };
}
