// Constants registry (spec 02 §7). The Constants page of the site is generated from it.
// Labels and descriptions are UI text, therefore Ukrainian.
// SM-2 constants (EF, fillers) and the TZ-01 run constants were removed on 04.12.2026: FSRS only.
import { DECK_GOAL_OPTIONS, DEFAULT_DECK_SETTINGS, DEFAULT_FSRS_PARAMS, NEW_PER_DAY_MAX } from '@lexjab/core';
import type { BaseSettings, ButtonMap, DeadlineDayLessons, DeckSettings, FsrsParams, RoundMode } from '@lexjab/core';
import { EXP2_PROFILES } from './learners.ts';
import { R_PROFILES, WORK_DAY } from './memory.ts';
import type { DaySchedule, SuccessSplit } from './memory.ts';
import type { LearnerMethodId, LearnerSpec } from './learners.ts';

export type ConstantGroup = 'deck' | 'base' | 'pause' | 'view' | 'learner' | 'run';

/** Order of the keys = order of the groups on the page (columns of the top row). */
export const GROUP_LABELS: Record<ConstantGroup, string> = {
  deck: 'Колода й урок',
  base: 'Глобальна база',
  pause: 'Експеримент: перерва бази',
  view: 'Відображення',
  learner: 'Модель учня',
  run: 'Прогін і серія',
};

export interface ConstantValues {
  DECK_SIZE: number;
  UNITS_PER_LESSON: number;
  LESSONS_PER_DAY: number;
  EXIT_STREAK: number;
  DEADLINE_DAYS: number;
  DECK_GOAL: number;
  READY_R: number;
  NEW_PER_DAY: number;
  NEW_MIN_DAYS: number;
  BUTTON_MAP: ButtonMap;
  ROUND_MODE: RoundMode;
  STOP_AT_GOAL: StopAtGoal;
  SAME_DAY_FSRS: YesNo;
  FINAL_CHECK: YesNo;
  DEADLINE_DAY_LESSONS: DeadlineDayLessons;
  READY_DAYS: number;
  RUN_MODE: RunMode;
  BASE_SIZE: number;
  BASE_DAYS: number;
  DESIRED_RETENTION: number;
  MASTERED_S: number;
  LEARNER_METHOD: LearnerMethodId;
  DICE_P1: number;
  DICE_P3: number;
  C1: number;
  D1: number;
  E1: number;
  FORGET: number;
  MIX_EASY: number;
  MIX_MEDIUM: number;
  MEM_P_FIRST: number;
  MEM_S_MULT: number;
  MEM_UNIT_SPREAD: number;
  MEM_SPLIT: SuccessSplit;
  MEM_R5: number;
  MEM_SHARE5: number;
  RUNS: number;
  BASE_SEED: number;
  PERCENTILE: number;
  MAP_MAX_UNITS: number;
  PAUSE_STARTS: readonly number[];
  PAUSE_LENGTHS: readonly number[];
}

export type ConstantKey = keyof ConstantValues;

interface Base<K extends ConstantKey> {
  readonly key: K;
  readonly group: ConstantGroup;
  readonly label: string;
  readonly description: string;
  readonly spec: string;
  /** Shown only for these learner methods; absent = always shown. */
  readonly methods?: readonly LearnerMethodId[];
  /** Extra visibility condition (e.g. a parameter of one split rule only). */
  readonly visibleIf?: (v: ConstantValues) => boolean;
}

export interface ChoiceOption {
  readonly id: string;
  readonly label: string;
}

export interface MethodOption {
  readonly id: LearnerMethodId;
  readonly label: string;
  /** Plain-language rule shown under the selector (spec 02 §3). */
  readonly description: string;
}

