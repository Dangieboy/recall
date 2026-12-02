import { t } from '../i18n';

/** Colors a rating level can use. Rendered via LEVEL_COLOR_HEX (no dynamic Tailwind classes). */
export const LEVEL_COLORS = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'emerald',
  'teal',
  'sky',
  'indigo',
  'violet',
  'pink',
  'slate',
] as const;
export type LevelColor = (typeof LEVEL_COLORS)[number];

export interface RatingLevel {
  /** Stable id stored in cards.status_level / reviews.level_id. */
  id: string;
  label: string;
  /** 0–100; the level with the highest score is the "top" level. */
  score: number;
  color: LevelColor;
}

export const STUDY_ORDERS = ['random', 'weakest', 'oldest', 'created'] as const;
export type StudyOrder = (typeof STUDY_ORDERS)[number];

export interface StudyDefaults {
  order: StudyOrder;
  /** Max cards per session; null = all matching cards. */
  limit: number | null;
  /** Re-queue cards rated below the top level at the end of the session. */
  repeatFailed: boolean;
  /** After a rating below the top level, offer to note why. */
  notePrompt: boolean;
}

export interface Settings {
  /** Sorted ascending by score. */
  levels: RatingLevel[];
  /** A card counts as "mastered" after this many top ratings in a row. */
  masteredStreak: number;
  study: StudyDefaults;
}

export const MIN_LEVELS = 2;
export const MAX_LEVELS = 8;
export const MAX_LABEL_LENGTH = 30;

export const DEFAULT_SETTINGS: Settings = {
  levels: [
    { id: 'again', label: t.settings.defaultLevels.again, score: 0, color: 'red' },
    { id: 'hard', label: t.settings.defaultLevels.hard, score: 40, color: 'amber' },
    { id: 'good', label: t.settings.defaultLevels.good, score: 75, color: 'sky' },
    { id: 'easy', label: t.settings.defaultLevels.easy, score: 100, color: 'emerald' },
  ],
  masteredStreak: 3,
  study: { order: 'random', limit: 50, repeatFailed: true, notePrompt: true },
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.round(v)));
}

export function sortLevels(levels: RatingLevel[]): RatingLevel[] {
  return [...levels].sort((a, b) => a.score - b.score);
}

export type LevelProblem = 'tooFew' | 'tooMany' | 'emptyLabel' | 'duplicateScore' | 'duplicateId' | 'scoreRange';

/** Problems that prevent saving a scale. Empty array = valid. */
export function validateLevels(levels: RatingLevel[]): LevelProblem[] {
  const problems = new Set<LevelProblem>();
  if (levels.length < MIN_LEVELS) problems.add('tooFew');
  if (levels.length > MAX_LEVELS) problems.add('tooMany');
  const scores = new Set<number>();
  const ids = new Set<string>();
  for (const l of levels) {
    if (!l.label.trim()) problems.add('emptyLabel');
    if (!Number.isInteger(l.score) || l.score < 0 || l.score > 100) problems.add('scoreRange');
    if (scores.has(l.score)) problems.add('duplicateScore');
    if (ids.has(l.id)) problems.add('duplicateId');
    scores.add(l.score);
    ids.add(l.id);
  }
  return [...problems];
}

function normalizeLevels(raw: unknown): RatingLevel[] | null {
  if (!Array.isArray(raw)) return null;
  const levels: RatingLevel[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { id, label, score, color } = item;
    if (typeof id !== 'string' || !id || typeof label !== 'string' || typeof score !== 'number') return null;
    levels.push({
      id,
      label: label.slice(0, MAX_LABEL_LENGTH),
      score: Math.round(score),
      color: LEVEL_COLORS.includes(color as LevelColor) ? (color as LevelColor) : 'slate',
    });
  }
  return validateLevels(levels).length === 0 ? sortLevels(levels) : null;
}

/** Turns whatever is stored in user_settings.settings into valid Settings. */
export function normalizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (!isRecord(raw)) return d;
  const study = isRecord(raw.study) ? raw.study : {};
  const limit = study.limit === null ? null : clampInt(study.limit, 1, 10000, d.study.limit ?? 50);
  return {
    levels: normalizeLevels(raw.levels) ?? d.levels,
    masteredStreak: clampInt(raw.masteredStreak, 1, 50, d.masteredStreak),
    study: {
      order: STUDY_ORDERS.includes(study.order as StudyOrder) ? (study.order as StudyOrder) : d.study.order,
      limit,
      repeatFailed: typeof study.repeatFailed === 'boolean' ? study.repeatFailed : d.study.repeatFailed,
      notePrompt: typeof study.notePrompt === 'boolean' ? study.notePrompt : d.study.notePrompt,
    },
  };
}

export function topLevel(levels: RatingLevel[]): RatingLevel {
  const sorted = sortLevels(levels);
  const top = sorted[sorted.length - 1];
  if (!top) throw new Error('rating scale is empty');
  return top;
}

export function nearestLevel(levels: RatingLevel[], score: number): RatingLevel | null {
  let best: RatingLevel | null = null;
  for (const l of levels) {
    if (!best || Math.abs(l.score - score) < Math.abs(best.score - score)) best = l;
  }
  return best;
}

/**
 * The level a card status belongs to. null = new (never rated).
 * Unknown ids (level was deleted) fall back to the level with the nearest score.
 */
export function resolveLevel(
  levels: RatingLevel[],
  statusLevel: string | null,
  statusScore: number | null,
): RatingLevel | null {
  if (statusLevel === null) return null;
  const byId = levels.find((l) => l.id === statusLevel);
  if (byId) return byId;
  return nearestLevel(levels, statusScore ?? 0);
}

export function isMastered(card: { top_streak: number }, masteredStreak: number): boolean {
  return card.top_streak >= masteredStreak;
}

export function newLevelId(existing: RatingLevel[]): string {
  const ids = new Set(existing.map((l) => l.id));
  for (;;) {
    const id = `l${Math.random().toString(36).slice(2, 8)}`;
    if (!ids.has(id)) return id;
  }
}

/**
 * For levels removed from the scale: which remaining level their cards move to
 * (the one with the nearest score).
 */
export function remapRemovedLevels(oldLevels: RatingLevel[], newLevels: RatingLevel[]): Map<string, string> {
  const result = new Map<string, string>();
  const newIds = new Set(newLevels.map((l) => l.id));
  for (const old of oldLevels) {
    if (newIds.has(old.id)) continue;
    const target = nearestLevel(newLevels, old.score);
    if (target) result.set(old.id, target.id);
  }
  return result;
}
