import { ALGORITHM_VERSION } from '@lexjab/core';
import { validateValues } from '@lexjab/sim';
import type { AnyRunResult, ConstantValues, PauseExperimentResult, SeriesResult } from '@lexjab/sim';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadSidebarOpen, saveSidebarOpen } from './lib/sidebar.ts';
import { loadValues, saveValues } from './lib/storage.ts';
import { useHeightVar } from './lib/sticky.ts';
import { SITE_VERSION, buildStamp } from './version.ts';
import { ConstantsPage } from './pages/ConstantsPage.tsx';
import { PausePage } from './pages/PausePage.tsx';
import { RunPage } from './pages/RunPage.tsx';
import { SeriesPage } from './pages/SeriesPage.tsx';

// The constants are no longer a tab: they live in a sidebar over the page (Vitaliy, 09.12).
type Tab = 'run' | 'series' | 'pause';
const TABS: { id: Tab; label: string }[] = [
  { id: 'run', label: 'Прогін' },
  { id: 'series', label: 'Серія' },
  { id: 'pause', label: 'Перерва бази' },
];

function tabFromHash(): Tab {
  const h = location.hash.replace('#/', '');
  return TABS.some((t) => t.id === h) ? (h as Tab) : 'run';
}

/** Sidebar icon: a frame with a narrow left pane. */
function SidebarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </svg>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  // Old links to «#/constants» open the sidebar.
  const [panelOpen, setPanelOpen] = useState<boolean>(() => location.hash === '#/constants' || loadSidebarOpen());
  const togglePanel = (open: boolean) => {
    setPanelOpen(open);
    saveSidebarOpen(open);
  };
  const [values, setValues] = useState<ConstantValues>(loadValues);
  const [seed, setSeed] = useState<number>(values.BASE_SEED);
  // The last run survives tab switches; it is recomputed only by «Прогнати».
  const [runResult, setRunResult] = useState<AnyRunResult | null>(null);
  const [seriesResults, setSeriesResults] = useState<SeriesResult[] | null>(null);
  const [pauseResult, setPauseResult] = useState<PauseExperimentResult | null>(null);
  const errors = useMemo(() => validateValues(values), [values]);

  useEffect(() => saveValues(values), [values]);
  const navRef = useRef<HTMLElement>(null);
  useHeightVar(navRef, '--nav-h');
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (!panelOpen) return;
    // Esc closes the sidebar, but not while an «ⓘ» dialog is open (Esc closes that one).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) togglePanel(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [panelOpen]);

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
        <button
          className={`panel-toggle${errors.length > 0 ? ' has-errors' : ''}`}
          aria-label="Константи"
          aria-expanded={panelOpen}
          title={errors.length > 0 ? 'Константи: є помилки' : 'Константи'}
          onClick={() => togglePanel(!panelOpen)}
        >
          <SidebarIcon />
        </button>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => go(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      {panelOpen && <div className="sidebar-backdrop" onClick={() => togglePanel(false)} />}
      <aside className={`sidebar${panelOpen ? ' open' : ''}`} aria-label="Константи" aria-hidden={!panelOpen} inert={!panelOpen}>
        <div className="sidebar-head">
          <button className="panel-toggle" aria-label="Сховати константи" title="Сховати константи" onClick={() => togglePanel(false)}>
            <SidebarIcon />
          </button>
          <h2>Константи</h2>
        </div>
        <ConstantsPage values={values} errors={errors} onChange={setValues} />
      </aside>
      <main>
        {tab === 'run' && (
          <RunPage
            values={values}
            errors={errors}
            seed={seed}
            onSeed={setSeed}
            onMode={(mode) => setValues((v) => ({ ...v, RUN_MODE: mode }))}
            result={runResult}
            onResult={setRunResult}
            onOpenConstants={() => togglePanel(true)}
          />
        )}
        {tab === 'series' && (
          <SeriesPage values={values} errors={errors} results={seriesResults} onResults={setSeriesResults} onOpenConstants={() => togglePanel(true)} />
        )}
        {tab === 'pause' && (
          <PausePage values={values} errors={errors} result={pauseResult} onResult={setPauseResult} onOpenConstants={() => togglePanel(true)} />
        )}
      </main>
    </div>
  );
}