export const LEARNER_METHODS: readonly MethodOption[] = [
  {
    id: 'ideal',
    label: 'Ідеальний',
    description: 'Завжди «5». Показує нижню межу: швидше пройти колоду неможливо. Не життєвий, лише для порівняння.',
  },
  {
    id: 'dice',
    label: 'Кубик',
    description:
      'Кожен тест — однакові шанси «1» / «3» / «5», незалежно від того, що юніт отримував раніше. «1» може випасти будь-коли. Еталон для порівняння.',
  },
  {
    id: 'exp2',
    label: 'Вчиться',
    description:
      'Учень помиляється, доки вперше не згадає юніт (шанс «1» = C1). Після першого успіху «1» більше не випадає, а шанс «3» з кожною «5» множиться на E1. Модель експерименту 2.',
  },
  {
    id: 'forget',
    label: 'Забуває',
    description:
      'Як «Вчиться», але після першого успіху учень інколи забуває: «1» випадає з шансом F. Цей шанс береться з шансу «5».',
  },
  {
    id: 'mixed',
    label: 'Змішана колода',
    description:
      'Перед першим уроком кожен юніт випадково стає легким, середнім або важким. Далі — правило «Вчиться»: легкий юніт як у сильного учня, середній — як у середнього, важкий — як у слабкого.',
  },
  {
    id: 'rLearner',
    label: 'R-учень',
    description:
      'Оцінка залежить від паузи: учень має власну «справжню пам\'ять» FSRS на кожен юніт і згадує його з імовірністю R, що падає з часом (паузи рахуються в годинах уроків). На першому тесті шанс «1» — окрема константа. Успіх ділиться на «3» і «5» порогом R або сталою часткою. ТЗ-04.',
  },
];

export const SPLIT_OPTIONS: readonly ChoiceOption[] = [
  { id: 'threshold', label: 'поріг R' },
  { id: 'shares', label: 'частки' },
];

/** Yes / no switch of the registry. */
export type YesNo = 'yes' | 'no';

export const YES_NO_OPTIONS: readonly ChoiceOption[] = [
  { id: 'yes', label: 'так' },
  { id: 'no', label: 'ні' },
];

/** Whether a run stops when the deck goal is reached (TZ-05 §11, decisions 08.12 and 15.12). */
export type StopAtGoal = YesNo;

export const STOP_AT_GOAL_OPTIONS: readonly ChoiceOption[] = YES_NO_OPTIONS;

/** TZ-05 §3, decision 15.12. */
export const DEADLINE_DAY_LESSONS_OPTIONS: readonly ChoiceOption[] = [
  { id: 'all', label: 'усі уроки дня' },
  { id: 'none', label: 'немає (як до 0.8.0)' },
];

/** Which engine the run page runs (TZ-06 §4, §11). */
export type RunMode = 'deck' | 'base';

export const RUN_MODE_OPTIONS: readonly ChoiceOption[] = [
  { id: 'deck', label: 'колода' },
  { id: 'base', label: 'база' },
];

/** S threshold of a mastered unit, days (TZ-06 §4, decision 09.12: 21 of 21 / 30). */
export const MASTERED_S_OPTIONS: readonly number[] = Object.freeze([21, 30]);

/** TZ-05 §6.1. */
export const BUTTON_MAP_OPTIONS: readonly ChoiceOption[] = [
  { id: 'hard', label: '«3» = Hard' },
  { id: 'good', label: '«3» = Good (тимчасово)' },
];

/** TZ-05 §6.3. */
export const ROUND_MODE_OPTIONS: readonly ChoiceOption[] = [
  { id: 'a', label: 'а: кожне натискання' },
  { id: 'b', label: 'б: підсумок раунду' },
  { id: 'c', label: 'в: вихід = Good' },
];

export type ConstantDef =
  | (Base<ConstantKey> & { readonly kind: 'int'; readonly min?: number; readonly max?: number })
  | (Base<ConstantKey> & { readonly kind: 'prob' })
  | (Base<ConstantKey> & { readonly kind: 'number'; readonly min: number; readonly minExclusive?: boolean; readonly max?: number })
  | (Base<ConstantKey> & { readonly kind: 'choice'; readonly options: readonly ChoiceOption[] })
  | (Base<ConstantKey> & { readonly kind: 'intChoice'; readonly options: readonly number[] })
  | (Base<ConstantKey> & { readonly kind: 'method'; readonly options: readonly MethodOption[] })
  | (Base<ConstantKey> & { readonly kind: 'intList'; readonly min: number });

