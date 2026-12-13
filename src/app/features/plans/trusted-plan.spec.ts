import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, of, Subject, throwError } from 'rxjs';
import { translocoTesting } from '@testing/transloco-testing';
import { TrustedLinksApi } from '@core/api/trusted-links-api';
import { Language } from '@core/i18n/language';
import { TrustedPlan } from '@shared/model/trusted-link';
import { TrustedPlanPage } from './trusted-plan';

const TOKEN = 's3cr3t-of-43-characters';

const PLAN: TrustedPlan = {
  title: 'Pádel 2 contra 2',
  activity: 'PADEL',
  activityOther: null,
  meetingPoint: { name: 'Pistas de la Albufera', latitude: 40.3912, longitude: -3.6288 },
  startsAt: '2026-11-25T17:30:00Z',
  endsAt: '2026-11-25T20:30:00Z',
  status: 'OPEN',
  organizerName: 'Ana García',
  sharedBy: 'Lucía Martín',
  expiresAt: '2026-11-25T20:30:00Z',
};

describe('TrustedPlanPage', () => {
  let fixture: ComponentFixture<TrustedPlanPage>;
  const api = { plan: vi.fn((): Observable<TrustedPlan> => of(PLAN)) };
  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => element().querySelector(selector)?.textContent ?? '';
  const meta = (name: string) =>
    document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? null;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const create = async (token = TOKEN) => {
    fixture = TestBed.createComponent(TrustedPlanPage);
    fixture.componentRef.setInput('token', token);
    await render();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api.plan.mockReturnValue(of(PLAN));
    TestBed.configureTestingModule({
      imports: [TrustedPlanPage, translocoTesting()],
      providers: [provideRouter([]), { provide: TrustedLinksApi, useValue: api }],
    });
  });

  afterEach(() => fixture?.destroy());

  it('should show the plan, its start and end, the exact place, who organizes it and who shares it', async () => {
    await create();

    expect(api.plan).toHaveBeenCalledWith(TOKEN);
    expect(text('h1')).toContain('Plan compartido contigo');
    expect(text('.trusted-intro__text')).toContain('Lucía Martín te ha compartido este plan');
    expect(text('.trusted-card__title')).toBe('Pádel 2 contra 2');
    expect(text('.trusted-card__activity')).toContain('Pádel');
    expect(text('.trusted-starts')).toContain('25 de noviembre');
    expect(text('.trusted-ends')).toContain('25 de noviembre');
    expect(text('.trusted-starts')).not.toBe(text('.trusted-ends'));
    expect(text('.trusted-place')).toContain('Pistas de la Albufera');
    expect(text('.trusted-organizer')).toBe('Ana García');
    expect(text('.trusted-shared-by')).toBe('Lucía Martín');
    expect(text('.trusted-valid')).toContain('Este enlace funciona hasta el');
    expect(text('.trusted-read-only')).toContain('solo lectura');
  });

  it('should say in which time zone the times are, which may not be that of the plan', async () => {
    await create();

    const zoneOf = (at: string) =>
      new Intl.DateTimeFormat(TestBed.inject(Language).locale(), { timeZoneName: 'short' })
        .formatToParts(new Date(at))
        .find(({ type }) => type === 'timeZoneName')!.value;
    expect(text('.trusted-starts')).toContain(zoneOf(PLAN.startsAt));
    expect(text('.trusted-ends')).toContain(zoneOf(PLAN.endsAt));
    expect(text('.trusted-valid')).toContain(zoneOf(PLAN.expiresAt));
  });

  it('should link to the map without telling the other site where the person comes from', async () => {
    await create();

    const map = element().querySelector<HTMLAnchorElement>('.trusted-place a')!;
    expect(map.href).toBe(
      'https://www.openstreetmap.org/?mlat=40.3912&mlon=-3.6288#map=17/40.3912/-3.6288',
    );
    expect(map.rel).toContain('noreferrer');
    expect(map.rel).toContain('noopener');
    expect(map.getAttribute('referrerpolicy')).toBe('no-referrer');
    // Nothing of another site is loaded in the page (a map, an image): only the link
    expect(element().querySelector('img, iframe, script, link')).toBeNull();
  });

  it('should keep the page out of search engines and send no referrer, only while it is open', async () => {
    await create();
    expect(meta('robots')).toBe('noindex, nofollow');
    expect(meta('referrer')).toBe('no-referrer');

    fixture.destroy();
    expect(meta('robots')).toBeNull();
    expect(meta('referrer')).toBeNull();
  });

  it.each([
    ['OPEN', 'Previsto'],
    ['FULL', 'Previsto'],
    ['IN_PROGRESS', 'En curso'],
    ['FINISHED', 'Terminado'],
  ] as const)('should say in words that a plan %s is «%s»', async (status, label) => {
    api.plan.mockReturnValue(of({ ...PLAN, status }));
    await create();

    expect(text('.trusted-status')).toContain(`Estado: ${label}`);
    expect(element().querySelector('.trusted-status--cancelled')).toBeNull();
  });

  it('should say clearly that a cancelled plan is not happening', async () => {
    api.plan.mockReturnValue(of({ ...PLAN, status: 'CANCELLED' }));
    await create();

    expect(text('.trusted-status--cancelled')).toContain('Cancelado: el plan no se hace');
    expect(text('.trusted-card__title')).toBe('Pádel 2 contra 2');
  });

  it('should name an activity that is not in the list', async () => {
    api.plan.mockReturnValue(of({ ...PLAN, activity: 'OTHER', activityOther: 'Escalada' }));
    await create();

    expect(text('.trusted-card__activity')).toContain('Escalada');
  });

  it.each([
    ['a link that never existed, expired or was revoked', { code: 'trustedLink.notFound' }],
    ['an answer without a code', null],
  ])('should show one generic message for %s', async (_case, error) => {
    api.plan.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404, error })));
    await create();

    const unavailable = element().querySelector('.trusted-unavailable')!;
    expect(unavailable.getAttribute('role')).toBe('alert');
    expect(text('.trusted-unavailable h1')).toBe('Este enlace ya no está disponible');
    expect(element().querySelector('.trusted-card')).toBeNull();
    expect(element().querySelector('.trusted-retry')).toBeNull();
    // No way in from here: nothing asks the person to sign in
    expect(element().querySelector('a[href*="login"]')).toBeNull();
  });

  it('should treat an answer that is not a plan as a link that shows nothing', async () => {
    api.plan.mockReturnValue(of({} as TrustedPlan));
    await create();

    expect(text('.trusted-unavailable h1')).toBe('Este enlace ya no está disponible');
  });

  it('should offer to try again when the plan could not be asked for, and show it then', async () => {
    api.plan.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 429, error: { code: 'rate.limited' } })),
    );
    await create();
    expect(text('.trusted-error')).toContain('No se ha podido cargar el plan');
    expect(element().querySelector('.trusted-unavailable')).toBeNull();

    element().querySelector<HTMLButtonElement>('.trusted-retry button')!.click();
    await render();

    expect(api.plan).toHaveBeenCalledTimes(2);
    expect(text('.trusted-card__title')).toBe('Pádel 2 contra 2');
  });

  it('should say that the plan is loading and show only the plan of the last link', async () => {
    const first = new Subject<TrustedPlan>();
    api.plan.mockReturnValueOnce(first);
    await create();
    expect(element().querySelector('[role="status"]')?.textContent).toContain('Cargando el plan');

    api.plan.mockReturnValueOnce(of({ ...PLAN, title: 'Otro plan' }));
    fixture.componentRef.setInput('token', 'another-secret');
    await render();
    first.next(PLAN);
    await render();

    expect(api.plan).toHaveBeenLastCalledWith('another-secret');
    expect(text('.trusted-card__title')).toBe('Otro plan');
  });

  it('should never keep the secret in the storage nor write it to the console', async () => {
    const stores = vi.spyOn(Storage.prototype, 'setItem');
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    api.plan.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    await create();
    api.plan.mockReturnValue(of(PLAN));
    element().querySelector<HTMLButtonElement>('.trusted-retry button')!.click();
    await render();

    const written = [stores, ...logs].flatMap((spy) => spy.mock.calls.flat().map(String));
    expect(written.some((value) => value.includes(TOKEN))).toBe(false);
    expect(element().textContent).not.toContain(TOKEN);
    [stores, ...logs].forEach((spy) => spy.mockRestore());
  });

  it('should show the page in English too', async () => {
    await create();
    TestBed.inject(TranslocoService).setActiveLang('en');
    await render();

    expect(text('h1')).toContain('A plan shared with you');
    expect(text('.trusted-status')).toContain('Status: Scheduled');
    expect(text('.trusted-shared-by')).toBe('Lucía Martín');
  });
});
