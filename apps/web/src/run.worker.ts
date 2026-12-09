// Runs one deck or base off the main thread so the page stays responsive on a tablet (declaration: «Продуктивність»).
import { runAny } from '@lexjab/sim';
import type { AnyRunResult, ConstantValues } from '@lexjab/sim';

export interface RunIn {
  readonly values: ConstantValues;
  readonly seed: number;
}

export type RunOut = { type: 'done'; result: AnyRunResult } | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<RunIn>) => {
  try {
    postMessage({ type: 'done', result: runAny(e.data.values, e.data.seed) } satisfies RunOut);
  } catch (err) {
    postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies RunOut);
  }
};