const avg = EXP2_PROFILES.average;
const deck = DEFAULT_DECK_SETTINGS;

export const DEFAULT_VALUES: Readonly<ConstantValues> = Object.freeze({
  DECK_SIZE: 20,
  UNITS_PER_LESSON: deck.unitsPerLesson,
  LESSONS_PER_DAY: deck.lessonsPerDay,
  EXIT_STREAK: deck.exitStreak,
  DEADLINE_DAYS: deck.deadlineDays,
  DECK_GOAL: deck.deckGoal,
  READY_R: deck.readyR,
  NEW_PER_DAY: deck.newPerDay,
  NEW_MIN_DAYS: deck.newMinDays,
  BUTTON_MAP: deck.buttonMap,
  ROUND_MODE: deck.roundMode,
  STOP_AT_GOAL: 'no',
  SAME_DAY_FSRS: deck.sameDayFsrs ? 'yes' : 'no',
  FINAL_CHECK: deck.finalCheck ? 'yes' : 'no',
  DEADLINE_DAY_LESSONS: deck.deadlineDayLessons,
  READY_DAYS: deck.readyDays,
  RUN_MODE: 'deck',
  BASE_SIZE: 2000,
  BASE_DAYS: 365,
  DESIRED_RETENTION: DEFAULT_FSRS_PARAMS.desiredRetention,
  MASTERED_S: 21,
  LEARNER_METHOD: 'exp2',
  DICE_P1: 0.2,
  DICE_P3: 0.4,
  C1: avg.c1,
  D1: avg.d1,
  E1: avg.e1,
  FORGET: 0.05,
  MIX_EASY: 0.3,
  MIX_MEDIUM: 0.5,
  MEM_P_FIRST: R_PROFILES.average.pFirst,
  MEM_S_MULT: R_PROFILES.average.sMult,
  MEM_UNIT_SPREAD: 0.3,
  MEM_SPLIT: 'threshold',
  MEM_R5: 0.9,
  MEM_SHARE5: R_PROFILES.average.share5,
  RUNS: 1000,
  BASE_SEED: 1,
  PERCENTILE: 90,
  MAP_MAX_UNITS: 500,
  PAUSE_STARTS: Object.freeze([30, 90, 180]),
  PAUSE_LENGTHS: Object.freeze([0, 3, 7, 14, 21, 30, 60, 100]),
});

