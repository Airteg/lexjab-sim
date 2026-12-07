import { ALGORITHM_VERSION } from '@lexjab/core';
import { validateValues } from '@lexjab/sim';
import type { ConstantValues } from '@lexjab/sim';
import { useEffect, useMemo, useState } from 'react';
import { loadValues, saveValues } from './lib/storage.ts';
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
  const errors = useMemo(() => validateValues(values), [values]);

  useEffect(() => saveValues(values), [values]);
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
      <nav>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => go(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'constants' && <ConstantsPage values={values} errors={errors} onChange={setValues} />}
        {tab === 'run' && <RunPage values={values} errors={errors} />}
        {tab === 'series' && <Placeholder what="Серія" />}
      </main>
    </div>
  );
}
