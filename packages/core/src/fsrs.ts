// FSRS-6 module: port of py-fsrs 6.3.3 `Scheduler` (spec: doc/tz-03-core-fsrs.md).
// Pure: no Date, no Math.random. Time is { day, lesson }; randomness comes from the caller.
import { CoreError } from './errors.ts';

/** FSRS rating (TZ-03 §2): 1 Again, 2 Hard, 3 Good, 4 Easy. */
export type FsrsRating = 1 | 2 | 3 | 4;

/** FSRS learning state (TZ-03 §5). */
export type FsrsPhase = 'learning' | 'review' | 'relearning';

/** Point in learner time (TZ-03 §3): calendar day number and lesson number within the day. */
export interface Moment {
  readonly day: number;
  readonly lesson: number;
}

/** FSRS state of one unit (TZ-03 §5). Plain JSON-friendly object; operations never mutate it. */
export interface FsrsUnit {
  readonly state: FsrsPhase;
  /** Step within learning / relearning; null in review. */
  readonly step: number | null;
  /** Difficulty D; null until the first test. */
  readonly d: number | null;
  /** Stability S in days; null until the first test. */
  readonly s: number | null;
  readonly lastReview: Moment | null;
  /** Day of the next review; for learning / relearning it is the same day (any next lesson). */
  readonly dueDay: number | null;
}

/** Constants of TZ-03 §4. */
export interface FsrsParams {
  /** 21 learner parameters w0..w20. */
  readonly w: readonly number[];
  readonly desiredRetention: number;
  readonly learningSteps: number;
  readonly relearningSteps: number;
  readonly maxInterval: number;
  /** Interval fuzz; when on, review() requires an rng. */
  readonly fuzz: boolean;
  /** Decimal digits for D, S (after each review) and R (retrievability output). */
  readonly roundDigits: number;
}

/** py-fsrs 6.3.3 DEFAULT_PARAMETERS (TZ-03 §4.1). */
export const FSRS_DEFAULT_W: readonly number[] = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
]);

/** py-fsrs 6.3.3 LOWER_BOUNDS_PARAMETERS (TZ-03 §4.1). */
export const FSRS_W_LOWER: readonly number[] = Object.freeze([
  0.001, 0.001, 0.001, 0.001, 1.0, 0.001, 0.001, 0.001, 0.0, 0.0, 0.001, 0.001, 0.001, 0.001, 0.0,
  0.0, 1.0, 0.0, 0.0, 0.0, 0.1,
]);

/** py-fsrs 6.3.3 UPPER_BOUNDS_PARAMETERS (TZ-03 §4.1). */
export const FSRS_W_UPPER: readonly number[] = Object.freeze([
  100.0, 100.0, 100.0, 100.0, 10.0, 4.0, 4.0, 0.75, 4.5, 0.8, 3.5, 5.0, 0.25, 0.9, 4.0, 1.0, 6.0,
  2.0, 2.0, 0.8, 0.8,
]);

export const FSRS_D_MIN = 1;
export const FSRS_D_MAX = 10;
export const FSRS_S_MIN = 0.001;

/** Defaults = the norm of TZ-03 §4.2. */
export const DEFAULT_FSRS_PARAMS: FsrsParams = Object.freeze({
  w: FSRS_DEFAULT_W,
  desiredRetention: 0.9,
  learningSteps: 2,
  relearningSteps: 1,
  maxInterval: 36500,
  fuzz: false,
  roundDigits: 4,
});

// py-fsrs FUZZ_RANGES.
const FUZZ_RANGES = [
  { start: 2.5, end: 7.0, factor: 0.15 },
  { start: 7.0, end: 20.0, factor: 0.1 },
  { start: 20.0, end: Infinity, factor: 0.05 },
] as const;

/** Start state of a unit that was never tested (TZ-03 §5). */
export function createFsrsUnit(): FsrsUnit {
  return { state: 'learning', step: 0, d: null, s: null, lastReview: null, dueDay: null };
}