export const REGISTRY: readonly ConstantDef[] = [
  { key: 'DECK_SIZE', group: 'deck', kind: 'int', min: 1, label: 'Юнітів у колоді', description: 'Скільки юнітів у колоді (U0, U1, …).', spec: 'ТЗ-02 §1' },
  { key: 'UNITS_PER_LESSON', group: 'deck', kind: 'int', min: 1, label: 'Юнітів в уроці', description: 'Скільки тестових місць в одному уроці.', spec: 'Специфікація FSRS §5' },
  { key: 'LESSONS_PER_DAY', group: 'deck', kind: 'int', min: 1, label: 'Уроків на день', description: 'Скільки уроків учень проходить за день.', spec: 'Специфікація FSRS §5' },
  { key: 'EXIT_STREAK', group: 'deck', kind: 'int', min: 1, label: '«5» поспіль для виходу з раунду', description: 'Юніт у раунді тестується, доки не отримає стільки «5» поспіль.', spec: 'ТЗ-05 §6.2' },
  { key: 'DEADLINE_DAYS', group: 'deck', kind: 'int', min: 1, label: 'Днів до дедлайну', description: 'Номер дня дедлайну; на нього рахується R(дедлайн). Уроки в сам день дедлайну — константа «Уроки в день дедлайну».', spec: 'ТЗ-05 §3' },
  { key: 'DEADLINE_DAY_LESSONS', group: 'deck', kind: 'choice', options: DEADLINE_DAY_LESSONS_OPTIONS, label: 'Уроки в день дедлайну', description: 'Усі уроки дня або жодного. Перевірка — після останнього уроку дня дедлайну.', spec: 'ТЗ-05 §3' },
  { key: 'DECK_GOAL', group: 'deck', kind: 'intChoice', options: DECK_GOAL_OPTIONS, label: 'Мета колоди, % готових', description: 'Мета досягнута, якщо на дедлайні готова така частка юнітів.', spec: 'ТЗ-05 §4' },
  { key: 'READY_R', group: 'deck', kind: 'prob', label: 'Поріг готовності R(дедлайн)', description: 'Юніт готовий, якщо прогноз FSRS імовірності пригадати на дедлайні не менший.', spec: 'ТЗ-05 §4' },
  { key: 'READY_DAYS', group: 'deck', kind: 'int', min: 0, label: 'Днів з успіхом для готовності', description: 'Готовому юніту потрібно ще стільки днів після дня ознайомлення, коли перший тест дня — «3» або «5». 0 — правило вимкнене.', spec: 'ТЗ-05 §2' },
  { key: 'NEW_PER_DAY', group: 'deck', kind: 'int', min: 0, max: NEW_PER_DAY_MAX, label: 'Нових на день, не більше', description: 'Скільки нових юнітів можна ознайомити за день.', spec: 'ТЗ-05 §4' },
  { key: 'NEW_MIN_DAYS', group: 'deck', kind: 'int', min: 0, label: 'N — днів до дедлайну для нових', description: 'Нові ознайомлюються, лише поки до дедлайну не менше N днів. 0 — правило вимкнене.', spec: 'ТЗ-05 §4' },
  { key: 'BUTTON_MAP', group: 'deck', kind: 'choice', options: BUTTON_MAP_OPTIONS, label: 'Кнопка «3» → FSRS', description: '«1» = Again, «5» = Easy; «3» = Hard або Good (тимчасовий перемикач).', spec: 'ТЗ-05 §6.1' },
  { key: 'ROUND_MODE', group: 'deck', kind: 'choice', options: ROUND_MODE_OPTIONS, label: 'Обробка раунду', description: 'Як натискання в раунді змінюють D і S.', spec: 'ТЗ-05 §6.3' },
  { key: 'SAME_DAY_FSRS', group: 'deck', kind: 'choice', options: YES_NO_OPTIONS, label: 'Повтори дня змінюють D і S', description: '«ні» — у FSRS іде лише перший тест юніта за день; повтори впливають лише на чергу.', spec: 'ТЗ-05 §6.4' },
  { key: 'FINAL_CHECK', group: 'deck', kind: 'choice', options: YES_NO_OPTIONS, label: 'Контрольний день', description: 'В останній день уроків спершу тестуються всі юніти, яких сьогодні ще не тестували, і готові теж.', spec: 'ТЗ-05 §7' },
  { key: 'STOP_AT_GOAL', group: 'deck', kind: 'choice', options: STOP_AT_GOAL_OPTIONS, label: 'Зупиняти, коли мета досягнута', description: 'Учень погоджується зупинити колоду, щойно мета досягнута.', spec: 'ТЗ-05 §11' },
  { key: 'RUN_MODE', group: 'base', kind: 'choice', options: RUN_MODE_OPTIONS, label: 'Режим прогону', description: 'Колода з дедлайном або глобальна база. Перемикач є й на сторінці «Прогін».', spec: 'ТЗ-06 §4' },
  { key: 'BASE_SIZE', group: 'base', kind: 'int', min: 1, label: 'Юнітів у базі', description: 'На старті всі нові; входять не більше «Нових на день» за день.', spec: 'ТЗ-06 §4' },
  { key: 'BASE_DAYS', group: 'base', kind: 'int', min: 1, label: 'Днів прогону бази', description: 'Прогін — уроки днів 0 … дні − 1.', spec: 'ТЗ-06 §4' },
  { key: 'DESIRED_RETENTION', group: 'base', kind: 'number', min: 0.7, max: 0.99, label: 'Бажана ймовірність пригадування', description: 'FSRS ставить повтор, коли R падає до цього значення. Лише для бази.', spec: 'ТЗ-06 §4' },
  { key: 'MASTERED_S', group: 'base', kind: 'intChoice', options: MASTERED_S_OPTIONS, label: 'Поріг S освоєння, днів', description: 'Юніт освоєний, якщо S не менша.', spec: 'ТЗ-06 §4' },
  { key: 'LEARNER_METHOD', group: 'learner', kind: 'method', options: LEARNER_METHODS, label: 'Модель учня', description: 'Правило, за яким вигаданий учень ставить оцінки.', spec: 'ТЗ-02 §3' },
  { key: 'DICE_P1', group: 'learner', kind: 'prob', methods: ['dice'], label: 'P1 — шанс «1»', description: 'На кожному тесті.', spec: 'ТЗ-02 §3.2' },
  { key: 'DICE_P3', group: 'learner', kind: 'prob', methods: ['dice'], label: 'P3 — шанс «3»', description: 'На кожному тесті. Шанс «5» — решта: 1 − P1 − P3.', spec: 'ТЗ-02 §3.2' },
  { key: 'C1', group: 'learner', kind: 'prob', methods: ['exp2', 'forget'], label: 'C1 — шанс «1» до першого успіху', description: 'Поки юніт жодного разу не мав «3» чи «5».', spec: 'ТЗ-02 §3.3' },
  { key: 'D1', group: 'learner', kind: 'prob', methods: ['exp2', 'forget'], label: 'D1 — шанс «3» на старті', description: 'Обрізається, щоб разом із шансом «1» не перевищити 1.', spec: 'ТЗ-02 §3.3' },
  { key: 'E1', group: 'learner', kind: 'prob', methods: ['exp2', 'forget'], label: 'E1 — множник шансу «3» за кожну «5»', description: 'Шанс «3» = D1 × E1^(кількість «5» юніта).', spec: 'ТЗ-02 §3.3' },
  { key: 'FORGET', group: 'learner', kind: 'prob', methods: ['forget'], label: 'F — шанс забути', description: 'Шанс «1» після першого успіху.', spec: 'ТЗ-02 §3.4' },
  { key: 'MIX_EASY', group: 'learner', kind: 'prob', methods: ['mixed'], label: 'Л — частка легких юнітів', description: 'Легкий юніт оцінюється як у сильного учня.', spec: 'ТЗ-02 §3.5' },
  { key: 'MIX_MEDIUM', group: 'learner', kind: 'prob', methods: ['mixed'], label: 'С — частка середніх юнітів', description: 'Середній — як у середнього учня. Частка важких (як у слабкого) — решта: 1 − Л − С.', spec: 'ТЗ-02 §3.5' },
  { key: 'MEM_P_FIRST', group: 'learner', kind: 'prob', methods: ['rLearner'], label: 'Шанс «1» на першому тесті', description: 'R першого тесту = 1 − цей шанс.', spec: 'ТЗ-04 §4.1' },
  { key: 'MEM_S_MULT', group: 'learner', kind: 'number', min: 0, minExclusive: true, methods: ['rLearner'], label: 'Множник стабільності учня', description: 'Масштабує S у формулі R. 1 — стандартні параметри FSRS.', spec: 'ТЗ-04 §4.1' },
  { key: 'MEM_UNIT_SPREAD', group: 'learner', kind: 'number', min: 0, max: 0.9, methods: ['rLearner'], label: 'Розкид юнітів Δ', description: 'Множник юніта = множник учня × (1 − Δ … 1 + Δ).', spec: 'ТЗ-04 §4.2' },
  { key: 'MEM_SPLIT', group: 'learner', kind: 'choice', options: SPLIT_OPTIONS, methods: ['rLearner'], label: 'Як ділити успіх на «3» і «5»', description: 'Поріг R або стала частка «5».', spec: 'ТЗ-04 §5' },
  { key: 'MEM_R5', group: 'learner', kind: 'prob', methods: ['rLearner'], visibleIf: (v) => v.MEM_SPLIT === 'threshold', label: 'Поріг R для «5»', description: 'R ≥ поріг → «5», інакше «3».', spec: 'ТЗ-04 §5' },
  { key: 'MEM_SHARE5', group: 'learner', kind: 'prob', methods: ['rLearner'], visibleIf: (v) => v.MEM_SPLIT === 'shares', label: 'Частка «5» серед успіхів', description: 'Решта успіхів — «3».', spec: 'ТЗ-04 §5' },
  { key: 'RUNS', group: 'run', kind: 'int', min: 1, label: 'Прогонів у серії', description: 'Скільки прогонів рахувати для статистики.', spec: 'ТЗ-02 §6' },
  { key: 'BASE_SEED', group: 'run', kind: 'int', min: 0, label: 'Початкове зерно', description: 'Прогін № i отримує зерно BASE_SEED + i. Те саме зерно — той самий прогін.', spec: 'ТЗ-02 §2' },
  { key: 'PERCENTILE', group: 'run', kind: 'int', min: 1, max: 100, label: 'Гарантія, %', description: 'У скількох відсотках прогонів результат не гірший за показаний.', spec: 'ТЗ-02 §6' },
  { key: 'PAUSE_STARTS', group: 'pause', kind: 'intList', min: 0, label: 'Початок перерви, дні', description: 'Дні, з яких навчання бази зупиняється (через кому).', spec: 'ТЗ-07 §3, §6' },
  { key: 'PAUSE_LENGTHS', group: 'pause', kind: 'intList', min: 0, label: 'Тривалість перерви, днів', description: 'Тривалості перерви (через кому); 0 — контроль.', spec: 'ТЗ-07 §3, §6' },
  { key: 'MAP_MAX_UNITS', group: 'view', kind: 'int', min: 1, label: 'Карта прогону: найбільше юнітів', description: 'Якщо юнітів у колоді більше, карта на сторінці «Прогін» не малюється.', spec: 'ТЗ-02 §4' },
];

