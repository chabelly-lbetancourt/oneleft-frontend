import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { PlansApi } from '@core/api/plans-api';
import { UsersApi } from '@core/api/users-api';
import { ApproximateLocation, LocationError } from '@core/geo/approximate-location';
import { TranslocoService } from '@jsverse/transloco';
import { PublishPlan } from './publish-plan';
import { translocoTesting } from '@testing/transloco-testing';

describe('PublishPlan', () => {
  let fixture: ComponentFixture<PublishPlan>;
  let component: PublishPlan & Record<string, unknown>;
  const api = { publish: vi.fn(), suggestPlaces: vi.fn(), draft: vi.fn() };
  const users = { myProfile: vi.fn() };
  const location = { current: vi.fn() };
  const element = () => fixture.nativeElement as HTMLElement;
  const call = <T>(name: string, ...args: unknown[]) =>
    (component[name] as (...a: unknown[]) => T)(...args);
  const form = () =>
    component['form'] as unknown as {
      patchValue: (value: object) => void;
      getRawValue: () => Record<string, unknown>;
    };
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const fillValidPlan = () =>
    form().patchValue({
      activity: 'PADEL',
      title: '  Partido de pádel  ',
      description: ' ',
      placeName: 'Pistas del polideportivo',
      latitude: 40.391,
      longitude: -3.629,
      start: '60',
      spots: 2,
      level: 'INTERMEDIATE',
    });

  afterEach(() => vi.unstubAllGlobals());

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [PublishPlan, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PlansApi, useValue: api },
        { provide: ApproximateLocation, useValue: location },
        { provide: UsersApi, useValue: users },
      ],
    });
    fixture = TestBed.createComponent(PublishPlan);
    component = fixture.componentInstance as PublishPlan & Record<string, unknown>;
    await render();
  });

  it('should publish a valid plan and open its page', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.publish.mockReturnValue(of({ id: 'plan-1' }));
    fillValidPlan();
    const before = Date.now();

    call('publish');

    const sent = api.publish.mock.calls[0][0];
    expect(sent).toMatchObject({
      activity: 'PADEL',
      title: 'Partido de pádel',
      description: null,
      meetingPoint: { name: 'Pistas del polideportivo', latitude: 40.391, longitude: -3.629 },
      spots: 2,
      level: 'INTERMEDIATE',
    });
    const startsIn = new Date(sent.startsAt).getTime() - before;
    expect(startsIn).toBeGreaterThanOrEqual(59 * 60_000);
    expect(startsIn).toBeLessThanOrEqual(61 * 60_000);
    // In place of the form: going back from the plan does not open it again
    expect(navigate).toHaveBeenCalledWith(['/plans', 'plan-1'], {
      queryParams: { published: 1 },
      replaceUrl: true,
    });
  });

  it('should send no cost and no material when nothing is written (HU-041)', () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.publish.mockReturnValue(of({ id: 'plan-1' }));
    fillValidPlan();
    form().patchValue({ cost: '  ', material: ' \n \n' });

    call('publish');

    const sent = api.publish.mock.calls[0][0];
    expect('costPerPerson' in sent).toBe(false);
    expect('material' in sent).toBe(false);
  });

  it('should send the cost in whole cents and one thing per line (HU-041)', () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.publish.mockReturnValue(of({ id: 'plan-1' }));
    fillValidPlan();
    form().patchValue({ cost: '4,35', material: ' Pala de pádel \n\nBote de pelotas\n' });

    call('publish');

    expect(api.publish.mock.calls[0][0]).toMatchObject({
      costPerPerson: { amountCents: 435, currency: 'EUR' },
      material: [{ name: 'Pala de pádel' }, { name: 'Bote de pelotas' }],
    });
  });

  it.each([
    ['1000,5', '', 'El coste por persona va de 0 (gratis) a 1000 €.'],
    ['6,505', '', 'Escribe un importe en euros, como 6 o 6,50.'],
    ['', 'x'.repeat(61), 'Hasta 20 cosas, una por línea y de 60 caracteres como mucho.'],
    [
      '',
      Array.from({ length: 21 }, (_, index) => `Cosa ${index}`).join('\n'),
      'Hasta 20 cosas, una por línea y de 60 caracteres como mucho.',
    ],
  ])(
    'should not publish with the cost «%s» or too much material (HU-041)',
    async (cost, material, message) => {
      fillValidPlan();
      form().patchValue({ cost, material });

      call('publish');
      await render();

      expect(api.publish).not.toHaveBeenCalled();
      expect(element().querySelector('.needs-section .field-error')?.textContent?.trim()).toBe(
        message,
      );
    },
  );

  it('should suggest nearby places and fill the meeting point with the chosen one (HU-071)', async () => {
    const campus = {
      name: 'Polideportivo Campus Sur',
      address: 'Avenida del Campus Sur, Madrid',
      latitude: 40.38853,
      longitude: -3.62699,
      distanceMeters: 350,
    };
    // jsdom has no matchMedia, which the list of PrimeNG reads
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    );
    location.current.mockResolvedValue({ latitude: 40.39, longitude: -3.63 });
    api.suggestPlaces.mockReturnValue(of([campus]));
    const field = element().querySelector('#placeName');
    expect(field?.getAttribute('role')).toBe('combobox');

    await call<Promise<void>>('searchPlaces', ' polideportivo ');
    await call<Promise<void>>('searchPlaces', 'polideportivo campus');

    // The approximate location of the device (rounded on it), asked once for every search
    expect(location.current).toHaveBeenCalledTimes(1);
    expect(location.current).toHaveBeenCalledWith();
    expect(api.suggestPlaces).toHaveBeenCalledWith('polideportivo', {
      latitude: 40.39,
      longitude: -3.63,
    });
    expect(call<unknown[]>('placeSuggestions')).toEqual([campus]);
    await render();
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(1);
    expect(document.querySelector('[role="option"]')?.textContent).toContain(
      'Avenida del Campus Sur, Madrid · 350 m',
    );
    expect(call('distance', 350)).toBe('350 m');
    expect(call('distance', 1240)).toBe('1,2 km');

    call('choosePlace', campus);
    await render();
    expect(form().getRawValue()).toMatchObject({
      placeName: 'Polideportivo Campus Sur',
      latitude: 40.3885,
      longitude: -3.627,
    });
    expect(element().querySelector('.meeting-coordinates')?.textContent).toContain(
      '40.3885, -3.627',
    );
  });

  it('should keep a place typed by hand, and the name of a chosen suggestion (HU-071)', async () => {
    location.current.mockResolvedValue({ latitude: 40.39, longitude: -3.63 });
    api.suggestPlaces.mockReturnValue(of([]));
    const input = element().querySelector<HTMLInputElement>('#placeName')!;

    input.value = 'Pistas de la Albufera';
    input.dispatchEvent(new Event('input'));
    await render();
    expect(form().getRawValue()['placeName']).toBe('Pistas de la Albufera');

    call('choosePlace', {
      name: 'Polideportivo Campus Sur',
      address: '',
      latitude: 40.3885,
      longitude: -3.627,
      distanceMeters: 300,
    });
    await render();
    expect(form().getRawValue()['placeName']).toBe('Polideportivo Campus Sur');
    expect(input.value).toBe('Polideportivo Campus Sur');
    expect(call('placeValue', { name: 'Polideportivo' })).toBe('Polideportivo');
  });

  it('should keep the answer of the last search when an older one arrives later', async () => {
    const place = (name: string) => ({
      name,
      address: '',
      latitude: 40.39,
      longitude: -3.63,
      distanceMeters: 0,
    });
    location.current.mockResolvedValue({ latitude: 40.39, longitude: -3.63 });
    const slow = new Subject<unknown[]>();
    api.suggestPlaces.mockReturnValueOnce(slow).mockReturnValueOnce(of([place('Polideportivo')]));

    const older = call<Promise<void>>('searchPlaces', 'pol');
    await call<Promise<void>>('searchPlaces', 'polideportivo');
    slow.next([place('Pollería')]);
    slow.complete();
    await older;

    expect(call<{ name: string }[]>('placeSuggestions').map(({ name }) => name)).toEqual([
      'Polideportivo',
    ]);
  });

  it('should search around the zone of the profile without location, and suggest nothing without either', async () => {
    location.current.mockRejectedValue(new LocationError('denied'));
    users.myProfile.mockReturnValue(
      of({
        userId: 'ana',
        displayName: 'Ana',
        zone: { name: 'Vallecas', latitude: 40.39, longitude: -3.63 },
      }),
    );
    api.suggestPlaces.mockReturnValue(of([]));

    await call<Promise<void>>('searchPlaces', 'padel');
    expect(api.suggestPlaces).toHaveBeenCalledWith(
      'padel',
      expect.objectContaining({ latitude: 40.39, longitude: -3.63 }),
    );

    users.myProfile.mockReturnValue(throwError(() => new Error('down')));
    fixture = TestBed.createComponent(PublishPlan);
    component = fixture.componentInstance as PublishPlan & Record<string, unknown>;
    await render();
    api.suggestPlaces.mockClear();
    await call<Promise<void>>('searchPlaces', 'padel');
    expect(api.suggestPlaces).not.toHaveBeenCalled();
    expect(call<unknown[]>('placeSuggestions')).toEqual([]);
  });

  it('should publish a plan with a minimum of participants and its deadline (HU-039)', async () => {
    api.publish.mockReturnValue(of({ id: 'plan-1' }));
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fillValidPlan();
    form().patchValue({ start: '120', spots: 3 });
    await render();
    expect(element().querySelector('.deadline-options')).toBeNull();

    form().patchValue({ hasMinimum: true, minParticipants: 2, minimumLead: 60 });
    await render();
    expect(element().querySelector('.deadline-options')?.textContent).toContain('1 h antes');
    call('publish');

    const sent = api.publish.mock.calls[0][0];
    expect(sent.minParticipants).toBe(2);
    expect(new Date(sent.startsAt).getTime() - new Date(sent.minimumDeadline).getTime()).toBe(
      60 * 60_000,
    );
  });

  it('should only offer the deadlines still possible and keep the minimum within the spots', async () => {
    fillValidPlan();
    form().patchValue({ start: '30', spots: 3, hasMinimum: true, minParticipants: 3 });
    await render();
    const options = () =>
      (component['deadlineOptions'] as () => { value: number }[])().map(({ value }) => value);
    // A plan in 30 minutes can only be checked at its start
    expect(options()).toEqual([0]);
    expect(
      (component['form'] as unknown as { value: { minimumLead: number } }).value.minimumLead,
    ).toBe(0);

    form().patchValue({ start: '180' });
    expect(options()).toEqual([120, 60, 30, 0]);

    form().patchValue({ spots: 2 });
    expect(
      (component['form'] as unknown as { value: { minParticipants: number } }).value
        .minParticipants,
    ).toBe(2);
  });

  it('should not send a deadline that is no longer possible', async () => {
    fillValidPlan();
    form().patchValue({ hasMinimum: true, minimumLead: 60 });
    // Checked in the component: the start (in 60 minutes) leaves no room for «1 h before»
    expect(call<Date | null>('minimumDeadline', new Date(Date.now() + 60 * 60_000))).toBeNull();
    expect(call<Date>('minimumDeadline', new Date(Date.now() + 120 * 60_000))).toBeInstanceOf(Date);
  });

  it('should not publish an incomplete plan', async () => {
    call('publish');
    await render();
    expect(api.publish).not.toHaveBeenCalled();
    expect(element().querySelector('.status-message')?.textContent).toContain('Revisa los campos');
    expect(element().textContent).toContain('Indica el punto de encuentro');
  });

  it('should accept a custom day and time within the next 48 hours', () => {
    const now = new Date(2026, 8, 28, 17, 0);
    form().patchValue({ start: 'custom', customDay: 0, customTime: '' });
    expect(call<Date | null>('startsAt', now)).toBeNull();
    form().patchValue({ customTime: '19:15' });
    expect(call<Date>('startsAt', now)).toEqual(new Date(2026, 8, 28, 19, 15));
    // Today's time that has passed is not tomorrow's: the day is chosen
    form().patchValue({ customTime: '16:58' });
    expect(call<Date | null>('startsAt', now)).toBeNull();
    form().patchValue({ customDay: 1, customTime: '21:30' });
    expect(call<Date>('startsAt', now)).toEqual(new Date(2026, 8, 29, 21, 30));
    form().patchValue({ customDay: 2, customTime: '17:00' });
    expect(call<Date>('startsAt', now)).toEqual(new Date(2026, 8, 30, 17, 0));
    // One minute beyond the 48 hours of the service
    form().patchValue({ customTime: '17:01' });
    expect(call<Date | null>('startsAt', now)).toBeNull();
  });

  it('should offer the day of another start: today, tomorrow or the day after', async () => {
    expect(element().querySelector('.day-options')).toBeNull();
    form().patchValue({ start: 'custom' });
    await render();

    const days = element().querySelector('.day-options')!;
    // Named by its visible label, for screen readers
    expect(element().querySelector('[aria-labelledby="customDay-label"]')).not.toBeNull();
    expect(element().querySelector('#customDay-label')?.textContent).toContain('Día');
    expect(days.textContent).toContain('Hoy');
    expect(days.textContent).toContain('Mañana');
    expect(days.textContent).toContain('Pasado mañana');
    expect(element().querySelector('label[for="customTime"]')?.textContent).toContain(
      'Hora de inicio',
    );
    expect(element().textContent).toContain('próximas 48 horas');
  });

  it('should publish a plan for tomorrow beyond the old 12 hours', () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.publish.mockReturnValue(of({ id: 'plan-1' }));
    fillValidPlan();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(Math.max(tomorrow.getHours(), 1), 0, 0, 0);
    const time = `${String(tomorrow.getHours()).padStart(2, '0')}:00`;
    form().patchValue({ start: 'custom', customDay: 1, customTime: time });

    call('publish');

    expect(new Date(api.publish.mock.calls[0][0].startsAt)).toEqual(tomorrow);
  });

  it('should explain that the time is out of range', async () => {
    fillValidPlan();
    form().patchValue({ start: 'custom', customTime: '' });
    call('publish');
    await render();
    expect(api.publish).not.toHaveBeenCalled();
    expect(element().querySelector('.status-message')?.textContent).toContain('próximas 48 horas');
    expect(element().querySelector('#customTime')).not.toBeNull();
  });

  it('should use the location of the device with meeting point precision', async () => {
    location.current.mockResolvedValue({ latitude: 40.391, longitude: -3.629 });
    await call<Promise<void>>('useMyLocation');
    await render();
    expect(location.current).toHaveBeenCalledWith(3);
    expect(element().querySelector('.meeting-coordinates')?.textContent).toContain(
      '40.391, -3.629',
    );
  });

  it('should show why the location or the publication failed', async () => {
    location.current.mockRejectedValue(new LocationError('denied'));
    await call<Promise<void>>('useMyLocation');
    await render();
    expect(element().querySelector('.status-message')?.textContent).toContain(
      'No se ha podido obtener tu ubicación',
    );

    api.publish.mockReturnValue(
      throwError(() => ({
        error: {
          code: 'plan.startsTooLate',
          detail: 'The plan must start within the next 48 hours',
        },
      })),
    );
    fillValidPlan();
    call('publish');
    await render();
    expect(element().querySelector('.status-message')?.textContent).toContain('próximas 48 horas');

    api.publish.mockReturnValue(throwError(() => ({})));
    call('publish');
    await render();
    expect(element().querySelector('.status-message')?.textContent).toContain(
      'No se ha podido publicar el plan',
    );

    location.current.mockRejectedValue(new Error('unexpected'));
    await call<Promise<void>>('useMyLocation');
    await render();
    expect(element().querySelector('.status-message')?.textContent).toContain(
      'No se ha podido obtener tu ubicación',
    );
  });

  it('should say how many plans at once my level allows when I reach the limit (HU-063)', async () => {
    api.publish.mockReturnValue(
      throwError(() => ({ status: 409, error: { code: 'plan.tooManyActive', max: 5 } })),
    );
    fillValidPlan();
    call('publish');
    await render();

    expect(element().querySelector('.status-message')?.textContent).toContain(
      'Ya tienes 5 planes publicados sin empezar, el máximo de tu nivel. Espera a que empiece alguno o cancela uno',
    );
  });

  it('should ask to wait when the publication limit is reached and keep the form', async () => {
    api.publish.mockReturnValue(
      throwError(() => ({ status: 429, error: { code: 'rate.limited', retryAfterSeconds: 610 } })),
    );
    fillValidPlan();
    call('publish');
    await render();

    expect(element().querySelector('.status-message')?.textContent).toContain(
      'Vas demasiado rápido. Vuelve a intentarlo en 11 min.',
    );
    expect((component['form'] as unknown as { value: { title: string } }).value.title).toBe(
      '  Partido de pádel  ',
    );
  });

  it('should translate the options when the language changes', async () => {
    TestBed.inject(TranslocoService).setActiveLang('en');
    await render();
    const labels = (component['startOptions'] as () => { label: string }[])().map((o) => o.label);
    expect(labels).toEqual(['In 30 min', 'In 1 h', 'In 2 h', 'In 3 h', 'Another day or time']);
    expect((component['dayOptions'] as () => { label: string }[])().map((o) => o.label)).toEqual([
      'Today',
      'Tomorrow',
      'Day after tomorrow',
    ]);
    expect((component['levelOptions'] as () => { label: string }[])()[0].label).toBe('Any');
    const groups = (
      component['activities'] as () => { label: string; items: { name: string }[] }[]
    )();
    expect(groups.map((group) => group.label)).toEqual([
      'Sport',
      'Culture',
      'Leisure',
      'Food and drink',
      'Other',
    ]);
    expect(groups[2].items[0].name).toBe('Board games');
    expect(element().querySelector('h1')?.textContent).toContain('Publish a plan');
  });

  describe('activities by category (HU-068)', () => {
    const control = (name: string) =>
      (
        component['form'] as unknown as {
          controls: Record<string, { value: string; valid: boolean }>;
        }
      ).controls[name];
    const isOther = () => (component['isOther'] as () => boolean)();

    it('should group the activities and put «other» last, with the new ones among their category', () => {
      const groups = (
        component['activities'] as () => { category: string; items: { code: string }[] }[]
      )();

      expect(groups.map((group) => group.category)).toEqual([
        'SPORT',
        'CULTURE',
        'LEISURE',
        'FOOD_DRINK',
        'OTHER',
      ]);
      const codes = (category: string) =>
        groups.find((group) => group.category === category)?.items.map((item) => item.code);
      expect(codes('SPORT')).toContain('YOGA');
      expect(codes('CULTURE')).toEqual(['CINEMA', 'CONCERTS', 'THEATER', 'MUSEUMS_EXHIBITIONS']);
      expect(codes('FOOD_DRINK')).toEqual(['TAPAS', 'MEAL', 'COFFEE']);
      expect(codes('OTHER')).toEqual(['OTHER']);
    });

    it('should ask for a name only when the activity is «other» and send it trimmed', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      api.publish.mockReturnValue(of({ id: 'plan-1' }));
      fillValidPlan();
      form().patchValue({ activity: 'OTHER' });
      await render();

      expect(isOther()).toBe(true);
      expect(element().querySelector('#activityOther')).not.toBeNull();
      expect(control('activityOther').valid).toBe(false);
      call('publish');
      expect(api.publish).not.toHaveBeenCalled();

      form().patchValue({ activityOther: '  Taller de cerámica ' });
      call('publish');

      expect(api.publish.mock.calls[0][0]).toMatchObject({
        activity: 'OTHER',
        activityOther: 'Taller de cerámica',
      });
      expect(navigate).toHaveBeenCalled();
    });

    it('should forget the name when another activity is chosen and not send it', async () => {
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      api.publish.mockReturnValue(of({ id: 'plan-1' }));
      fillValidPlan();
      form().patchValue({ activity: 'OTHER', activityOther: 'Cerámica' });
      await render();

      form().patchValue({ activity: 'YOGA' });
      await render();

      expect(isOther()).toBe(false);
      expect(element().querySelector('#activityOther')).toBeNull();
      expect(control('activityOther').value).toBe('');
      call('publish');
      expect(api.publish.mock.calls[0][0]).toMatchObject({ activity: 'YOGA', activityOther: null });
    });
  });

  describe('who comes with me (HU-069)', () => {
    const controls = () =>
      (component['form'] as unknown as { controls: Record<string, { value: unknown }> }).controls;

    it('should be on by default for one spot and follow the spots until the person decides', () => {
      expect(controls()['chooseCompanion'].value).toBe(true);

      form().patchValue({ spots: 3 });
      expect(controls()['chooseCompanion'].value).toBe(false);
      form().patchValue({ spots: 1 });
      expect(controls()['chooseCompanion'].value).toBe(true);
    });

    it('should stop following the spots once the person chose, and send the choice', async () => {
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      api.publish.mockReturnValue(of({ id: 'plan-1' }));
      fillValidPlan();
      const control = (
        component['form'] as unknown as { controls: Record<string, { markAsDirty(): void }> }
      ).controls['chooseCompanion'];
      form().patchValue({ chooseCompanion: false });
      control.markAsDirty();

      form().patchValue({ spots: 1 });
      call('publish');

      expect(api.publish.mock.calls[0][0]).toMatchObject({ spots: 1, chooseCompanion: false });
    });

    it('should send who the plan is for, everyone at any age unless chosen', async () => {
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      api.publish.mockReturnValue(of({ id: 'plan-1' }));
      fillValidPlan();
      call('publish');
      expect(api.publish.mock.calls[0][0].audience).toEqual({
        gender: 'ALL',
        minAge: null,
        maxAge: null,
      });

      fillValidPlan();
      form().patchValue({ audienceGender: 'WOMAN', minAge: 25, maxAge: 40 });
      call('publish');
      expect(api.publish.mock.calls[1][0].audience).toEqual({
        gender: 'WOMAN',
        minAge: 25,
        maxAge: 40,
      });
    });

    it('should show the option in the form', async () => {
      await render();

      expect(element().querySelector('.companion-switch')).not.toBeNull();
      expect(element().querySelector('.companion-row')?.textContent).toContain(
        'Elegir a quién acompaño',
      );
    });
  });

  describe('plan from a sentence (HU-010)', () => {
    const draft = (changes: object = {}) => ({
      activity: 'PADEL',
      title: 'Pádel, falta uno',
      description: 'Nivel medio',
      place: 'la Albufera',
      meetingPoint: { name: 'Pistas de la Albufera', latitude: 40.39641, longitude: -3.62974 },
      startsAt: new Date(2026, 10, 16, 19, 5).toISOString(),
      spots: 1,
      level: 'INTERMEDIATE',
      minParticipants: null,
      missing: [],
      warnings: [],
      ...changes,
    });
    const message = () =>
      (component['draftMessage'] as () => { key: string; params?: object } | null)();

    beforeEach(() => location.current.mockResolvedValue({ latitude: 40.39, longitude: -3.63 }));

    it('should ask the service with the position and the time zone and fill in the form', async () => {
      api.draft.mockReturnValue(of(draft()));

      await call<Promise<void>>('describe', 'Pádel hoy a las 7 en la Albufera, falta uno');

      expect(api.draft).toHaveBeenCalledWith(
        'Pádel hoy a las 7 en la Albufera, falta uno',
        { latitude: 40.39, longitude: -3.63 },
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      expect(form().getRawValue()).toMatchObject({
        activity: 'PADEL',
        title: 'Pádel, falta uno',
        description: 'Nivel medio',
        placeName: 'Pistas de la Albufera',
        latitude: 40.3964,
        longitude: -3.6297,
        start: 'custom',
        customTime: '19:05',
        spots: 1,
        level: 'INTERMEDIATE',
      });
      expect(message()).toEqual({ key: 'publish.draft.done' });
      expect(api.publish).not.toHaveBeenCalled();
    });

    it('should choose the day of a start tomorrow', async () => {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(9, 30, 0, 0);
      api.draft.mockReturnValue(of(draft({ startsAt: tomorrow.toISOString() })));

      await call<Promise<void>>('describe', 'Pádel mañana a las 9:30 en la Albufera');

      expect(form().getRawValue()).toMatchObject({
        start: 'custom',
        customDay: 1,
        customTime: '09:30',
      });
    });

    it('should list what is missing and keep what the person already wrote', async () => {
      form().patchValue({ description: 'Mis detalles' });
      api.draft.mockReturnValue(
        of(
          draft({
            title: null,
            description: null,
            startsAt: null,
            meetingPoint: null,
            missing: ['title', 'meetingPoint', 'startsAt'],
          }),
        ),
      );

      await call<Promise<void>>('describe', 'Pádel esta tarde');

      expect(form().getRawValue()).toMatchObject({
        description: 'Mis detalles',
        placeName: 'la Albufera',
        title: '',
      });
      expect(message()?.key).toBe('publish.draft.missing');
      expect(JSON.stringify(message()?.params)).toContain('título');
      expect(
        (component['form'] as { controls: { title: { touched: boolean } } }).controls.title.touched,
      ).toBe(true);
    });

    it('should explain a time outside the next hours and a place that was not found', async () => {
      api.draft.mockReturnValue(
        of(draft({ startsAt: null, missing: ['startsAt'], warnings: ['startsAt.window'] })),
      );
      await call<Promise<void>>('describe', 'Pádel dentro de tres días');
      expect(message()).toEqual({ key: 'publish.draft.timeWindow', params: { hours: 48 } });

      api.draft.mockReturnValue(
        of(
          draft({
            meetingPoint: null,
            missing: ['meetingPoint'],
            warnings: ['meetingPoint.notFound'],
          }),
        ),
      );
      await call<Promise<void>>('describe', 'Pádel en un sitio raro');
      expect(message()).toEqual({
        key: 'publish.draft.placeNotFound',
        params: { place: 'la Albufera' },
      });
    });

    it('should turn a minimum of participants on', async () => {
      api.draft.mockReturnValue(of(draft({ spots: 4, minParticipants: 3 })));

      await call<Promise<void>>('describe', 'Fútbol, faltan cuatro, mínimo tres');

      expect(form().getRawValue()).toMatchObject({
        spots: 4,
        hasMinimum: true,
        minParticipants: 3,
      });
    });

    it('should say that the assistant is not available and leave the form as it is', async () => {
      api.draft.mockReturnValue(throwError(() => ({ error: { code: 'draft.unavailable' } })));

      await call<Promise<void>>('describe', 'Pádel hoy');

      expect(message()).toEqual({ key: 'errors.draft.unavailable' });
      expect(form().getRawValue()).toMatchObject({ activity: '', title: '' });
      expect(component['drafting']).toBeDefined();
      expect((component['drafting'] as () => boolean)()).toBe(false);
    });

    it('should say that the position is needed when there is none', async () => {
      location.current.mockRejectedValue(new LocationError('denied'));
      users.myProfile.mockReturnValue(of({ zone: null }));

      await call<Promise<void>>('describe', 'Pádel hoy');

      expect(message()).toEqual({ key: 'publish.draft.noLocation' });
      expect(api.draft).not.toHaveBeenCalled();
      location.current.mockReset();
    });
  });

  describe('accessibility of the place (HU-046)', () => {
    const box = (feature: string) =>
      element().querySelector<HTMLInputElement>(`#accessibility-${feature}`)!;

    it('should offer the features as a group of boxes named by its legend, with what it means', () => {
      const fieldset = element().querySelector('fieldset.accessibility-fieldset');
      expect(fieldset?.querySelector('legend')?.textContent).toContain('Accesibilidad del lugar');
      expect(fieldset?.querySelector('legend')?.textContent).toContain('(opcional)');
      // The help says that it is what the organizer declares, and it is read with the group
      expect(fieldset?.getAttribute('aria-describedby')).toBe('accessibility-hint');
      expect(element().querySelector('#accessibility-hint')?.textContent).toContain(
        'Lo declaras tú',
      );
      const labels = [...(fieldset?.querySelectorAll('label') ?? [])];
      expect(labels.map((label) => label.textContent?.trim())).toEqual([
        'Accesible en silla de ruedas',
        'Acceso sin escalones',
        'Aseo adaptado',
        'Aparcamiento adaptado',
      ]);
      // Each label names its box
      for (const label of labels) {
        const input = element().querySelector(`#${label.getAttribute('for')}`);
        expect(input?.getAttribute('type')).toBe('checkbox');
        expect((input as HTMLInputElement).checked).toBe(false);
      }
    });

    it('should send what the organizer ticked with the meeting point', async () => {
      api.publish.mockReturnValue(of({ id: 'plan-1' }));
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fillValidPlan();
      box('WHEELCHAIR_ACCESSIBLE').click();
      box('ACCESSIBLE_TOILET').click();
      box('STEP_FREE_ACCESS').click();
      box('STEP_FREE_ACCESS').click();
      await render();
      expect(box('WHEELCHAIR_ACCESSIBLE').checked).toBe(true);

      call('publish');

      expect(api.publish.mock.calls[0][0].meetingPoint).toEqual({
        name: 'Pistas del polideportivo',
        latitude: 40.391,
        longitude: -3.629,
        accessibility: ['WHEELCHAIR_ACCESSIBLE', 'ACCESSIBLE_TOILET'],
      });
    });

    it('should not send the list when nothing is ticked, so nothing is declared', () => {
      api.publish.mockReturnValue(of({ id: 'plan-1' }));
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fillValidPlan();

      call('publish');

      expect('accessibility' in api.publish.mock.calls[0][0].meetingPoint).toBe(false);
    });

    it('should explain a feature the service does not accept', async () => {
      api.publish.mockReturnValue(
        throwError(() => ({ status: 400, error: { code: 'plan.accessibility' } })),
      );
      fillValidPlan();
      call('publish');
      await render();
      expect(element().querySelector('.status-message')?.textContent).toContain(
        'Alguna característica de accesibilidad del lugar no es válida.',
      );
    });

    it('should name the features in the active language', async () => {
      TestBed.inject(TranslocoService).setActiveLang('en');
      await render();
      expect(element().querySelector('fieldset legend')?.textContent).toContain(
        'Accessibility of the place',
      );
      expect(
        element()
          .querySelector('label[for="accessibility-ACCESSIBLE_PARKING"]')
          ?.textContent?.trim(),
      ).toBe('Accessible parking');
    });
  });
});
