// «Перерва бази» (TZ-07): the cost of restoring the global base after a pause in its learning.
import { R_PROFILE_IDS, pausePlan, pauseRunsPerSeed } from '@lexjab/sim';
import type { Agg, ConstantValues, PauseCell, PauseExperimentResult, PointId, RProfileId } from '@lexjab/sim';
import { useEffect, useRef, useState } from 'react';
import { Deviations } from '../components/Deviations.tsx';
import { downloadText } from '../lib/download.ts';
import { startPause } from '../lib/pauseWorker.ts';
import type { PauseJob } from '../lib/pauseWorker.ts';
import { nextDownloadName } from '../lib/runFolder.ts';
import { useHeightVar } from '../lib/sticky.ts';

interface Props {
  values: ConstantValues;
  errors: string[];
  result: PauseExperimentResult | null;
  onResult: (r: PauseExperimentResult) => void;
  onOpenConstants: () => void;
}

const nf = (digits: number) => new Intl.NumberFormat('uk-UA', { maximumFractionDigits: digits });
const PCT = (x: number) => `${nf(0).format(x * 100)}%`;
const D0 = (x: number) => nf(0).format(Math.round(x) === 0 ? 0 : x);
const D1 = (x: number) => nf(1).format(x);
const SIGNED1 = (x: number) => {
  const r = Math.round(x * 10) / 10;
  return r === 0 ? '0' : `${r > 0 ? '+' : ''}${nf(1).format(r)}`;
};

/** One metric cell (TZ-07 §5.1): mean, the guarantee under it, «не сталося» / «н/з» counts. */
function V({ a, f, title }: { a: Agg; f: (x: number) => string; title?: string }) {
  if (a.out) return <span className="muted" title="За межами року">—</span>;
  const g = a.guaranteed === null || a.guaranteed === 'out' ? '—' : a.guaranteed === 'none' ? 'не сталося' : f(a.guaranteed);
  return (
    <span title={title}>
      {a.mean === null ? '—' : f(a.mean)}
      <small className="muted pause-g">
        <br />
        гар. {g}
        {a.none > 0 && <> · не сталося: {a.none}</>}
        {a.na > 0 && <> · н/з: {a.na}</>}
      </small>
    </span>
  );
}