/** Returns Ukrainian error messages; empty array means the values are valid. */
export function validateValues(v: ConstantValues): string[] {
  const errors: string[] = [];
  for (const def of REGISTRY) {
    const value = v[def.key];
    if (def.kind === 'int') {
      if (typeof value !== 'number' || !Number.isInteger(value)) errors.push(`${def.label}: має бути ціле число`);
      else if (def.min !== undefined && value < def.min) errors.push(`${def.label}: не менше ${def.min}`);
      else if (def.max !== undefined && value > def.max) errors.push(`${def.label}: не більше ${def.max}`);
    } else if (def.kind === 'prob') {
      if (typeof value !== 'number' || !(value >= 0 && value <= 1)) errors.push(`${def.label}: від 0 до 1`);
    } else if (def.kind === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) errors.push(`${def.label}: має бути число`);
      else if (def.minExclusive ? !(value > def.min) : value < def.min) {
        errors.push(`${def.label}: ${def.minExclusive ? 'більше' : 'не менше'} ${def.min}`);
      } else if (def.max !== undefined && value > def.max) errors.push(`${def.label}: не більше ${def.max}`);
    } else if (def.kind === 'choice') {
      if (!def.options.some((o) => o.id === value)) errors.push(`${def.label}: невідомий варіант`);
    } else if (def.kind === 'intChoice') {
      if (typeof value !== 'number' || !def.options.includes(value)) errors.push(`${def.label}: лише ${def.options.join(' / ')}`);
    } else if (def.kind === 'intList') {
      if (!Array.isArray(value) || value.length === 0) errors.push(`${def.label}: список цілих чисел через кому`);
      else if (!value.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= def.min)) errors.push(`${def.label}: цілі числа не менше ${def.min}`);
      else if (new Set(value).size !== value.length) errors.push(`${def.label}: числа не повинні повторюватися`);
    } else if (!def.options.some((o) => o.id === value)) {
      errors.push(`${def.label}: невідомий метод`);
    }
  }
  // Small tolerance: 0.3 + 0.7 must pass despite floating point.
  if (v.DICE_P1 + v.DICE_P3 > 1 + 1e-9) errors.push('Кубик: P1 + P3 не більше 1');
  if (v.MIX_EASY + v.MIX_MEDIUM > 1 + 1e-9) errors.push('Змішана колода: Л + С не більше 1');
  return errors;
}

