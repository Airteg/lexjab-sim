import type { RunResult } from '@lexjab/sim';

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
export function runJournalCsv(r: RunResult): string {
  const rows = [['day', 'lesson', 'item_id', 'type', 'button', 'fsrs_rating', 'd', 's', 'rules'].join(',')];
  for (const e of r.journal) {
    rows.push([e.day, e.lesson, e.itemId, e.type, e.button ?? '', e.rating ?? '', e.d ?? '', e.s ?? '', e.rules].join(','));
  }
  return `${rows.join('\n')}\n`;
}

/** Whole run as JSON: everything needed to repeat it (params), report, goal moment, true readiness and the journal. */
export function runJson(r: RunResult): string {
  return JSON.stringify(
    { params: r.params, report: r.report, goalReached: r.goalReached, stoppedAtGoal: r.stoppedAtGoal, trueReadiness: r.trueReadiness, journal: r.journal },
    null,
    1,
  );
}
