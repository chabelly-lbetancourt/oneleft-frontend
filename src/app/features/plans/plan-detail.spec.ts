import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { FakeSession } from '@testing/fake-session';
import { translocoTesting } from '@testing/transloco-testing';
import { PhotosApi } from '@core/api/photos-api';
import { SocialApi } from '@core/api/social-api';
import { PlansApi } from '@core/api/plans-api';
import { MemoriesApi } from '@core/api/memories-api';
import { TrustedLinksApi } from '@core/api/trusted-links-api';
import { ReputationApi } from '@core/api/reputation-api';
import { PersonPhoto } from '@shared/model/photo';
import { HiddenPlan } from '@shared/model/social';
import { PlanKudos, Reputation } from '@shared/model/reputation';
import { Session } from '@core/auth/session';
import { UserEvents } from '@core/realtime/user-events';
import {
  CheckIn,
  Forecast,
  FreePerson,
  Plan,
  PlanArrivalNotice,
  PlanCancelledNotice,
  PlanJoinedNotice,
  PlanLeftNotice,
} from '@shared/model/published-plan';
import { UsersApi } from '@core/api/users-api';
import { PlanDetail } from './plan-detail';
import { NativePlatform } from '@core/platform';
import { DevicePush } from '@core/push/device-push';

const PLAN: Plan = {
  id: 'plan-1',
  organizerId: 'org',
  organizerName: 'Ana Test',
  activity: 'PADEL',
  title: 'Partido de pádel, falta uno',
  description: 'Pista cubierta',
  meetingPoint: { name: 'Pistas del polideportivo', latitude: 40.391, longitude: -3.629 },
  startsAt: new Date(Date.now() + 90 * 60_000).toISOString(),
  spots: 2,
  occupied: 0,
  freeSpots: 2,
  level: 'INTERMEDIATE',
  status: 'OPEN',
  publishedAt: new Date().toISOString(),
  participants: [],
  waitlist: [],
};

const LUCIA = { userId: 'lucia', name: 'Lucía Martín', joinedAt: new Date().toISOString() };
/** Nobody has a photo unless a test gives one (HU-020) */
const photosApi = { photosOf: vi.fn((): Observable<PersonPhoto[]> => of([])) };
const socialApi = {
  hiddenPlan: vi.fn((planId: string): Observable<HiddenPlan> => of({ planId, hidden: false })),
  hidePlan: vi.fn((): Observable<void> => of(undefined)),
  showPlan: vi.fn((): Observable<void> => of(undefined)),
};

