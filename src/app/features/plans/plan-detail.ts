import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { Tag } from 'primeng/tag';
import { catchError, filter, merge, Observable, of } from 'rxjs';
import { PlansApi } from '@core/api/plans-api';
import { PhotosApi } from '@core/api/photos-api';
import { ReputationApi } from '@core/api/reputation-api';
import { UsersApi } from '@core/api/users-api';
import { Session } from '@core/auth/session';
import { ApiErrorMessage, apiErrorMessage } from '@core/i18n/api-error';
import { Language } from '@core/i18n/language';
import { NativePlatform } from '@core/platform';
import { UserEvents } from '@core/realtime/user-events';
import { osmMapUrl } from '@shared/geo/directions';
import { accessibilityOf } from '@shared/model/accessibility';
import { activityKey, activityOf } from '@shared/model/activities';
import { audienceParts, fits, isEveryone } from '@shared/model/audience';
import { ageOf, Demographics } from '@shared/model/demographics';
import { levelKey } from '@shared/model/profile';
import { ActivityVisibility } from '@components/activity-visibility/activity-visibility';
import { PlanKudosPanel } from '@components/plan-kudos/plan-kudos';
import { PlanMemories } from '@components/plan-memories/plan-memories';
import { CardSkeleton } from '@components/card-skeleton/card-skeleton';
import { DevicePushPrompt } from '@components/device-push-prompt/device-push-prompt';
import { IconTile } from '@components/icon-tile/icon-tile';
import { PersonAvatar } from '@components/person-avatar/person-avatar';
import { PlanCancel } from '@components/plan-cancel/plan-cancel';
import { PlanCheckIn } from '@components/plan-check-in/plan-check-in';
import { PlanAccessibility } from '@components/plan-accessibility/plan-accessibility';
import { PlanNeeds } from '@components/plan-needs/plan-needs';
import { PlanCompatibility } from '@components/plan-compatibility/plan-compatibility';
import { PlanRoute } from '@components/plan-route/plan-route';
import { ReportForm } from '@components/report-form/report-form';
import { StoryShare } from '@components/story-share/story-share';
import { TrustedContact } from '@components/trusted-contact/trusted-contact';
import { ReputationBadge } from '@components/reputation-badge/reputation-badge';
import { SpotSlots } from '@components/spot-slots/spot-slots';
import { PageLayout } from '@layout/page-layout/page-layout';
import { JoinRequests } from '@components/join-requests/join-requests';
import { RequestSpot } from '@components/request-spot/request-spot';
import {
  ArrivalStatus,
  Forecast,
  FreePerson,
  LATE_OPTIONS,
  Plan,
} from '@shared/model/published-plan';
import { photoMap } from '@shared/model/photo';
import { ReputationLevel } from '@shared/model/reputation';
import { clockTime, relativeStart, spotsKey } from '@shared/time/plan-time';
import {
  CalendarEvent,
  googleCalendarUrl,
  icsFileName,
  planIcs,
} from '@shared/calendar/plan-calendar';

/** What the signed-in person can do with the plan. */
type Relation =
  'guest' | 'organizer' | 'participant' | 'waiting' | 'canJoin' | 'full' | 'closed' | 'ended';

/** States after the start (HU-007): nobody joins or leaves any more */
const ENDED: Plan['status'][] = ['IN_PROGRESS', 'FINISHED', 'CANCELLED'];

@Component({
  selector: 'app-plan-detail',
  imports: [
    RequestSpot,
    JoinRequests,
    ActivityVisibility,
    PlanKudosPanel,
    Button,
    CardSkeleton,
    DevicePushPrompt,
    IconTile,
    Message,
    PageLayout,
    PersonAvatar,
    PlanCancel,
    PlanCheckIn,
    PlanAccessibility,
    PlanCompatibility,
    PlanMemories,
    PlanNeeds,
    PlanRoute,
    ReportForm,
    ReputationBadge,
    RouterLink,
    SpotSlots,
    StoryShare,
    Tag,
    TranslocoPipe,
    TrustedContact,
  ],
  templateUrl: './plan-detail.html',
  styleUrl: './plan-detail.scss',
})
export class PlanDetail {
  private readonly api = inject(PlansApi);
  private readonly reputationApi = inject(ReputationApi);
  private readonly photosApi = inject(PhotosApi);
  private readonly language = inject(Language);
  private readonly session = inject(Session);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly platform = inject(NativePlatform);

