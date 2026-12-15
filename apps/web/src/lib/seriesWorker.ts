import type { ConstantValues, SeriesResult, SeriesRules } from '@lexjab/sim';
import type { SeriesIn, SeriesOut } from '../series.worker.ts';

export interface SeriesJob {
  stop: () => void;
}

/** Starts a deck series in a worker. */
export function startSeries(
  values: ConstantValues,
  rules: readonly SeriesRules[],
  onProgress: (done: number, total: number) => void,
  onDone: (r: SeriesResult[]) => void,
  onError: (msg: string) => void,
): SeriesJob {
  const w = new Worker(new URL('../series.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<SeriesOut>) => {
    const m = e.data;
    if (m.type === 'progress') {
      onProgress(m.done, m.total);
      return;
    }
    w.terminate();
    if (m.type === 'done') onDone(m.results);
    else onError(m.message);
  };
  w.onerror = (e) => {
    w.terminate();
    onError(e.message);
  };
  w.postMessage({ values, rules } satisfies SeriesIn);
  return { stop: () => w.terminate() };
}
