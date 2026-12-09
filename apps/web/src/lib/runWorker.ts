import type { AnyRunResult, ConstantValues } from '@lexjab/sim';
import type { RunIn, RunOut } from '../run.worker.ts';

export interface RunJob {
  stop: () => void;
}

/** Starts one run in a worker; calls back once with the result or an error. */
export function startRun(values: ConstantValues, seed: number, onDone: (r: AnyRunResult) => void, onError: (msg: string) => void): RunJob {
  const w = new Worker(new URL('../run.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<RunOut>) => {
    w.terminate();
    if (e.data.type === 'done') onDone(e.data.result);
    else onError(e.data.message);
  };
  w.onerror = (e) => {
    w.terminate();
    onError(e.message);
  };
  w.postMessage({ values, seed } satisfies RunIn);
  return { stop: () => w.terminate() };
}
