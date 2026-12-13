import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { translocoTesting } from '@testing/transloco-testing';
import { ApproximateLocation, LocationError } from '@core/geo/approximate-location';
import { NearbyStream } from '@core/realtime/nearby-stream';
import { NearbyPlan, NearbyPlanEvent, NearbyQuery } from '@shared/model/nearby';
import { NearbyMap } from './nearby-map';
import { NearbyPlans } from './nearby-plans';

@Component({ selector: 'app-nearby-map', template: '' })
class FakeMap {
  readonly center = input.required<unknown>();
  readonly radius = input.required<number>();
  readonly plans = input<NearbyPlan[]>([]);
}

const nearby = (
  id: string,
  activity: string,
  distanceMeters: number,
  freeSpots = 1,
): NearbyPlan => ({
  distanceMeters,
  plan: {
    id,
    organizerId: 'org',
    organizerName: 'Ana',
    activity,
    title: `Plan ${id}`,
    description: null,
    meetingPoint: { name: 'Pistas de la Albufera', latitude: 40.396, longitude: -3.63 },
    startsAt: new Date(Date.now() + 45 * 60_000).toISOString(),
    spots: 2,
    occupied: 0,
    freeSpots,
    level: null,
    status: 'OPEN',
    publishedAt: new Date().toISOString(),
    participants: [],
    waitlist: [],
  },
});