  /** Route parameters (withComponentInputBinding) */
  readonly id = input.required<string>();
  readonly published = input<string>();

  protected readonly plan = signal<Plan | null>(null);
  /** Weather forecast of an upcoming outdoor plan (HU-026); null without one */
  protected readonly forecast = signal<Forecast | null>(null);
  /** Plan whose forecast has been asked for */
  private forecastOf: string | null = null;
  /** The reputation of the organizer (HU-009); null for guests or when it cannot be known */
  protected readonly organizerReputation = signal<number | null>(null);
  /** The level of the organizer (HU-062), when the service gives it */
  protected readonly organizerLevel = signal<ReputationLevel | null>(null);
  /** Whether they have the seal of trusted organizer (HU-063) */
  protected readonly organizerTrusted = signal(false);
  /** The photos of the people of the plan (HU-020); without them, the initials as before */
  protected readonly photoOf = signal(new Map<string, string>());
  /** Whose photos were asked last: a reload of the same people asks nothing */
  private photosFor = '';
  /** The organizer and the participants have the chat of the plan, also once it is over to read it (HU-008) */
  protected readonly inChat = computed(() => {
    const plan = this.plan();
    const me = this.session.userId();
    return (
      !!plan &&
      !!me &&
      (plan.organizerId === me || plan.participants.some(({ userId }) => userId === me))
    );
  });
  /** The organizer and the participants can say how they are getting there until the start (HU-040) */
  protected readonly canAnnounce = computed(() =>
    ['organizer', 'participant'].includes(this.relation() ?? ''),
  );
  protected readonly lateOptions = LATE_OPTIONS;
  /** Statuses of the group, mine first */
  protected readonly arrivals = computed(() => {
    const me = this.session.userId();
    return [...(this.plan()?.arrivals ?? [])]
      .sort((a, b) => Number(b.userId === me) - Number(a.userId === me))
      .map((arrival) => ({
        ...arrival,
        mine: arrival.userId === me,
        key: arrival.status === 'LATE' ? 'plan.arrivalLate' : 'plan.arrivalOnTheWay',
      }));
  });
  protected readonly myArrival = computed(
    () => this.arrivals().find((arrival) => arrival.mine) ?? null,
  );
  /** Free people near my upcoming plan (HU-035); null until known, and for anyone but the organizer */
  protected readonly freePeople = signal<FreePerson[] | null>(null);
  protected readonly freePeopleView = computed(() => {
    const people = this.freePeople();
    if (!people || this.relation() !== 'organizer') {
      return null;
    }
    const locale = this.language.locale();
    return people.map((person) => ({
      km: (person.distanceMeters / 1000).toLocaleString(locale),
      levelKey: levelKey(person.level),
      activities: person.activities
        .map((code) => this.transloco.translate(activityKey(code)))
        .join(', '),
    }));
  });
  protected readonly weather = computed(() => {
    const forecast = this.forecast();
    if (!forecast || this.ended()) {
      return null;
    }
    const locale = this.language.locale();
    const number = (value: number) => Math.round(value).toLocaleString(locale);
    return {
      params: {
        temperature: number(forecast.temperature),
        rain: number(forecast.precipitationProbability),
        wind: number(forecast.windSpeed),
      },
      icon: forecast.precipitationProbability >= 30 ? 'pi-cloud' : 'pi-sun',
      rainLikely: forecast.rainLikely,
    };
  });
  protected readonly notFound = signal(false);
  protected readonly joining = signal(false);
  protected readonly joinError = signal<ApiErrorMessage | null>(null);
  protected readonly justJoined = signal(false);
  protected readonly justWaiting = signal(false);
  protected readonly justLeft = signal(false);
  protected readonly confirmingLeave = signal(false);
  /** The plan is mine: its organizer can cancel it until it starts */
  protected readonly isOrganizer = computed(
    () => !this.isGuest() && this.plan()?.organizerId === this.session.userId(),
  );
  /** Why the plan was cancelled, when known: I cancelled it, or its notice said so. The plan itself does not say */
  private readonly cancelReason = signal<string | null>(null);
  /** A leave or waiting list request in progress */
  protected readonly busy = signal(false);
  /** Opened from a shared link without a session (HU-024): the public view of the plan */
  protected readonly isGuest = computed(() => !this.session.isAuthenticated());
  /** For whom the plan is (HU-070), as translation keys; empty for everyone */
  protected readonly audience = computed(() => audienceParts(this.plan()?.audience));
  /** My own date of birth and gender, to know whether I fit the plan; null if I have not set them (HU-070) */
  protected readonly mine = toSignal(this.ownDemographics(inject(UsersApi)), {
    initialValue: undefined,
  });
  private ownDemographics(users: UsersApi): Observable<Demographics | null> {
    const own: Observable<Demographics | null> = this.session.isAuthenticated()
      ? users.demographics()
      : of(null);
    return own.pipe(catchError(() => of(null)));
  }
  /** Whether I fit who the plan is for: the service decides in the end, this keeps the button from who cannot join */
  protected readonly fit = computed<'fits' | 'mismatch' | 'unknown'>(() => {
    const audience = this.plan()?.audience;
    const mine = this.mine();
    if (isEveryone(audience)) {
      return 'fits';
    }
    if (!mine) {
      return 'unknown';
    }
    return fits(audience, { gender: mine.gender, age: ageOf(mine.birthDate) })
      ? 'fits'
      : 'mismatch';
  });
  /** Reporting the plan (HU-033): with a session, for everyone but its organizer */
  protected readonly canReport = computed(() => !this.isGuest() && this.relation() !== 'organizer');
  protected readonly reporting = signal(false);
  /** The card for Stories (HU-056): for the organizer, while the plan has free spots and has not started */
  protected readonly canShareStory = computed(() => {
    const plan = this.plan();
    return (
      !!plan &&
      this.relation() === 'organizer' &&
      plan.status === 'OPEN' &&
      plan.freeSpots > 0 &&
      new Date(plan.startsAt).getTime() > Date.now()
    );
  });
  /** The summary for Stories (HU-057): for the organizer and whoever joined, once the plan has finished */
  protected readonly canShareSummary = computed(
    () => this.plan()?.status === 'FINISHED' && this.inChat(),
  );
  /** The album of the plan (HU-052): its organizer and whoever joined share photos once it has finished */
  protected readonly withMemories = computed(
    () => this.plan()?.status === 'FINISHED' && this.inChat(),
  );
  /**
   * A link for a trusted contact (HU-034): for the organizer and whoever joined, until the plan finishes (also while it
   * is in progress, which is when it matters most). Once cancelled, the section only lists the links still in force so
   * that they can be revoked.
   */
  protected readonly withTrustedContact = computed(
    () => this.inChat() && this.plan()?.status !== 'FINISHED',
  );
  /** Browsers without the native share sheet copy the link instead */
  protected readonly copied = signal(false);
  protected readonly spotsKey = spotsKey;
  protected readonly activity = computed(() => activityOf(this.plan()?.activity ?? ''));
  /** The organizer and the participants, for the spots of the plan */
  protected readonly people = computed(() => {
    const plan = this.plan();
    return plan && !this.isGuest()
      ? [plan.organizerName, ...plan.participants.map((participant) => participant.name)]
      : [];
  });
  /** The names of the people of the plan by id, for the kudos (HU-060) */
  protected readonly namesById = computed(() => {
    const plan = this.plan();
    return new Map(
      plan
        ? [
            [plan.organizerId, plan.organizerName] as const,
            ...plan.participants.map(({ userId, name }) => [userId, name] as const),
          ]
        : [],
    );
  });
  /** Their photos, in the same order as the people (HU-020) */
  protected readonly peoplePhotos = computed(() => {
    const plan = this.plan();
    const photos = this.photoOf();
    return plan && !this.isGuest()
      ? [plan.organizerId, ...plan.participants.map(({ userId }) => userId)].map((id) =>
          photos.get(id),
        )
      : [];
  });
  protected readonly activityKey = computed(() => activityKey(this.activity().code));
  protected readonly levelKey = computed(() => levelKey(this.plan()?.level));
  protected readonly startsAt = computed(() => {
    const plan = this.plan();
    if (!plan) {
      return null;
    }
    const date = new Date(plan.startsAt);
    return {
      time: clockTime(date, this.language.locale()),
      relative: relativeStart(date, plan.status, new Date()),
    };
  });
  protected readonly mapUrl = computed(() => {
    const point = this.plan()?.meetingPoint;
    return point ? osmMapUrl(point) : '';
  });
  /** The organizer declared something about the accessibility of the place (HU-046): only then is there a row */
  protected readonly accessible = computed(
    () => accessibilityOf(this.plan()?.meetingPoint).length > 0,
  );
  /** Same rules as the service: the button only appears when joining can work. */
  protected readonly relation = computed<Relation | null>(() => {
    const plan = this.plan();
    const me = this.session.userId();
    if (!plan) {
      return null;
    }
    if (ENDED.includes(plan.status)) {
      return 'ended';
    }
    const upcoming = new Date(plan.startsAt).getTime() > Date.now();
    if (this.isGuest()) {
      if (plan.status === 'OPEN' && plan.freeSpots > 0 && upcoming) {
        return 'guest';
      }
      return plan.status === 'FULL' ? 'full' : 'closed';
    }
    if (plan.organizerId === me) {
      return 'organizer';
    }
    if (plan.participants.some((participant) => participant.userId === me)) {
      return 'participant';
    }
    if ((plan.waitlist ?? []).some((person) => person.userId === me)) {
      return 'waiting';
    }
    if (plan.status === 'FULL' || plan.freeSpots === 0) {
      return upcoming && plan.status === 'FULL' ? 'full' : 'closed';
    }
    return plan.status === 'OPEN' && upcoming ? 'canJoin' : 'closed';
  });
  /** 1 for the first person of the waiting list */
  protected readonly waitingPosition = computed(
    () =>
      (this.plan()?.waitlist ?? []).findIndex((person) => person.userId === this.session.userId()) +
      1,
  );
  protected readonly isMe = (userId: string) => userId === this.session.userId();
  /** The page of someone else of the plan, to follow them (HU-047): only with a session */
  protected readonly canOpenPerson = (userId: string | undefined) =>
    !!userId && !this.isGuest() && !this.isMe(userId);
  /** The organizer and the participants can add an upcoming plan to their calendar (HU-027) */
  protected readonly canAddToCalendar = computed(() =>
    ['organizer', 'participant'].includes(this.relation() ?? ''),
  );
  /** The plan has started, finished or been cancelled (HU-007) */
  protected readonly ended = computed(() => ENDED.includes(this.plan()?.status ?? 'OPEN'));
  /**
   * Kudos (HU-060) only in a plan that was held: in progress or finished. A cancelled plan never closes its attendance,
   * so it never has any (#143)
   */
  protected readonly withKudos = computed(() => {
    const status = this.plan()?.status;
    return status === 'IN_PROGRESS' || status === 'FINISHED';
  });
  protected readonly endedHintKey = computed(() => {
    const plan = this.plan();
    if (plan?.status === 'IN_PROGRESS') {
      return 'plan.startedHint';
    }
    if (plan?.status === 'FINISHED') {
      return 'plan.finishedHint';
    }
    return this.cancelledHintKey(plan);
  });
  /**
   * Why the plan was cancelled. The plan does not carry the reason: it is known when I cancelled it or its notice
   * arrived; otherwise a minimum that was not reached is the likely one. An unknown reason only says it was cancelled.
   */
  private cancelledHintKey(plan: Plan | null): string {
    switch (this.cancelReason()) {
      case 'ORGANIZER':
        return plan?.organizerId === this.session.userId()
          ? 'plan.cancelledByYouHint'
          : 'plan.cancelledOrganizerHint';
      case 'MINIMUM_NOT_REACHED':
        return 'plan.cancelledMinimumHint';
      case null:
        return plan?.minimum && !plan.minimum.confirmed
          ? 'plan.cancelledMinimumHint'
          : 'plan.cancelledHint';
      default:
        return 'plan.cancelledHint';
    }
  }
  /** Minimum of participants (HU-039), while the plan is upcoming: pending with its deadline, or confirmed */
  protected readonly minimum = computed(() => {
    const plan = this.plan();
    const minimum = plan?.minimum;
    if (!minimum || ENDED.includes(plan.status)) {
      return null;
    }
    return {
      key: minimum.confirmed ? 'plan.minimumConfirmed' : 'plan.minimumPending',
      params: {
        count: minimum.participants,
        time: clockTime(new Date(minimum.deadline), this.language.locale()),
      },
      confirmed: minimum.confirmed,
    };
  });

