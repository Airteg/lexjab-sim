// «Серія» page (TZ-05 §12): RUNS runs of the deadline deck for four R-learner profiles; optionally the same under the 0.7.0 rules.
import { DEADLINE_DAY_LESSONS_OPTIONS } from '@lexjab/sim';
import type { ConstantValues, SeriesResult, SeriesRules, SeriesStat } from '@lexjab/sim';
import { useEffect, useRef, useState } from 'react';
import { Deviations } from '../components/Deviations.tsx';
import { downloadText } from '../lib/download.ts';
import { nextDownloadName } from '../lib/runFolder.ts';
import { startSeries } from '../lib/seriesWorker.ts';
import type { SeriesJob } from '../lib/seriesWorker.ts';
import { useHeightVar } from '../lib/sticky.ts';

interface Props {
  values: ConstantValues;
  errors: string[];
  results: SeriesResult[] | null;
  onResults: (r: SeriesResult[]) => void;
  onOpenConstants: () => void;
}

const pct = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
const share = (s: SeriesStat) => `${pct.format(s.mean * 100)}% / ${pct.format(s.guaranteed * 100)}%`;
const count = (s: SeriesStat) => `${dec.format(s.mean)} / ${dec.format(s.guaranteed)}`;

const RULES_LABEL: Record<SeriesRules, string> = { current: 'Поточні константи', v070: 'Правила 0.7.0' };

function SeriesTable({ result }: { result: SeriesResult }) {
  const v = result.values;
  return (
    <section className="series-block">
      <h2>{RULES_LABEL[result.rules]}</h2>
      {result.rules === 'v070' && (
        <p className="muted">
          Повтори дня змінюють D і S, контрольного дня немає, уроків у день дедлайну немає, днів з успіхом — 0, зупинка на меті — так. Решта
          констант — поточні.
        </p>
      )}
      <div className="chance-wrap">
        <table className="chances series-table">
          <thead>
            <tr>
              <th>Учень</th>
              <th title="Частка юнітів, які пам'ять R-учня пригадує з R ≥ поріг на момент перевірки">Справді готових</th>
              <th title="Частка юнітів з R(дедлайн) ≥ поріг і потрібними днями з успіхом">Готових за планувальником</th>
              <th>Тестів на юніт</th>
              <th>Прогонів з метою</th>
              <th title="Ознайомлені юніти без тесту в останній день уроків">Без контрольного тесту</th>
            </tr>
          </thead>
          <tbody>
            {result.profiles.map((p) => (
              <tr key={p.profile}>
                <td>{p.label}</td>
                <td>
                  <b>{share(p.trueReady)}</b>
                </td>
                <td>{share(p.plannerReady)}</td>
                <td>{count(p.testsPerUnit)}</td>
                <td>
                  {p.goalRuns} з {result.runs}
                </td>
                <td>{p.controlMissed ? count(p.controlMissed) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Середнє / гарантія {result.percentile}%: значення, не гірше за яке вийшло в {result.percentile}% прогонів. Перевірка справжньої готовності —{' '}
        {(result.rules === 'v070' ? 'none' : v.DEADLINE_DAY_LESSONS) === 'all' ? 'о 20:00 дня дедлайну, після останнього уроку' : 'о 10:00 дня дедлайну'}.
      </p>
    </section>
  );
}

export function SeriesPage({ values, errors, results, onResults, onOpenConstants }: Props) {
  const [compare, setCompare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const job = useRef<SeriesJob | null>(null);
  useEffect(() => () => job.current?.stop(), []);
  const barRef = useRef<HTMLDivElement>(null);
  useHeightVar(barRef, '--bar-h');

  const run = () => {
    setBusy(true);
    setFailure(null);
    setProgress([0, 1]);
    job.current = startSeries(
      values,
      compare ? ['current', 'v070'] : ['current'],
      (done, total) => setProgress([done, total]),
      (r) => {
        setBusy(false);
        setProgress(null);
        onResults(r);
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

  const v = results?.[0]?.values;
  const lessons = v ? DEADLINE_DAY_LESSONS_OPTIONS.find((o) => o.id === v.DEADLINE_DAY_LESSONS)?.label : '';
  return (
    <div>
      <div ref={barRef} className="toolbar sticky-bar">
        <button className="primary" disabled={errors.length > 0 || busy} onClick={run}>
          {busy ? 'Рахую…' : 'Прогнати серію'}
        </button>
        <label>
          <input type="checkbox" checked={compare} disabled={busy} onChange={(e) => setCompare(e.target.checked)} /> порівняти з правилами 0.7.0
        </label>
        {busy && progress && (
          <>
            <progress max={progress[1]} value={progress[0]} />
            <span className="muted">
              {progress[0]} з {progress[1]}
            </span>
            <button onClick={stop}>Зупинити</button>
          </>
        )}
        {results && !busy && (
          <button onClick={() => downloadText(nextDownloadName(), JSON.stringify({ mode: 'deckSeries', series: results }, null, 1), 'application/json')}>
            Серія JSON
          </button>
        )}
      </div>
      {errors.length > 0 && (
        <div className="errors">
          Виправ константи: <button onClick={onOpenConstants}>Відкрити константи</button>
        </div>
      )}
      {failure && <div className="errors">Серія не вдалася: {failure}</div>}
      {!results && !busy && (
        <p className="muted">
          Серія колоди: «Прогонів у серії» прогонів з зернами «Початкове зерно», +1, … для чотирьох профілів R-учня (сильний, середній, слабкий, дуже
          слабкий). Решта констант — поточні. ТЗ-05 §12.
        </p>
      )}
      {results && v && (
        <>
          <p className="muted">
            Алгоритм {results[0]?.algorithmVersion} · симулятор {results[0]?.simVersion} · {v.DECK_SIZE} юнітів · дедлайн {v.DEADLINE_DAYS} дн. · уроки в день
            дедлайну: {lessons} · {v.LESSONS_PER_DAY} уроків × {v.UNITS_PER_LESSON} місць · {results[0]?.runs} прогонів на профіль, зерна від{' '}
            {results[0]?.baseSeed}
          </p>
          <Deviations values={v} />
          {results.map((r) => (
            <SeriesTable key={r.rules} result={r} />
          ))}
        </>
      )}
    </div>
  );
}
