import type { RipenessClass } from '../types/ripeness';

export interface RipenessMeta {
  key: RipenessClass;
  label: string;
  shortLabel: string;
  badgeBgClass: string;
  badgeTextClass: string;
  badgeBorderClass: string;
  accentColor: string;
  agroAdvice: string;
  harvestReady: boolean;
}

export const RIPENESS_META: Record<RipenessClass, RipenessMeta> = {
  unripe: {
    key: 'unripe',
    label: 'Нестиглий (зелений)',
    shortLabel: 'Нестиглий',
    badgeBgClass: 'bg-emerald-100',
    badgeTextClass: 'text-emerald-800',
    badgeBorderClass: 'border-emerald-300',
    accentColor: '#16A34A',
    agroAdvice:
      'Плід ще зелений. Залиште томат дозрівати на кущі або в теплому світлому місці ще на 4–7 днів.',
    harvestReady: false,
  },
  half_ripe: {
    key: 'half_ripe',
    label: 'Напівстиглий (бурий)',
    shortLabel: 'Напівстиглий',
    badgeBgClass: 'bg-amber-100',
    badgeTextClass: 'text-amber-900',
    badgeBorderClass: 'border-amber-300',
    accentColor: '#D97706',
    agroAdvice:
      'Бланжева стадія: томат уже набирає колір. Залиште дозрівати на 2–4 дні або зніміть зараз для зручного транспортування.',
    harvestReady: false,
  },
  ripe: {
    key: 'ripe',
    label: 'Стиглий',
    shortLabel: 'Стиглий',
    badgeBgClass: 'bg-red-100',
    badgeTextClass: 'text-red-800',
    badgeBorderClass: 'border-red-300',
    accentColor: '#DC2626',
    agroAdvice:
      'Ідеально для збору та свіжого вживання! Плід досяг оптимальної стиглості та смаку.',
    harvestReady: true,
  },
  overripe: {
    key: 'overripe',
    label: 'Перестиглий',
    shortLabel: 'Перестиглий',
    badgeBgClass: 'bg-rose-200',
    badgeTextClass: 'text-rose-950',
    badgeBorderClass: 'border-rose-400',
    accentColor: '#9F1239',
    agroAdvice:
      'Терміново зберіть плід — він перезрів і швидко псуватиметься. Найкраще використати для соку, пасти або термічної обробки.',
    harvestReady: true,
  },
};

const LABEL_PATTERNS: readonly { ripeness: RipenessClass; keywords: readonly string[] }[] = [
  {
    ripeness: 'overripe',
    keywords: ['overripe', 'over_ripe', 'rotten', 'spoil', 'decay', 'mold', 'damaged'],
  },
  {
    ripeness: 'half_ripe',
    keywords: [
      'half_ripe',
      'half_ripened',
      'semi_ripe',
      'turning',
      'breaker',
      'pink',
      'light_red',
      'partial',
      'yellow',
      'orange',
    ],
  },
  {
    ripeness: 'unripe',
    keywords: ['unripe', 'un_ripe', 'green', 'raw', 'immature'],
  },
  {
    ripeness: 'ripe',
    keywords: ['fully_ripe', 'fully_ripened', 'ripe', 'red', 'mature', 'fresh'],
  },
];

/**
 * Maps heterogeneous CV model class names to canonical TomatoVision ripeness classes.
 * Checks more specific classes (`overripe`, `half_ripe`, `unripe`) before `ripe`
 * so substrings containing `"ripe"` do not collide.
 */
export function mapRawLabelToRipeness(rawLabel: string): RipenessClass | null {
  const normalized = rawLabel
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (!normalized) {
    return null;
  }

  for (const group of LABEL_PATTERNS) {
    if (group.keywords.some((keyword) => normalized.includes(keyword))) {
      return group.ripeness;
    }
  }

  return null;
}