/** Applies one FSRS rating at moment `now` (TZ-03 §6.2). */
export function fsrsReview(
  unit: FsrsUnit,
  rating: FsrsRating,
  now: Moment,
  params: FsrsParams = DEFAULT_FSRS_PARAMS,
  rng?: () => number,
): FsrsUnit {
  checkParams(params);
  checkRating(rating);
  checkMoment(now);
  if (params.fuzz && rng === undefined) {
    throw new CoreError('FUZZ_WITHOUT_RNG', 'Fuzz is on but no random generator was given');
  }
  const last = unit.lastReview;
  if (last !== null && (now.day < last.day || (now.day === last.day && now.lesson < last.lesson))) {
    throw new CoreError('TIME_REVERSED', 'Review moment is earlier than the last review');
  }

  const m = derived(params);
  const w = params.w;
  const g = rating;

  // Step 1: D and S.
  let d: number;
  let s: number;
  if (unit.s === null || unit.d === null) {
    s = initialStability(w, g);
    d = clampD(initialDifficulty(w, g));
  } else {
    const t = now.day - (last as Moment).day;
    if (t < 1) {
      s = shortTermStability(w, unit.s, g);
    } else {
      s = nextStability(w, unit.d, unit.s, retrievabilityRaw(m, unit.s, t), g);
    }
    d = nextDifficulty(w, unit.d, g);
  }
  d = roundTo(d, params.roundDigits);
  s = roundTo(s, params.roundDigits);

  // Step 2: state and step.
  let state: FsrsPhase;
  let step: number | null;
  if (unit.state === 'review') {
    if (g === 1 && params.relearningSteps > 0) {
      state = 'relearning';
      step = 0;
    } else {
      state = 'review';
      step = null;
    }
  } else {
    const n = unit.state === 'learning' ? params.learningSteps : params.relearningSteps;
    const cur = unit.step ?? 0;
    if (n === 0 || (cur >= n && g >= 2)) {
      state = 'review';
      step = null;
    } else if (g === 1) {
      state = unit.state;
      step = 0;
    } else if (g === 2) {
      state = unit.state;
      step = cur;
    } else if (g === 3) {
      if (cur + 1 === n) {
        state = 'review';
        step = null;
      } else {
        state = unit.state;
        step = cur + 1;
      }
    } else {
      state = 'review';
      step = null;
    }
  }

  // Step 3: due day.
  let dueDay: number;
  if (state === 'review') {
    let ivl = intervalRaw(m, params, s);
    if (params.fuzz) ivl = fuzzInterval(ivl, params.maxInterval, rng as () => number);
    dueDay = now.day + ivl;
  } else {
    dueDay = now.day;
  }

  // Step 4.
  return { state, step, d, s, lastReview: { day: now.day, lesson: now.lesson }, dueDay };
}

/** Probability of recall on `day` (TZ-03 §6.3); 0 for a never-tested unit. */
export function fsrsRetrievability(
  unit: FsrsUnit,
  day: number,
  params: FsrsParams = DEFAULT_FSRS_PARAMS,
): number {
  checkParams(params);
  if (!Number.isInteger(day) || day < 0) {
    throw new CoreError('INVALID_MOMENT', `Day must be an integer >= 0, got ${day}`);
  }
  if (unit.s === null || unit.lastReview === null) return 0;
  const t = Math.max(0, day - unit.lastReview.day);
  return roundTo(retrievabilityRaw(derived(params), unit.s, t), params.roundDigits);
}

/**
 * Forgetting curve R(t, S) for a real-valued pause t in days (TZ-03 §6.3), rounded like `fsrsRetrievability`.
 * The scheduler counts whole days; the R-learner of TZ-04 needs hours, hence this separate entry point.
 */
export function fsrsCurve(s: number, t: number, params: FsrsParams = DEFAULT_FSRS_PARAMS): number {
  checkParams(params);
  if (!(s > 0) || !(t >= 0)) {
    throw new CoreError('INVALID_MOMENT', `Curve needs S > 0 and t >= 0, got S ${s}, t ${t}`);
  }
  return roundTo(retrievabilityRaw(derived(params), s, t), params.roundDigits);
}

/** Interval in days for stability `s`, without fuzz (TZ-03 §6.1, I(S)). */
export function fsrsInterval(s: number, params: FsrsParams = DEFAULT_FSRS_PARAMS): number {
  checkParams(params);
  return intervalRaw(derived(params), params, s);
}

// ---------- formulas (TZ-03 §6.1) ----------

interface Derived {
  readonly decay: number;
  readonly factor: number;
}

function derived(params: FsrsParams): Derived {
  const decay = -(params.w[20] as number);
  return { decay, factor: Math.pow(0.9, 1 / decay) - 1 };
}

function wi(w: readonly number[], i: number): number {
  return w[i] as number;
}

function clampD(d: number): number {
  return Math.min(Math.max(d, FSRS_D_MIN), FSRS_D_MAX);
}

