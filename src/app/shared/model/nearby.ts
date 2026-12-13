import { AccessibilityFeature } from './accessibility';
import { NearbySort } from './compatibility';
import { Plan } from './published-plan';

/** Search for nearby plans (HU-004); the same filters as the plans service. */
export interface NearbyQuery {
  latitude: number;
  longitude: number;
  /** Radius in metres (500 to 25,000) */
  radius: number;
  /** Activity codes; empty means all of them (together with the categories) */
  activities: string[];
  /** Categories of activities (HU-068): all their activities are searched, added to {@code activities} */
  categories?: string[];
  /** Plans starting within the next hours (1 to 48) */
  withinHours: number;
  /** Only the plans whose place has all of these, as their organizers declared it (HU-046); empty means any place */
  accessibility?: AccessibilityFeature[];
}

export interface NearbyPlan {
  plan: Plan;
  distanceMeters: number;
}

/** Real-time notice of a newly published plan that matches the search. */
export interface NearbyPlanEvent {
  planId: string;
  activity: string;
  startsAt: string;
  freeSpots: number;
  distanceMeters: number;
}

/** Query string parameters of a nearby search (activities are repeated: activity=PADEL&activity=TENNIS). */
export const nearbyParams = (query: NearbyQuery): Record<string, string | number | string[]> => ({
  latitude: query.latitude,
  longitude: query.longitude,
  radius: query.radius,
  withinHours: query.withinHours,
  ...(query.activities.length ? { activity: query.activities } : {}),
  ...(query.categories?.length ? { category: query.categories } : {}),
  // Only when asked for: without it the search is the one of always, also for a service that does not know it
  ...(query.accessibility?.length ? { accessibility: query.accessibility } : {}),
});

/**
 * The parameters of the list of nearby plans in the order asked for (HU-031). Ordering by distance is what the service
 * does by default, so it is not sent: a service that does not know the order answers the same as before.
 */
export const nearbyListParams = (
  query: NearbyQuery,
  sort: NearbySort,
): Record<string, string | number | string[]> => ({
  ...nearbyParams(query),
  ...(sort === 'COMPATIBILITY' ? { sort } : {}),
});

export const toQueryString = (params: Record<string, string | number | string[]>): string =>
  Object.entries(params)
    .flatMap(([key, value]) =>
      (Array.isArray(value) ? value : [value]).map((item) => [key, String(item)]),
    )
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
