// Base and deck together (spec: doc/tz-08-core-base-and-deck.md): a deck made of base units and its return, units shown one by one,
// the extra lesson, saved states. Pure: no Date, no Math.random.
import { checkBaseSettings } from './base.ts';
import type { Base, BaseUnit } from './base.ts';
import { DEFAULT_DECK_SETTINGS, applyGrade, checkDeckSettings, compareMoments, deckReport, lastLessonDay, nextLesson } from './deck.ts';
import type { Deck, DeckReport, DeckSettings, DeckUnit, RoundUnit } from './deck.ts';
import { CoreError } from './errors.ts';
import type { CoreErrorCode } from './errors.ts';
import { STATE_VERSION } from './version.ts';

/**
 * The learner has seen a new unit of the current lesson (TZ-08 §5): the unit enters its round and takes a place in the daily limit.
 * A unit that was not shown stays new.
 */
export function introduceUnit<S extends Base | Deck>(state: S, itemId: string): S {
  const i = state.units.findIndex((u) => u.itemId === itemId);
  const unit = state.units[i];
  if (state.now === null || unit === undefined || !state.introItems.includes(itemId)) {
    throw new CoreError('NOT_IN_LESSON', `Unit ${itemId} is not among the new units of the current lesson`);
  }
  if (unit.introduced !== null) throw new CoreError('ALREADY_INTRODUCED', `Unit ${itemId} is already introduced`);
  const units: RoundUnit[] = state.units.slice();
  units[i] = { ...unit, introduced: { day: state.now.day, lesson: state.now.lesson }, inRound: true, streak5: 0, roundFails: 0 };
  return { ...state, units, introducedToday: state.introducedToday + 1 } as S;
}

/**
 * Creates a deck of base units (TZ-08 §6.1). Units keep their state: a new one gets an introduction, a known one does not.
 * Days are not converted: the base and its decks share one day count (TZ-08 §2).
 */
export function createDeckFromBase(base: Base, itemIds: readonly string[], startDay: number, settings: DeckSettings = DEFAULT_DECK_SETTINGS): Deck {
  checkDeckSettings(settings);
  if (!Number.isInteger(startDay) || startDay < 0) throw new CoreError('INVALID_MOMENT', `Start day must be an integer >= 0, got ${startDay}`);
  if (base.now !== null && startDay < base.now.day) {
    throw new CoreError('TIME_REVERSED', `Start day ${startDay} is before the last base lesson, day ${base.now.day}`);
  }
  if (itemIds.length === 0) throw new CoreError('INVALID_DECK', 'Deck is empty');
  if (new Set(itemIds).size !== itemIds.length) throw new CoreError('INVALID_DECK', 'Duplicate item ids');
  const byId = new Map(base.units.map((u) => [u.itemId, u]));
  const units = itemIds.map((itemId): DeckUnit => {
    const u = byId.get(itemId);
    if (u === undefined) throw new CoreError('INVALID_DECK', `Unit ${itemId} is not in the base`);
    if (!u.active) throw new CoreError('INVALID_DECK', `Unit ${itemId} is archived`);
    return { ...learningState(u), queueFsrs: u.fsrs, successDays: 0, suspended: false };
  });
  return {
    stateVersion: STATE_VERSION,
    startDay,
    units,
    settings,
    fsrsParams: base.fsrsParams,
    // Carried over so that time cannot go back and new units shown in the base today count in the daily limit.
    now: base.now,
    introItems: [],
    lessonItems: [],
    graded: [],
    introducedToday: base.introducedToday,
    lastApplied: null,
  };
}

/** Returns the units of a deck to the base with their state (TZ-08 §6.2). The archive flag and the order stay those of the base. */
export function returnDeckToBase(base: Base, deck: Deck): Base {
  const index = new Map(base.units.map((u, i) => [u.itemId, i]));
  const units = base.units.slice();
  for (const u of deck.units) {
    const i = index.get(u.itemId);
    if (i === undefined) throw new CoreError('INVALID_BASE', `Unit ${u.itemId} of the deck is not in the base`);
    units[i] = { ...learningState(u), active: (base.units[i] as BaseUnit).active };
  }
  const deckIsLater = compareMoments(deck.now, base.now) > 0;
  return {
    ...base,
    units,
    now: deckIsLater ? deck.now : base.now,
    introItems: [],
    lessonItems: [],
    graded: [],
    introducedToday: deckIsLater ? deck.introducedToday : base.introducedToday,
    lastApplied: null,
  };
}

/**
 * The report a learner would get at the deadline without a single mistake (TZ-08 §6.4): every remaining lesson of the plan is taken,
 * every button is «5». An upper bound, not a forecast: a deck that is not ready even here is too large for its deadline.
 * `doneToday` — credited lessons of the day the count starts from: the day of the last lesson or the start day, whichever is later.
 * By default every started lesson counts as done; an app that knows of broken lessons passes the real number.
 * The deck passed in does not change.
 */