function clampS(s: number): number {
  return Math.max(s, FSRS_S_MIN);
}

function retrievabilityRaw(m: Derived, s: number, t: number): number {
  return Math.pow(1 + (m.factor * t) / s, m.decay);
}

function initialStability(w: readonly number[], g: FsrsRating): number {
  return clampS(wi(w, g - 1));
}

function initialDifficulty(w: readonly number[], g: number): number {
  return wi(w, 4) - Math.exp(wi(w, 5) * (g - 1)) + 1;
}

function nextDifficulty(w: readonly number[], d: number, g: FsrsRating): number {
  const delta = -(wi(w, 6) * (g - 3));
  const damped = d + ((10 - d) * delta) / 9;
  // Mean reversion towards D0(Easy), unclamped as in py-fsrs.
  return clampD(wi(w, 7) * initialDifficulty(w, 4) + (1 - wi(w, 7)) * damped);
}

function shortTermStability(w: readonly number[], s: number, g: FsrsRating): number {
  let inc = Math.exp(wi(w, 17) * (g - 3 + wi(w, 18))) * Math.pow(s, -wi(w, 19));
  if (g >= 2) inc = Math.max(inc, 1);
  return clampS(s * inc);
}

function nextStability(
  w: readonly number[],
  d: number,
  s: number,
  r: number,
  g: FsrsRating,
): number {
  if (g === 1) {
    const longTerm =
      wi(w, 11) *
      Math.pow(d, -wi(w, 12)) *
      (Math.pow(s + 1, wi(w, 13)) - 1) *
      Math.exp((1 - r) * wi(w, 14));
    const shortTerm = s / Math.exp(wi(w, 17) * wi(w, 18));
    return clampS(Math.min(longTerm, shortTerm));
  }
  const hard = g === 2 ? wi(w, 15) : 1;
  const easy = g === 4 ? wi(w, 16) : 1;
  return clampS(
    s *
      (1 +
        Math.exp(wi(w, 8)) *
          (11 - d) *
          Math.pow(s, -wi(w, 9)) *
          (Math.exp((1 - r) * wi(w, 10)) - 1) *
          hard *
          easy),
  );
}

function intervalRaw(m: Derived, params: FsrsParams, s: number): number {
  const raw = (s / m.factor) * (Math.pow(params.desiredRetention, 1 / m.decay) - 1);
  return Math.min(Math.max(pyRound(raw), 1), params.maxInterval);
}

function fuzzInterval(ivl: number, maxInterval: number, rng: () => number): number {
  if (ivl < 2.5) return ivl;
  let delta = 1.0;
  for (const r of FUZZ_RANGES) {
    delta += r.factor * Math.max(Math.min(ivl, r.end) - r.start, 0);
  }
  let lo = pyRound(ivl - delta);
  let hi = pyRound(ivl + delta);
  lo = Math.max(2, lo);
  hi = Math.min(hi, maxInterval);
  lo = Math.min(lo, hi);
  // rng() must be in [0, 1), like Python's random().
  return Math.min(Math.floor(rng() * (hi - lo + 1) + lo), maxInterval);
}

// ---------- helpers ----------

/** Python's round(): half to even. */
function pyRound(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

function roundTo(x: number, digits: number): number {
  const k = Math.pow(10, digits);
  return Math.round(x * k) / k;
}

function checkRating(g: number): void {
  if (g !== 1 && g !== 2 && g !== 3 && g !== 4) {
    throw new CoreError('INVALID_RATING', `FSRS rating must be 1..4, got ${g}`);
  }
}

function checkMoment(m: Moment): void {
  if (!Number.isInteger(m.day) || m.day < 0 || !Number.isInteger(m.lesson) || m.lesson < 0) {
    throw new CoreError(
      'INVALID_MOMENT',
      `Moment must be integers >= 0, got day ${m.day}, lesson ${m.lesson}`,
    );
  }
}

function checkParams(p: FsrsParams): void {
  if (p.w.length !== 21) {
    throw new CoreError('INVALID_FSRS_PARAMS', `Expected 21 FSRS parameters, got ${p.w.length}`);
  }
  p.w.forEach((v, i) => {
    const lo = FSRS_W_LOWER[i] as number;
    const hi = FSRS_W_UPPER[i] as number;
    if (!(v >= lo && v <= hi)) {
      throw new CoreError('INVALID_FSRS_PARAMS', `w${i} = ${v} is outside [${lo}, ${hi}]`);
    }
  });
}
