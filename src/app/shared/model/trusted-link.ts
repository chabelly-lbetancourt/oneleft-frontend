import { MeetingPoint, Plan } from './published-plan';

/** As many links in force as one person can have for one plan; the service answers 409 trustedLink.limit beyond it */
export const MAX_TRUSTED_LINKS = 5;

/** One of my links for a trusted contact (HU-034), as the list gives it: never its address again. */
export interface TrustedLink {
  id: string;
  planId: string;
  createdAt: string;
  /** The end of the plan */
  expiresAt: string;
}

/**
 * A link just created: the only time its address comes. The service keeps only a hash of the secret, so the address
 * lives in memory until it is shared and is never stored or logged.
 */
export interface CreatedTrustedLink extends TrustedLink {
  url: string;
  token: string;
}

export interface TrustedLinkList {
  items: TrustedLink[];
}

/** What the trusted contact sees of the plan, without an account: nothing of anyone else of the group. */
export interface TrustedPlan {
  title: string;
  activity: string;
  activityOther: string | null;
  /** The exact meeting point, unlike the public link of a plan (HU-024) */
  meetingPoint: MeetingPoint;
  startsAt: string;
  endsAt: string;
  status: Plan['status'];
  organizerName: string;
  /** Who created the link */
  sharedBy: string;
  expiresAt: string;
}
