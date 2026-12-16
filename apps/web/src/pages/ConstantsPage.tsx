import {
  ADDING_RULE,
  CONSTANT_DETAILS,
  DEFAULT_VALUES,
  EXP2_PROFILES,
  GROUP_INFO,
  GROUP_LABELS,
  LEARNER_METHODS,
  R_PROFILES,
  REGISTRY,
  ConditionsError,
  isRelevant,
  learnerSpec,
  parseConditions,
} from '@lexjab/sim';
import type { ConstantDef, ConstantGroup, ConstantValues } from '@lexjab/sim';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChanceTable } from '../components/ChanceTable.tsx';
import { InfoButton, Paragraphs, specUrl } from '../components/InfoButton.tsx';
import { deviations, isChanged, valueText } from '../lib/deviation.ts';
import { loadPanelTab, loadParamsOpen, savePanelTab, saveParamsOpen } from '../lib/sidebar.ts';
import type { PanelTab } from '../lib/sidebar.ts';
import { parseNumber } from '../lib/format.ts';

interface Props {
  values: ConstantValues;
  errors: string[];
  onChange: (values: ConstantValues) => void;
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
  if (def.kind === 'int' || def.kind === 'prob' || def.kind === 'number') {
    control = <NumberField value={value as number} onChange={set} />;
  } else if (def.kind === 'intList') {
    control = <ListField value={value as readonly number[]} onChange={set as (v: number[]) => void} />;
  } else if (def.kind === 'intChoice') {
    control = (
      <select value={value as number} onChange={(e) => set(Number(e.target.value))}>
        {def.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else {
    control = (
      <select
        value={value as string}
        onChange={(e) =>
          set(e.target.value as ConstantValues['LEARNER_METHOD'] & ConstantValues['MEM_SPLIT'] & ConstantValues['BUTTON_MAP'] & ConstantValues['ROUND_MODE'])
        }
      >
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

/** Text form of an integer list: «30, 90, 180». A malformed entry becomes NaN, so validation shows the error. */
const listText = (v: readonly number[]) => v.join(', ');
const parseList = (t: string): number[] =>
  t.trim() === '' ? [] : t.split(/[,;\s]+/).filter((x) => x !== '').map((x) => (/^-?\d+$/.test(x) ? Number(x) : Number.NaN));

function ListField({ value, onChange }: { value: readonly number[]; onChange: (v: number[]) => void }) {
  const [text, setText] = useState(listText(value));
  // Keep the text in sync when the value is changed elsewhere (reset, conditions file).
  useEffect(() => {
    if (listText(parseList(text)) !== listText(value)) setText(listText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className="list"
      type="text"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseList(e.target.value));
      }}
    />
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
    case 'number': {
      const lo = def.minExclusive ? `> ${def.min}` : `≥ ${def.min}`;
      return def.max !== undefined ? `число ${lo}, ≤ ${def.max}` : `число ${lo}`;
    }
    case 'choice':
      return def.options.map((o) => o.label).join(' / ');
    case 'intChoice':
      return def.options.join(' / ');
    case 'method':
      return 'зі списку моделей';
    case 'intList':
      return `цілі ≥ ${def.min} через кому, без повторів`;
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

/** «Шанси оцінок» card: chances of «1» / «3» / «5» for the current learner parameters (TZ-02 §3). */
/** Parameters of the selected learner model (C1, D1, E1, …): every learner constant except the model list. */
function modelParams(values: ConstantValues): ConstantDef[] {
  return REGISTRY.filter((d) => d.group === 'learner' && d.key !== 'LEARNER_METHOD' && isRelevant(d, values));
}

/**
 * «Шанси оцінок» card: the model parameters in a collapsible block, then the chance table under them,
 * so a parameter change and its effect on the chances are seen together (Vitaliy, 13.12).
 */
function ChancesCard({ values, errors, onChange }: { values: ConstantValues; errors: string[]; onChange: (v: ConstantValues) => void }) {
  const [open, setOpen] = useState<boolean>(loadParamsOpen);
  const params = modelParams(values);
  const changed = params.filter((d) => isChanged(d.key, values)).length;
  const toggle = () => {
    setOpen(!open);
    saveParamsOpen(!open);
  };
  return (
    <section className="group">
      <h2>
        Шанси оцінок{' '}
        <InfoButton title="Шанси оцінок">
          <Paragraphs
            text={
              'Шанси «1» / «3» / «5» у відсотках для поточних параметрів обраної моделі учня (ТЗ-02 §3).\n\nРядки — стан юніта: «Доки не згаданий» — юніт ще жодного разу не мав «3» чи «5»; «Після успіху: k» — юніт уже мав успіх і отримав k «5».\n\nУ «Змішаній колоді» — окремий розділ для легких, середніх і важких юнітів.\n\nУ «R-учня» шанси залежать від паузи: показано перший тест і юніт, що на першому тесті отримав «5», через 2 години, 1, 2 і 7 днів (ТЗ-04 §7).'
            }
          />
        </InfoButton>
      </h2>
      <p className="muted chance-model">{LEARNER_METHODS.find((m) => m.id === values.LEARNER_METHOD)?.label}</p>
      {params.length > 0 && (
        <div className="model-params">
          <button type="button" className="collapse-head" aria-expanded={open} onClick={toggle}>
            <svg className="chevron" viewBox="0 0 24 24" width="1.1em" height="1.1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 9l6 6 6-6" />
            </svg>
            Параметри моделі
            {!open && changed > 0 && (
              <span className="panel-badge" title="Змінено відносно норми">
                {changed}
              </span>
            )}
          </button>
          {open && params.map((d) => <Field key={d.key} def={d} values={values} onChange={onChange} />)}
        </div>
      )}
      {errors.length === 0 ? <ChanceTable learner={learnerSpec(values)} /> : <p className="muted">Виправ помилки вище.</p>}
    </section>
  );
}

/**
 * «Профіль» buttons of the selected learner model; nothing for models without profiles.
 * The button whose values match the current parameters is highlighted (Vitaliy, 13.12);
 * after a manual parameter change no profile matches and none is highlighted.
 */
function ProfileRow({ values, onChange }: { values: ConstantValues; onChange: (v: ConstantValues) => void }) {
  const button = (label: string, on: boolean, apply: ConstantValues) => (
    <button key={label} className={on ? 'on' : ''} aria-pressed={on} onClick={() => onChange(apply)}>
      {label}
    </button>
  );
  if (values.LEARNER_METHOD === 'exp2' || values.LEARNER_METHOD === 'forget') {
    return (
      <div className="toolbar profile-row">
        Профіль:
        {Object.values(EXP2_PROFILES).map((p) =>
          button(p.label, values.C1 === p.c1 && values.D1 === p.d1 && values.E1 === p.e1, { ...values, C1: p.c1, D1: p.d1, E1: p.e1 }),
        )}
      </div>
    );
  }
  if (values.LEARNER_METHOD === 'rLearner') {
    return (
      <div className="toolbar profile-row">
        Профіль:
        {Object.values(R_PROFILES).map((p) =>
          button(p.label, values.MEM_P_FIRST === p.pFirst && values.MEM_S_MULT === p.sMult && values.MEM_SHARE5 === p.share5, {
            ...values,
            MEM_P_FIRST: p.pFirst,
            MEM_S_MULT: p.sMult,
            MEM_SHARE5: p.share5,
          }),
        )}
      </div>
    );
  }
  return null;
}

/** Tabs of the constants panel (Vitaliy, 09.12): groups stacked in one column inside a tab. */
const PANEL_TABS: { id: PanelTab; label: string; cards: (ConstantGroup | 'chances')[] }[] = [
  { id: 'deck', label: 'Колода й урок', cards: ['deck'] },
  { id: 'learner', label: 'Учень', cards: ['learner', 'chances'] },
  { id: 'base', label: 'Глобальна база', cards: ['base', 'pause'] },
  { id: 'other', label: 'Інше', cards: ['run', 'view'] },
];

/** Number of constants of a tab that differ from the norm (shown on the tab). */
function changedCount(cards: readonly (ConstantGroup | 'chances')[], values: ConstantValues): number {
  return REGISTRY.filter((d) => cards.includes(d.group) && isRelevant(d, values) && isChanged(d.key, values)).length;
}

/** Result of «Завантажити умови»: what was loaded, or why nothing was. */
type LoadMessage = { ok: true; lines: string[] } | { ok: false; lines: string[] };

/** Reads a conditions file (TZ-02 §7.1); every constant changes at once, or none. */
async function readConditions(file: File): Promise<{ values: ConstantValues | null; message: LoadMessage }> {
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    return { values: null, message: { ok: false, lines: [`Умови не завантажено: «${file.name}» — не JSON.`] } };
  }
  try {
    const r = parseConditions(json);
    const n = deviations(r.values).length;
    const lines = [`Завантажено «${r.name ?? file.name}» (${file.name}): ${n === 0 ? 'усі константи за нормою' : `відхилень від норми — ${n}`}.`];
    if (r.description) lines.push(r.description);
    if (r.skipped.length > 0) lines.push(`Пропущено константи, яких уже немає: ${r.skipped.join(', ')}.`);
    return { values: r.values, message: { ok: true, lines } };
  } catch (e) {
    const problems = e instanceof ConditionsError ? e.problems : [String(e)];
    return { values: null, message: { ok: false, lines: [`Умови не завантажено (${file.name}), константи не змінено:`, ...problems] } };
  }
}

export function ConstantsPage({ values, errors, onChange }: Props) {
  const [tab, setTab] = useState<PanelTab>(loadPanelTab);
  const fileRef = useRef<HTMLInputElement>(null);
  const [loadMessage, setLoadMessage] = useState<LoadMessage | null>(null);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const r = await readConditions(file);
    if (r.values) onChange(r.values);
    setLoadMessage(r.message);
  };
  const current = PANEL_TABS.find((t) => t.id === tab) ?? PANEL_TABS[0]!;
  const pick = (t: PanelTab) => {
    setTab(t);
    savePanelTab(t);
  };
  return (
    <div>
      <div className="toolbar">
        <button
          onClick={() => {
            onChange({ ...DEFAULT_VALUES });
            setLoadMessage(null);
          }}
        >
          Скинути все до норми
        </button>
        <button onClick={() => fileRef.current?.click()} title="JSON з умовами: константи з файлу, решта — за нормою. Підходить і файл прогону чи серії.">
          Завантажити умови
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            // Allow loading the same file again.
            e.target.value = '';
          }}
        />
      </div>
      {loadMessage && (
        <div className={loadMessage.ok ? 'load-ok' : 'errors'}>
          {loadMessage.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}
      {errors.length > 0 && (
        <div className="errors">
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </div>
      )}
      <div className="panel-tabs" role="tablist">
        {PANEL_TABS.map((t) => {
          const n = changedCount(t.cards, values);
          return (
            <button key={t.id} role="tab" aria-selected={t.id === current.id} className={t.id === current.id ? 'active' : ''} onClick={() => pick(t.id)}>
              {t.label}
              {n > 0 && (
                <span className="panel-badge" title="Змінено відносно норми">
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="panel-cards">
        {[current.cards].map((col) => (
          <div key={col.join('+')} className="group-col">
            {col.map((g) =>
              g === 'chances' ? (
                <ChancesCard key={g} values={values} errors={errors} onChange={onChange} />
              ) : (
                <section key={g} className="group">
                  <h2>
                    {GROUP_LABELS[g]} <GroupInfoButton group={g} />
                  </h2>
                  {/* The learner card keeps only the model list; its parameters live in «Шанси оцінок». */}
                  {REGISTRY.filter((d) => d.group === g && isRelevant(d, values) && (g !== 'learner' || d.key === 'LEARNER_METHOD')).map((d) => (
                    <Fragment key={d.key}>
                      <Field def={d} values={values} onChange={onChange} />
                      {/* Profiles right under the model list, so the list never moves (Vitaliy, 13.12). */}
                      {d.key === 'LEARNER_METHOD' && <ProfileRow values={values} onChange={onChange} />}
                    </Fragment>
                  ))}
                </section>
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