function RecoveryTable({ cells }: { cells: readonly PauseCell[] }) {
  return (
    <div className="chance-wrap">
      <table className="chances pause-table">
        <thead>
          <tr>
            <th>Перерва, днів</th>
            <th>Повернення, день</th>
            <th title="Частка «3» і «5» серед перших тестів юнітів у дні R … R + 6">1. Успішні після повернення</th>
            <th title="Те саме в контролі, дні S … S + 6">1. Контроль</th>
            <th title="Юнітів із першим тестом у дні R … R + 6">1. Протестовано</th>
            <th title="Раніше протестовані юніти поза раундом, що після повернення отримали «1»">2. Повернулися в раунд</th>
            <th>2. Частка</th>
            <th title="Повторень, що настали, на ранок дня R">3. Затор</th>
            <th title="Юніти в раунді на початок перерви">3. Незавершені раунди</th>
            <th title="Днів від R, доки прострочених не більше, ніж у контролі після стількох самих активних днів">4. Ліквідація затору, днів</th>
            <th title="Днів від R до першого нового юніта">7. Нові знову, днів</th>
            <th title="Зайві тести на раніше протестовані юніти за 30 активних днів">8. Тестів +30</th>
            <th title="Те саме за 60 активних днів">8. Тестів +60</th>
          </tr>
        </thead>
        <tbody>
          {cells.map((c) => (
            <tr key={c.length} className={c.length === 0 ? 'pause-control' : ''}>
              <td>{c.length === 0 ? '0 (контроль)' : c.length}</td>
              <td>{c.ret}</td>
              <td><V a={c.metrics.m1Share} f={PCT} /></td>
              <td><V a={c.metrics.m1Control} f={PCT} /></td>
              <td><V a={c.metrics.m1Tested} f={D0} /></td>
              <td><V a={c.metrics.m2Count} f={D0} /></td>
              <td><V a={c.metrics.m2Share} f={PCT} /></td>
              <td><V a={c.metrics.m3Backlog} f={D0} /></td>
              <td><V a={c.metrics.m3Rounds} f={D0} /></td>
              <td><V a={c.metrics.m4Days} f={D1} /></td>
              <td><V a={c.metrics.m7Days} f={D1} /></td>
              <td><V a={c.metrics.m8k30} f={D0} /></td>
              <td><V a={c.metrics.m8k60} f={D0} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Coord = 'act' | 'cal';
const POINTS: readonly PointId[] = ['r0', 'r30', 'r60', 'end'];
const POINT_LABELS: Record<PointId, string> = { r0: 'R', r30: 'R + 30', r60: 'R + 60', end: 'кінець' };

/** Metric 5 cell: median S, then the difference with the control in the chosen coordinates. */
function M5({ v, d }: { v: Agg; d: Agg }) {
  if (v.out) return <span className="muted" title="За межами року">—</span>;
  const g = (a: Agg, f: (x: number) => string) => (typeof a.guaranteed === 'number' ? f(a.guaranteed) : '—');
  return (
    <span>
      {v.mean === null ? '—' : D1(v.mean)}
      <small className="muted pause-g">
        <br />
        гар. {g(v, D1)}
        <br />
        Δ {d.mean === null ? '—' : SIGNED1(d.mean)} (гар. {g(d, SIGNED1)})
      </small>
    </span>
  );
}

function StateTable({ cells, coord }: { cells: readonly PauseCell[]; coord: Coord }) {
  return (
    <div className="chance-wrap">
      <table className="chances pause-table">
        <thead>
          <tr>
            <th rowSpan={2}>Перерва, днів</th>
            <th colSpan={4}>5б. Медіана S раніше протестованих</th>
            <th colSpan={4}>5а. Медіана S усіх протестованих</th>
            <th colSpan={3}>6. Відставання за освоєними</th>
          </tr>
          <tr>
            {POINTS.map((pt) => (
              <th key={`b${pt}`}>{POINT_LABELS[pt]}</th>
            ))}
            {POINTS.map((pt) => (
              <th key={`a${pt}`}>{POINT_LABELS[pt]}</th>
            ))}
            {POINTS.slice(1).map((pt) => (
              <th key={`m${pt}`}>{POINT_LABELS[pt]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cells.map((c) => {
            const m5 = c.metrics.m5;
            const m6 = c.metrics.m6;
            return (
              <tr key={c.length} className={c.length === 0 ? 'pause-control' : ''}>
                <td>{c.length === 0 ? '0 (контроль)' : c.length}</td>
                {POINTS.map((pt) => (
                  <td key={`b${pt}`}>
                    <M5 v={m5[pt].b} d={coord === 'act' ? m5[pt].bAct : m5[pt].bCal} />
                  </td>
                ))}
                {POINTS.map((pt) => (
                  <td key={`a${pt}`}>
                    <M5 v={m5[pt].all} d={coord === 'act' ? m5[pt].allAct : m5[pt].allCal} />
                  </td>
                ))}
                {(['r30', 'r60', 'end'] as const).map((pt) => (
                  <td key={`m${pt}`}>
                    <V a={m6[pt][coord]} f={D0} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function PausePage({ values, errors, result, onResult, onOpenConstants }: Props) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [profile, setProfile] = useState<RProfileId>('average');
  const [coord, setCoord] = useState<Coord>('act');
  const job = useRef<PauseJob | null>(null);
  useEffect(() => () => job.current?.stop(), []);
  const barRef = useRef<HTMLDivElement>(null);
  useHeightVar(barRef, '--bar-h');

  let planError: string | null = null;
  let total = 0;
  if (errors.length === 0) {
    try {
      pausePlan(values);
      total = pauseRunsPerSeed(values) * values.RUNS * R_PROFILE_IDS.length;
    } catch (e) {
      planError = e instanceof Error ? e.message : String(e);
    }
  }

  const run = () => {
    setBusy(true);
    setFailure(null);
    setProgress([0, total]);
    const t0 = Date.now();
    job.current = startPause(
      values,
      (done, all) => setProgress([done, all]),
      (r) => {
        setBusy(false);
        setProgress(null);
        onResult(r);
        console.info(`Перерва бази: ${Math.round((Date.now() - t0) / 1000)} с`);
      },
      (msg) => {
        setBusy(false);
        setProgress(null);
        setFailure(msg);
      },
    );
  };
  const stop = () => {
    job.current?.stop();
    setBusy(false);
    setProgress(null);
  };

  const v = result?.values;
  const p = result?.profiles.find((x) => x.profile === profile);
  return (
    <div>
      <div ref={barRef} className="toolbar sticky-bar">
        <button className="primary" disabled={errors.length > 0 || planError !== null || busy} onClick={run}>
          {busy ? 'Рахую…' : 'Прогнати експеримент'}
        </button>
        {busy && progress && (
          <>
            <progress max={progress[1]} value={progress[0]} />
            <span className="muted">
              {progress[0]} з {progress[1]} прогонів
            </span>
            <button onClick={stop}>Зупинити</button>
          </>
        )}
        {result && !busy && (
          <button onClick={() => downloadText(nextDownloadName(), JSON.stringify({ mode: 'basePause', experiment: result }), 'application/json')}>
            Експеримент JSON
          </button>
        )}
      </div>
      {errors.length > 0 && (
        <div className="errors">
          Виправ константи: <button onClick={onOpenConstants}>Відкрити константи</button>
        </div>
      )}
      {planError && <div className="errors">{planError}</div>}
      {failure && <div className="errors">Експеримент не вдався: {failure}</div>}
      {!result && !busy && (
        <p className="muted">
          ТЗ-07. Навчання глобальної бази зупиняється з кожного дня «Початок перерви» на кожну «Тривалість перерви» і порівнюється з контролем — тим
          самим прогоном без перерви. R-учень, чотири профілі, кожен у своєму фоновому потоці. Буде {total} прогонів бази.
        </p>
      )}
      {result && v && p && (
        <>
          <p className="muted">
            Алгоритм {result.algorithmVersion} · симулятор {result.simVersion} · база {v.BASE_SIZE} юнітів, {v.BASE_DAYS} днів · {v.LESSONS_PER_DAY} уроків ×{' '}
            {v.UNITS_PER_LESSON} місць · {result.runs} прогонів на профіль, зерна від {result.baseSeed} · початок перерви: {result.starts.join(', ')} · тривалість:{' '}
            {result.lengths.join(', ')}
          </p>
          <Deviations values={v} />
          <div className="toolbar profile-row">
            Учень:
            {result.profiles.map((x) => (
              <button key={x.profile} className={x.profile === profile ? 'on' : ''} aria-pressed={x.profile === profile} onClick={() => setProfile(x.profile)}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="toolbar profile-row">
            Різниця з контролем (5, 6):
            {(
              [
                ['act', 'активні дні'],
                ['cal', 'календарні дні'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} className={coord === id ? 'on' : ''} aria-pressed={coord === id} onClick={() => setCoord(id)}>
                {label}
              </button>
            ))}
          </div>
          {result.starts.map((s) => {
            const cells = p.cells.filter((c) => c.start === s);
            return (
              <section key={s} className="series-block">
                <h2>
                  Перерва з дня {s} — {p.label} учень
                </h2>
                <h3>Відновлення</h3>
                <RecoveryTable cells={cells} />
                <h3>Стан бази</h3>
                <StateTable cells={cells} coord={coord} />
              </section>
            );
          })}
          <p className="muted">
            У клітинці — середнє за прогонами, під ним — гарантія {result.percentile}%: значення, не гірше за яке вийшло в {result.percentile}% прогонів (ТЗ-02
            §6). «Не сталося» (затор не ліквідовано, нові не відновлено до кінця року) у гарантії рахується найгіршим значенням; «н/з» — показник не застосовний
            (наприклад, нових юнітів не лишилося); «—» — точка за межами року (ТЗ-07 §5.1). Активні дні: варіант у день d порівнюється з контролем у день d − P
            (однакова кількість днів навчання бази); календарні: в той самий день (ТЗ-07 §4). Δ медіани S — варіант мінус контроль; відставання за освоєними — контроль
            мінус варіант. Ряди медіани S по днях — в «Експеримент JSON».
          </p>
        </>
      )}
    </div>
  );
}
