// Runs a deck series off the main thread (TZ-05 §12) and reports progress.
import { runDeckSeries } from '@lexjab/sim';
import type { ConstantValues, SeriesResult, SeriesRules } from '@lexjab/sim';

export interface SeriesIn {
  readonly values: ConstantValues;
  readonly rules: readonly SeriesRules[];
}

export type SeriesOut =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; results: SeriesResult[] }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<SeriesIn>) => {
  try {
    const { values, rules } = e.data;
    const total = values.RUNS * 4 * rules.length;
    let offset = 0;
    let last = 0;
    const results: SeriesResult[] = [];
    for (const r of rules) {
      results.push(
        runDeckSeries(values, r, (done) => {
          const now = offset + done;
          // Throttle messages: about 200 per series is enough for a progress bar.
          if (now - last >= Math.max(1, Math.floor(total / 200)) || now === total) {
            last = now;
            postMessage({ type: 'progress', done: now, total } satisfies SeriesOut);
          }
        }),
      );
      offset += values.RUNS * 4;
    }
    postMessage({ type: 'done', results } satisfies SeriesOut);
  } catch (err) {
    postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies SeriesOut);
  }
};
