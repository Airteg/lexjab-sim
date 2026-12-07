// Algorithm module: FSRS (TZ-03) and the deadline deck engine (TZ-05). SM-2 and the TZ-01 queue were removed on 04.12.2026.
export { CoreError } from './errors.ts';
export type { CoreErrorCode } from './errors.ts';
export { ALGORITHM_VERSION } from './version.ts';
export {
  DEFAULT_FSRS_PARAMS,
  FSRS_DEFAULT_W,
  FSRS_D_MAX,
  FSRS_D_MIN,
  FSRS_S_MIN,
  FSRS_W_LOWER,
  FSRS_W_UPPER,
  createFsrsUnit,
  fsrsCurve,
  fsrsInterval,
  fsrsRetrievability,
  fsrsReview,
} from './fsrs.ts';
export type { FsrsParams, FsrsPhase, FsrsRating, FsrsUnit, Moment } from './fsrs.ts';
export type { Grade } from './types.ts';
export {
  BUTTON_MAPS,
  DECK_GOAL_OPTIONS,
  DEFAULT_DECK_SETTINGS,
  NEW_PER_DAY_MAX,
  applyGrade,
  createDeck,
  deadlineR,
  deckReport,
  nextLesson,
} from './deck.ts';
export type { AppliedGrade, ButtonMap, Deck, DeckReport, DeckSettings, DeckUnit, RoundMode, UnitReport } from './deck.ts';