describe('NearbyPlans', () => {
  let fixture: ComponentFixture<NearbyPlans>;
  let component: NearbyPlans & Record<string, unknown>;
  let http: HttpTestingController;
  let events: Subject<NearbyPlanEvent>;
  const location = { current: vi.fn() };
  const stream = { watch: vi.fn() };
  const element = () => fixture.nativeElement as HTMLElement;
  const set = (name: string, value: unknown) =>
    (component[name] as { set: (v: unknown) => void }).set(value);
  // whenStable() would wait for the pending HTTP requests, which the tests answer themselves
  const render = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  const nearbyRequest = (): TestRequest =>
    http.expectOne((request) => request.url.endsWith('/api/v1/plans/nearby'));

  const create = async () => {
    fixture = TestBed.createComponent(NearbyPlans);
    component = fixture.componentInstance as NearbyPlans & Record<string, unknown>;
    await render();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    events = new Subject();
    stream.watch.mockImplementation(() => events.asObservable());
    location.current.mockResolvedValue({ latitude: 40.391, longitude: -3.629 });
    TestBed.configureTestingModule({
      imports: [NearbyPlans, translocoTesting()],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ApproximateLocation, useValue: location },
        { provide: NearbyStream, useValue: stream },
      ],
    });
    TestBed.overrideComponent(NearbyPlans, {
      remove: { imports: [NearbyMap] },
      add: { imports: [FakeMap] },
    });
    http = TestBed.inject(HttpTestingController);
  });

  // The reputation and the photos of the organizers are asked after each list (HU-009, HU-020): the tests that do not
  // look at them answer them here
  afterEach(() => {
    http
      .match(
        (request) =>
          request.url.endsWith('/api/v1/reputation/scores') ||
          request.url.endsWith('/api/v1/users/photos'),
      )
      .forEach((request) => request.flush([]));
    http.verify();
  });

  it('should search around the user with the default filters and list the plans', async () => {
    await create();
    const request = nearbyRequest();
    expect(location.current).toHaveBeenCalledWith(3);
    expect(request.request.params.get('latitude')).toBe('40.391');
    expect(request.request.params.get('radius')).toBe('5000');
    expect(request.request.params.get('withinHours')).toBe('12');
    expect(request.request.params.has('activity')).toBe(false);
    request.flush([nearby('a', 'PADEL', 34), nearby('b', 'BOARD_GAMES', 1234, 2)]);
    await render();

    const cards = element().querySelectorAll('.nearby-card');
    expect(cards.length).toBe(2);
    expect(cards[0].getAttribute('href')).toBe('/plans/a');
    expect(cards[0].textContent).toContain('Pádel');
    expect(cards[0].textContent).toContain('Falta 1');
    expect(cards[1].querySelector('.nearby-distance')?.textContent).toBe('1,2 km');
    expect(cards[1].textContent).toContain('Faltan 2');
    expect(element().querySelector('.results-count')?.textContent).toContain(
      '2 planes a menos de 5 km',
    );
  });

  it('should say who organizes each plan with their reputation, asking once for the whole list', async () => {
    await create();
    nearbyRequest().flush([nearby('a', 'PADEL', 34), nearby('b', 'PADEL', 90)]);
    await render();

    const scores = http.expectOne((request) => request.url.endsWith('/api/v1/reputation/scores'));
    expect(scores.request.params.get('ids')).toBe('org');
    scores.flush([{ userId: 'org', score: 135, level: 'REGULAR', nextLevelAt: 500 }]);
    await render();

    const organizer = element().querySelector('.nearby-card .plan-ticket__organizer');
    expect(organizer?.textContent?.replace(/\s+/g, ' ')).toContain(
      'Organiza Ana · Reputación 135 Nivel⚡ Habitual',
    );
    // Without the seal in the answer, none (HU-063)
    expect(element().querySelector('.reputation-badge__trusted')).toBeNull();
  });

  it('should show the seal of trusted organizer of the organizers who have it (HU-063)', async () => {
    await create();
    nearbyRequest().flush([nearby('a', 'PADEL', 34)]);
    await render();
    http
      .expectOne((request) => request.url.endsWith('/api/v1/reputation/scores'))
      .flush([
        { userId: 'org', score: 135, level: 'REGULAR', nextLevelAt: 500, trustedOrganizer: true },
      ]);
    await render();

    expect(
      element().querySelector('.nearby-card .reputation-badge__trusted')?.textContent?.trim(),
    ).toBe('Organizador de confianza');
  });

  it('should show the photo of each organizer, asking once for the whole list', async () => {
    await create();
    nearbyRequest().flush([nearby('a', 'PADEL', 34), nearby('b', 'PADEL', 90)]);
    await render();

    const photos = http.expectOne((request) => request.url.endsWith('/api/v1/users/photos'));
    expect(photos.request.params.get('ids')).toBe('org');
    photos.flush([{ userId: 'org', url: 'http://storage.test/photos/org/1.webp?view' }]);
    await render();

    const organizer = element().querySelectorAll('.nearby-card .plan-ticket__organizer');
    expect(organizer.length).toBe(2);
    expect(organizer[0].querySelector('img')?.getAttribute('src')).toContain('/photos/org/1.webp');
    expect(organizer[0].textContent).toContain('Organiza Ana');
  });

  it('should list the plans as before when the reputation cannot be known', async () => {
    await create();
    nearbyRequest().flush([nearby('a', 'PADEL', 34)]);
    await render();
    http
      .expectOne((request) => request.url.endsWith('/api/v1/reputation/scores'))
      .flush('down', { status: 503, statusText: 'Unavailable' });
    await render();

    expect(element().querySelectorAll('.nearby-card').length).toBe(1);
    expect(element().querySelector('.plan-ticket__organizer')).toBeNull();
  });

  it('should count a single plan in the singular', async () => {
    await create();
    nearbyRequest().flush([nearby('a', 'PADEL', 34)]);
    await render();

    expect(element().querySelector('.results-count')?.textContent?.trim()).toBe(
      '1 plan a menos de 5 km',
    );
  });

  it('should search again and reopen the stream when a filter changes', async () => {
    await create();
    nearbyRequest().flush([]);
    await render();
    expect(element().querySelector('.empty')).not.toBeNull();
    const firstQuery = stream.watch.mock.calls[0][0] as NearbyQuery;
    expect(firstQuery.radius).toBe(5000);

    set('radius', 1000);
    set('withinHours', 3);
    set('activities', ['PADEL', 'TENNIS']);
    set('categories', ['FOOD_DRINK', 'CULTURE']);
    await render();

    const request = nearbyRequest();
    expect(request.request.params.get('radius')).toBe('1000');
    expect(request.request.params.get('withinHours')).toBe('3');
    expect(request.request.params.getAll('activity')).toEqual(['PADEL', 'TENNIS']);
    expect(request.request.params.getAll('category')).toEqual(['FOOD_DRINK', 'CULTURE']);
    request.flush([]);
    expect(stream.watch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        radius: 1000,
        withinHours: 3,
        activities: ['PADEL', 'TENNIS'],
        categories: ['FOOD_DRINK', 'CULTURE'],
      }),
    );
    expect(events.observed).toBe(true);
  });

  it('should search the plans of the next 48 hours, the horizon of a plan (#169)', async () => {
    await create();
    nearbyRequest().flush([]);

    set('withinHours', 48);
    await render();

    const request = nearbyRequest();
    expect(request.request.params.get('withinHours')).toBe('48');
    request.flush([]);
    expect(stream.watch).toHaveBeenLastCalledWith(expect.objectContaining({ withinHours: 48 }));
  });

  it('should announce a new plan in real time and reload the list', async () => {
    await create();
    nearbyRequest().flush([]);
    await render();

    events.next({
      planId: 'p9',
      activity: 'PADEL',
      startsAt: '',
      freeSpots: 2,
      distanceMeters: 603,
    });
    await render();

    const notice = element().querySelector('.new-plan-message');
    expect(notice?.textContent).toContain('Nuevo plan cerca: Pádel a 600 m');
    expect(notice?.querySelector('a')?.getAttribute('href')).toBe('/plans/p9');
    nearbyRequest().flush([nearby('p9', 'PADEL', 603, 2)]);
    await render();
    expect(element().querySelectorAll('.nearby-card').length).toBe(1);
  });

  it('should explain a denied location and try again', async () => {
    location.current.mockRejectedValueOnce(new LocationError('denied'));
    await create();
    expect(element().querySelector('.location-error')?.textContent).toContain(
      'No se ha podido obtener tu ubicación',
    );
    expect(stream.watch).not.toHaveBeenCalled();

    (element().querySelector('.location-error p-button button') as HTMLButtonElement).click();
    await render();
    nearbyRequest().flush([]);
    await render();
    expect(element().querySelector('.location-error')).toBeNull();

    location.current.mockRejectedValueOnce(new Error('unexpected'));
    await (component['locate'] as () => Promise<void>)();
    await render();
    expect(element().querySelector('.location-error')?.textContent).toContain(
      'No se ha podido obtener tu ubicación',
    );
  });

  it('should show an error when the plans cannot be loaded', async () => {
    await create();
    nearbyRequest().flush({}, { status: 500, statusText: 'Server error' });
    await render();
    expect(element().querySelector('.results-error')).not.toBeNull();
  });

  it('should show the plans on the map', async () => {
    await create();
    nearbyRequest().flush([nearby('a', 'PADEL', 34)]);
    set('view', 'map');
    await render();
    const map = fixture.debugElement.query((debug) => debug.componentInstance instanceof FakeMap);
    const instance = map.componentInstance as FakeMap;
    expect(instance.center()).toEqual({ latitude: 40.391, longitude: -3.629 });
    expect(instance.radius()).toBe(5000);
    expect(instance.plans().length).toBe(1);
    expect(element().querySelector('.nearby-card')).toBeNull();
  });

  it('should label the filters in the active language', async () => {
    await create();
    nearbyRequest().flush([]);
    TestBed.inject(TranslocoService).setActiveLang('en');
    await render();
    const labels = (name: string) =>
      (component[name] as () => { label: string }[])().map((option) => option.label);
    expect(labels('windowOptions')).toEqual(['1 h', '3 h', '12 h', '48 h']);
    expect(labels('viewOptions')).toEqual(['List', 'Map']);
    expect(labels('radiusOptions')).toEqual(['1 km', '3 km', '5 km', '10 km']);
    const groups = (
      component['activityOptions'] as () => { label: string; items: { name: string }[] }[]
    )();
    expect(groups.map((group) => group.label)).toEqual([
      'Sport',
      'Culture',
      'Leisure',
      'Food and drink',
      'Other',
    ]);
    expect(groups[2].items[0].name).toBe('Board games');
    expect(labels('categoryOptions')).toEqual([
      'Sport',
      'Culture',
      'Leisure',
      'Food and drink',
      'Other',
    ]);
    expect(element().querySelector('h1')?.textContent).toContain('Nearby plans');
  });

  describe('compatibility (HU-031)', () => {
    const fitting = (id: string, score: number, reasons: string[]): NearbyPlan => {
      const plan = nearby(id, 'PADEL', 100);
      return { ...plan, plan: { ...plan.plan, compatibility: { score, reasons } } };
    };
    // The reputation and the photos of the organizers, answered before the list is asked again
    const answerOrganizers = async () => {
      http
        .match(
          (request) =>
            request.url.endsWith('/api/v1/reputation/scores') ||
            request.url.endsWith('/api/v1/users/photos'),
        )
        .forEach((request) => request.flush([]));
      await render();
    };
    const sortButtons = () => [
      ...element().querySelectorAll<HTMLElement>('.sort-filter p-togglebutton'),
    ];

    it('should say how well each plan fits me and offer to order by it', async () => {
      await create();
      const request = nearbyRequest();
      expect(request.request.params.has('sort')).toBe(false);
      request.flush([
        fitting('a', 80, ['SAME_ACTIVITY', 'CLOSE_LEVEL']),
        fitting('b', 30, ['SIMILAR_ACTIVITY', 'UNKNOWN_REASON']),
      ]);
      await render();

      const cards = element().querySelectorAll('.nearby-card');
      expect(cards[0].textContent).toContain('80 % compatible');
      expect(cards[0].textContent).toContain('Es una de tus aficiones');
      expect(cards[0].textContent).toContain('Cerca de tu nivel');
      expect(cards[1].textContent).toContain('30 % compatible');
      expect(cards[1].textContent).toContain('Se parece a tus aficiones');
      expect(cards[1].textContent).not.toContain('UNKNOWN_REASON');

      // The control has its visible label as its name
      const group = element().querySelector('.sort-filter');
      const label = element().querySelector('#nearby-sort-label');
      expect(label?.textContent?.trim()).toBe('Ordenar por');
      expect(group?.getAttribute('role')).toBe('group');
      expect(group?.getAttribute('aria-labelledby')).toBe('nearby-sort-label');
      expect(sortButtons().map((button) => button.textContent?.trim())).toEqual([
        'Distancia',
        'Compatibilidad',
      ]);
    });

    it('should ask for the list again from the most compatible, and back by distance', async () => {
      await create();
      nearbyRequest().flush([fitting('a', 30, ['NEW_ACTIVITY', 'ANY_LEVEL'])]);
      await render();
      await answerOrganizers();

      set('sort', 'COMPATIBILITY');
      await render();
      const sorted = nearbyRequest();
      expect(sorted.request.params.get('sort')).toBe('COMPATIBILITY');
      expect(sorted.request.params.get('radius')).toBe('5000');
      sorted.flush([fitting('b', 100, ['SAME_ACTIVITY', 'SAME_LEVEL'])]);
      await render();
      expect(element().querySelector('.nearby-card')?.textContent).toContain('100 % compatible');
      // The order is not part of the real-time search: its stream is not opened again
      expect(stream.watch).toHaveBeenCalledTimes(1);
      await answerOrganizers();

      set('sort', 'DISTANCE');
      await render();
      const byDistance = nearbyRequest();
      expect(byDistance.request.params.has('sort')).toBe(false);
      // The control stays while the list is read again, and after it
      expect(element().querySelector('.sort-filter')).not.toBeNull();
      byDistance.flush([]);
      await render();
      expect(element().querySelector('.sort-filter')).not.toBeNull();
    });

    it('should keep the chosen order with other filters, and its control with an empty list', async () => {
      await create();
      nearbyRequest().flush([fitting('a', 30, ['NEW_ACTIVITY', 'ANY_LEVEL'])]);
      await render();
      await answerOrganizers();
      set('sort', 'COMPATIBILITY');
      await render();
      nearbyRequest().flush([]);
      await render();
      expect(element().querySelector('.sort-filter')).not.toBeNull();

      set('radius', 1000);
      await render();
      const request = nearbyRequest();
      expect(request.request.params.get('sort')).toBe('COMPATIBILITY');
      request.flush([]);
    });

    it('should show nothing about it when no plan says how it fits me', async () => {
      await create();
      // My profile is not known (null) or the service does not give it yet (absent)
      const unknown = nearby('a', 'PADEL', 34);
      nearbyRequest().flush([
        { ...unknown, plan: { ...unknown.plan, compatibility: null } },
        nearby('b', 'PADEL', 90),
      ]);
      await render();

      expect(element().querySelectorAll('.nearby-card').length).toBe(2);
      expect(element().querySelector('app-plan-compatibility')).toBeNull();
      expect(element().querySelector('.sort-filter')).toBeNull();
    });

    it('should name the orders in the active language', async () => {
      await create();
      nearbyRequest().flush([]);
      TestBed.inject(TranslocoService).setActiveLang('en');
      await render();
      const labels = (component['sortOptions'] as () => { label: string }[])().map(
        (option) => option.label,
      );
      expect(labels).toEqual(['Distance', 'Compatibility']);
    });
  });

  describe('accessibility (HU-046)', () => {
    const accessible = (id: string, accessibility: string[]): NearbyPlan => {
      const plan = nearby(id, 'BOARD_GAMES', 200);
      return {
        ...plan,
        plan: { ...plan.plan, meetingPoint: { ...plan.plan.meetingPoint, accessibility } },
      };
    };
    const answerOrganizers = async () => {
      http
        .match(
          (request) =>
            request.url.endsWith('/api/v1/reputation/scores') ||
            request.url.endsWith('/api/v1/users/photos'),
        )
        .forEach((request) => request.flush([]));
      await render();
    };

    it('should offer the features of the place as a group named by its visible label', async () => {
      await create();
      const request = nearbyRequest();
      // Not asked for: the search of always
      expect(request.request.params.has('accessibility')).toBe(false);
      request.flush([]);
      await render();

      const group = element().querySelector('.accessibility-filter');
      expect(element().querySelector('#nearby-accessibility-label')?.textContent?.trim()).toBe(
        'Accesibilidad del lugar',
      );
      expect(group?.getAttribute('role')).toBe('group');
      expect(group?.getAttribute('aria-labelledby')).toBe('nearby-accessibility-label');
      expect(
        [...element().querySelectorAll('.accessibility-filter p-togglebutton')].map((button) =>
          button.textContent?.trim(),
        ),
      ).toEqual([
        'Accesible en silla de ruedas',
        'Acceso sin escalones',
        'Aseo adaptado',
        'Aparcamiento adaptado',
      ]);
    });

    it('should ask only for the accessible places, also in real time, and keep it with other filters', async () => {
      await create();
      nearbyRequest().flush([nearby('a', 'PADEL', 100)]);
      await render();
      await answerOrganizers();

      set('accessibility', ['WHEELCHAIR_ACCESSIBLE', 'ACCESSIBLE_TOILET']);
      await render();
      const filtered = nearbyRequest();
      expect(filtered.request.params.getAll('accessibility')).toEqual([
        'WHEELCHAIR_ACCESSIBLE',
        'ACCESSIBLE_TOILET',
      ]);
      filtered.flush([accessible('b', ['WHEELCHAIR_ACCESSIBLE', 'ACCESSIBLE_TOILET'])]);
      await render();
      // The real-time search follows the filter
      expect((stream.watch.mock.lastCall?.[0] as NearbyQuery).accessibility).toEqual([
        'WHEELCHAIR_ACCESSIBLE',
        'ACCESSIBLE_TOILET',
      ]);
      await answerOrganizers();

      // Like the other filters, it lasts while the page does
      set('radius', 1000);
      await render();
      const wider = nearbyRequest();
      expect(wider.request.params.get('radius')).toBe('1000');
      expect(wider.request.params.getAll('accessibility')).toEqual([
        'WHEELCHAIR_ACCESSIBLE',
        'ACCESSIBLE_TOILET',
      ]);
      wider.flush([]);
      await render();

      set('accessibility', []);
      await render();
      const any = nearbyRequest();
      expect(any.request.params.has('accessibility')).toBe(false);
      any.flush([]);
    });

    it('should say in each card what the organizer declared, and nothing when nothing is', async () => {
      await create();
      nearbyRequest().flush([
        accessible('a', ['ACCESSIBLE_PARKING', 'WHEELCHAIR_ACCESSIBLE']),
        accessible('b', []),
        // A service that does not send it yet
        nearby('c', 'PADEL', 900),
      ]);
      await render();

      const cards = element().querySelectorAll('.nearby-card');
      expect(cards[0].querySelector('.plan-ticket__accessibility')?.textContent).toContain(
        'Accesible en silla de ruedas',
      );
      expect(cards[0].textContent).toContain('Aparcamiento adaptado');
      for (const card of [cards[1], cards[2]]) {
        expect(card.querySelector('.plan-accessibility__feature')).toBeNull();
        // Nothing declared is never shown as "not accessible": no word about accessibility at all
        expect(card.textContent).not.toMatch(/accesib|adaptad|escalones/i);
      }
    });

    it('should name the features in the active language', async () => {
      await create();
      nearbyRequest().flush([]);
      TestBed.inject(TranslocoService).setActiveLang('en');
      await render();
      const labels = (component['accessibilityOptions'] as () => { label: string }[])().map(
        (option) => option.label,
      );
      expect(labels).toEqual([
        'Wheelchair accessible',
        'Step-free access',
        'Accessible toilet',
        'Accessible parking',
      ]);
    });
  });
});
