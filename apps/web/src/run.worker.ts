// Runs one deck off the main thread so the page stays responsive on a tablet (declaration: «Продуктивність»).
import { runDeck } from '@lexjab/sim';
import type { ConstantValues, RunResult } from '@lexjab/sim';

export interface RunIn {
  readonly values: ConstantValues;
  readonly seed: number;
}

export type RunOut = { type: 'done'; result: RunResult } | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<RunIn>) => {
  try {
    postMessage({ type: 'done', result: runDeck(e.data.values, e.data.seed) } satisfies RunOut);
  } catch (err) {
    postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies RunOut);
  }
};
