import { R_PROFILE_IDS, pauseExperimentResult, pauseRunsPerSeed } from '@lexjab/sim';
import type { ConstantValues, PauseExperimentResult, PauseProfileResult } from '@lexjab/sim';
import type { PauseIn, PauseOut } from '../pause.worker.ts';

export interface PauseJob {
  stop: () => void;
}

/** Starts the experiment: one worker per R-learner profile, in parallel (TZ-07 §7). */
export function startPause(
  values: ConstantValues,
  onProgress: (done: number, total: number) => void,
  onDone: (r: PauseExperimentResult) => void,
  onError: (msg: string) => void,
): PauseJob {
  const total = pauseRunsPerSeed(values) * values.RUNS * R_PROFILE_IDS.length;
  const done = new Map<string, number>();
  const results: PauseProfileResult[] = [];
  const workers = R_PROFILE_IDS.map(() => new Worker(new URL('../pause.worker.ts', import.meta.url), { type: 'module' }));
  let finished = false;
  const stop = () => {
    finished = true;
    for (const w of workers) w.terminate();
  };
  R_PROFILE_IDS.forEach((profile, i) => {
    const w = workers[i] as Worker;
    w.onmessage = (e: MessageEvent<PauseOut>) => {
      if (finished) return;
      const m = e.data;
      if (m.type === 'progress') {
        done.set(profile, m.done);
        onProgress([...done.values()].reduce((a, x) => a + x, 0), total);
      } else if (m.type === 'done') {
        w.terminate();
        results.push(m.result);
        if (results.length === R_PROFILE_IDS.length) {
          finished = true;
          onDone(pauseExperimentResult(values, results));
        }
      } else {
        stop();
        onError(m.message);
      }
    };
    w.onerror = (e) => {
      stop();
      onError(e.message);
    };
    w.postMessage({ values, profile } satisfies PauseIn);
  });
  return { stop };
}
