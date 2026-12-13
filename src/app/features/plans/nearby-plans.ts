import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { MultiSelect } from 'primeng/multiselect';
import { SelectButton } from 'primeng/selectbutton';
import { PlansApi } from '@core/api/plans-api';
import { PhotosApi } from '@core/api/photos-api';
import { ReputationApi } from '@core/api/reputation-api';
import {
  ApproximateLocation,
  Coordinates,
  LocationError,
  MEETING_POINT_DECIMALS,
} from '@core/geo/approximate-location';
import { EmptyState } from '@components/empty-state/empty-state';
import { PlanTicketSkeleton } from '@components/plan-ticket-skeleton/plan-ticket-skeleton';
import { PlanTicket } from '@components/plan-ticket/plan-ticket';
import { Language } from '@core/i18n/language';
import { NativePlatform } from '@core/platform';
import { NearbyStream } from '@core/realtime/nearby-stream';
import { formatDistance } from '@shared/geo/distance';
import {
  ACCESSIBILITY_FEATURES,
  AccessibilityFeature,
  accessibilityKey,
} from '@shared/model/accessibility';
import { activityKey, CATEGORIES, categoryKey, groupActivities } from '@shared/model/activities';
import { DEFAULT_SORT, NEARBY_SORTS, NearbySort } from '@shared/model/compatibility';
import { BottomBar } from '@layout/bottom-bar/bottom-bar';
import { PageLayout } from '@layout/page-layout/page-layout';
import { NearbyPlan, NearbyPlanEvent, nearbyListParams, NearbyQuery } from '@shared/model/nearby';
import { PersonPhoto, photoMap } from '@shared/model/photo';
import { Reputation } from '@shared/model/reputation';
import { NearbyMap } from './nearby-map';

export const RADIUS_OPTIONS = [1000, 3000, 5000, 10000];
/** Up to 48 h, the horizon of a plan: tomorrow's plans can be found too */
export const WINDOW_OPTIONS = [1, 3, 12, 48];
export const DEFAULT_RADIUS = 5000;
/**
 * 12 h, not 48: the services before oneleft-backend#169 only search up to 12 h and answer 400 to more.
 * TODO(oneleft-backend#169): 48 h, like the service, once it is in every environment
 */
export const DEFAULT_WINDOW = 12;

type View = 'list' | 'map';

/**
 * HU-004 · Nearby plans: open plans with free spots around the user, as a list or on a map, filtered by distance,
 * start time, activity and the accessibility of the place (HU-046). New matching plans arrive in real time and the
 * list reloads itself.
 */
@Component({
  selector: 'app-nearby-plans',
  imports: [
    BottomBar,
    Button,
    EmptyState,
    FormsModule,
    Message,
    MultiSelect,
    NearbyMap,
    PageLayout,
    PlanTicket,
    PlanTicketSkeleton,
    RouterLink,
    SelectButton,
    TranslocoPipe,
  ],
  templateUrl: './nearby-plans.html',
  styleUrl: './nearby-plans.scss',
})
export class NearbyPlans {
  private readonly api = inject(PlansApi);
  private readonly reputation = inject(ReputationApi);
  private readonly photos = inject(PhotosApi);
  private readonly location = inject(ApproximateLocation);
  private readonly stream = inject(NearbyStream);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(Language);
  /** In the Android app, publishing is in the menu at the bottom (HU-072) */
  protected readonly inApp = inject(NativePlatform).isNative();