/** Whether a constant is shown for the selected learner method. */
export function isRelevant(def: ConstantDef, v: ConstantValues): boolean {
  return (def.methods === undefined || def.methods.includes(v.LEARNER_METHOD)) && (def.visibleIf?.(v) ?? true);
}

/** Learner spec for a given method, with parameters taken from the constants (spec 02 §3). */
export function learnerSpec(v: ConstantValues, method: LearnerMethodId = v.LEARNER_METHOD): LearnerSpec {
  switch (method) {
    case 'ideal':
      return { method };
    case 'dice':
      return { method, p1: v.DICE_P1, p3: v.DICE_P3 };
    case 'exp2':
      return { method, c1: v.C1, d1: v.D1, e1: v.E1 };
    case 'forget':
      return { method, c1: v.C1, d1: v.D1, e1: v.E1, f: v.FORGET };
    case 'mixed':
      return { method, easy: v.MIX_EASY, medium: v.MIX_MEDIUM };
    case 'rLearner':
      return {
        method,
        pFirst: v.MEM_P_FIRST,
        sMult: v.MEM_S_MULT,
        unitSpread: v.MEM_UNIT_SPREAD,
        split: v.MEM_SPLIT,
        r5: v.MEM_R5,
        share5: v.MEM_SHARE5,
      };
  }
}

