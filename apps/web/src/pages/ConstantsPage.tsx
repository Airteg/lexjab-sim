import {
  ADDING_RULE,
  CONSTANT_DETAILS,
  DEFAULT_VALUES,
  EXP2_PROFILES,
  GROUP_INFO,
  GROUP_LABELS,
  LEARNER_METHODS,
  REGISTRY,
  isRelevant,
  learnerSpec,
} from '@lexjab/sim';
import type { ConstantDef, ConstantGroup, ConstantValues } from '@lexjab/sim';
import type { Grade } from '@lexjab/core';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { AllLearners } from '../components/AllLearners.tsx';
import type { AllLearnersResult } from '../components/AllLearners.tsx';
import { ChanceTable } from '../components/ChanceTable.tsx';
import { InfoButton, Paragraphs, specUrl } from '../components/InfoButton.tsx';
import { isChanged, valueText } from '../lib/deviation.ts';
import { parseNumber } from '../lib/format.ts';

interface Props {
  values: ConstantValues;
  errors: string[];
  onChange: (values: ConstantValues) => void;
  allResult: AllLearnersResult | null;
  onAllResult: (r: AllLearnersResult) => void;
}

function NumberField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(Number.isNaN(value) ? '' : String(value).replace('.', ','));
  // Keep the text in sync when the value is changed elsewhere (reset, profile buttons).
  useEffect(() => {
    if (parseNumber(text) !== value && !(Number.isNaN(value) && text.trim() === '')) {
      setText(Number.isNaN(value) ? '' : String(value).replace('.', ','));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className="num"
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseNumber(e.target.value));
      }}
    />
  );
}

