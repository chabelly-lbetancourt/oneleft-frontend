import { HttpErrorResponse } from '@angular/common/http';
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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta } from '@angular/platform-browser';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { catchError, map, Observable, of, Subject, switchMap } from 'rxjs';
import { CardSkeleton } from '@components/card-skeleton/card-skeleton';
import { IconTile } from '@components/icon-tile/icon-tile';
import { TrustedLinksApi } from '@core/api/trusted-links-api';
import { Language } from '@core/i18n/language';
import { AuthLayout } from '@layout/auth-layout/auth-layout';
import { osmMapUrl } from '@shared/geo/directions';
import { activityKey, activityOf } from '@shared/model/activities';
import { TrustedPlan } from '@shared/model/trusted-link';

/** unavailable: the link shows nothing, whatever the reason; error: the plan could not be asked for */
type PageState = 'loading' | 'ready' | 'unavailable' | 'error';

type Loaded = TrustedPlan | Exclude<PageState, 'loading' | 'ready'>;

const NOT_FOUND = 404;

/** No search engine keeps the page, and no request that leaves it says where it came from (the address is a secret) */
const PRIVATE_PAGE_TAGS = [
  { name: 'robots', content: 'noindex, nofollow' },
  { name: 'referrer', content: 'no-referrer' },
];

/**
 * A plan as the trusted contact of someone who goes to it sees it (HU-034), from a secret link and without an
 * account: what, when, exactly where, who organizes it and who shared it. Read only, and nothing about the person who
 * opens it is asked for. A link that never existed, expired or was revoked gives the same single message. The secret
 * stays in the address: it is not stored, not logged and not sent to any other site.
 */
@Component({
  selector: 'app-trusted-plan',
  imports: [AuthLayout, Button, CardSkeleton, IconTile, TranslocoPipe],
  templateUrl: './trusted-plan.html',
  styleUrl: './trusted-plan.scss',
})
export class TrustedPlanPage {
  private readonly api = inject(TrustedLinksApi);
  private readonly language = inject(Language);

  /** The secret of the link, from the route (withComponentInputBinding) */
  readonly token = input.required<string>();

  protected readonly state = signal<PageState>('loading');
  protected readonly plan = signal<TrustedPlan | null>(null);
  protected readonly view = computed(() => {
    const plan = this.plan();
    if (!plan) {
      return null;
    }
    const format = new Intl.DateTimeFormat(this.language.locale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      // Whoever opens the link may be in another time zone than the plan: the times say which one they are in
      timeZoneName: 'short',
    });
    const activity = activityOf(plan.activity);
    return {
      ...plan,
      icon: activity.icon,
      tone: activity.tone,
      activityKey: activityKey(activity.code),
      starts: format.format(new Date(plan.startsAt)),
      ends: format.format(new Date(plan.endsAt)),
      expires: format.format(new Date(plan.expiresAt)),
      cancelled: plan.status === 'CANCELLED',
      mapUrl: osmMapUrl(plan.meetingPoint),
    };
  });

  /** Links to read: only the answer for the last one is shown */
  private readonly loads = new Subject<string>();

  constructor() {
    const meta = inject(Meta);
    const tags = PRIVATE_PAGE_TAGS.map((tag) => meta.addTag(tag));
    inject(DestroyRef).onDestroy(() => tags.forEach((tag) => tag && meta.removeTagElement(tag)));
    this.loads
      .pipe(
        switchMap((token) => this.read(token)),
        takeUntilDestroyed(),
      )
      .subscribe((loaded) => {
        const plan = typeof loaded === 'string' ? null : loaded;
        this.plan.set(plan);
        this.state.set(typeof loaded === 'string' ? loaded : 'ready');
      });
    effect(() => {
      const token = this.token();
      untracked(() => this.load(token));
    });
  }

  protected retry(): void {
    this.load(this.token());
  }

  private load(token: string): void {
    this.state.set('loading');
    this.loads.next(token);
  }

  /** A 404 never says why (the service answers the same for every reason); anything else can be tried again. */
  private read(token: string): Observable<Loaded> {
    return this.api.plan(token).pipe(
      map((plan): Loaded => (plan?.meetingPoint ? plan : 'unavailable')),
      catchError((error: unknown) =>
        of<Loaded>(
          error instanceof HttpErrorResponse && error.status === NOT_FOUND
            ? 'unavailable'
            : 'error',
        ),
      ),
    );
  }
}