  constructor() {
    // The photos follow the people of the plan, however the plan arrives (loaded, joined, left)
    effect(() => {
      const plan = this.plan();
      if (plan) {
        untracked(() => this.loadPhotos(plan));
      }
    });
    effect(() => {
      const id = this.id();
      // Another plan: what was known about the cancellation of the last one does not apply
      untracked(() => this.cancelReason.set(null));
      this.load(id);
    });
    // The plan is refreshed at once when a notice about it arrives: someone joined or left, or my spot came up
    const events = inject(UserEvents);
    merge(
      events.joined$,
      events.left$,
      events.spotFreed$,
      events.cancelled$,
      events.arrival$,
      events.requestDecided$,
    )
      .pipe(
        filter((notice) => notice.planId === this.id()),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.load(this.id()));
    // The notice says why the plan was cancelled (its organizer, or the minimum); the plan does not
    events.cancelled$
      .pipe(
        filter((notice) => notice.planId === this.id()),
        takeUntilDestroyed(),
      )
      .subscribe((notice) => this.cancelReason.set(notice.reason));
  }

  /** Loads the plan again, when something about its requests changed (HU-069). */
  protected reload(): void {
    this.load(this.id());
  }

  protected join(): void {
    this.joining.set(true);
    this.joinError.set(null);
    this.api.join(this.id()).subscribe({
      next: (plan) => {
        this.plan.set(plan);
        this.joining.set(false);
        this.justJoined.set(true);
      },
      error: (error) => {
        this.joining.set(false);
        this.joinError.set(apiErrorMessage(this.transloco, error, 'errors.joinFailed'));
        // The plan may have changed (for example, the last spot was taken): show its current state
        this.load(this.id());
      },
    });
  }