function Field({ def, values, onChange }: { def: ConstantDef; values: ConstantValues; onChange: (v: ConstantValues) => void }) {
  const set = (v: ConstantValues[typeof def.key]) => onChange({ ...values, [def.key]: v });
  const value = values[def.key];
  let control;
  if (def.kind === 'int' || def.kind === 'prob') {
    control = <NumberField value={value as number} onChange={set} />;
  } else if (def.kind === 'grades') {
    const grades = value as Grade[];
    control = (
      <span className="grades">
        {([1, 3, 5] as const).map((g) => (
          <label key={g}>
            <input
              type="checkbox"
              checked={grades.includes(g)}
              onChange={(e) => set(e.target.checked ? [...grades, g].sort() : grades.filter((x) => x !== g))}
            />
            «{g}»
          </label>
        ))}
      </span>
    );
  } else {
    control = (
      <select value={value as string} onChange={(e) => set(e.target.value as ConstantValues['LEARNER_METHOD'])}>
        {def.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const changed = isChanged(def.key, values);
  return (
    <div className={`field${changed ? ' changed' : ''}`}>
      <div className="field-head">
        <span className="field-label">
          <LabelWithInfo label={def.label} info={<ConstantInfo def={def} />} />
        </span>
        {control}
      </div>
      {changed && <div className="field-note norm">норма: {valueText(DEFAULT_VALUES[def.key])}</div>}
    </div>
  );
}

/** Label text with the info button glued to its last word, so "ⓘ" never wraps onto a line alone. */
function LabelWithInfo({ label, info }: { label: string; info: ReactNode }) {
  const cut = label.lastIndexOf(' ');
  return (
    <>
      {label.slice(0, cut + 1)}
      <span className="nowrap">
        {label.slice(cut + 1)} {info}
      </span>
    </>
  );
}

/** Limits as written in TZ-02 §7 terms; extra conditions (sums, EF_START ≥ EF_MIN) are in the text. */
function limitsText(def: ConstantDef): string {
  switch (def.kind) {
    case 'int':
      if (def.min !== undefined && def.max !== undefined) return `ціле від ${def.min} до ${def.max}`;
      if (def.min !== undefined) return `ціле ≥ ${def.min}`;
      return 'ціле';
    case 'prob':
      return 'від 0 до 1';
    case 'grades':
      return 'будь-які з «1», «3», «5»';
    case 'method':
      return 'зі списку моделей';
  }
}

function SpecLink({ spec }: { spec: string }) {
  const url = specUrl(spec);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer">
      {spec}
    </a>
  ) : (
    <>{spec}</>
  );
}

function ConstantInfo({ def }: { def: ConstantDef }) {
  return (
    <InfoButton title={def.label}>
      <Paragraphs text={CONSTANT_DETAILS[def.key]} />
      {def.kind === 'method' && (
        <dl className="info-methods">
          {LEARNER_METHODS.map((m) => (
            <div key={m.id}>
              <dt>{m.label}</dt>
              <dd>{m.description}</dd>
            </div>
          ))}
        </dl>
      )}
      <table className="info-facts">
        <tbody>
          <tr>
            <th>Норма</th>
            <td>{valueText(DEFAULT_VALUES[def.key])}</td>
          </tr>
          <tr>
            <th>Межі</th>
            <td>{limitsText(def)}</td>
          </tr>
          <tr>
            <th>Джерело</th>
            <td>
              <SpecLink spec={def.spec} />
            </td>
          </tr>
          <tr>
            <th>Ключ</th>
            <td>
              <code>{def.key}</code>
            </td>
          </tr>
        </tbody>
      </table>
    </InfoButton>
  );
}

function GroupInfoButton({ group }: { group: ConstantGroup }) {
  const info = GROUP_INFO[group];
  return (
    <InfoButton title={GROUP_LABELS[group]}>
      <h4>За що відповідає</h4>
      <Paragraphs text={info.purpose} />
      <h4>Які константи сюди додаються</h4>
      <Paragraphs text={info.adding} />
      <h4>Загальне правило</h4>
      <Paragraphs text={ADDING_RULE} />
    </InfoButton>
  );
}

export function ConstantsPage({ values, errors, onChange, allResult, onAllResult }: Props) {
  // Page columns; groups in one column are stacked cards in one grid cell.
  const columns: ConstantGroup[][] = [['deck', 'view'], ['algorithm'], ['learner'], ['run']];
  return (
    <div>
      <div className="toolbar">
        <button onClick={() => onChange({ ...DEFAULT_VALUES, FILLER_RETURN_GRADES: [...DEFAULT_VALUES.FILLER_RETURN_GRADES] })}>
          Скинути все до норми
        </button>
      </div>
      {errors.length > 0 && (
        <div className="errors">
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </div>
      )}
      <div className="groups">
        {columns.map((col) => (
          <div key={col.join('+')} className="group-col">
            {col.map((g) => (
              <section key={g} className="group">
                <h2>
                  {GROUP_LABELS[g]} <GroupInfoButton group={g} />
                </h2>
                {g === 'learner' && (values.LEARNER_METHOD === 'exp2' || values.LEARNER_METHOD === 'forget') && (
                  <div className="toolbar">
                    Профіль:
                    {Object.values(EXP2_PROFILES).map((p) => (
                      <button key={p.label} onClick={() => onChange({ ...values, C1: p.c1, D1: p.d1, E1: p.e1 })}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}
                {REGISTRY.filter((d) => d.group === g && isRelevant(d, values)).map((d) => (
                  <Field key={d.key} def={d} values={values} onChange={onChange} />
                ))}
              </section>
            ))}
          </div>
        ))}
      </div>
      <section className="learner-chances">
        <h2>Шанси оцінок: {LEARNER_METHODS.find((m) => m.id === values.LEARNER_METHOD)?.label}</h2>
        <p className="muted">Для поточних параметрів моделі учня. «5» у заголовках — скільки «5» юніт уже отримав. ТЗ-02 §3</p>
        {errors.length === 0 ? <ChanceTable learner={learnerSpec(values)} /> : <p className="muted">Виправ помилки вище.</p>}
      </section>
      <AllLearners values={values} errors={errors} result={allResult} onResult={onAllResult} />
    </div>
  );
}
