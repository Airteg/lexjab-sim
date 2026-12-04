import { chanceTable } from '@lexjab/sim';
import type { Chances, LearnerSpec } from '@lexjab/sim';

const nf = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
const p = (x: number) => nf.format(Math.max(0, x) * 100);

/**
 * Chances of «1» / «3» / «5» for the current learner parameters (spec 02 §3), transposed to fit a
 * narrow card: one row per unit state (the sim table's columns). The mixed deck has three learner
 * rows (easy / medium / hard); they become three stacked sections of the same table.
 */
export function ChanceTable({ learner }: { learner: LearnerSpec }) {
  const t = chanceTable(learner);
  const multi = t.rows.length > 1;
  return (
    <div className="chance-wrap">
      <table className="chances">
        <thead>
          <tr>
            <th>Стан юніта</th>
            <th>«1» / «3» / «5», %</th>
          </tr>
        </thead>
        {t.rows.map((r) => (
          <tbody key={r.label}>
            {multi && (
              <tr className="chance-section">
                <th colSpan={2}>{r.label}</th>
              </tr>
            )}
            {t.columns.map((c, i) => (
              <tr key={c}>
                <td>{stateLabel(c)}</td>
                <td>
                  <Cell x={r.cells[i]!} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Cell({ x }: { x: Chances }) {
  return (
    <>
      <span className="c1">{p(x[1])}</span> / <span className="c3">{p(x[3])}</span> / <span className="c5">{p(x[5])}</span>
    </>
  );
}

/** The sim table titles later columns with a bare k ("1", "2", …); spell them out as row labels. */
function stateLabel(c: string): string {
  return /^\d+$/.test(c) ? `Після успіху, «5»: ${c}` : c;
}
