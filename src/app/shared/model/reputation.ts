import { Hobby, Level } from './profile';

/**
 * Why the reputation changes (HU-009); the weekly streak (HU-062) gives a bonus that grows week after week, and an
 * endorsement of my level (HU-061) has no plan.
 */
export type ReputationReason =
  | 'ATTENDED'
  | 'ORGANIZED_HELD'
  | 'NO_SHOW'
  | 'LATE_CANCELLATION'
  | 'CONFIRMED_REPORT'
  | 'KUDOS'
  | 'WEEKLY_STREAK'
  | 'ENDORSEMENT';

/** The rules, in the order they are explained, with their points. */
export const REPUTATION_RULES: readonly { reason: ReputationReason; points: number }[] = [
  { reason: 'ATTENDED', points: 10 },
  { reason: 'ORGANIZED_HELD', points: 20 },
  { reason: 'NO_SHOW', points: -15 },
  { reason: 'LATE_CANCELLATION', points: -10 },
  { reason: 'CONFIRMED_REPORT', points: -50 },
  { reason: 'KUDOS', points: 5 },
  { reason: 'ENDORSEMENT', points: 8 },
];

/** The level of someone, from their score (HU-062). */
export type ReputationLevel = 'NEW' | 'REGULAR' | 'NEIGHBOURHOOD_REFERENCE' | 'LEGEND';

/** The levels, from the lowest, with the score at which each one starts and its emoji. */
export const REPUTATION_LEVELS: readonly {
  level: ReputationLevel;
  minScore: number;
  emoji: string;
}[] = [
  { level: 'NEW', minScore: 0, emoji: '🌱' },
  { level: 'REGULAR', minScore: 100, emoji: '⚡' },
  { level: 'NEIGHBOURHOOD_REFERENCE', minScore: 500, emoji: '🔥' },
  { level: 'LEGEND', minScore: 1500, emoji: '👑' },
];

/** The emoji of a level. */
export function levelEmoji(level: ReputationLevel): string {
  return REPUTATION_LEVELS.find((each) => each.level === level)?.emoji ?? '';
}

/**
 * The score of someone: the sum of their entries, 0 without any. The level and the score of the next one (HU-062) and
 * the seal of trusted organizer (HU-063) may be missing while the service does not give them; {@code nextLevelAt} is
 * null at the last level.
 */
export interface Reputation {
  userId: string;
  score: number;
  level?: ReputationLevel;
  nextLevelAt?: number | null;
  trustedOrganizer?: boolean;
}

/**
 * What my level is worth (HU-063). The numbers of each level are only in the reputation service: the app shows the
 * ones it is given and never works them out.
 */
export interface Perks {
  level: ReputationLevel;
  /** Who goes first on a waiting list: the higher first; 0 is the order of arrival */
  waitlistPriority: number;
  /** What multiplies my chances of being among the first notified of a nearby plan; 1 is no advantage */
  noticeWeight: number;
  maxActivePlans: number;
  maxSavedAlerts: number;
  trustedOrganizer: boolean;
}

/** My weekly streak (HU-062): weeks in a row with a plan checked in, and the points of the next week of it. */
export interface Streak {
  weeks: number;
  thisWeek: boolean;
  nextBonus: number;
  maxBonus: number;
}

/** What someone has done (HU-048): only plans held, with a check-in, count. */
export interface PersonStats {
  userId: string;
  plansCompleted: number;
  plansOrganized: number;
  activities: number;
}

/** The plans I arrived at of one activity (HU-043). */
export interface ActivityPlans {
  activity: string;
  plans: number;
}

/** My plans in one month (HU-043): {@code month} is the year and the month, as in «2026-11». */
export interface MonthPlans {
  month: string;
  /** The plans I arrived at */
  plans: number;
  /** The plans I organized that were held */
  organized: number;
  /** The plans of someone else I arrived at */
  joined: number;
}

/**
 * My statistics (HU-043): how much and what I play. Only plans held, with a check-in, count. {@code activities} come
 * the most done first and {@code months} the oldest first, this one the last, also those without plans;
 * {@code favoriteActivity} is null without plans.
 */
export interface MyStats {
  plansThisMonth: number;
  plansCompleted: number;
  plansOrganized: number;
  plansJoined: number;
  favoriteActivity: string | null;
  activities: ActivityPlans[];
  months: MonthPlans[];
}

