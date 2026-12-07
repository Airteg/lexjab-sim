// «Прогін» page (TZ-05 §12): one run of the deadline deck — summary, map (units × lessons), journal download.
// No algorithm logic here: the run comes from @lexjab/sim.
import { BUTTON_MAP_OPTIONS, LEARNER_METHODS, ROUND_LABEL, runDeck } from '@lexjab/sim';
import type { ConstantValues, JournalEvent, RunResult } from '@lexjab/sim';
import { useMemo } from 'react';

const pct = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
const r4 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function download(result: RunResult) {
  const data = {
    params: result.params,
    report: result.report,
    trueReadiness: result.trueReadiness,
    journal: result.journal,
  };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lexjab-run-seed${result.params.seed}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function Summary({ result, values }: { result: RunResult; values: ConstantValues }) {
  const { report, trueReadiness: t } = result;
  const n = report.units.length;
  const learner = LEARNER_METHODS.find((m) => m.id === values.LEARNER_METHOD)?.label;
  const buttons = BUTTON_MAP_OPTIONS.find((o) => o.id === values.BUTTON_MAP)?.label;
  return (
    <div className="run-summary">
      <p className="muted">
        Зерно {result.params.seed} · модель «{learner}» · {n} юнітів · дедлайн {values.DEADLINE_DAYS} дн. ·{' '}
        {values.LESSONS_PER_DAY} уроків × {values.UNITS_PER_LESSON} місць · кнопки {buttons} · раунд {ROUND_LABEL[values.ROUND_MODE]}
      </p>
      <p className="run-result">
        Готових на дедлайні: <b>{report.readyCount}</b> з {n} ({pct.format(report.readyShare * 100)}%) · мета {values.DECK_GOAL}%:{' '}
        <b className={report.goalReached ? 'ok' : 'bad'}>{report.goalReached ? 'досягнута' : 'не досягнута'}</b>
      </p>
      {t && (
        <p className="run-result">
          Справді готових (пам'ять R-учня): <b>{t.readyCount}</b> з {n} · планувальник вважає готовими, а пам'ять — ні:{' '}
          <b>{t.plannerOnly}</b> · навпаки: <b>{t.memoryOnly}</b>
        </p>
      )}
    </div>
  );
}

/** Units × lessons; a cell holds the button of a test or «о» for an introduction (TZ-05 §12). */
function RunMap({ result, values }: { result: RunResult; values: ConstantValues }) {
  const days = values.DEADLINE_DAYS;
  const lpd = values.LESSONS_PER_DAY;
  const cells = useMemo(() => {
    const m = new Map<string, JournalEvent>();
    for (const e of result.journal) m.set(`${e.itemId}|${e.day}|${e.lesson}`, e);
    return m;
  }, [result]);
  const trueR = new Map(result.trueReadiness?.units.map((u) => [u.itemId, u.rTrue]) ?? []);
  const lessons = Array.from({ length: days * lpd }, (_, i) => ({ day: Math.floor(i / lpd), lesson: (i % lpd) + 1 }));
  return (
    <div className="run-map-wrap">
      <table className="run-map">
        <thead>
          <tr>
            <th className="unit">Юніт</th>
            {Array.from({ length: days }, (_, d) => (
              <th key={d} colSpan={lpd} className="day">
                д{d}
              </th>
            ))}
            <th className="r">R(дедл.)</th>
            {result.trueReadiness && <th className="r">R пам'яті</th>}
          </tr>
        </thead>
        <tbody>
          {result.report.units.map((u) => (
            <tr key={u.itemId}>
              <th className="unit">{u.itemId}</th>
              {lessons.map(({ day, lesson }) => {
                const e = cells.get(`${u.itemId}|${day}|${lesson}`);
                const cls = `${lesson === 1 ? 'first ' : ''}${e ? (e.type === 'intro' ? 'intro' : `c${e.button}`) : ''}`;
                return (
                  <td key={`${day}-${lesson}`} className={cls} title={`д${day} у${lesson}`}>
                    {e ? (e.type === 'intro' ? 'о' : e.button) : ''}
                  </td>
                );
              })}
              <td className={`r ${u.ready ? 'ok' : ''}`}>{r4.format(u.rDeadline)}</td>
              {result.trueReadiness && (
                <td className={`r ${(trueR.get(u.itemId) ?? 0) >= values.READY_R ? 'ok' : ''}`}>{r4.format(trueR.get(u.itemId) ?? 0)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RunPage({ values, errors }: { values: ConstantValues; errors: string[] }) {
  const result = useMemo(() => (errors.length === 0 ? runDeck(values) : null), [values, errors]);
  if (!result) {
    return (
      <div className="placeholder">
        <p>Прогін не порахувати: виправ помилки на сторінці «Константи».</p>
      </div>
    );
  }
  const tooBig = values.DECK_SIZE > values.MAP_MAX_UNITS;
  return (
    <div>
      <Summary result={result} values={values} />
      <div className="toolbar">
        <button onClick={() => download(result)}>Зберегти журнал (JSON)</button>
        <span className="muted legend">
          <span className="intro">о</span> ознайомлення · <span className="c1">1</span> <span className="c3">3</span>{' '}
          <span className="c5">5</span> кнопки · R(дедл.) — прогноз планувальника на дедлайн; зелене — готовий
        </span>
      </div>
      {tooBig ? (
        <p className="muted">
          Карта не малюється: у колоді {values.DECK_SIZE} юнітів, межа — {values.MAP_MAX_UNITS} (константа «Карта прогону: найбільше
          юнітів»).
        </p>
      ) : (
        <RunMap result={result} values={values} />
      )}
    </div>
  );
}
