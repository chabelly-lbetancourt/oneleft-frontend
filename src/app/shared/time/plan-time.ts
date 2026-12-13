import type { Plan } from '@shared/model/published-plan';

/** Start time rules of a plan, the same as in the plans service. */
export const MIN_LEAD_MINUTES = 5;
export const MAX_HORIZON_HOURS = 48;
/** Days a start can fall on, counted from today: the horizon reaches the day after tomorrow. */
export const START_DAYS = [0, 1, 2];

const MINUTE = 60_000;

const startOfDay = (date: Date): number => new Date(date).setHours(0, 0, 0, 0);

/** A time of day ("18:30") on the day `days` days after `now` (0 is today), in local time. */
export const atDayAndTime = (days: number, time: string, now: Date): Date => {
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  date.setHours(hours, minutes, 0, 0);
  return date;
};

/** Days from the day of `now` to the day of `date` (0 is today). Rounded: a day with a time change is not 24 h. */
export const daysAhead = (date: Date, now: Date): number =>
  Math.round((startOfDay(date) - startOfDay(now)) / (24 * 60 * MINUTE));

export const startsInRange = (startsAt: Date, now: Date): boolean => {
  const diff = startsAt.getTime() - now.getTime();
  return diff >= MIN_LEAD_MINUTES * MINUTE && diff <= MAX_HORIZON_HOURS * 60 * MINUTE;
};

/** Translation key and parameters of a relative time. */
export interface RelativeTime {
  key: string;
  params: Record<string, number>;
}

/** Relative start: "in 45 min", "in 2 h", "in 1 h 30 min" or "already started" (keys under time.*). */
export const startsIn = (startsAt: Date, now: Date): RelativeTime => {
  const minutes = Math.round((startsAt.getTime() - now.getTime()) / MINUTE);
  if (minutes <= 0) {
    return { key: 'time.started', params: {} };
  }
  if (minutes < 60) {
    return { key: 'time.inMinutes', params: { minutes } };
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? { key: 'time.inHours', params: { hours } }
    : { key: 'time.inHoursMinutes', params: { hours, minutes: rest } };
};

/**
 * Relative start that agrees with the status of the plan: the clock alone does not know that
 * a plan has finished (3 h after it starts) or been cancelled, so the status goes first.
 * Null when nothing should follow the time (a cancelled plan).
 */
export const relativeStart = (
  startsAt: Date,
  status: Plan['status'],
  now: Date,
): RelativeTime | null => {
  switch (status) {
    case 'CANCELLED':
      return null;
    case 'FINISHED':
      return { key: 'time.finished', params: {} };
    case 'IN_PROGRESS':
      return { key: 'time.started', params: {} };
    default:
      return startsIn(startsAt, now);
  }
};

/** How long ago something happened: "just now", "5 min ago", "2 h ago" or "3 days ago" (keys under time.*). */
export const happenedAgo = (at: Date, now: Date): RelativeTime => {
  const minutes = Math.round((now.getTime() - at.getTime()) / MINUTE);
  if (minutes < 1) {
    return { key: 'time.justNow', params: {} };
  }
  if (minutes < 60) {
    return { key: 'time.minutesAgo', params: { minutes } };
  }
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? { key: 'time.hoursAgo', params: { hours } }
    : { key: 'time.daysAgo', params: { days: Math.floor(hours / 24) } };
};

/** Local time in 24-hour format in the given locale, for example "18:30". */
export const clockTime = (date: Date, locale = 'es-ES'): string =>
  date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });

/** Translation key of the free spots label: singular or plural (the count goes as a parameter). */
export const spotsKey = (freeSpots: number): string => {
  if (freeSpots === 0) {
    return 'spots.none';
  }
  return freeSpots === 1 ? 'spots.one' : 'spots.other';
};