/**
 * Why an entry gave fewer points than its reason is worth (HU-066): the daily cap of its reason, kudos repeated from
 * the same person, or two people who keep giving kudos to each other.
 */
export type PointsLimit = 'DAILY_CAP' | 'SAME_PERSON' | 'MUTUAL_PAIR';

/** The daily caps of the reasons that have one (HU-066), as the reputation service applies them. */
export const DAILY_CAPS = { attended: 4, organized: 3, kudos: 10 } as const;

/**
 * An entry of my ledger: why my reputation went up or down. {@code limitedBy} may be missing while the service does
 * not give it.
 */
export interface LedgerEntry {
  reason: ReputationReason;
  points: number;
  planId: string | null;
  planTitle: string | null;
  occurredAt: string;
  limitedBy?: PointsLimit | null;
}

/** A page of the ledger, the latest first. */
export interface LedgerPage {
  items: LedgerEntry[];
  page: number;
  size: number;
  total: number;
}

/** The badges for milestones (HU-044). */
export type BadgeCode =
  | 'FIRST_PLAN_ORGANIZED'
  | 'TEN_PLANS_COMPLETED'
  | 'TEN_ACTIVITIES'
  | 'ALWAYS_PUNCTUAL'
  | 'NEIGHBOURHOOD_SOUL';

/** A badge: how far, and since when it was earned. */
export interface BadgeProgress {
  badge: BadgeCode;
  progress: number;
  goal: number;
  earned: boolean;
  earnedAt: string | null;
}

/** I earned a badge (personal real-time stream). */
export interface BadgeEarnedNotice {
  badge: BadgeCode;
  earnedAt: string;
}

/** The icon of each badge. */
export const BADGE_ICONS: Record<BadgeCode, string> = {
  FIRST_PLAN_ORGANIZED: 'pi-flag',
  TEN_PLANS_COMPLETED: 'pi-check-circle',
  TEN_ACTIVITIES: 'pi-th-large',
  ALWAYS_PUNCTUAL: 'pi-clock',
  NEIGHBOURHOOD_SOUL: 'pi-heart',
};

/** What a kudos recognizes (HU-060); only the organizer can be told that they organized well. */
export type KudosKind = 'PUNCTUAL' | 'GOOD_VIBES' | 'GREAT_LEVEL' | 'GREAT_ORGANIZER';

export const KUDOS_KINDS: readonly KudosKind[] = [
  'PUNCTUAL',
  'GOOD_VIBES',
  'GREAT_LEVEL',
  'GREAT_ORGANIZER',
];

/** Someone else who arrived at a plan, and the kudos I gave them, if any. */
export interface KudosPerson {
  userId: string;
  organizer: boolean;
  given: KudosKind | null;
}

/** The kudos of a plan for me: whether I can still give them and until when (null if I did not arrive). */
export interface PlanKudos {
  open: boolean;
  until: string | null;
  people: KudosPerson[];
}

/** How many kudos of a kind someone received. */
export interface KudosCount {
  kind: KudosKind;
  count: number;
}

/** How many people vouch for a level of someone in an activity (HU-061). */
export interface EndorsementCount {
  activity: string;
  level: Level;
  count: number;
}

/** An endorsement I gave: the level I vouched for in an activity, for good. */
export interface GivenEndorsement {
  activity: string;
  level: Level;
  givenAt: string;
}

/**
 * The endorsements of someone as I see them (HU-061): the counts by activity and level, the ones I gave them and the
 * activities I can still endorse them in (empty for myself). Never who the others are.
 */
export interface PersonEndorsements {
  userId: string;
  endorsements: EndorsementCount[];
  mine: GivenEndorsement[];
  endorsable: string[];
}

/**
 * How many people vouch for the level someone declares now in an activity: the endorsements of another level do not
 * count for this one. 0 without any.
 */
export const endorsedBy = (
  endorsements: readonly EndorsementCount[] | null | undefined,
  hobby: Hobby,
): number =>
  endorsements?.find((each) => each.activity === hobby.activity && each.level === hobby.level)
    ?.count ?? 0;

/** Real-time notice: someone of a plan gave me a kudos (event kudos). */
export interface KudosNotice {
  giverName: string;
  kind: KudosKind;
  planId: string;
  givenAt: string;
}
