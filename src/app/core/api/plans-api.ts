import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of } from 'rxjs';
import { environment } from '@env/environment';
import { Coordinates } from '@core/geo/approximate-location';
import { nearbyParams, NearbyQuery, toQueryString } from '@shared/model/nearby';
import { PlaceSuggestion } from '@shared/model/places';
import { COST_CURRENCY } from '@shared/model/plan-needs';
import { PlanDraft } from '@shared/model/plan-draft';
import {
  ArrivalStatus,
  CheckIn,
  Availability,
  Forecast,
  FreePerson,
  Interest,
  JoinRequest,
  Plan,
  PublicPlan,
  PublishPlan,
  RecentPlan,
} from '@shared/model/published-plan';

/** Client of the plans service through the API Gateway. */
@Injectable({ providedIn: 'root' })
export class PlansApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1/plans`;

  publish(plan: PublishPlan): Observable<Plan> {
    return this.http.post<Plan>(this.base, plan);
  }

  /**
   * A plan understood from a sentence (HU-010): the service checks it against the rules of a plan and nothing is
   * published. The approximate position only puts the closest places first; the time zone resolves «at 7».
   */
  draft(text: string, near: Coordinates, timeZone: string): Observable<PlanDraft> {
    return this.http.post<PlanDraft>(`${this.base}/draft`, {
      text,
      latitude: near.latitude,
      longitude: near.longitude,
      timeZone,
    });
  }

  plan(id: string): Observable<Plan> {
    return this.http.get<Plan>(`${this.base}/${id}`);
  }

  /**
   * A plan without a session, as anyone with a shared link sees it (HU-024): no people and an approximate place.
   * It comes as a plan with nobody in it, so the same page can show it.
   */
  publicPlan(id: string): Observable<Plan> {
    return this.http.get<PublicPlan>(`${environment.apiUrl}/api/v1/public/plans/${id}`).pipe(
      map((plan) => ({
        ...plan,
        organizerId: '',
        organizerName: '',
        publishedAt: '',
        participants: [],
        waitlist: [],
      })),
    );
  }

  /**
   * Weather forecast of an upcoming outdoor plan (HU-026). Null when there is none (204: indoor, started or the
   * weather service did not answer) and on any error: the plan is shown the same.
   */
  weather(id: string): Observable<Forecast | null> {
    return this.http
      .get<Forecast | null>(`${this.base}/${id}/weather`)
      .pipe(catchError(() => of(null)));
  }

  /**
   * Places for the meeting point that match what is typed, closest to the device first (HU-071). Empty on any error
   * (the geocoder, the rate limit): the place is then written by hand and publishing goes on.
   */
  suggestPlaces(query: string, near: Coordinates): Observable<PlaceSuggestion[]> {
    const params = { query, latitude: near.latitude, longitude: near.longitude };
    return this.http
      .get<PlaceSuggestion[]>(`${environment.apiUrl}/api/v1/places`, { params })
      .pipe(catchError(() => of([])));
  }

  /** I'm on my way, or running late by some minutes (HU-040). */
  announceArrival(
    id: string,
    status: ArrivalStatus,
    minutesLate: number | null = null,
  ): Observable<Plan> {
    return this.http.put<Plan>(`${this.base}/${id}/arrivals/me`, { status, minutesLate });
  }

  /** Takes back my status of arrival (HU-040). */
  clearArrival(id: string): Observable<Plan> {
    return this.http.delete<Plan>(`${this.base}/${id}/arrivals/me`);
  }

  /** What my plan costs each person, in whole cents (HU-041): it replaces the previous one. */
  estimateCost(id: string, amountCents: number): Observable<Plan> {
    return this.http.put<Plan>(`${this.base}/${id}/cost`, { amountCents, currency: COST_CURRENCY });
  }

  /** Takes back the cost per person of my plan (HU-041). */
  clearCost(id: string): Observable<Plan> {
    return this.http.delete<Plan>(`${this.base}/${id}/cost`);
  }

  /** Something my plan needs (HU-041): it goes last, and nobody brings it yet. */
  addMaterial(id: string, name: string): Observable<Plan> {
    return this.http.post<Plan>(`${this.base}/${id}/material`, { name });
  }

  /** Takes something off the material of my plan (HU-041), whoever was bringing it. */
  removeMaterial(id: string, itemId: string): Observable<Plan> {
    return this.http.delete<Plan>(`${this.base}/${id}/material/${itemId}`);
  }

  /** «I bring it» (HU-041): for the group of the plan; what someone else brings cannot be taken (409). */
  bringMaterial(id: string, itemId: string): Observable<Plan> {
    return this.http.put<Plan>(`${this.base}/${id}/material/${itemId}/bringer`, null);
  }

  /** «I no longer bring it» (HU-041): it only takes back what I said I bring. */
  releaseMaterial(id: string, itemId: string): Observable<Plan> {
    return this.http.delete<Plan>(`${this.base}/${id}/material/${itemId}/bringer`);
  }

  /** I'm at the meeting point (HU-025): the location is only used to check it and is not stored. */
  checkIn(id: string, location: Coordinates): Observable<CheckIn> {
    return this.http.post<CheckIn>(`${this.base}/${id}/check-ins/me`, location);
  }

  /** Who of the group has arrived at the meeting point, in order of arrival (HU-025). */
  checkIns(id: string): Observable<CheckIn[]> {
    return this.http.get<CheckIn[]>(`${this.base}/${id}/check-ins`);
  }

  /** My free mode (HU-035), or null when it is off. */
  myAvailability(): Observable<Availability | null> {
    return this.http.get<Availability | null>(`${this.base}/availability/me`);
  }

  /** I'm free now for 1 to 3 hours (HU-035). */
  startAvailability(request: {
    hours: number;
    latitude: number;
    longitude: number;
    interests: Interest[];
  }): Observable<Availability> {
    return this.http.put<Availability>(`${this.base}/availability/me`, request);
  }

  stopAvailability(): Observable<void> {
    return this.http.delete<void>(`${this.base}/availability/me`);
  }

  /** Free people near my upcoming plan (HU-035): empty for anyone but its organizer. */
  freePeople(id: string): Observable<FreePerson[]> {
    return this.http.get<FreePerson[]>(`${this.base}/${id}/free-people`);
  }

  /** Link to share a plan: its page gives messaging apps a preview and then opens the plan (HU-024). */
  shareUrl(id: string): string {
    return new URL(`${environment.apiUrl}/share/plans/${id}`, globalThis.location?.origin).href;
  }

  /** The last plans held of someone, for their social profile (HU-048). */
  recentOf(userId: string): Observable<RecentPlan[]> {
    return this.http.get<RecentPlan[]>(`${this.base}/people/${userId}/recent`);
  }

  mine(): Observable<Plan[]> {
    return this.http.get<Plan[]>(`${this.base}/mine`);
  }

  /**
   * Cancels a plan I organize before it starts: whoever joined or was waiting is told. Cancelling a plan that is
   * already cancelled does nothing (204 both times).
   */
  cancel(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  /** Takes a free spot in the plan (HU-005). */
  join(id: string): Observable<Plan> {
    return this.http.post<Plan>(`${this.base}/${id}/participants`, null);
  }

  /** Gives the spot back (HU-023): the first person waiting takes it. */
  leave(id: string): Observable<Plan> {
    return this.http.delete<Plan>(`${this.base}/${id}/participants/me`);
  }

  /** Waits for a spot of a full plan (HU-023). */
  /** Asks for a spot in a plan whose organizer chooses who comes (HU-069), with an optional short message. */
  askForSpot(id: string, message: string | null): Observable<JoinRequest> {
    return this.http.post<JoinRequest>(`${this.base}/${id}/requests`, { message });
  }

  /** The requests of my plan (HU-069): only its organizer sees them. */
  requests(id: string): Observable<JoinRequest[]> {
    return this.http.get<JoinRequest[]>(`${this.base}/${id}/requests`);
  }

  acceptRequest(id: string, userId: string): Observable<JoinRequest> {
    return this.http.post<JoinRequest>(`${this.base}/${id}/requests/${userId}/accept`, null);
  }

  rejectRequest(id: string, userId: string): Observable<JoinRequest> {
    return this.http.post<JoinRequest>(`${this.base}/${id}/requests/${userId}/reject`, null);
  }

  withdrawRequest(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}/requests/me`);
  }

  joinWaitlist(id: string): Observable<Plan> {
    return this.http.post<Plan>(`${this.base}/${id}/waitlist`, null);
  }

  leaveWaitlist(id: string): Observable<Plan> {
    return this.http.delete<Plan>(`${this.base}/${id}/waitlist/me`);
  }

  /** URL of the personal Server-Sent Events stream (someone joined one of my plans). */
  eventsStreamUrl(): string {
    return `${this.base}/events/stream`;
  }

  /** URL of the nearby plans list; the page reads it through httpResource so it can reload it. */
  nearbyUrl(): string {
    return `${this.base}/nearby`;
  }

  /** URL of the Server-Sent Events stream with new plans matching the search. */
  nearbyStreamUrl(query: NearbyQuery): string {
    return `${this.base}/nearby/stream?${toQueryString(nearbyParams(query))}`;
  }
}
