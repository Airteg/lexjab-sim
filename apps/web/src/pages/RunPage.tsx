// «Прогін» page (TZ-05 §12): one run of the deadline deck, computed on demand in a worker.
// Layout restored from the pre-04.12 page: sticky bar (seed, «Прогнати», downloads), deviations, map of marks.
import { BUTTON_MAP_OPTIONS, LEARNER_METHODS, ROUND_LABEL } from '@lexjab/sim';
import type { ConstantValues, RunResult } from '@lexjab/sim';
import { useEffect, useRef, useState } from 'react';
import { Deviations } from '../components/Deviations.tsx';
import { RunMap } from '../components/RunMap.tsx';
import { downloadText, runJournalCsv, runJson } from '../lib/download.ts';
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
  result: RunResult | null;
  onResult: (r: RunResult) => void;
}

const pct = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });

function Summary({ result }: { result: RunResult }) {
  const v = result.params.values;
  const { report, trueReadiness: t } = result;
  const n = report.units.length;
  const learner = LEARNER_METHODS.find((m) => m.id === v.LEARNER_METHOD)?.label;
  const buttons = BUTTON_MAP_OPTIONS.find((o) => o.id === v.BUTTON_MAP)?.label;
  const tests = result.journal.filter((e) => e.type === 'test').length;
  return (
    <div className="run-summary">
      <p className="muted">
        Зерно {result.params.seed} · алгоритм {result.params.algorithmVersion} · симулятор {result.params.simVersion} · модель «{learner}» ·{' '}
        {n} юнітів · дедлайн {v.DEADLINE_DAYS} дн. · {v.LESSONS_PER_DAY} уроків × {v.UNITS_PER_LESSON} місць · кнопки {buttons} · раунд{' '}
        {ROUND_LABEL[v.ROUND_MODE]} · тестів {tests}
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
      {t && (
        <p className="run-result">
          Справді готових (пам'ять R-учня): <b>{t.readyCount}</b> з {n} · планувальник вважає готовими, а пам'ять — ні: <b>{t.plannerOnly}</b> ·
          навпаки: <b>{t.memoryOnly}</b>
        </p>
      )}
    </div>
  );
}

export function RunPage({ values, errors, seed, onSeed, result, onResult }: Props) {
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
  const saveRun = async (r: RunResult, change = false) => {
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
  const canFolder = folderSupported();
  return (
    <div>
      <div ref={barRef} className="toolbar sticky-bar">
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
      {errors.length > 0 && <div className="errors">Виправ константи на сторінці «Константи».</div>}
      {failure && <div className="errors">Прогін не вдався: {failure}</div>}
      {!result && !busy && <p className="muted">Натисни «Прогнати»: прогін рахується з поточними константами і зерном.</p>}

      {result && (
        <>
          <Summary result={result} />
          <Deviations values={result.params.values} />
          {result.report.units.length <= result.params.values.MAP_MAX_UNITS ? (
            <RunMap result={result} />
          ) : (
            <p className="muted">
              Карту не намальовано: у колоді {result.report.units.length} юнітів, межа — {result.params.values.MAP_MAX_UNITS} (константа «Карта
              прогону: найбільше юнітів»). Повні дані прогону — у «Журнал CSV». ТЗ-02 §4
            </p>
          )}
        </>
      )}
    </div>
  );
}