describe('PlanDetail', () => {
  let fixture: ComponentFixture<PlanDetail>;
  let session: FakeSession;
  let notices: Subject<PlanJoinedNotice>;
  let left: Subject<PlanLeftNotice>;
  let cancelled: Subject<PlanCancelledNotice>;
  let arrivals: Subject<PlanArrivalNotice>;
  const api = {
    plan: vi.fn(),
    publicPlan: vi.fn(),
    shareUrl: vi.fn((id: string) => `http://localhost:8080/share/plans/${id}`),
    weather: vi.fn((): Observable<Forecast | null> => of(null)),
    freePeople: vi.fn((): Observable<FreePerson[]> => of([])),
    announceArrival: vi.fn(),
    clearArrival: vi.fn(),
    checkIn: vi.fn(),
    checkIns: vi.fn((): Observable<CheckIn[]> => of([])),
    join: vi.fn(),
    leave: vi.fn(),
    cancel: vi.fn(),
    joinWaitlist: vi.fn(),
    leaveWaitlist: vi.fn(),
    bringMaterial: vi.fn(),
  };
  const reputationApi = {
    of: vi.fn((userId: string): Observable<Reputation> => of({ userId, score: 35 })),
    planKudos: vi.fn((): Observable<PlanKudos> =>
      of({
        open: true,
        until: '2026-10-25T12:00:00Z',
        people: [{ userId: 'lucia', organizer: false, given: null }],
      }),
    ),
    giveKudos: vi.fn((): Observable<unknown> => of({})),
  };
  const element = () => fixture.nativeElement as HTMLElement;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const usersApi = { demographics: vi.fn() };
  /** An empty album unless a test says otherwise (HU-052) */
  const memoriesApi = {
    page: vi.fn((): Observable<unknown> => of({ items: [], page: 0, size: 20, total: 0 })),
  };

  /** No links for a trusted contact unless a test says otherwise (HU-034) */
  const trustedLinksApi = { mine: vi.fn((): Observable<unknown> => of([])) };

  const create = async (plan: unknown, published?: string, me = 'me') => {
    api.plan.mockReturnValue(plan instanceof Error ? throwError(() => plan) : of(plan));
    session.signIn('Me', me);
    fixture = TestBed.createComponent(PlanDetail);
    fixture.componentRef.setInput('id', 'plan-1');
    if (published) {
      fixture.componentRef.setInput('published', published);
    }
    await render();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // No forecast nor free people unless a test gives them (HU-026, HU-035)
    usersApi.demographics.mockReturnValue(of(null));
    api.weather.mockReturnValue(of(null));
    api.freePeople.mockReturnValue(of([]));
    api.checkIns.mockReturnValue(of([]));
    session = new FakeSession();
    notices = new Subject();
    left = new Subject();
    cancelled = new Subject();
    arrivals = new Subject();
    TestBed.configureTestingModule({
      imports: [PlanDetail, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PlansApi, useValue: api },
        { provide: UsersApi, useValue: usersApi },
        { provide: PhotosApi, useValue: photosApi },
        { provide: SocialApi, useValue: socialApi },
        { provide: ReputationApi, useValue: reputationApi },
        { provide: MemoriesApi, useValue: memoriesApi },
        { provide: TrustedLinksApi, useValue: trustedLinksApi },
        { provide: Session, useValue: session },
        {
          provide: UserEvents,
          useValue: {
            joined$: notices.asObservable(),
            left$: left.asObservable(),
            spotFreed$: EMPTY,
            requestDecided$: EMPTY,
            cancelled$: cancelled.asObservable(),
            arrival$: arrivals.asObservable(),
            checkIn$: EMPTY,
          },
        },
      ],
    });
  });

  describe('audience (HU-070)', () => {
    const forWomen = { ...PLAN, audience: { gender: 'WOMAN', minAge: 25, maxAge: 40 } };
    const demographics = (birthYearsAgo: number, gender: string) => ({
      birthDate: `${new Date().getFullYear() - birthYearsAgo}-01-01`,
      gender,
      ageBand: { from: 25, to: 29, label: '' },
      changesLeft: 2,
    });

    it('should say for whom the plan is', async () => {
      await create(forWomen);
      expect(element().querySelector('.plan-card__audience')!.textContent).toContain(
        'Solo mujeres',
      );
    });

    it('should offer to join when I fit', async () => {
      usersApi.demographics.mockReturnValue(of(demographics(32, 'WOMAN')));
      await create(forWomen);
      expect(element().querySelector('.join-button')).not.toBeNull();
      expect(element().querySelector('.audience-mismatch')).toBeNull();
    });

    it('should not offer to join when I do not fit, and say why', async () => {
      usersApi.demographics.mockReturnValue(of(demographics(32, 'MAN')));
      await create(forWomen);
      expect(element().querySelector('.join-button')).toBeNull();
      expect(element().querySelector('.audience-mismatch')).not.toBeNull();
    });

    it('should lead to the profile when my date of birth and gender are not set', async () => {
      await create(forWomen);
      expect(element().querySelector('.audience-missing a')!.getAttribute('href')).toBe('/profile');
      expect(element().querySelector('.join-button')).not.toBeNull();
    });
  });

  it('should show the plan with its time, place and spots', async () => {
    await create(PLAN, '1');
    const card = element().querySelector('.plan-card')!;
    expect(api.plan).toHaveBeenCalledWith('plan-1');
    expect(card.textContent).toContain('Partido de pádel, falta uno');
    expect(card.textContent).toContain('Pádel');
    expect(card.textContent).toContain('Faltan 2');
    expect(card.textContent).toContain('Intermedio');
    expect(card.textContent).toContain('Organiza Ana Test');
    expect(element().querySelector('.plan-time')?.textContent).toMatch(/en 1 h (29|30) min/);
    expect(card.querySelector('a')?.getAttribute('href')).toContain('mlat=40.391');
    expect(element().querySelector('.published-message')).not.toBeNull();
    expect(element().querySelector('.participants')?.textContent).toContain(
      'Aún no se ha apuntado nadie',
    );
  });

  it('should accept any level and a single free spot', async () => {
    await create({ ...PLAN, level: null, freeSpots: 1, description: null });
    expect(element().textContent).toContain('Cualquier nivel');
    expect(element().textContent).toContain('Falta 1');
    expect(element().querySelector('.published-message')).toBeNull();
  });

  it('should join the plan and show that I am in', async () => {
    await create(PLAN);
    api.join.mockReturnValue(
      of({
        ...PLAN,
        occupied: 1,
        freeSpots: 1,
        participants: [{ ...LUCIA, userId: 'me', name: 'Me' }],
      }),
    );

    (element().querySelector('.join-button button') as HTMLButtonElement).click();
    await render();

    expect(api.join).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.join-button')).toBeNull();
    expect(element().querySelector('.joined-message')?.textContent).toContain('¡Estás dentro!');
    expect(element().querySelector('.participant')?.textContent).toContain('(tú)');
    // The web keeps its Web Push option in the notice settings: nothing to ask here
    expect(element().querySelector('app-device-push-prompt')).toBeNull();
  });

  describe('in the Android app (frontend#55)', () => {
    const devicePush = {
      undecided: signal(true),
      refresh: vi.fn(async () => 'off'),
      enable: vi.fn(async () => 'on'),
      decline: vi.fn(),
    };
    const prompt = () => element().querySelector('app-device-push-prompt');

    beforeEach(() => {
      devicePush.undecided.set(true);
      TestBed.overrideProvider(DevicePush, { useValue: devicePush });
      vi.spyOn(TestBed.inject(NativePlatform), 'isNative').mockReturnValue(true);
    });

    it('should offer the notices with the app closed right after publishing', async () => {
      await create(PLAN, '1');
      expect(prompt()?.textContent).toContain('¿Te avisamos aunque cierres OneLeft?');
      expect(devicePush.refresh).toHaveBeenCalled();
    });

    it('should not offer them when just opening a plan', async () => {
      await create(PLAN);
      expect(prompt()).toBeNull();
    });

    it('should offer them after joining the plan', async () => {
      await create(PLAN);
      api.join.mockReturnValue(
        of({ ...PLAN, participants: [{ ...LUCIA, userId: 'me', name: 'Me' }] }),
      );
      element().querySelector<HTMLButtonElement>('.join-button button')!.click();
      await render();
      expect(prompt()).not.toBeNull();
    });

    it('should offer them after joining the waiting list, where a spot may come', async () => {
      const full = {
        ...PLAN,
        spots: 1,
        occupied: 1,
        freeSpots: 0,
        status: 'FULL',
        participants: [LUCIA],
      };
      await create(full);
      api.joinWaitlist.mockReturnValue(
        of({ ...full, waitlist: [{ userId: 'me', name: 'Me', joinedAt: '' }] }),
      );
      element().querySelector<HTMLButtonElement>('.waitlist-join button')!.click();
      await render();
      expect(prompt()).not.toBeNull();
    });
  });

  it('should explain why joining failed and show the current state', async () => {
    await create(PLAN);
    api.join.mockReturnValue(throwError(() => ({ error: { code: 'plan.full' } })));
    api.plan.mockReturnValue(
      of({
        ...PLAN,
        status: 'FULL',
        occupied: 2,
        freeSpots: 0,
        participants: [LUCIA, { ...LUCIA, userId: 'diego', name: 'Diego' }],
      }),
    );

    (element().querySelector('.join-button button') as HTMLButtonElement).click();
    await render();

    expect(element().querySelector('.join-error')?.textContent).toContain(
      'alguien ha ocupado la última plaza',
    );
    expect(element().querySelector('.full-tag')?.textContent).toContain('Completo');
    expect(element().querySelectorAll('.participant').length).toBe(2);
    expect(element().querySelector('.participant')?.textContent).toContain('Lucía Martín');
  });

  it('should tell apart my plans, plans I joined and closed plans', async () => {
    await create(PLAN, undefined, 'org');
    expect(element().querySelector('.organizer-hint')).not.toBeNull();
    expect(element().querySelector('.join-button')).toBeNull();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PlanDetail, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PlansApi, useValue: api },
        { provide: PhotosApi, useValue: photosApi },
        { provide: SocialApi, useValue: socialApi },
        { provide: ReputationApi, useValue: reputationApi },
        { provide: MemoriesApi, useValue: memoriesApi },
        { provide: TrustedLinksApi, useValue: trustedLinksApi },
        { provide: Session, useValue: session },
        {
          provide: UserEvents,
          useValue: {
            joined$: notices.asObservable(),
            left$: left.asObservable(),
            spotFreed$: EMPTY,
            requestDecided$: EMPTY,
            cancelled$: EMPTY,
            arrival$: EMPTY,
            checkIn$: EMPTY,
          },
        },
      ],
    });
    await create({ ...PLAN, participants: [{ ...LUCIA, userId: 'me' }] });
    expect(element().querySelector('.joined-message')?.textContent).toContain('Estás apuntado');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PlanDetail, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PlansApi, useValue: api },
        { provide: PhotosApi, useValue: photosApi },
        { provide: SocialApi, useValue: socialApi },
        { provide: ReputationApi, useValue: reputationApi },
        { provide: MemoriesApi, useValue: memoriesApi },
        { provide: TrustedLinksApi, useValue: trustedLinksApi },
        { provide: Session, useValue: session },
        {
          provide: UserEvents,
          useValue: {
            joined$: notices.asObservable(),
            left$: left.asObservable(),
            spotFreed$: EMPTY,
            requestDecided$: EMPTY,
            cancelled$: EMPTY,
            arrival$: EMPTY,
            checkIn$: EMPTY,
          },
        },
      ],
    });
    await create({ ...PLAN, startsAt: new Date(Date.now() - 60_000).toISOString() });
    expect(element().textContent).toContain('ya no admite gente');
  });

  it('should show that a plan has started or finished and offer nothing (HU-007)', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    await create({
      ...PLAN,
      startsAt: past,
      status: 'IN_PROGRESS',
      participants: [{ ...LUCIA, userId: 'me' }],
    });
    expect(element().querySelector('.plan-state')?.textContent).toContain('En curso');
    expect(element().querySelector('.ended-hint')?.textContent).toContain('Ya ha empezado');
    expect(element().querySelector('.plan-time')?.textContent).toContain('· ya ha empezado');
    expect(element().querySelector('.leave-button')).toBeNull();
    expect(element().querySelector('.join-button')).toBeNull();

    const component = fixture.componentInstance as unknown as {
      plan: { set: (plan: unknown) => void };
    };
    component.plan.set({ ...PLAN, startsAt: past, status: 'FINISHED' });
    fixture.detectChanges();
    expect(element().querySelector('.plan-state')?.textContent).toContain('Terminado');
    expect(element().querySelector('.ended-hint')?.textContent).toContain('ya terminó');
    // The time line follows the status, not only the clock
    expect(element().querySelector('.plan-time')?.textContent).toContain('· ya terminó');
    expect(element().querySelector('.plan-time')?.textContent).not.toContain('ya ha empezado');

    component.plan.set({ ...PLAN, startsAt: past, status: 'CANCELLED' });
    fixture.detectChanges();
    expect(element().querySelector('.ended-hint')?.textContent).toContain('se canceló');
    expect(element().querySelector('.plan-time')?.textContent).not.toContain('·');
  });

  describe('cancelling my plan', () => {
    const click = async (selector: string) => {
      element().querySelector<HTMLButtonElement>(`${selector} button`)!.click();
      await render();
    };
    const startingIn = (minutes: number) => ({
      ...PLAN,
      startsAt: new Date(Date.now() + minutes * 60_000).toISOString(),
    });
    const problem = (status: number, code: string) =>
      throwError(() => new HttpErrorResponse({ status, error: { code } }));

    it('should offer it only to the organizer of a plan that has not started nor been cancelled', async () => {
      await create(PLAN, undefined, 'org');
      expect(element().querySelector('.cancel-plan')?.textContent).toContain('Cancelar plan');

      await create(PLAN);
      expect(element().querySelector('.cancel-plan')).toBeNull();
      await create({ ...PLAN, participants: [{ ...LUCIA, userId: 'me' }] });
      expect(element().querySelector('.cancel-plan')).toBeNull();
      await create(startingIn(-1), undefined, 'org');
      expect(element().querySelector('.cancel-plan')).toBeNull();
      await create({ ...PLAN, status: 'CANCELLED' }, undefined, 'org');
      expect(element().querySelector('.cancel-plan')).toBeNull();
    });

    it('should cancel the plan, show it cancelled and announce it in the live region', async () => {
      await create(PLAN, undefined, 'org');
      api.cancel.mockReturnValue(of(undefined));
      api.plan.mockReturnValue(of({ ...PLAN, status: 'CANCELLED' }));

      await click('.cancel-plan');
      await click('.cancel-yes');

      expect(api.cancel).toHaveBeenCalledWith('plan-1');
      expect(api.plan).toHaveBeenCalledTimes(2);
      expect(element().querySelector('.plan-state')?.textContent).toContain('Cancelado');
      expect(element().querySelector('.cancel-status')?.textContent).toContain(
        'Has cancelado el plan',
      );
      expect(element().querySelector('.ended-hint')?.textContent).toContain(
        'Cancelaste este plan.',
      );
      expect(element().querySelector('.cancel-plan')).toBeNull();
      expect(element().querySelector('.cancel-confirm')).toBeNull();
      expect(document.activeElement).toBe(element().querySelector('.cancel-status'));
    });

    it('should show the plan cancelled at once, even before it is read again', async () => {
      await create(PLAN, undefined, 'org');
      api.cancel.mockReturnValue(of(undefined));
      api.plan.mockReturnValue(new Subject());

      await click('.cancel-plan');
      await click('.cancel-yes');

      expect(element().querySelector('.plan-state')?.textContent).toContain('Cancelado');
    });

    it('should show the plan as it is when it could not be cancelled', async () => {
      await create(PLAN, undefined, 'org');
      api.cancel.mockReturnValue(problem(409, 'plan.started'));
      api.plan.mockReturnValue(of({ ...PLAN, status: 'IN_PROGRESS' }));

      await click('.cancel-plan');
      await click('.cancel-yes');

      expect(element().querySelector('.cancel-error')?.textContent).toContain(
        'El plan ya ha empezado.',
      );
      expect(element().querySelector('.plan-state')?.textContent).toContain('En curso');
      expect(element().querySelector('.cancel-plan')).toBeNull();
    });
  });

  it('should say who cancelled the plan when its notice arrives', async () => {
    const notice = { planId: 'plan-1', title: PLAN.title, placeName: 'Pistas', startsAt: '' };
    // A minimum that was reached: without the notice, nothing says why it was cancelled
    const minimum = { participants: 1, deadline: PLAN.startsAt, confirmed: true };
    await create({ ...PLAN, minimum, participants: [{ ...LUCIA, userId: 'me' }] });
    api.plan.mockReturnValue(of({ ...PLAN, minimum, status: 'CANCELLED' }));

    cancelled.next({ ...notice, startsAt: PLAN.startsAt, reason: 'ORGANIZER' });
    await render();
    expect(element().querySelector('.ended-hint')?.textContent).toContain(
      'Quien lo organizaba lo ha cancelado.',
    );

    cancelled.next({ ...notice, startsAt: PLAN.startsAt, reason: 'SOMETHING_NEW' });
    await render();
    expect(element().querySelector('.ended-hint')?.textContent).toContain('Este plan se canceló.');

    await create({ ...PLAN, minimum, status: 'CANCELLED' });
    expect(element().querySelector('.ended-hint')?.textContent).toContain('Este plan se canceló.');
  });

  it('should reload the plan when someone joins it', async () => {
    await create(PLAN, undefined, 'org');
    api.plan.mockReturnValue(of({ ...PLAN, occupied: 1, freeSpots: 1, participants: [LUCIA] }));

    notices.next({
      planId: 'other',
      title: 'Otro',
      participantName: 'Diego',
      freeSpots: 1,
      full: false,
    });
    notices.next({
      planId: 'plan-1',
      title: PLAN.title,
      participantName: 'Lucía',
      freeSpots: 1,
      full: false,
    });
    await render();

    expect(api.plan).toHaveBeenCalledTimes(2);
    expect(element().querySelector('.participant')?.textContent).toContain('Lucía Martín');
  });

  it('should leave the plan after confirming and hand the spot over', async () => {
    await create({
      ...PLAN,
      occupied: 1,
      freeSpots: 1,
      participants: [{ ...LUCIA, userId: 'me' }],
    });
    api.leave.mockReturnValue(of({ ...PLAN }));

    element().querySelector<HTMLButtonElement>('.leave-button button')!.click();
    await render();
    expect(element().querySelector('.leave-confirm')?.textContent).toContain('Tu plaza pasará');
    element().querySelector<HTMLButtonElement>('.leave-cancel button')!.click();
    await render();
    expect(element().querySelector('.leave-confirm')).toBeNull();

    element().querySelector<HTMLButtonElement>('.leave-button button')!.click();
    await render();
    element().querySelector<HTMLButtonElement>('.leave-yes button')!.click();
    await render();

    expect(api.leave).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.left-message')?.textContent).toContain('Has salido del plan');
    expect(element().querySelector('.join-button')).not.toBeNull();
  });

  it('should wait for a spot of a full plan, show the position and leave the list', async () => {
    const full = {
      ...PLAN,
      spots: 1,
      occupied: 1,
      freeSpots: 0,
      status: 'FULL',
      participants: [LUCIA],
    };
    await create(full);
    expect(element().querySelector('.full-tag')).not.toBeNull();
    const diego = { userId: 'diego', name: 'Diego', joinedAt: '' };
    api.joinWaitlist.mockReturnValue(
      of({ ...full, waitlist: [diego, { userId: 'me', name: 'Me', joinedAt: '' }] }),
    );

    element().querySelector<HTMLButtonElement>('.waitlist-join button')!.click();
    await render();

    expect(api.joinWaitlist).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.waiting-message')?.textContent).toContain('posición 2');
    expect(element().querySelector('.waitlist-count')?.textContent).toContain(
      '2 en lista de espera',
    );

    api.leaveWaitlist.mockReturnValue(of({ ...full, waitlist: [diego] }));
    element().querySelector<HTMLButtonElement>('.waitlist-leave button')!.click();
    await render();
    expect(api.leaveWaitlist).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.waitlist-join')).not.toBeNull();
  });

  it('should explain why the waiting list failed and reload the plan', async () => {
    const full = {
      ...PLAN,
      spots: 1,
      occupied: 1,
      freeSpots: 0,
      status: 'FULL',
      participants: [LUCIA],
    };
    await create(full);
    api.joinWaitlist.mockReturnValue(throwError(() => ({ error: { code: 'plan.waitlistFull' } })));

    element().querySelector<HTMLButtonElement>('.waitlist-join button')!.click();
    await render();

    expect(element().querySelector('.join-error')?.textContent).toContain(
      'La lista de espera está completa',
    );
    expect(api.plan).toHaveBeenCalledTimes(2);
  });

  it('should close full plans that have already started and reload when someone leaves', async () => {
    const started = {
      ...PLAN,
      spots: 1,
      occupied: 1,
      freeSpots: 0,
      status: 'FULL',
      startsAt: new Date(Date.now() - 60_000).toISOString(),
    };
    await create(started);
    expect(element().querySelector('.waitlist-join')).toBeNull();

    left.next({
      planId: 'plan-1',
      title: 'Pádel',
      participantName: 'Lucía',
      promotedName: null,
      freeSpots: 1,
      full: false,
    });
    left.next({
      planId: 'other',
      title: 'Cine',
      participantName: 'Diego',
      promotedName: null,
      freeSpots: 1,
      full: false,
    });
    expect(api.plan).toHaveBeenCalledTimes(2);
  });

  it('should show a shared plan without a session and send the guest to sign in', async () => {
    api.publicPlan.mockReturnValue(
      of({
        ...PLAN,
        organizerId: '',
        organizerName: '',
        occupied: 1,
        freeSpots: 1,
        participants: [],
      }),
    );
    fixture = TestBed.createComponent(PlanDetail);
    fixture.componentRef.setInput('id', 'plan-1');
    await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    expect(api.publicPlan).toHaveBeenCalledWith('plan-1');
    expect(api.plan).not.toHaveBeenCalled();
    const card = element().querySelector('.plan-card')!;
    expect(card.textContent).not.toContain('Organiza');
    expect(card.textContent).toContain('1 de 2 plazas ocupadas');
    expect(element().querySelector('.participants')?.textContent).not.toContain(
      'Aún no se ha apuntado nadie',
    );

    element().querySelector<HTMLButtonElement>('.guest-join button')!.click();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/plans/plan-1' },
    });
  });

  it('should send guests to sign in from the waiting list of a full plan', async () => {
    api.publicPlan.mockReturnValue(
      of({ ...PLAN, occupied: 2, freeSpots: 0, status: 'FULL', participants: [] }),
    );
    fixture = TestBed.createComponent(PlanDetail);
    fixture.componentRef.setInput('id', 'plan-1');
    await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(element().querySelector('.full-tag')).not.toBeNull();

    element().querySelector<HTMLButtonElement>('.waitlist-join button')!.click();
    expect(api.joinWaitlist).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/plans/plan-1' },
    });
  });

  it('should offer kudos to the group of a plan that ended (HU-060)', async () => {
    const past = new Date(Date.now() - 3 * 3600_000).toISOString();
    await create(
      { ...PLAN, startsAt: past, status: 'FINISHED', participants: [LUCIA] },
      undefined,
      'org',
    );

    expect(reputationApi.planKudos).toHaveBeenCalledWith('plan-1');
    const panel = element().querySelector('app-plan-kudos');
    expect(panel?.textContent).toContain('Da kudos a tu grupo');
    expect(panel?.querySelector('.kudos-person__name')?.textContent).toContain('Lucía Martín');

    reputationApi.planKudos.mockClear();
    await create(PLAN, undefined, 'org');
    expect(element().querySelector('app-plan-kudos')).toBeNull();
    expect(reputationApi.planKudos).not.toHaveBeenCalled();

    // A cancelled plan never has kudos: they are not even asked for (#143)
    await create(
      { ...PLAN, startsAt: past, status: 'CANCELLED', participants: [LUCIA] },
      undefined,
      'org',
    );
    expect(element().querySelector('app-plan-kudos')).toBeNull();
    expect(reputationApi.planKudos).not.toHaveBeenCalled();
  });

  it('should open the chat of the plan for its organizer and participants only (HU-008)', async () => {
    await create(PLAN, undefined, 'org');
    const button = element().querySelector('.chat-button');
    expect(button?.textContent).toContain('Chat del plan');

    const past = new Date(Date.now() - 60_000).toISOString();
    await create({
      ...PLAN,
      startsAt: past,
      status: 'FINISHED',
      participants: [{ ...LUCIA, userId: 'me' }],
    });
    expect(element().querySelector('.chat-button')).not.toBeNull();

    await create(PLAN);
    expect(element().querySelector('.chat-button')).toBeNull();
  });

  it('should let the organizer and the participants keep the plan out of their activity (HU-059)', async () => {
    await create(PLAN, undefined, 'org');
    expect(socialApi.hiddenPlan).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('app-activity-visibility')?.textContent).toContain(
      'Mostrar en mi actividad',
    );

    await create(PLAN);
    expect(element().querySelector('app-activity-visibility')).toBeNull();
  });

  it('should offer the check-in to the group around the start of the plan only (HU-025)', async () => {
    const soon = new Date(Date.now() + 10 * 60_000).toISOString();
    await create({ ...PLAN, startsAt: soon }, undefined, 'org');
    expect(element().querySelector('app-plan-check-in .check-in__button')?.textContent).toContain(
      'He llegado',
    );
    expect(api.checkIns).toHaveBeenCalledWith('plan-1');

    await create({ ...PLAN, startsAt: soon });
    expect(element().querySelector('app-plan-check-in')).toBeNull();

    await create(PLAN, undefined, 'org');
    expect(element().querySelector('.check-in')).toBeNull();
  });

  it('should open the page of the other people of the plan to follow them (HU-047)', async () => {
    await create({ ...PLAN, participants: [LUCIA] });
    expect(element().querySelector('.organizer-link')?.getAttribute('href')).toBe('/people/org');
    expect(element().querySelector('.participant__link')?.getAttribute('href')).toBe(
      '/people/lucia',
    );

    await create({ ...PLAN, participants: [LUCIA] }, undefined, 'org');
    expect(element().querySelector('.organizer-link')).toBeNull();
    expect(element().querySelector('.participant__link')).not.toBeNull();

    await create({ ...PLAN, participants: [{ ...LUCIA, userId: 'me' }] });
    expect(element().querySelector('.participant__link')).toBeNull();
  });

  it('should show the reputation of the organizer to signed-in people (HU-009)', async () => {
    await create(PLAN);
    expect(reputationApi.of).toHaveBeenCalledWith('org');
    expect(element().querySelector('.organizer-reputation')?.textContent).toContain('35');
    // Without a level from the service, the score alone; with it, the level next to it (HU-062)
    expect(element().querySelector('.reputation-badge__level')).toBeNull();

    reputationApi.of.mockReturnValueOnce(
      of({ userId: 'org', score: 1500, level: 'LEGEND', nextLevelAt: null }),
    );
    await create({ ...PLAN, id: 'plan-3' });
    expect(element().querySelector('.organizer-reputation')?.textContent).toContain('👑 Leyenda');
    // Nor the seal of trusted organizer while the service does not give it (HU-063)
    expect(element().querySelector('.reputation-badge__trusted')).toBeNull();

    reputationApi.of.mockReturnValueOnce(
      of({ userId: 'org', score: 600, level: 'NEIGHBOURHOOD_REFERENCE', trustedOrganizer: true }),
    );
    await create({ ...PLAN, id: 'plan-4' });
    expect(element().querySelector('.organizer-reputation')?.textContent).toContain(
      'Organizador de confianza',
    );

    reputationApi.of.mockReturnValueOnce(throwError(() => new Error('down')));
    await create({ ...PLAN, id: 'plan-2' });
    expect(element().querySelector('.organizer-reputation')).toBeNull();
  });

  it('should share the plan with the Android share sheet inside the app', async () => {
    await create(PLAN);
    const platform = TestBed.inject(NativePlatform);
    vi.spyOn(platform, 'isNative').mockReturnValue(true);
    const share = vi.spyOn(platform, 'share').mockResolvedValue();

    element().querySelector<HTMLButtonElement>('.share-button button')!.click();
    await render();
    expect(share).toHaveBeenCalledWith({
      title: 'Partido de pádel, falta uno',
      text: expect.stringMatching(/^Pádel a las \d{2}:\d{2} · Faltan 2\. ¿Te apuntas\?$/),
      url: 'http://localhost:8080/share/plans/plan-1',
    });
    expect(element().querySelector('.copied-message')).toBeNull();
  });

  it('should share the plan with the native sheet or copy the link', async () => {
    await create(PLAN);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });

    element().querySelector<HTMLButtonElement>('.share-button button')!.click();
    await render();
    expect(share).toHaveBeenCalledWith({
      title: 'Partido de pádel, falta uno',
      text: expect.stringMatching(/^Pádel a las \d{2}:\d{2} · Faltan 2\. ¿Te apuntas\?$/),
      url: 'http://localhost:8080/share/plans/plan-1',
    });

    share.mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    element().querySelector<HTMLButtonElement>('.share-button button')!.click();
    await render();
    expect(element().querySelector('.copied-message')).toBeNull();

    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    element().querySelector<HTMLButtonElement>('.share-button button')!.click();
    await render();
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('http://localhost:8080/share/plans/plan-1'),
    );
    expect(element().querySelector('.copied-message')?.textContent).toContain('Enlace copiado');
  });

  it('should not invite anyone to a plan that has already started', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    await create({ ...PLAN, startsAt: past, status: 'FINISHED' });
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const shareAndRead = async () => {
      element().querySelector<HTMLButtonElement>('.share-button button')!.click();
      await render();
      return (share.mock.lastCall![0] as { text: string }).text;
    };

    expect(await shareAndRead()).toMatch(/^Pádel a las \d{2}:\d{2} · Terminado$/);

    // Started a moment ago: the service has not marked it as in progress yet
    const component = fixture.componentInstance as unknown as {
      plan: { set: (plan: unknown) => void };
    };
    component.plan.set({ ...PLAN, startsAt: past });
    expect(await shareAndRead()).toMatch(/^Pádel a las \d{2}:\d{2} · En curso$/);

    component.plan.set({ ...PLAN, status: 'CANCELLED' });
    expect(await shareAndRead()).toMatch(/· Cancelado$/);

    TestBed.inject(TranslocoService).setActiveLang('en');
    expect(await shareAndRead()).toMatch(/^Padel at .+ · Cancelled$/);
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });

  it('should offer the calendar to the organizer and the participants of an upcoming plan', async () => {
    await create(PLAN, undefined, 'org');
    expect(element().querySelector('.calendar-button')?.textContent).toContain(
      'Añadir al calendario',
    );

    await create({ ...PLAN, participants: [{ ...LUCIA, userId: 'me' }] });
    expect(element().querySelector('.calendar-button')).not.toBeNull();

    await create(PLAN);
    expect(element().querySelector('.calendar-button')).toBeNull();

    await create({ ...PLAN, status: 'IN_PROGRESS' }, undefined, 'org');
    expect(element().querySelector('.calendar-button')).toBeNull();
  });

  it('should show how to get to the meeting point to the group until the start (HU-042)', async () => {
    await create({ ...PLAN, participants: [{ ...LUCIA, userId: 'me' }] });
    expect(element().querySelector('app-plan-route')?.textContent).toContain('Cómo llegar');

    await create(PLAN, undefined, 'org');
    expect(element().querySelector('app-plan-route')).not.toBeNull();

    await create(PLAN);
    expect(element().querySelector('app-plan-route')).toBeNull();

    await create({ ...PLAN, status: 'FINISHED' }, undefined, 'org');
    expect(element().querySelector('app-plan-route')).toBeNull();
  });

  it('should download the plan as an iCalendar file', async () => {
    await create(PLAN, undefined, 'org');
    const createObjectURL = vi.fn().mockReturnValue('blob:plan');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

    element().querySelector<HTMLButtonElement>('.calendar-button button')!.click();
    await render();

    const file = createObjectURL.mock.calls[0][0] as Blob;
    expect(file.type).toBe('text/calendar;charset=utf-8');
    const ics = await file.text();
    expect(ics).toContain('UID:plan-plan-1@oneleft');
    expect(ics).toContain('SUMMARY:Partido de pádel\\, falta uno');
    expect(ics).toContain('LOCATION:Pistas del polideportivo');
    expect(ics).toContain('URL:http://localhost:8080/share/plans/plan-1');
    expect(click).toHaveBeenCalled();
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'partido-de-padel-falta-uno.ics',
    );
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:plan');
    click.mockRestore();
  });

  it('should open Google Calendar inside the Android app', async () => {
    await create(PLAN, undefined, 'org');
    const platform = TestBed.inject(NativePlatform);
    vi.spyOn(platform, 'isNative').mockReturnValue(true);
    const open = vi.spyOn(platform, 'openBrowser').mockResolvedValue();

    element().querySelector<HTMLButtonElement>('.calendar-button button')!.click();
    await render();

    const url = new URL(open.mock.calls[0][0]);
    expect(url.host).toBe('calendar.google.com');
    expect(url.searchParams.get('text')).toBe('Partido de pádel, falta uno');
    expect(url.searchParams.get('details')).toContain('Ver el plan en OneLeft');
  });

  it('should show the minimum of participants until the deadline and once confirmed (HU-039)', async () => {
    const minimum = { participants: 2, deadline: PLAN.startsAt, confirmed: false };
    await create({ ...PLAN, minimum });
    expect(element().querySelector('.plan-minimum')?.textContent).toMatch(
      /Sale si se apuntan al menos 2 · lo sabrás a las \d{2}:\d{2}/,
    );
    expect(element().querySelector('.plan-minimum--confirmed')).toBeNull();

    await create({ ...PLAN, minimum: { ...minimum, confirmed: true } });
    expect(element().querySelector('.plan-minimum--confirmed')?.textContent).toContain(
      'Confirmado: se llegó al mínimo de 2',
    );

    await create(PLAN);
    expect(element().querySelector('.plan-minimum')).toBeNull();
  });

  it('should explain a cancellation for not reaching the minimum and reload on the notice', async () => {
    await create({
      ...PLAN,
      minimum: { participants: 2, deadline: PLAN.startsAt, confirmed: false },
    });
    api.plan.mockReturnValue(
      of({
        ...PLAN,
        status: 'CANCELLED',
        minimum: { participants: 2, deadline: PLAN.startsAt, confirmed: false },
      }),
    );

    cancelled.next({
      planId: 'other',
      title: 'Otro',
      placeName: 'Pistas',
      startsAt: PLAN.startsAt,
      reason: 'MINIMUM_NOT_REACHED',
    });
    expect(api.plan).toHaveBeenCalledTimes(1);
    cancelled.next({
      planId: 'plan-1',
      title: PLAN.title,
      placeName: 'Pistas',
      startsAt: PLAN.startsAt,
      reason: 'MINIMUM_NOT_REACHED',
    });
    await render();

    expect(api.plan).toHaveBeenCalledTimes(2);
    expect(element().querySelector('.plan-state')?.textContent).toContain('Cancelado');
    expect(element().querySelector('.ended-hint')?.textContent).toContain(
      'no se llegó al mínimo de participantes',
    );
    expect(element().querySelector('.plan-minimum')).toBeNull();
    expect(element().querySelector('.join-button')).toBeNull();
    // Neither «has already started» nor an invitation to join
    expect(element().querySelector('.plan-time')?.textContent).not.toContain('·');
    expect(element().textContent).not.toContain('Aún no se ha apuntado nadie');

    await create({ ...PLAN, status: 'CANCELLED' });
    expect(element().querySelector('.ended-hint')?.textContent).toContain('Este plan se canceló.');
  });

  it('should show the weather of an outdoor plan and highlight likely rain (HU-026)', async () => {
    const forecast = {
      time: PLAN.startsAt,
      temperature: 17.4,
      precipitationProbability: 20,
      windSpeed: 12.6,
      rainLikely: false,
    };
    api.weather.mockReturnValue(of(forecast));
    await create(PLAN);
    expect(api.weather).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.weather')?.textContent).toContain(
      '17 °C · 20 % de lluvia · viento 13 km/h',
    );
    expect(element().querySelector('.weather .pi-sun')).not.toBeNull();
    expect(element().querySelector('.weather__rain')).toBeNull();

    api.weather.mockReturnValue(
      of({ ...forecast, precipitationProbability: 70, rainLikely: true }),
    );
    await create(PLAN);
    expect(element().querySelector('.weather--rain .pi-cloud')).not.toBeNull();
    expect(element().querySelector('.weather__rain')?.textContent).toContain(
      'Es probable que llueva',
    );
  });

  it('should show no weather without a forecast, for guests or for ended plans', async () => {
    await create(PLAN);
    expect(element().querySelector('.weather')).toBeNull();

    api.weather.mockClear();
    await create({ ...PLAN, status: 'FINISHED' });
    expect(api.weather).not.toHaveBeenCalled();
  });

  it('should show the organizer who is free nearby, without names (HU-035)', async () => {
    api.freePeople.mockReturnValue(
      of([
        { distanceMeters: 500, level: null, activities: [] },
        { distanceMeters: 1500, level: 'INTERMEDIATE', activities: ['PADEL', 'TENNIS'] },
      ]),
    );
    await create(PLAN, undefined, 'org');

    expect(api.freePeople).toHaveBeenCalledWith('plan-1');
    const free = element().querySelector('.free-people')!;
    expect(free.textContent).toContain('Gente libre cerca · 2');
    expect(free.textContent).toContain('a 0,5 km · Cualquier nivel');
    expect(free.textContent).toContain('a 1,5 km · Intermedio');
    expect(free.textContent).toContain('También: Pádel, Tenis');
  });

  it('should tell the organizer when nobody is free, and ask nothing for other people', async () => {
    await create(PLAN, undefined, 'org');
    expect(element().querySelector('.free-people')?.textContent).toContain('no hay nadie libre');

    api.freePeople.mockClear();
    await create(PLAN);
    expect(api.freePeople).not.toHaveBeenCalled();
    expect(element().querySelector('.free-people')).toBeNull();
  });

  it('should let the group say how they are getting there and show it (HU-040)', async () => {
    const joined = { ...PLAN, participants: [{ ...LUCIA, userId: 'me', name: 'Me' }] };
    await create(joined);
    expect(element().querySelector('.arrivals')).not.toBeNull();
    expect(element().querySelector('.arrival')).toBeNull();

    const at = new Date().toISOString();
    api.announceArrival.mockReturnValue(
      of({
        ...joined,
        arrivals: [
          { userId: 'org', name: 'Ana Test', status: 'ON_THE_WAY', minutesLate: null, at },
          { userId: 'me', name: 'Me', status: 'LATE', minutesLate: 10, at },
        ],
      }),
    );
    element().querySelector<HTMLButtonElement>('.late-10 button')!.click();
    await render();

    expect(api.announceArrival).toHaveBeenCalledWith('plan-1', 'LATE', 10);
    const items = element().querySelectorAll('.arrival');
    expect(items[0].textContent).toContain('Tú · Llega 10 min tarde');
    expect(items[1].textContent).toContain('Ana Test · De camino');

    api.clearArrival.mockReturnValue(of({ ...joined, arrivals: [] }));
    element().querySelector<HTMLButtonElement>('.clear-arrival button')!.click();
    await render();
    expect(api.clearArrival).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.arrival')).toBeNull();
  });

  it('should offer nothing to people outside the group and reload on a notice of the group', async () => {
    await create(PLAN);
    expect(element().querySelector('.arrivals')).toBeNull();

    await create({ ...PLAN, status: 'IN_PROGRESS' }, undefined, 'org');
    expect(element().querySelector('.arrivals')).toBeNull();

    await create(PLAN, undefined, 'org');
    const before = api.plan.mock.calls.length;
    arrivals.next({
      planId: 'plan-1',
      title: PLAN.title,
      name: 'Lucía',
      status: 'ON_THE_WAY',
      minutesLate: null,
    });
    await render();
    // Every detail still open in this test reloads its plan
    expect(api.plan.mock.calls.length).toBeGreaterThan(before);
  });

  it('should show the plan in English', async () => {
    await create(PLAN);
    TestBed.inject(TranslocoService).setActiveLang('en');
    await render();
    const card = element().querySelector('.plan-card')!;
    expect(card.textContent).toContain('2 spots left');
    expect(card.textContent).toContain('Intermediate');
    expect(card.textContent).toContain('Organized by Ana Test');
    expect(element().querySelector('.plan-time')?.textContent).toMatch(
      /At \d\d:\d\d · in 1 h (29|30) min/,
    );
    expect(element().querySelector('.join-button')?.textContent).toContain("I'm in");
  });

  it('should explain when the plan does not exist', async () => {
    await create(new Error('404'));
    expect(element().querySelector('.plan-error')).not.toBeNull();
  });

  it('should show the photos of the people of the plan, asking once, and the initials of whoever has none', async () => {
    photosApi.photosOf.mockReturnValueOnce(
      of([
        { userId: PLAN.organizerId, url: 'http://storage.test/photos/org/1.webp?view' },
        { userId: 'lucia', url: 'http://storage.test/photos/lucia/1.webp?view' },
      ]),
    );
    await create({
      ...PLAN,
      participants: [LUCIA, { ...LUCIA, userId: 'diego', name: 'Diego Ruiz' }],
    });

    expect(photosApi.photosOf).toHaveBeenCalledExactlyOnceWith([
      PLAN.organizerId,
      'lucia',
      'diego',
    ]);
    const people = element().querySelectorAll('.participant');
    expect(people[0].querySelector('img')?.getAttribute('src')).toContain('/photos/lucia/1.webp');
    expect(people[1].querySelector('img')).toBeNull();
    expect(people[1].querySelector('.p-avatar')?.textContent?.trim()).toBe('DR');
    expect(element().querySelector('.organizer-avatar img')?.getAttribute('src')).toContain(
      '/photos/org/1.webp',
    );
    // The spots of the plan too: organizer and Lucía with their photos, Diego with his initials
    const spots = element().querySelectorAll('app-spot-slots .person-slot');
    expect([...spots].map((spot) => spot.querySelector('img') !== null)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('should let everyone but the organizer report the plan (HU-033)', async () => {
    await create(PLAN);
    element().querySelector<HTMLButtonElement>('.report-plan button')!.click();
    await render();

    const form = element().querySelector('app-report-form');
    expect(form?.textContent).toContain('Reportar este plan');
    element().querySelector<HTMLButtonElement>('.report-cancel button')!.click();
    await render();
    expect(element().querySelector('app-report-form')).toBeNull();

    await create(PLAN, undefined, PLAN.organizerId);
    expect(element().querySelector('.report-plan')).toBeNull();
  });

  it('should offer the card for Stories to the organizer while the plan has free spots (HU-056)', async () => {
    await create(PLAN, undefined, PLAN.organizerId);
    expect(element().querySelector('app-story-share')?.textContent).toContain(
      'Tarjeta para Stories',
    );

    // Not to whoever joined, nor once the plan is full
    await create(PLAN);
    expect(element().querySelector('app-story-share')).toBeNull();
    await create(
      { ...PLAN, status: 'FULL', occupied: 2, freeSpots: 0 },
      undefined,
      PLAN.organizerId,
    );
    expect(element().querySelector('app-story-share')).toBeNull();
  });

  it('should offer the summary for Stories to the group of a finished plan (HU-057)', async () => {
    const past = new Date(Date.now() - 3 * 3600_000).toISOString();
    const finished = { ...PLAN, startsAt: past, status: 'FINISHED', participants: [LUCIA] };
    await create(finished, undefined, PLAN.organizerId);
    expect(element().querySelector('.summary-share')?.textContent).toContain('Resumen del plan');
    // The invitation is for a plan with free spots: never both
    expect(element().querySelectorAll('app-story-share')).toHaveLength(1);

    await create(finished, undefined, LUCIA.userId);
    expect(element().querySelector('.summary-share')).not.toBeNull();

    // Not to someone who was not in the plan, nor while it is going on, nor if it was cancelled
    await create(finished, undefined, 'someone-else');
    expect(element().querySelector('.summary-share')).toBeNull();
    for (const status of ['OPEN', 'IN_PROGRESS', 'CANCELLED']) {
      await create({ ...finished, status }, undefined, PLAN.organizerId);
      expect(element().querySelector('.summary-share')).toBeNull();
    }
  });

  it('should show the memories to the group of a finished plan (HU-052)', async () => {
    const past = new Date(Date.now() - 3 * 3600_000).toISOString();
    const finished = { ...PLAN, startsAt: past, status: 'FINISHED', participants: [LUCIA] };
    await create(finished, undefined, PLAN.organizerId);
    expect(memoriesApi.page).toHaveBeenCalledWith('plan-1', 0);
    expect(element().querySelector('app-plan-memories')?.textContent).toContain('Recuerdos');

    await create(finished, undefined, LUCIA.userId);
    expect(element().querySelector('app-plan-memories .plan-memories')).not.toBeNull();

    // Not to someone who was not in the plan, nor while it is going on, nor if it was cancelled
    await create(finished, undefined, 'someone-else');
    expect(element().querySelector('app-plan-memories')).toBeNull();
    for (const status of ['OPEN', 'IN_PROGRESS', 'CANCELLED']) {
      await create({ ...finished, status }, undefined, PLAN.organizerId);
      expect(element().querySelector('app-plan-memories')).toBeNull();
    }
  });

  it('should keep the plan as it is when its album cannot be read (HU-052)', async () => {
    const past = new Date(Date.now() - 3 * 3600_000).toISOString();
    const finished = { ...PLAN, startsAt: past, status: 'FINISHED', participants: [LUCIA] };
    // A service without the album yet: no section
    memoriesApi.page.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })));
    await create(finished, undefined, PLAN.organizerId);
    expect(element().querySelector('.plan-memories')).toBeNull();
    expect(element().querySelector('.summary-share')).not.toBeNull();

    // The storage does not answer: the section says so
    memoriesApi.page.mockReturnValueOnce(
      throwError(
        () => new HttpErrorResponse({ status: 503, error: { code: 'memory.unavailable' } }),
      ),
    );
    await create(finished, undefined, PLAN.organizerId);
    expect(element().querySelector('.plan-memories__unavailable')?.textContent).toContain(
      'Ahora mismo no se pueden ver los recuerdos',
    );
    expect(element().querySelector('.plan-card')).not.toBeNull();
  });

  it('should offer a link for a trusted contact to who goes to a plan that has not finished (HU-034)', async () => {
    const going = { ...PLAN, participants: [LUCIA] };
    await create(going, undefined, PLAN.organizerId);
    expect(trustedLinksApi.mine).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('app-trusted-contact')?.textContent).toContain(
      'Contacto de confianza',
    );

    await create(going, undefined, LUCIA.userId);
    expect(element().querySelector('app-trusted-contact .trusted-contact')).not.toBeNull();

    // Also while the plan is going on, which is when it matters most
    const started = new Date(Date.now() - 3600_000).toISOString();
    await create({ ...going, startsAt: started, status: 'IN_PROGRESS' }, undefined, LUCIA.userId);
    expect(element().querySelector('app-trusted-contact')).not.toBeNull();
  });

  it('should not offer the link to who does not go to the plan, nor once it is over (HU-034)', async () => {
    const going = { ...PLAN, participants: [LUCIA], waitlist: [{ ...LUCIA, userId: 'waiting' }] };
    for (const me of ['someone-else', 'waiting']) {
      await create(going, undefined, me);
      expect(element().querySelector('app-trusted-contact')).toBeNull();
    }
    await create({ ...going, status: 'FINISHED' }, undefined, PLAN.organizerId);
    expect(element().querySelector('app-trusted-contact')).toBeNull();
    // Cancelled and without links in force: nothing to revoke, so no section either
    await create({ ...going, status: 'CANCELLED' }, undefined, PLAN.organizerId);
    expect(element().querySelector('.trusted-contact')).toBeNull();
  });

  it('should list the links still in force of a cancelled plan so that they can be revoked (HU-034)', async () => {
    trustedLinksApi.mine.mockReturnValueOnce(
      of([
        {
          id: 'link-1',
          planId: 'plan-1',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        },
      ]),
    );
    await create({ ...PLAN, participants: [LUCIA], status: 'CANCELLED' }, undefined, LUCIA.userId);

    expect(trustedLinksApi.mine).toHaveBeenCalledWith('plan-1');
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
    expect(element().querySelector('.trusted-contact__create')).toBeNull();
  });

  it('should keep the plan as it is when the links cannot be read (HU-034)', async () => {
    // A service without the links yet: no section, and the rest of the plan stays
    trustedLinksApi.mine.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 404 })),
    );
    await create(PLAN, undefined, PLAN.organizerId);
    expect(element().querySelector('.trusted-contact')).toBeNull();
    expect(element().querySelector('.plan-card')).not.toBeNull();
    expect(element().querySelector('.cancel-plan')).not.toBeNull();
  });

  it('should say how well the plan fits me and why (HU-031)', async () => {
    await create({
      ...PLAN,
      compatibility: { score: 80, reasons: ['SAME_ACTIVITY', 'CLOSE_LEVEL'] },
    });
    const fits = element().querySelector('.plan-card__compatibility');
    expect(fits?.textContent).toContain('80 % compatible');
    expect(fits?.textContent).toContain('Es una de tus aficiones');
    expect(fits?.textContent).toContain('Cerca de tu nivel');
  });

  it('should say nothing about how the plan fits me when it is not known (HU-031)', async () => {
    // My own plan or a profile that is not known
    await create({ ...PLAN, compatibility: null });
    expect(element().querySelector('app-plan-compatibility')).toBeNull();
    // A service that does not give it yet
    await create(PLAN);
    expect(element().querySelector('app-plan-compatibility')).toBeNull();
    expect(element().querySelector('.plan-card')).not.toBeNull();
  });

  it('should say what makes the place accessible, as the organizer declares it (HU-046)', async () => {
    await create({
      ...PLAN,
      meetingPoint: {
        ...PLAN.meetingPoint,
        accessibility: ['ACCESSIBLE_TOILET', 'WHEELCHAIR_ACCESSIBLE', 'A_FEATURE_FROM_THE_FUTURE'],
      },
    });
    const accessibility = element().querySelector('.plan-card__accessibility');
    expect(
      [...(accessibility?.querySelectorAll('.plan-accessibility__feature') ?? [])].map((feature) =>
        feature.textContent?.trim(),
      ),
    ).toEqual(['Accesible en silla de ruedas', 'Aseo adaptado']);
    expect(accessibility?.textContent).toContain('Lo declara quien organiza');
    expect(accessibility?.textContent).not.toContain('A_FEATURE_FROM_THE_FUTURE');
  });

  it('should say nothing about the accessibility when nothing is declared (HU-046)', async () => {
    // Nothing declared: that is not «not accessible», so there is no row at all
    await create({ ...PLAN, meetingPoint: { ...PLAN.meetingPoint, accessibility: [] } });
    expect(element().querySelector('app-plan-accessibility')).toBeNull();
    expect(element().querySelector('.facts .pi-check-circle')).toBeNull();
    // A service that does not send it yet
    await create(PLAN);
    expect(element().querySelector('app-plan-accessibility')).toBeNull();
    expect(element().querySelector('.plan-card')).not.toBeNull();
  });

  it('should show what the plan needs and take the plan that comes back from a change (HU-041)', async () => {
    const pala = { id: 'm1', name: 'Pala de pádel', covered: false };
    const needs = { costPerPerson: { amountCents: 600, currency: 'EUR' }, material: [pala] };
    const brought = { ...pala, covered: true, broughtBy: 'lucia', broughtByName: 'Lucía Martín' };
    api.bringMaterial.mockReturnValue(
      of({ ...PLAN, ...needs, participants: [LUCIA], material: [brought] }),
    );
    await create({ ...PLAN, ...needs, participants: [LUCIA] }, undefined, 'lucia');

    const section = element().querySelector('.plan-needs');
    expect(section?.querySelector('.plan-needs__amount')?.textContent?.replace(/\s/g, ' ')).toBe(
      '6,00 €',
    );
    element().querySelector<HTMLButtonElement>('.material-bring button')!.click();
    await render();

    expect(api.bringMaterial).toHaveBeenCalledWith('plan-1', 'm1');
    expect(element().querySelector('.material-item')?.textContent).toContain('Lo llevas tú');
  });

  it('should show nothing about needs for a plan of an older service (HU-041)', async () => {
    await create(PLAN);
    expect(element().querySelector('.plan-needs')).toBeNull();
  });
});
