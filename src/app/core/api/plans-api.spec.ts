import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '@env/environment';
import { PlansApi } from './plans-api';

describe('PlansApi', () => {
  it('should call the plans service through the gateway', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    const base = `${environment.apiUrl}/api/v1/plans`;
    const plan = {
      activity: 'PADEL',
      title: 'Pádel',
      description: null,
      startsAt: '2026-09-28T18:00:00Z',
      spots: 1,
      level: null,
      meetingPoint: { name: 'Pistas', latitude: 40.39, longitude: -3.62 },
    };

    api.publish(plan).subscribe();
    api.plan('abc').subscribe();
    api.mine().subscribe();
    const forecasts: unknown[] = [];
    api.weather('abc').subscribe((forecast) => forecasts.push(forecast));
    api.weather('abc').subscribe((forecast) => forecasts.push(forecast));
    api.join('abc').subscribe();

    const post = http.expectOne({ method: 'POST', url: base });
    expect(post.request.body).toEqual(plan);
    post.flush({});
    http.expectOne({ method: 'GET', url: `${base}/abc` }).flush({});
    http.expectOne({ method: 'GET', url: `${base}/mine` }).flush([]);
    api.recentOf('ana').subscribe();
    http.expectOne({ method: 'GET', url: `${base}/people/ana/recent` }).flush([]);
    http.expectOne({ method: 'POST', url: `${base}/abc/participants` }).flush({});
    // On my way, running late and taking it back (HU-040)
    api.announceArrival('abc', 'LATE', 10).subscribe();
    const arrival = http.expectOne({ method: 'PUT', url: `${base}/abc/arrivals/me` });
    expect(arrival.request.body).toEqual({ status: 'LATE', minutesLate: 10 });
    arrival.flush({});
    api.clearArrival('abc').subscribe();
    http.expectOne({ method: 'DELETE', url: `${base}/abc/arrivals/me` }).flush({});
    // I'm at the meeting point, and who has arrived (HU-025)
    api.checkIn('abc', { latitude: 40.3912, longitude: -3.6287 }).subscribe();
    const checkIn = http.expectOne({ method: 'POST', url: `${base}/abc/check-ins/me` });
    expect(checkIn.request.body).toEqual({ latitude: 40.3912, longitude: -3.6287 });
    checkIn.flush({});
    api.checkIns('abc').subscribe();
    http.expectOne({ method: 'GET', url: `${base}/abc/check-ins` }).flush([]);
    // Free mode and the free people near my plan (HU-035)
    api.myAvailability().subscribe();
    http.expectOne({ method: 'GET', url: `${base}/availability/me` }).flush(null);
    const request = { hours: 2, latitude: 40.39, longitude: -3.63, interests: [] };
    api.startAvailability(request).subscribe();
    const put = http.expectOne({ method: 'PUT', url: `${base}/availability/me` });
    expect(put.request.body).toEqual(request);
    put.flush({});
    api.stopAvailability().subscribe();
    http.expectOne({ method: 'DELETE', url: `${base}/availability/me` }).flush(null);
    api.freePeople('abc').subscribe();
    http.expectOne({ method: 'GET', url: `${base}/abc/free-people` }).flush([]);
    // A forecast, and none (204 or an error) without breaking the page (HU-026)
    const weather = http.match({ method: 'GET', url: `${base}/abc/weather` });
    weather[0].flush({ temperature: 17 });
    weather[1].flush('down', { status: 503, statusText: 'Service Unavailable' });
    expect(forecasts).toEqual([{ temperature: 17 }, null]);
    expect(api.eventsStreamUrl()).toBe(`${base}/events/stream`);
    http.verify();
  });

  it('should write the cost and the material of a plan, each on its own (HU-041)', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    const base = `${environment.apiUrl}/api/v1/plans`;

    api.estimateCost('abc', 1250).subscribe();
    const cost = http.expectOne({ method: 'PUT', url: `${base}/abc/cost` });
    // Whole cents and an explicit currency, never a decimal amount
    expect(cost.request.body).toEqual({ amountCents: 1250, currency: 'EUR' });
    cost.flush({});
    api.clearCost('abc').subscribe();
    http.expectOne({ method: 'DELETE', url: `${base}/abc/cost` }).flush({});
    api.addMaterial('abc', 'Pala de pádel').subscribe();
    const add = http.expectOne({ method: 'POST', url: `${base}/abc/material` });
    expect(add.request.body).toEqual({ name: 'Pala de pádel' });
    add.flush({});
    api.removeMaterial('abc', 'item-1').subscribe();
    http.expectOne({ method: 'DELETE', url: `${base}/abc/material/item-1` }).flush({});
    api.bringMaterial('abc', 'item-1').subscribe();
    const bring = http.expectOne({ method: 'PUT', url: `${base}/abc/material/item-1/bringer` });
    expect(bring.request.body).toBeNull();
    bring.flush({});
    api.releaseMaterial('abc', 'item-1').subscribe();
    http.expectOne({ method: 'DELETE', url: `${base}/abc/material/item-1/bringer` }).flush({});
    http.verify();
  });

  it('should suggest places near the device, and none on an error (HU-071)', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    const found: unknown[] = [];
    const near = { latitude: 40.39, longitude: -3.63 };

    api.suggestPlaces('padel', near).subscribe((places) => found.push(places));
    api.suggestPlaces('padel', near).subscribe((places) => found.push(places));

    const searches = http.match(
      (request) =>
        request.url === `${environment.apiUrl}/api/v1/places` && request.method === 'GET',
    );
    expect(searches[0].request.params.toString()).toBe(
      'query=padel&latitude=40.39&longitude=-3.63',
    );
    searches[0].flush([{ name: 'Pistas de pádel' }]);
    searches[1].flush({ code: 'rate.limited' }, { status: 429, statusText: 'Too Many Requests' });
    expect(found).toEqual([[{ name: 'Pistas de pádel' }], []]);
    http.verify();
  });

  it('should read a shared plan without a session and build its share link (HU-024)', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    let plan: unknown;

    api.publicPlan('abc').subscribe((shared) => (plan = shared));
    http
      .expectOne({ method: 'GET', url: `${environment.apiUrl}/api/v1/public/plans/abc` })
      .flush({ id: 'abc', title: 'Pádel', freeSpots: 1 });

    expect(plan).toEqual({
      id: 'abc',
      title: 'Pádel',
      freeSpots: 1,
      organizerId: '',
      organizerName: '',
      publishedAt: '',
      participants: [],
      waitlist: [],
    });
    expect(api.shareUrl('abc')).toBe(
      new URL(`${environment.apiUrl}/share/plans/abc`, location.origin).href,
    );
    http.verify();
  });

  it('should build the nearby URLs with repeated activities', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const base = `${environment.apiUrl}/api/v1/plans`;
    expect(api.nearbyUrl()).toBe(`${base}/nearby`);
    expect(
      api.nearbyStreamUrl({
        latitude: 40.39,
        longitude: -3.63,
        radius: 1000,
        activities: [],
        withinHours: 12,
      }),
    ).toBe(`${base}/nearby/stream?latitude=40.39&longitude=-3.63&radius=1000&withinHours=12`);
  });

  it('should send the sentence with the zone and the time zone to draft a plan', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    const drafts: unknown[] = [];

    api
      .draft('Pádel mañana a las 7', { latitude: 40.39, longitude: -3.63 }, 'Europe/Madrid')
      .subscribe((draft) => drafts.push(draft));
    const request = http.expectOne(`${environment.apiUrl}/api/v1/plans/draft`);
    request.flush({ activity: 'PADEL', missing: [], warnings: [] });

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      text: 'Pádel mañana a las 7',
      latitude: 40.39,
      longitude: -3.63,
      timeZone: 'Europe/Madrid',
    });
    expect(drafts).toHaveLength(1);
    http.verify();
  });

  it('should ask for a spot, list, accept, reject and withdraw requests (HU-069)', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    const base = `${environment.apiUrl}/api/v1/plans/plan-1/requests`;

    api.askForSpot('plan-1', '¡Hola!').subscribe();
    expect(http.expectOne(base).request.body).toEqual({ message: '¡Hola!' });
    api.requests('plan-1').subscribe();
    expect(http.expectOne(base).request.method).toBe('GET');
    api.acceptRequest('plan-1', 'lucia').subscribe();
    expect(http.expectOne(`${base}/lucia/accept`).request.method).toBe('POST');
    api.rejectRequest('plan-1', 'lucia').subscribe();
    expect(http.expectOne(`${base}/lucia/reject`).request.method).toBe('POST');
    api.withdrawRequest('plan-1').subscribe();
    expect(http.expectOne(`${base}/me`).request.method).toBe('DELETE');
    http.verify();
  });

  it('should cancel a plan with a DELETE without a body', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(PlansApi);
    const http = TestBed.inject(HttpTestingController);
    let done = false;

    api.cancel('plan-1').subscribe(() => (done = true));

    const request = http.expectOne(`${environment.apiUrl}/api/v1/plans/plan-1`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(done).toBe(true);
    http.verify();
  });
});
