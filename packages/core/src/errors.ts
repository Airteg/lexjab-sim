export type CoreErrorCode =
  | 'INVALID_RATING'
  | 'INVALID_MOMENT'
  | 'TIME_REVERSED'
  | 'INVALID_FSRS_PARAMS'
  | 'FUZZ_WITHOUT_RNG'
  | 'INVALID_DECK'
  | 'INVALID_BASE'
  | 'INVALID_BUTTON'
  | 'NOT_IN_LESSON'
  | 'ALREADY_GRADED'
  | 'ALREADY_INTRODUCED'
  | 'UNSUPPORTED_STATE';

export class CoreError extends Error {
  readonly code: CoreErrorCode;

  constructor(code: CoreErrorCode, message: string) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
  }
}