export function flawlessReport(deck: Deck, doneToday?: number): DeckReport {
  if (doneToday !== undefined && (!Number.isInteger(doneToday) || doneToday < 0)) {
    throw new CoreError('INVALID_MOMENT', `Lessons done today must be an integer >= 0, got ${doneToday}`);
  }
  let d = deck;
  const lastDay = deck.startDay + lastLessonDay(deck.settings);
  const firstDay = Math.max(deck.startDay, deck.now?.day ?? 0);
  for (let day = firstDay; day <= lastDay; day++) {
    const started = d.now !== null && d.now.day === day ? d.now.lesson : 0;
    const done = day === firstDay ? (doneToday ?? started) : 0;
    for (let k = 1; k <= deck.settings.lessonsPerDay - done; k++) {
      d = nextLesson(d, { day, lesson: started + k });
      for (const id of d.introItems) d = introduceUnit(d, id);
      for (const id of d.lessonItems) d = applyGrade(d, id, 5);
    }
  }
  return deckReport(d);
}

/** The part of a unit shared by the base and the deck. */
function learningState(u: RoundUnit): RoundUnit {
  return {
    itemId: u.itemId,
    fsrs: u.fsrs,
    introduced: u.introduced,
    inRound: u.inRound,
    streak5: u.streak5,
    roundFails: u.roundFails,
    lastTest: u.lastTest,
    tests: u.tests,
  };
}

/**
 * Units of an extra lesson (TZ-08 §9): only units tested on `day`, first those shown less often in today's extra lessons, then lower S.
 * The state does not change and takes no grades from it. `shown` counts today's extra lessons per unit; the caller keeps it.
 */
export function extraLesson(state: Base | Deck, day: number, shown: Readonly<Record<string, number>> = {}): string[] {
  const times = new Map(Object.entries(shown));
  const takesPart = (u: BaseUnit | DeckUnit) => ('active' in u ? u.active : !u.suspended);
  const units: readonly (BaseUnit | DeckUnit)[] = state.units;
  return units
    .map((u, i) => ({ u, i, n: times.get(u.itemId) ?? 0 }))
    .filter(({ u }) => takesPart(u) && u.lastTest !== null && u.lastTest.day === day)
    .sort((a, b) => a.n - b.n || (a.u.fsrs.s ?? 0) - (b.u.fsrs.s ?? 0) || compareMoments(a.u.lastTest, b.u.lastTest) || a.i - b.i)
    .slice(0, state.settings.unitsPerLesson)
    .map(({ u }) => u.itemId);
}

/** Checks a saved base and returns it in the current format (TZ-08 §12). `saved` is the parsed JSON. */
export function loadBase(saved: unknown): Base {
  const s = checkState(saved, 'INVALID_BASE', (u) => typeof u.active === 'boolean');
  guard('INVALID_BASE', () => checkBaseSettings(s.settings as unknown as Base['settings']));
  return s as unknown as Base;
}

/** Checks a saved deck and returns it in the current format (TZ-08 §12). `saved` is the parsed JSON. */
export function loadDeck(saved: unknown): Deck {
  const s = checkState(saved, 'INVALID_DECK', (u) => isObject(u.queueFsrs) && isCount(u.successDays) && typeof u.suspended === 'boolean');
  if (!isCount(s.startDay) || (s.units as unknown[]).length === 0) throw new CoreError('INVALID_DECK', 'Saved deck is damaged');
  guard('INVALID_DECK', () => checkDeckSettings(s.settings as unknown as DeckSettings));
  return s as unknown as Deck;
}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isMoment = (v: unknown): boolean => v === null || (isObject(v) && isCount(v.day) && isCount(v.lesson));
const isIds = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Common checks of a saved state. Conversion of older versions goes here, before the checks, when STATE_VERSION grows. */
function checkState(saved: unknown, code: CoreErrorCode, unitOk: (u: Obj) => boolean): Obj {
  if (!isObject(saved)) throw new CoreError(code, 'Saved state is not an object');
  if (saved.stateVersion !== STATE_VERSION) {
    throw new CoreError('UNSUPPORTED_STATE', `Saved state version ${String(saved.stateVersion)}, this module supports ${STATE_VERSION}`);
  }
  const bad = (what: string) => new CoreError(code, `Saved state is damaged: ${what}`);
  if (!isObject(saved.settings)) throw bad('settings');
  if (!isObject(saved.fsrsParams) || !Array.isArray(saved.fsrsParams.w)) throw bad('fsrsParams');
  if (!isMoment(saved.now)) throw bad('now');
  if (!isIds(saved.introItems) || !isIds(saved.lessonItems) || !isIds(saved.graded) || !isCount(saved.introducedToday)) throw bad('lesson');
  if (!Array.isArray(saved.units)) throw bad('units');
  const seen = new Set<string>();
  for (const u of saved.units as unknown[]) {
    if (!isObject(u) || typeof u.itemId !== 'string' || seen.has(u.itemId)) throw bad('unit id');
    seen.add(u.itemId);
    const common =
      isObject(u.fsrs) && isMoment(u.introduced) && isMoment(u.lastTest) && typeof u.inRound === 'boolean' && isCount(u.streak5) && isCount(u.roundFails) && isCount(u.tests);
    if (!common || !unitOk(u)) throw bad(`unit ${u.itemId}`);
  }
  return saved;
}

/** Settings checks may meet missing fields; any failure means a damaged state. */
function guard(code: CoreErrorCode, check: () => void): void {
  try {
    check();
  } catch (e) {
    throw e instanceof CoreError ? e : new CoreError(code, 'Saved state is damaged: settings');
  }
}
