// One R-learner profile of the «Перерва бази» experiment (TZ-07 §7): the site runs four of these in parallel.
import { runPauseProfile } from '@lexjab/sim';
import type { ConstantValues, PauseProfileResult, RProfileId } from '@lexjab/sim';

export interface PauseIn {
  readonly values: ConstantValues;
  readonly profile: RProfileId;
}

export type PauseOut =
  | { type: 'progress'; done: number }
  | { type: 'done'; result: PauseProfileResult }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<PauseIn>) => {
  try {
    let done = 0;
    const result = runPauseProfile(e.data.values, e.data.profile, () => {
      done++;
      postMessage({ type: 'progress', done } satisfies PauseOut);
    });
    postMessage({ type: 'done', result } satisfies PauseOut);
  } catch (err) {
    postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies PauseOut);
  }
};
