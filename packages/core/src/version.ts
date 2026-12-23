/** Version of the algorithm module: FSRS (TZ-03) + deadline deck engine (TZ-05) + global base engine (TZ-06) + base and deck together (TZ-08). Bump on any rule or default change. */
export const ALGORITHM_VERSION = '0.9.2';

/**
 * Format version of a saved base or deck (TZ-08 §12). Bump it when the state format changes, and teach loadBase / loadDeck
 * to convert every earlier version: progress must survive an app update.
 */
export const STATE_VERSION = 1;
