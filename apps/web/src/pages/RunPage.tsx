// «Прогін» page (TZ-05 §12, TZ-06 §11): one run of the deadline deck or of the global base, computed on demand in a worker.
// Layout restored from the pre-04.12 page: sticky bar (seed, «Прогнати», downloads), deviations, map of marks.
import { BUTTON_MAP_OPTIONS, LEARNER_METHODS, ROUND_LABEL, RUN_MODE_OPTIONS } from '@lexjab/sim';
import type { AnyRunResult, BaseRunResult, ConstantValues, RunMode, RunResult } from '@lexjab/sim';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Deviations } from '../components/Deviations.tsx';
import { DayChart } from '../components/DayChart.tsx';
import { RunMap } from '../components/RunMap.tsx';
import type { MapData } from '../components/RunMap.tsx';
import { baseDaysCsv, downloadText, runJournalCsv, runJson } from '../lib/download.ts';
import { parseNumber } from '../lib/format.ts';
import { folderSupported, loadFolder, nextDownloadName, pickFolder, saveToFolder } from '../lib/runFolder.ts';
import { startRun } from '../lib/runWorker.ts';
import type { RunJob } from '../lib/runWorker.ts';
import { useHeightVar } from '../lib/sticky.ts';

interface Props {
  values: ConstantValues;
  errors: string[];
  seed: number;
  onSeed: (seed: number) => void;
  onMode: (mode: RunMode) => void;
  result: AnyRunResult | null;
  onResult: (r: AnyRunResult) => void;
  /** Opens the constants sidebar (shown when the constants have errors). */
  onOpenConstants: () => void;
}

const pct = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });

function DeckSummary({ result }: { result: RunResult }) {
  const v = result.params.values;
  const { report, trueReadiness: t } = result;
  const n = report.units.length;
  const learner = LEARNER_METHODS.find((m) => m.id === v.LEARNER_METHOD)?.label;
  const buttons = BUTTON_MAP_OPTIONS.find((o) => o.id === v.BUTTON_MAP)?.label;
  const tests = result.journal.filter((e) => e.type === 'test').length;
  const repeats = result.journal.filter((e) => e.sameDay).length;
  return (
    <div className="run-summary">
      <p className="muted">
        Зерно {result.params.seed} · алгоритм {result.params.algorithmVersion} · симулятор {result.params.simVersion} · модель «{learner}» ·{' '}
        {n} юнітів · дедлайн {v.DEADLINE_DAYS} дн. · {v.LESSONS_PER_DAY} уроків × {v.UNITS_PER_LESSON} місць · кнопки {buttons} · раунд{' '}
        {ROUND_LABEL[v.ROUND_MODE]} · тестів {tests}, з них повторів дня {repeats}
      </p>
      <p className="run-result">
        Готових на дедлайні: <b>{report.readyCount}</b> з {n} ({pct.format(report.readyShare * 100)}%) · мета {v.DECK_GOAL}%:{' '}
        <b className={report.goalReached ? 'ok' : 'bad'}>{report.goalReached ? 'досягнута' : 'не досягнута'}</b>
      </p>
      <p className="run-result">
        {result.goalReached ? (
          <>
            Мета досягнута: день <b>{result.goalReached.day}</b>, урок <b>{result.goalReached.lesson}</b>, тестів до мети <b>{result.goalReached.tests}</b>
            {result.stoppedAtGoal ? ' · прогін зупинено' : ` · учень продовжив до дедлайну, усього тестів ${tests}`}
          </>
        ) : (
          <>Мета не досягнута до дедлайну</>
        )}
      </p>
      {result.controlMissed !== null && result.controlMissed > 0 && (
        <p className="run-result">
          Без тесту в останній день уроків: <b className="bad">{result.controlMissed}</b> юнітів
        </p>
      )}
      {t && (
        <p className="run-result">
          Справді готових (пам'ять R-учня, {v.DEADLINE_DAY_LESSONS === 'all' ? 'о 20:00 дня дедлайну' : 'о 10:00 дня дедлайну'}): <b>{t.readyCount}</b> з {n} ·
          планувальник вважає готовими, а пам'ять — ні: <b>{t.plannerOnly}</b> · навпаки: <b>{t.memoryOnly}</b>
        </p>
      )}
    </div>
  );
}

const pct0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('uk-UA');
const share = (x: number) => `${pct.format(x * 100)}%`;

function BaseSummary({ result }: { result: BaseRunResult }) {
  const v = result.params.values;
  const learner = LEARNER_METHODS.find((m) => m.id === v.LEARNER_METHOD)?.label;
  const buttons = BUTTON_MAP_OPTIONS.find((o) => o.id === v.BUTTON_MAP)?.label;
  const n = v.BASE_SIZE;
  const days = result.days;
  const last = days[days.length - 1];
  if (!last) return null;
  const sum = (f: (d: (typeof days)[number]) => number) => days.reduce((a, d) => a + f(d), 0);
  const done = sum((d) => d.done);
  const allIn = days.find((d) => d.newLeft === 0);
  const maxOverdue = days.reduce((m, d) => (d.overdue > m.overdue ? d : m), last);
  return (
    <div className="run-summary">
      <p className="muted">
        База · зерно {result.params.seed} · алгоритм {result.params.algorithmVersion} · симулятор {result.params.simVersion} · модель «{learner}» ·{' '}
        {num.format(n)} юнітів · {v.BASE_DAYS} дн. · {v.LESSONS_PER_DAY} уроків × {v.UNITS_PER_LESSON} місць · нових до {v.NEW_PER_DAY} на день · бажана R{' '}
        {String(v.DESIRED_RETENTION).replace('.', ',')} · освоєний: S ≥ {v.MASTERED_S} · кнопки {buttons} · раунд {ROUND_LABEL[v.ROUND_MODE]} · тестів{' '}
        {num.format(sum((d) => d.tests))}
      </p>
      <p className="run-result">
        На кінець дня {last.day}: освоєно <b>{num.format(last.mastered)}</b> з {num.format(n)} ({pct0.format((last.mastered / n) * 100)}%) · ознайомлено{' '}
        <b>{num.format(last.introduced)}</b> · ще нових {num.format(last.newLeft)}
        {allIn ? ` · усі ознайомлені в день ${allIn.day}` : ''}
      </p>
      <p className="run-result">
        Повторень зроблено: {num.format(done)}, успіх{' '}
        <b>{done > 0 ? share(sum((d) => d.success) / done) : '—'}</b> · прострочених на кінець: <b>{num.format(last.overdue)}</b>
        {maxOverdue.overdue > 0 ? ` (найбільше ${num.format(maxOverdue.overdue)} — день ${maxOverdue.day})` : ''} · порожніх місць{' '}
        {num.format(sum((d) => d.empty))}
      </p>
      {last.trueShare !== null && last.plannerShare !== null && (
        <p className="run-result">
          R ≥ {String(v.DESIRED_RETENTION).replace('.', ',')} серед ознайомлених на кінець: планувальник <b>{share(last.plannerShare)}</b> · пам'ять R-учня{' '}
          <b>{share(last.trueShare)}</b>
        </p>
      )}
    </div>
  );
}

function BaseCharts({ result }: { result: BaseRunResult }) {
  const d = result.days;
  return (
    <div className="day-charts">
      <DayChart
        title={`Освоєно по днях (S ≥ ${result.params.values.MASTERED_S})`}
        days={d.length}
        series={[{ name: 'освоєно', slot: 'series-1', values: d.map((x) => x.mastered) }]}
      />
      <DayChart
        title="Повторення по днях"
        days={d.length}
        series={[
          { name: 'настали', slot: 'series-2', values: d.map((x) => x.due) },
          { name: 'прострочені', slot: 'series-3', values: d.map((x) => x.overdue) },
        ]}
      />
    </div>
  );
}

function mapData(result: AnyRunResult): MapData {
  const v = result.params.values;
  if (result.mode === 'base') {
    return {
      journal: result.journal,
      rows: result.units.length,
      lessonsPerDay: v.LESSONS_PER_DAY,
      days: v.BASE_DAYS,
      unitR: new Map(result.units.map((u) => [u.itemId, u.r])),
      rName: 'R на останній день',
    };
  }
  return {
    journal: result.journal,
    rows: result.report.units.length,
    lessonsPerDay: v.LESSONS_PER_DAY,
    // A run stopped at the goal ends on that day (decision 08.12); the map shows days up to it.
    // With lessons on the deadline day (TZ-05 §3) the map has one more day.
    days: result.stoppedAtGoal && result.goalReached ? result.goalReached.day + 1 : v.DEADLINE_DAYS + (v.DEADLINE_DAY_LESSONS === 'all' ? 1 : 0),
    unitR: new Map(result.report.units.map((u) => [u.itemId, u.rDeadline])),
    rName: 'R(дедлайн)',
  };
}

export function RunPage({ values, errors, seed, onSeed, onMode, result, onResult, onOpenConstants }: Props) {
  const [seedText, setSeedText] = useState(String(seed));
  const seedValue = parseNumber(seedText);
  const seedOk = Number.isInteger(seedValue) && seedValue >= 0;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const job = useRef<RunJob | null>(null);
  useEffect(() => () => job.current?.stop(), []);

  // Folder for run JSON files (PC Chrome / Edge); remembered between visits.
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    if (folderSupported()) void loadFolder().then(setFolder);
  }, []);
  const saveRun = async (r: AnyRunResult, change = false) => {
    setSaved(null);
    try {
      let h = folder;
      if (!h || change) {
        h = await pickFolder();
        setFolder(h);
      }
      const name = await saveToFolder(h, runJson(r));
      setSaved(`Збережено: ${h.name}\\${name}`);
    } catch (e) {
      // Closing the folder picker is not an error worth showing.
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setSaved(`Не збережено: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const run = () => {
    onSeed(seedValue);
    setBusy(true);
    setFailure(null);
    setSaved(null);
    job.current = startRun(
      values,
      seedValue,
      (r) => {
        setBusy(false);
        onResult(r);
      },
      (msg) => {
        setBusy(false);
        setFailure(msg);
      },
    );
  };

  const barRef = useRef<HTMLDivElement>(null);
  useHeightVar(barRef, '--bar-h');

  const name = result ? `run-seed-${result.params.seed}` : '';
  const map = useMemo(() => (result ? mapData(result) : null), [result]);
  const canFolder = folderSupported();
  return (
    <div>
      <div ref={barRef} className="toolbar sticky-bar">
        <span className="seg" role="group" aria-label="Режим прогону">
          {RUN_MODE_OPTIONS.map((o) => (
            <button key={o.id} className={values.RUN_MODE === o.id ? 'on' : ''} aria-pressed={values.RUN_MODE === o.id} onClick={() => onMode(o.id as RunMode)}>
              {o.id === 'deck' ? 'Колода' : 'База'}
            </button>
          ))}
        </span>
        <label>
          Зерно{' '}
          <input className="num" type="text" inputMode="numeric" value={seedText} onChange={(e) => setSeedText(e.target.value)} />
        </label>
        <button className="primary" disabled={errors.length > 0 || !seedOk || busy} onClick={run}>
          {busy ? 'Рахую…' : 'Прогнати'}
        </button>
        {result && (
          <>
            <button onClick={() => downloadText(`${name}.csv`, runJournalCsv(result), 'text/csv')}>Журнал CSV</button>
            {result.mode === 'base' && (
              <button onClick={() => downloadText(`${name}-days.csv`, baseDaysCsv(result), 'text/csv')} title="Таблиця звіту по днях: дані графіків">
                Звіт по днях CSV
              </button>
            )}
            {canFolder && (
              <>
                <button onClick={() => void saveRun(result)} title="Записати прогін у теку з назвою дата_номер.json">
                  Зберегти в теку{folder ? ` ${folder.name}` : ''}
                </button>
                {folder && (
                  <button onClick={() => void saveRun(result, true)} title="Обрати іншу теку й записати туди">
                    Інша тека
                  </button>
                )}
              </>
            )}
            <button onClick={() => downloadText(nextDownloadName(), runJson(result), 'application/json')}>Прогін JSON</button>
            {saved && <span className="muted">{saved}</span>}
          </>
        )}
      </div>
      {errors.length > 0 && (
        <div className="errors">
          Виправ константи: <button onClick={onOpenConstants}>Відкрити константи</button>
        </div>
      )}
      {failure && <div className="errors">Прогін не вдався: {failure}</div>}
      {!result && !busy && <p className="muted">Натисни «Прогнати»: прогін рахується з поточними константами і зерном.</p>}

      {result && result.mode !== values.RUN_MODE && (
        <p className="muted">Показано попередній прогін ({result.mode === 'base' ? 'база' : 'колода'}). Натисни «Прогнати», щоб порахувати обраний режим.</p>
      )}
      {result && map && (
        <>
          {result.mode === 'base' ? <BaseSummary result={result} /> : <DeckSummary result={result} />}
          <Deviations values={result.params.values} />
          {result.mode === 'base' && <BaseCharts result={result} />}
          {map.rows <= result.params.values.MAP_MAX_UNITS ? (
            <RunMap data={map} />
          ) : (
            <p className="muted">
              Карту не намальовано: у {result.mode === 'base' ? 'базі' : 'колоді'} {map.rows} юнітів, межа — {result.params.values.MAP_MAX_UNITS}{' '}
              (константа «Карта прогону: найбільше юнітів»). Повні дані прогону — у «Журнал CSV». ТЗ-02 §4
            </p>
          )}
        </>
      )}
    </div>
  );
}
