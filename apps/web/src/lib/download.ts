import type { AnyRunResult, BaseRunResult } from '@lexjab/sim';

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Run journal as CSV (TZ-05 §11): one row per event. Decimal point, no thousands separators. */
export function runJournalCsv(r: AnyRunResult): string {
  const rows = [['day', 'lesson', 'item_id', 'type', 'button', 'fsrs_rating', 'd', 's', 'rules', 'same_day'].join(',')];
  for (const e of r.journal) {
    rows.push([e.day, e.lesson, e.itemId, e.type, e.button ?? '', e.rating ?? '', e.d ?? '', e.s ?? '', e.rules, e.sameDay ? 1 : ''].join(','));
  }
  return `${rows.join('\n')}\n`;
}

/**
 * Whole run as JSON: everything needed to repeat it (params) and the journal.
 * Deck: report, goal moment, true readiness. Base: daily report and units on the last day.
 */
export function runJson(r: AnyRunResult): string {
  if (r.mode === 'base') {
    return JSON.stringify({ mode: r.mode, params: r.params, days: r.days, units: r.units, journal: r.journal }, null, 1);
  }
  return JSON.stringify(
    {
      mode: r.mode,
      params: r.params,
      report: r.report,
      goalReached: r.goalReached,
      stoppedAtGoal: r.stoppedAtGoal,
      controlMissed: r.controlMissed,
      trueReadiness: r.trueReadiness,
      journal: r.journal,
    },
    null,
    1,
  );
}

/** Daily report of a base run as CSV (TZ-06 §9): the table view of the daily chart. */
export function baseDaysCsv(r: BaseRunResult): string {
  const cols = ['day', 'mastered', 'introduced', 'new_left', 'due', 'done', 'success', 'overdue', 'tests', 'empty', 'planner_share', 'true_share'];
  const rows = [cols.join(',')];
  for (const d of r.days) {
    rows.push(
      [d.day, d.mastered, d.introduced, d.newLeft, d.due, d.done, d.success, d.overdue, d.tests, d.empty, d.plannerShare ?? '', d.trueShare ?? ''].join(','),
    );
  }
  return `${rows.join('\n')}\n`;
}
