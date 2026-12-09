import { ALGORITHM_VERSION } from '@lexjab/core';
import { validateValues } from '@lexjab/sim';
import type { AnyRunResult, ConstantValues } from '@lexjab/sim';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadValues, saveValues } from './lib/storage.ts';
import { useHeightVar } from './lib/sticky.ts';
import { SITE_VERSION, buildStamp } from './version.ts';
import { ConstantsPage } from './pages/ConstantsPage.tsx';
import { Placeholder } from './pages/Placeholder.tsx';
import { RunPage } from './pages/RunPage.tsx';

type Tab = 'constants' | 'run' | 'series';
const TABS: { id: Tab; label: string }[] = [
  { id: 'constants', label: 'Константи' },
  { id: 'run', label: 'Прогін' },
  { id: 'series', label: 'Серія' },
];

function tabFromHash(): Tab {
  const h = location.hash.replace('#/', '');
  return TABS.some((t) => t.id === h) ? (h as Tab) : 'constants';
}

export function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [values, setValues] = useState<ConstantValues>(loadValues);
  const [seed, setSeed] = useState<number>(values.BASE_SEED);
  // The last run survives tab switches; it is recomputed only by «Прогнати».
  const [runResult, setRunResult] = useState<AnyRunResult | null>(null);
  const errors = useMemo(() => validateValues(values), [values]);

  useEffect(() => saveValues(values), [values]);
  const navRef = useRef<HTMLElement>(null);
  useHeightVar(navRef, '--nav-h');
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const go = (t: Tab) => {
    location.hash = `#/${t}`;
    setTab(t);
  };

  return (
    <div className="app">
      <header>
        <h1>LexJab Sim</h1>
        <span className="muted">
          версія {SITE_VERSION} · алгоритм {ALGORITHM_VERSION} · зібрано {buildStamp()}
        </span>
      </header>
      <nav ref={navRef}>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => go(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'constants' && <ConstantsPage values={values} errors={errors} onChange={setValues} />}
        {tab === 'run' && (
          <RunPage
            values={values}
            errors={errors}
            seed={seed}
            onSeed={setSeed}
            onMode={(mode) => setValues((v) => ({ ...v, RUN_MODE: mode }))}
            result={runResult}
            onResult={setRunResult}
          />
        )}
        {tab === 'series' && <Placeholder what="Серія" />}
      </main>
    </div>
  );
}
