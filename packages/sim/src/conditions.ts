// «Завантажити умови» (TZ-02 §7.1, decision 16.12): a JSON file sets every constant at once.
// Constants missing from the file take the norm, so a file fully defines the conditions.
import { DEFAULT_VALUES, validateValues } from './registry.ts';
import type { ConstantKey, ConstantValues } from './registry.ts';

/** Conditions file written by Claude or by hand (TZ-02 §7.1). */
export interface ConditionsFile {
  readonly name?: string;
  readonly description?: string;
  readonly values: Partial<Record<ConstantKey, ConstantValues[ConstantKey]>>;
}

export interface LoadedConditions {
  readonly values: ConstantValues;
  /** Name for the message: the file's `name`, or the kind of file it came from. */
  readonly name: string | null;
  readonly description: string | null;
  /** Keys of an old run or series file that are no longer constants; skipped. */
  readonly skipped: readonly string[];
}

export class ConditionsError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(problems.join('; '));
    this.name = 'ConditionsError';
    this.problems = problems;
  }
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * Reads conditions from parsed JSON. Accepts:
 * - a conditions file `{ name?, description?, values: { KEY: value } }`;
 * - a bare object `{ KEY: value }`;
 * - a run file (`params.values`), a series file (the series with `rules` = 'current') or a base pause experiment file
 *   (`experiment.values`, TZ-07): reproduces their conditions.
 * Unknown keys are an error in the first two (a typo must not pass silently) and are skipped in run and series files
 * (they may hold constants removed since). Nothing is returned unless every value is valid.
 */
export function parseConditions(json: unknown): LoadedConditions {
  if (!isObject(json)) throw new ConditionsError(['Файл не є JSON-об’єктом']);
  let raw: unknown;
  let strict = true;
  let name: string | null = null;
  let description: string | null = null;
  if (isObject(json.params) && isObject(json.params.values)) {
    raw = json.params.values;
    strict = false;
    name = 'умови прогону';
  } else if (isObject(json.experiment) && isObject(json.experiment.values)) {
    raw = json.experiment.values;
    strict = false;
    name = 'умови експерименту';
  } else if (Array.isArray(json.series)) {
    const s = json.series.find((x) => isObject(x) && x.rules === 'current') ?? json.series[0];
    if (!isObject(s) || !isObject(s.values)) throw new ConditionsError(['У файлі серії немає констант']);
    raw = s.values;
    strict = false;
    name = 'умови серії';
  } else if ('values' in json) {
    if (!isObject(json.values)) throw new ConditionsError(['Поле values має бути об’єктом']);
    raw = json.values;
    if (typeof json.name === 'string') name = json.name;
    if (typeof json.description === 'string') description = json.description;
  } else {
    raw = json;
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  const unknown = entries.filter(([k]) => !(k in DEFAULT_VALUES)).map(([k]) => k);
  if (strict && unknown.length > 0) throw new ConditionsError([`Невідомі константи: ${unknown.join(', ')}`]);
  const known = Object.fromEntries(entries.filter(([k]) => k in DEFAULT_VALUES));
  const values = { ...DEFAULT_VALUES, ...known } as ConstantValues;
  const errors = validateValues(values);
  if (errors.length > 0) throw new ConditionsError(errors);
  return { values, name, description, skipped: strict ? [] : unknown };
}
