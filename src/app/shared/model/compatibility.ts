/** Why the activity of a plan fits me more or less (HU-031). */
export const ACTIVITY_REASONS = ['SAME_ACTIVITY', 'SIMILAR_ACTIVITY', 'NEW_ACTIVITY'] as const;

/** Why the level of a plan fits me more or less (HU-031). */
export const LEVEL_REASONS = [
  'SAME_LEVEL',
  'ANY_LEVEL',
  'CLOSE_LEVEL',
  'LEVEL_GAP',
  'BEGINNER_FRIENDLY',
  'NEEDS_EXPERIENCE',
] as const;

export type CompatibilityReason =
  (typeof ACTIVITY_REASONS)[number] | (typeof LEVEL_REASONS)[number];

const KNOWN_REASONS: readonly string[] = [...ACTIVITY_REASONS, ...LEVEL_REASONS];

/**
 * How well a plan fits who looks at it (HU-031): a score from 0 to 100 and two reasons, the one of the activity and
 * the one of the level. The service may add reasons, so they come as text.
 */
export interface Compatibility {
  score: number;
  reasons: string[];
}

/** How the nearby plans are ordered (HU-031): from the nearest, or from the most compatible with me. */
export type NearbySort = 'DISTANCE' | 'COMPATIBILITY';

export const NEARBY_SORTS: NearbySort[] = ['DISTANCE', 'COMPATIBILITY'];
export const DEFAULT_SORT: NearbySort = 'DISTANCE';

/** The reasons the web knows how to tell, in the order of the service: any other is left out. */
export const knownReasons = (
  compatibility: Compatibility | null | undefined,
): CompatibilityReason[] =>
  (compatibility?.reasons ?? []).filter((reason): reason is CompatibilityReason =>
    KNOWN_REASONS.includes(reason),
  );

/** The score as a whole number from 0 to 100, or null if it is not a number: nothing is shown then. */
export const scoreOf = (compatibility: Compatibility | null | undefined): number | null => {
  const score = compatibility?.score;
  return typeof score === 'number' && Number.isFinite(score)
    ? Math.min(100, Math.max(0, Math.round(score)))
    : null;
};