  /** Without a session: sign in (or sign up) and come back to this plan to join it. */
  protected signIn(): void {
    void this.router.navigate(['/login'], { queryParams: { returnUrl: `/plans/${this.id()}` } });
  }

  /** Share sheet (Android app or Web Share API); where there is none, the link is copied. */
  protected async share(): Promise<void> {
    const plan = this.plan();
    if (!plan) {
      return;
    }
    const url = this.api.shareUrl(plan.id);
    const text = this.shareText(plan);
    const content = { title: plan.title, text, url };
    const sheet = this.platform.isNative()
      ? () => this.platform.share(content)
      : typeof navigator.share === 'function'
        ? () => navigator.share(content)
        : null;
    if (sheet) {
      try {
        await sheet();
      } catch {
        // The user closed the sheet: nothing to do
      }
      return;
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    this.copied.set(true);
  }

  /** Once the plan has started nobody can join: the text says how it is instead of inviting */
  private shareText(plan: Plan): string {
    const params = {
      activity: plan.activityOther || this.transloco.translate(this.activityKey()),
      time: this.startsAt()?.time,
    };
    const started = new Date(plan.startsAt).getTime() <= Date.now();
    if (ENDED.includes(plan.status) || started) {
      // The service marks the start within a minute: until then, an open plan that has started is in progress
      const status = ENDED.includes(plan.status) ? plan.status : 'IN_PROGRESS';
      return this.transloco.translate('plan.shareTextStarted', {
        ...params,
        status: this.transloco.translate(`plan.status.${status}`),
      });
    }
    return this.transloco.translate('plan.shareText', {
      ...params,
      spots: this.transloco.translate(spotsKey(plan.freeSpots), { count: plan.freeSpots }),
    });
  }

  /**
   * iCalendar file for Google Calendar, Apple Calendar and Outlook. The WebView of the Android app cannot download
   * files, so there it opens Google Calendar with the event filled in.
   */
  protected async addToCalendar(): Promise<void> {
    const plan = this.plan();
    if (!plan) {
      return;
    }
    const url = this.api.shareUrl(plan.id);
    const event: CalendarEvent = {
      id: plan.id,
      title: plan.title,
      description: [plan.description, this.transloco.translate('plan.calendarLink', { url })]
        .filter(Boolean)
        .join('\n\n'),
      location: plan.meetingPoint.name,
      latitude: plan.meetingPoint.latitude,
      longitude: plan.meetingPoint.longitude,
      startsAt: new Date(plan.startsAt),
      url,
    };
    if (this.platform.isNative()) {
      await this.platform.openBrowser(googleCalendarUrl(event));
      return;
    }
    const file = new Blob([planIcs(event, new Date())], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = icsFileName(plan.title);
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /** «On my way» or «running late» (HU-040): the plan comes back with the statuses of the group. */
  protected announce(status: ArrivalStatus, minutesLate: number | null = null): void {
    this.change(this.api.announceArrival(this.id(), status, minutesLate), 'errors.arrivalFailed');
  }

  protected clearArrival(): void {
    this.change(this.api.clearArrival(this.id()), 'errors.arrivalFailed');
  }

  protected leave(): void {
    this.change(this.api.leave(this.id()), 'errors.leaveFailed', () => {
      this.confirmingLeave.set(false);
      this.justJoined.set(false);
      this.justLeft.set(true);
    });
  }

  /**
   * I have cancelled my plan. Its organizer gets no notice of their own cancellation, so the page shows it cancelled at
   * once and asks for the plan again.
   */
  protected onCancelled(): void {
    this.cancelReason.set('ORGANIZER');
    this.plan.update((plan) => plan && { ...plan, status: 'CANCELLED' });
    this.load(this.id());
  }

  protected joinWaitlist(): void {
    this.change(this.api.joinWaitlist(this.id()), 'errors.waitlistFailed', () =>
      this.justWaiting.set(true),
    );
  }

  /**
   * The Android app asks for the notices with the app closed (frontend#55) when they start to matter: right after
   * publishing (someone joins or leaves) or after joining the plan or its waiting list (you got a spot).
   */
  protected offerDevicePush(moment: 'published' | 'joined'): boolean {
    if (!this.platform.isNative()) {
      return false;
    }
    return moment === 'published' ? !!this.published() : this.justJoined() || this.justWaiting();
  }

  protected leaveWaitlist(): void {
    this.change(this.api.leaveWaitlist(this.id()), 'errors.waitlistFailed');
  }

  /** Leave or waiting list: shows the new plan or, if it fails, why and the current state of the plan. */
  private change(request: Observable<Plan>, fallback: string, done?: () => void): void {
    this.busy.set(true);
    this.joinError.set(null);
    request.subscribe({
      next: (plan) => {
        this.plan.set(plan);
        this.busy.set(false);
        done?.();
      },
      error: (error) => {
        this.busy.set(false);
        this.joinError.set(apiErrorMessage(this.transloco, error, fallback));
        this.load(this.id());
      },
    });
  }

  /** One question for the organizer and the participants, and only with a session */
  private loadPhotos(plan: Plan): void {
    const ids = [plan.organizerId, ...plan.participants.map(({ userId }) => userId)];
    if (this.isGuest() || ids.join(',') === this.photosFor) {
      return;
    }
    this.photosFor = ids.join(',');
    this.photosApi
      .photosOf(ids)
      .pipe(catchError(() => of([])))
      .subscribe((photos) => this.photoOf.set(photoMap(photos)));
  }

  private load(id: string): void {
    (this.isGuest() ? this.api.publicPlan(id) : this.api.plan(id)).subscribe({
      next: (plan) => {
        this.plan.set(plan);
        // The forecast is asked once per plan, and not by guests (it needs a session). A plain field, not the plan
        // signal: the effect that loads the plan must not depend on it
        if (this.forecastOf !== plan.id && !this.isGuest() && !ENDED.includes(plan.status)) {
          this.forecastOf = plan.id;
          this.api.weather(plan.id).subscribe((forecast) => this.forecast.set(forecast));
          this.reputationApi
            .of(plan.organizerId)
            .pipe(catchError(() => of(null)))
            .subscribe((reputation) => {
              this.organizerReputation.set(reputation?.score ?? null);
              this.organizerLevel.set(reputation?.level ?? null);
              this.organizerTrusted.set(reputation?.trustedOrganizer === true);
            });
          // Only the organizer sees who is free nearby (HU-035)
          if (plan.organizerId === this.session.userId()) {
            this.api
              .freePeople(plan.id)
              .pipe(catchError(() => of([])))
              .subscribe((people) => this.freePeople.set(people));
          }
        }
      },
      error: () => this.notFound.set(true),
    });
  }
}