/** Working-day schedule (TZ-04 §3): fixed working day, lessons per day from the constants. */
export function daySchedule(v: ConstantValues): DaySchedule {
  return { dayStartHour: WORK_DAY.startHour, dayEndHour: WORK_DAY.endHour, lessonsPerDay: v.LESSONS_PER_DAY };
}

/** Deck settings for the core engine (TZ-05 §4). */
export function deckSettings(v: ConstantValues): DeckSettings {
  return {
    unitsPerLesson: v.UNITS_PER_LESSON,
    lessonsPerDay: v.LESSONS_PER_DAY,
    deadlineDays: v.DEADLINE_DAYS,
    deckGoal: v.DECK_GOAL,
    readyR: v.READY_R,
    newPerDay: v.NEW_PER_DAY,
    newMinDays: v.NEW_MIN_DAYS,
    buttonMap: v.BUTTON_MAP,
    roundMode: v.ROUND_MODE,
    exitStreak: v.EXIT_STREAK,
    sameDayFsrs: v.SAME_DAY_FSRS === 'yes',
    finalCheck: v.FINAL_CHECK === 'yes',
    deadlineDayLessons: v.DEADLINE_DAY_LESSONS,
    readyDays: v.READY_DAYS,
  };
}

/** Values of the four 15.12 switches and STOP_AT_GOAL as they were in algorithm 0.7.0: the series compares against them. */
export const RULES_0_7_0: Readonly<Pick<ConstantValues, 'SAME_DAY_FSRS' | 'FINAL_CHECK' | 'DEADLINE_DAY_LESSONS' | 'READY_DAYS' | 'STOP_AT_GOAL'>> =
  Object.freeze({ SAME_DAY_FSRS: 'yes', FINAL_CHECK: 'no', DEADLINE_DAY_LESSONS: 'none', READY_DAYS: 0, STOP_AT_GOAL: 'yes' });

/** Base settings for the core engine (TZ-06 §4): shared constants come from the deck group. */
export function baseSettings(v: ConstantValues): BaseSettings {
  return {
    unitsPerLesson: v.UNITS_PER_LESSON,
    lessonsPerDay: v.LESSONS_PER_DAY,
    newPerDay: v.NEW_PER_DAY,
    buttonMap: v.BUTTON_MAP,
    roundMode: v.ROUND_MODE,
    exitStreak: v.EXIT_STREAK,
  };
}

/** FSRS parameters of the base: standard ones with DESIRED_RETENTION (TZ-06 §4, §8). */
export function baseFsrsParams(v: ConstantValues): FsrsParams {
  return { ...DEFAULT_FSRS_PARAMS, desiredRetention: v.DESIRED_RETENTION };
}
