// Shared types of the algorithm module.

/**
 * Raw button the learner presses: 1 = "Ще раз", 3 = "Повторити", 5 = "Добре".
 * The journal stores this raw button; its mapping to an FSRS rating is an open question
 * of the FSRS spec (§6, q. 1) and is not part of the module yet (TZ-03 §1).
 */
export type Grade = 1 | 3 | 5;
