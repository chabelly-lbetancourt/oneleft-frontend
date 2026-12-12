import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '@env/environment';
import {
  CreatedTrustedLink,
  TrustedLink,
  TrustedLinkList,
  TrustedPlan,
} from '@shared/model/trusted-link';

/**
 * Links of a plan for a trusted contact (HU-034) through the plans service: whoever goes to a plan creates a secret,
 * read-only link that needs no account, expires when the plan ends and can be revoked.
 */
@Injectable({ providedIn: 'root' })
export class TrustedLinksApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1/plans`;

  /** A new link: its address comes only in this answer. */
  create(planId: string): Observable<CreatedTrustedLink> {
    return this.http.post<CreatedTrustedLink>(this.url(planId), null);
  }

  /** My links in force for the plan, oldest first; at most five, so there are no pages. */
  mine(planId: string): Observable<TrustedLink[]> {
    return this.http.get<TrustedLinkList>(this.url(planId)).pipe(map(({ items }) => items ?? []));
  }

  /** Revokes a link of mine. Doing it twice changes nothing (204 both times). */
  revoke(planId: string, linkId: string): Observable<void> {
    return this.http.delete<void>(`${this.url(planId)}/${encodeURIComponent(linkId)}`);
  }

  /** The plan as the trusted contact sees it, without a session: the secret of the link is all it takes. */
  plan(token: string): Observable<TrustedPlan> {
    return this.http.get<TrustedPlan>(
      `${environment.apiUrl}/api/v1/public/plans/trusted-links/${encodeURIComponent(token)}`,
    );
  }

  private url(planId: string): string {
    return `${this.base}/${planId}/trusted-links`;
  }
}