  /** Active language as a signal: the PrimeNG option labels are recomputed when it changes. */
  private readonly lang = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });
  private readonly translate = (key: string) => {
    this.lang();
    return this.transloco.translate(key);
  };

  protected readonly position = signal<Coordinates | null>(null);
  protected readonly locating = signal(false);
  protected readonly locationError = signal<string | null>(null);
  protected readonly radius = signal(DEFAULT_RADIUS);
  protected readonly withinHours = signal(DEFAULT_WINDOW);
  protected readonly activities = signal<string[]>([]);
  /** Categories of activities to search (HU-068) */
  protected readonly categories = signal<string[]>([]);
  /** Only the places with all of these, as their organizers declared it (HU-046); none means any place */
  protected readonly accessibility = signal<AccessibilityFeature[]>([]);
  protected readonly view = signal<View>('list');
  /** From the nearest or from the most compatible with me (HU-031); like the other filters, it lasts while the page does */
  protected readonly sort = signal<NearbySort>(DEFAULT_SORT);
  protected readonly newPlan = signal<NearbyPlanEvent | null>(null);

  protected readonly activityKey = activityKey;

  protected readonly radiusOptions = computed(() =>
    RADIUS_OPTIONS.map((value) => ({
      label: formatDistance(value, this.language.locale()),
      value,
    })),
  );
  protected readonly windowOptions = computed(() =>
    WINDOW_OPTIONS.map((value) => ({ label: this.translate(`nearby.within${value}`), value })),
  );
  protected readonly activityOptions = computed(() => groupActivities(this.translate));
  protected readonly categoryOptions = computed(() =>
    CATEGORIES.map((value) => ({ label: this.translate(categoryKey(value)), value })),
  );
  protected readonly accessibilityOptions = computed(() =>
    ACCESSIBILITY_FEATURES.map((value) => ({
      label: this.translate(accessibilityKey(value)),
      value,
    })),
  );
  protected readonly viewOptions = computed(() => [
    { label: this.translate('nearby.list'), value: 'list' as View, icon: 'pi pi-list' },
    { label: this.translate('nearby.map'), value: 'map' as View, icon: 'pi pi-map' },
  ]);

  protected readonly sortOptions = computed(() =>
    NEARBY_SORTS.map((value) => ({ label: this.translate(`nearby.sort.${value}`), value })),
  );

  protected readonly query = computed<NearbyQuery | undefined>(() => {
    const position = this.position();
    return position
      ? {
          ...position,
          radius: this.radius(),
          activities: this.activities(),
          categories: this.categories(),
          withinHours: this.withinHours(),
          accessibility: this.accessibility(),
        }
      : undefined;
  });

  protected readonly results = httpResource<NearbyPlan[]>(() => {
    const query = this.query();
    return query
      ? { url: this.api.nearbyUrl(), params: nearbyListParams(query, this.sort()) }
      : undefined;
  });
  protected readonly plans = computed(() => (this.results.hasValue() ? this.results.value() : []));
  /**
   * Ordering by compatibility only makes sense when the plans say how well they fit me (HU-031): not without a known
   * profile nor with a service that does not give it yet. Once offered it stays, so it does not come and go while
   * the list is read again.
   */
  protected readonly canSort = linkedSignal<boolean, boolean>({
    source: () =>
      this.sort() !== DEFAULT_SORT || this.plans().some(({ plan }) => !!plan.compatibility),
    computation: (offered, previous) => offered || (previous?.value ?? false),
  });
  /** «1 plan» or «2 planes» above the list */
  protected readonly countKey = computed(() =>
    this.plans().length === 1 ? 'nearby.countOne' : 'nearby.count',
  );
  /** The reputation of the organizers of the list, in one question (HU-009); without it, the list as before */
  protected readonly organizerScores = httpResource<Reputation[]>(() => {
    const ids = [...new Set(this.plans().map(({ plan }) => plan.organizerId))].slice(0, 50);
    return ids.length
      ? { url: this.reputation.scoresUrl(), params: { ids: ids.join(',') } }
      : undefined;
  });
  protected readonly scoreOf = computed(
    () =>
      new Map(
        (this.organizerScores.hasValue() ? this.organizerScores.value() : []).map(
          ({ userId, score }) => [userId, score] as const,
        ),
      ),
  );
  /** Their levels (HU-062), from the same answer */
  protected readonly levelOf = computed(
    () =>
      new Map(
        (this.organizerScores.hasValue() ? this.organizerScores.value() : []).map(
          ({ userId, level }) => [userId, level ?? null] as const,
        ),
      ),
  );
  /** Who has the seal of trusted organizer (HU-063), from the same answer */
  protected readonly trustedOf = computed(
    () =>
      new Set(
        (this.organizerScores.hasValue() ? this.organizerScores.value() : [])
          .filter(({ trustedOrganizer }) => trustedOrganizer === true)
          .map(({ userId }) => userId),
      ),
  );
  /** The photos of the organizers of the list (HU-020), also in one question */
  protected readonly organizerPhotos = httpResource<PersonPhoto[]>(() => {
    const ids = [...new Set(this.plans().map(({ plan }) => plan.organizerId))].slice(0, 50);
    return ids.length
      ? { url: this.photos.photosUrl(), params: { ids: ids.join(',') } }
      : undefined;
  });
  protected readonly photoOf = computed(() =>
    photoMap(this.organizerPhotos.hasValue() ? this.organizerPhotos.value() : undefined),
  );
  /** The first search of some filters: the skeletons stand in for the list (a reload keeps the list shown) */
  protected readonly searching = computed(
    () => this.results.isLoading() && !this.results.hasValue(),
  );

  constructor() {
    void this.locate();
    // One real-time subscription per search: changing a filter closes the previous stream
    effect((onCleanup) => {
      const query = this.query();
      if (!query) {
        return;
      }
      const subscription = this.stream.watch(query).subscribe((event) => {
        this.newPlan.set(event);
        this.results.reload();
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  protected async locate(): Promise<void> {
    this.locating.set(true);
    this.locationError.set(null);
    try {
      // About 110 m: enough to search, and the position is not stored by the server
      this.position.set(await this.location.current(MEETING_POINT_DECIMALS));
    } catch (error) {
      this.locationError.set(
        error instanceof LocationError ? error.translationKey : 'errors.location.denied',
      );
    } finally {
      this.locating.set(false);
    }
  }

  protected distance(meters: number): string {
    return formatDistance(meters, this.language.locale());
  }
}
