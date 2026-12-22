// TZ-08 §16: apart from the new default deadline, algorithm 0.9.0 gives the same runs as 0.8.0.
// The fingerprints were made by algorithm 0.8.0 (commit 88f8bbc) with the same values and seeds.
import { describe, expect, it } from 'vitest';
import { DEFAULT_VALUES, runBase, runDeck } from '../src/index.ts';
import type { ConstantValues, JournalEvent } from '../src/index.ts';

/** FNV-1a over the journal without the rules version, which differs by design. */
function fingerprint(journal: readonly JournalEvent[]): string {
  let h = 0x811c9dc5;
  const text = journal.map((e) => [e.itemId, e.type, e.button, e.day, e.lesson, e.rating, e.d, e.s, e.sameDay ?? ''].join(',')).join(';');
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${journal.length}:${h.toString(16)}`;
}

const values = (v: Partial<ConstantValues>): ConstantValues => ({ ...DEFAULT_VALUES, DEADLINE_DAYS: 21, ...v });

describe('runs are the same as in algorithm 0.8.0', () => {
  it.each([
    ['exp2', '550:269a181a'],
    ['rLearner', '550:d0222eb2'],
    ['dice', '550:aeeb07b0'],
  ] as const)('deck, %s', (method, expected) => {
    expect(fingerprint(runDeck(values({ LEARNER_METHOD: method, DECK_SIZE: 40 }), 3).journal)).toBe(expected);
  });

  it('base, R-learner', () => {
    expect(fingerprint(runBase(values({ RUN_MODE: 'base', LEARNER_METHOD: 'rLearner', BASE_SIZE: 200, BASE_DAYS: 90 }), 3).journal)).toBe('1721:877040ad');
  });
});
