import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, of, Subject, throwError } from 'rxjs';
import { translocoTesting } from '@testing/transloco-testing';
import { TrustedLinksApi } from '@core/api/trusted-links-api';
import { NativePlatform } from '@core/platform';
import { Plan } from '@shared/model/published-plan';
import { CreatedTrustedLink, TrustedLink } from '@shared/model/trusted-link';
import { TrustedContact } from './trusted-contact';

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const PLAN: Plan = {
  id: 'plan-1',
  organizerId: 'me',
  organizerName: 'Ana',
  activity: 'PADEL',
  title: 'Pádel 2 contra 2',
  description: null,
  meetingPoint: { name: 'Pistas', latitude: 40.391, longitude: -3.629 },
  startsAt: minutesFromNow(90),
  spots: 3,
  occupied: 1,
  freeSpots: 2,
  level: null,
  status: 'OPEN',
  publishedAt: new Date().toISOString(),
  participants: [],
  waitlist: [],
};

const link = (id: string): TrustedLink => ({
  id,
  planId: 'plan-1',
  createdAt: '2026-11-25T17:00:00Z',
  expiresAt: '2026-11-25T21:30:00Z',
});
const URL_OF_LINK = 'https://oneleft.test/trusted/s3cr3t-of-43-characters';
const CREATED: CreatedTrustedLink = { ...link('new'), url: URL_OF_LINK, token: 's3cr3t' };

describe('TrustedContact', () => {
  let fixture: ComponentFixture<TrustedContact>;
  const api = {
    mine: vi.fn((): Observable<TrustedLink[]> => of([])),
    create: vi.fn((): Observable<CreatedTrustedLink> => of(CREATED)),
    revoke: vi.fn((): Observable<void> => of(undefined)),
  };
  const platform = { isNative: vi.fn(() => false), share: vi.fn(() => Promise.resolve()) };
  const clipboard = { writeText: vi.fn((): Promise<void> => Promise.resolve()) };
  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => element().querySelector(selector)?.textContent ?? '';
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const create = async (plan: Plan = PLAN) => {
    fixture = TestBed.createComponent(TrustedContact);
    fixture.componentRef.setInput('plan', plan);
    await render();
  };
  const click = async (selector: string) => {
    element().querySelector<HTMLButtonElement>(`${selector} button`)!.click();
    await render();
  };
  /** A browser with or without the Web Share API */
  const webShare = (share?: (data: ShareData) => Promise<void>) =>
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });

  beforeEach(() => {
    vi.clearAllMocks();
    api.mine.mockReturnValue(of([]));
    api.create.mockReturnValue(of(CREATED));
    api.revoke.mockReturnValue(of(undefined));
    platform.isNative.mockReturnValue(false);
    clipboard.writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
    webShare(undefined);
    TestBed.configureTestingModule({
      imports: [TrustedContact, translocoTesting()],
      providers: [
        { provide: TrustedLinksApi, useValue: api },
        { provide: NativePlatform, useValue: platform },
      ],
    });
  });

  afterEach(() => webShare(undefined));

  it('should say what the contact will see, that the link is shown once and when it stops working', async () => {
    await create();

    expect(api.mine).toHaveBeenCalledWith('plan-1');
    const section = element().querySelector('section')!;
    expect(section.getAttribute('aria-labelledby')).toBe('trusted-contact-title');
    expect(text('#trusted-contact-title')).toContain('Contacto de confianza');
    const facts = text('.trusted-contact__facts');
    expect(facts).toContain('punto de encuentro exacto');
    expect(facts).toContain('quién organiza');
    expect(facts).toContain('solo se muestra una vez');
    expect(facts).toContain('cuando el plan termina');
    expect(text('.trusted-contact__create')).toContain('Crear enlace y compartir');
    expect(element().querySelector('.trusted-links')).toBeNull();
  });

  it('should list my links in force with when they expire, without any address', async () => {
    api.mine.mockReturnValue(of([link('l1'), link('l2')]));
    await create();

    const links = [...element().querySelectorAll('.trusted-link')];
    expect(links).toHaveLength(2);
    expect(links[0].textContent).toContain('Enlace 1');
    expect(links[1].textContent).toContain('Enlace 2');
    expect(links[0].textContent).toMatch(/Creado el .*2026.* · caduca el .*2026/);
    expect(element().textContent).not.toContain('/trusted/');
  });

  it('should create a link and open the share sheet of the browser with it', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(() => Promise.resolve());
    webShare(share);
    await create();

    await click('.trusted-contact__create');

    expect(api.create).toHaveBeenCalledWith('plan-1');
    expect(share).toHaveBeenCalledWith({
      title: PLAN.title,
      text: expect.stringContaining('Pádel 2 contra 2'),
      url: URL_OF_LINK,
    });
    expect(clipboard.writeText).not.toHaveBeenCalled();
    // The address stays on the screen, with the warning, until I am done
    const created = element().querySelector<HTMLElement>('.trusted-created')!;
    expect(created.getAttribute('role')).toBe('group');
    expect(created.textContent).toContain(URL_OF_LINK);
    expect(created.textContent).toContain('Solo lo verás esta vez');
    expect(document.activeElement).toBe(created);
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
  });

  it('should share with the native sheet inside the Android app', async () => {
    platform.isNative.mockReturnValue(true);
    await create();

    await click('.trusted-contact__create');

    expect(platform.share).toHaveBeenCalledWith(
      expect.objectContaining({ title: PLAN.title, url: URL_OF_LINK }),
    );
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('should keep the link on the screen when the sheet is closed, and share it again on demand', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(() =>
      Promise.reject(new DOMException('', 'AbortError')),
    );
    webShare(share);
    await create();

    await click('.trusted-contact__create');
    expect(text('.trusted-created')).toContain(URL_OF_LINK);
    expect(element().querySelector('.trusted-contact__outcome--error')).toBeNull();

    await click('.trusted-share');
    expect(share).toHaveBeenCalledTimes(2);
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it('should copy the link and say so in a live region where there is no share sheet', async () => {
    await create();

    await click('.trusted-contact__create');

    expect(clipboard.writeText).toHaveBeenCalledWith(URL_OF_LINK);
    const status = element().querySelector('.trusted-contact__status')!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Enlace copiado');
    expect(element().querySelector('.trusted-share')).toBeNull();
    expect(element().querySelector('.trusted-copy')).not.toBeNull();
  });

  it('should say that the link could not be copied, leaving it to copy by hand', async () => {
    clipboard.writeText.mockRejectedValue(new Error('denied'));
    await create();

    await click('.trusted-contact__create');

    expect(text('.trusted-contact__outcome--error')).toContain('No se ha podido copiar');
    expect(text('.trusted-created__url')).toContain(URL_OF_LINK);
  });

  it('should forget the address once I am done and never keep it in the storage', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    await create();
    await click('.trusted-contact__create');

    await click('.trusted-done');

    expect(element().textContent).not.toContain(URL_OF_LINK);
    expect(element().querySelector('.trusted-created')).toBeNull();
    expect(element().querySelector('.trusted-contact__create')).not.toBeNull();
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
    expect(stored).not.toHaveBeenCalled();
    stored.mockRestore();
    expect(document.activeElement).toBe(element().querySelector('.trusted-contact__create button'));
  });

  it('should take the focus to the list, not to the disabled button, once the last link allowed is done', async () => {
    api.mine.mockReturnValue(of(['a', 'b', 'c', 'd'].map(link)));
    await create();
    await click('.trusted-contact__create');

    await click('.trusted-done');

    const button = element().querySelector<HTMLButtonElement>('.trusted-contact__create button')!;
    expect(button.disabled).toBe(true);
    const title = element().querySelector('.trusted-contact__list-title');
    expect(title?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(title);
  });

  it('should not let me create more links than the limit and say why', async () => {
    api.mine.mockReturnValue(of(['a', 'b', 'c', 'd', 'e'].map(link)));
    await create();

    const button = element().querySelector<HTMLButtonElement>('.trusted-contact__create button')!;
    expect(button.disabled).toBe(true);
    expect(text('.trusted-contact__limit')).toContain('Tienes 5 enlaces en vigor');
  });

  it.each([
    ['trustedLink.limit', 409, 'Ya tienes 5 enlaces en vigor'],
    ['trustedLink.planOver', 409, 'El plan ya ha terminado o se ha cancelado'],
    ['plan.notParticipant', 403, 'No estás apuntado a este plan'],
    ['unknown.code', 500, 'No se ha podido crear el enlace'],
  ])('should say why a link could not be created (%s)', async (code, status, message) => {
    api.create.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status, error: { code } })),
    );
    await create();

    await click('.trusted-contact__create');

    expect(text('.trusted-contact__outcome--error')).toContain(message);
    expect(element().querySelector('.trusted-created')).toBeNull();
    // The list is asked for again: it may be behind
    expect(api.mine).toHaveBeenCalledTimes(2);
  });

  it('should keep the message of a failed link when the list cannot be read again either', async () => {
    api.mine.mockReturnValueOnce(of([link('l1')]));
    api.mine.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
    api.create.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    await create();

    await click('.trusted-contact__create');

    expect(api.mine).toHaveBeenCalledTimes(2);
    expect(text('.trusted-contact__outcome--error')).toContain('No se ha podido crear el enlace');
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
    expect(element().querySelector('.trusted-contact__failed')).toBeNull();
  });

  it('should drop the failure of a link of a plan that is no longer on the screen', async () => {
    const answer = new Subject<CreatedTrustedLink>();
    api.create.mockReturnValue(answer);
    await create();
    await click('.trusted-contact__create');

    fixture.componentRef.setInput('plan', { ...PLAN, id: 'plan-2' });
    await render();
    answer.error(new HttpErrorResponse({ status: 409, error: { code: 'trustedLink.limit' } }));
    await render();

    expect(element().querySelector('.trusted-contact__outcome')).toBeNull();
    expect(api.mine).toHaveBeenCalledTimes(2);
    expect(api.mine).toHaveBeenLastCalledWith('plan-2');
  });

  it('should ask before revoking, and keep the link when I say no', async () => {
    api.mine.mockReturnValue(of([link('l1')]));
    await create();

    await click('.trusted-link__revoke');
    const confirm = element().querySelector<HTMLElement>('.trusted-link__confirm')!;
    expect(confirm.getAttribute('role')).toBe('group');
    expect(confirm.getAttribute('aria-label')).toContain('Revocar el enlace 1');
    expect(confirm.textContent).toContain('Quien lo tenga dejará de ver el plan');
    expect(document.activeElement).toBe(confirm);
    expect(api.revoke).not.toHaveBeenCalled();

    await click('.revoke-keep');
    expect(element().querySelector('.trusted-link__confirm')).toBeNull();
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
    expect(api.revoke).not.toHaveBeenCalled();
  });

  it('should revoke a link after confirming and say so', async () => {
    api.mine.mockReturnValue(of([link('l1'), link('l2')]));
    await create();

    await click('.trusted-link__revoke');
    await click('.revoke-yes');

    expect(api.revoke).toHaveBeenCalledWith('plan-1', 'l1');
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
    expect(text('.trusted-contact__status')).toContain('Enlace revocado');
    expect(document.activeElement).toBe(element().querySelector('.trusted-contact__status'));
  });

  it('should take the address off the screen when its link is revoked', async () => {
    await create();
    await click('.trusted-contact__create');

    await click('.trusted-link__revoke');
    await click('.revoke-yes');

    expect(api.revoke).toHaveBeenCalledWith('plan-1', 'new');
    expect(element().textContent).not.toContain(URL_OF_LINK);
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(0);
  });

  it('should keep the address on the screen when another link is revoked', async () => {
    api.mine.mockReturnValue(of([link('l1')]));
    await create();
    await click('.trusted-contact__create');

    await click('[data-revoke-for="l1"]');
    await click('.revoke-yes');

    expect(api.revoke).toHaveBeenCalledWith('plan-1', 'l1');
    expect(text('.trusted-created__url')).toContain(URL_OF_LINK);
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
  });

  it('should say that a link could not be revoked and keep it in the list', async () => {
    api.mine.mockReturnValue(of([link('l1')]));
    api.revoke.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    await create();

    await click('.trusted-link__revoke');
    await click('.revoke-yes');

    expect(text('.trusted-contact__outcome--error')).toContain('No se ha podido revocar');
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
  });

  it.each([404, 403])(
    'should show nothing when the links are not mine to read (%s)',
    async (status) => {
      api.mine.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
      await create();

      expect(element().querySelector('.trusted-contact')).toBeNull();
    },
  );

  it.each([0, 500, 503, 429])(
    'should say that the links could not be read and let me try again (%s)',
    async (status) => {
      api.mine.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
      api.mine.mockReturnValueOnce(of([link('l1')]));
      await create();

      expect(text('.trusted-contact__failed')).toContain('No se han podido cargar tus enlaces');
      expect(element().querySelector('.trusted-contact__create')).toBeNull();

      await click('.trusted-contact__retry');

      expect(api.mine).toHaveBeenCalledTimes(2);
      expect(element().querySelector('.trusted-contact__failed')).toBeNull();
      expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
      expect(element().querySelector('.trusted-contact__create')).not.toBeNull();
      expect(document.activeElement).toBe(element().querySelector('.trusted-contact__title'));
    },
  );

  it('should list the links still in force of a cancelled plan, to revoke them, and create no more', async () => {
    api.mine.mockReturnValue(of([link('l1')]));
    await create({ ...PLAN, status: 'CANCELLED' });

    expect(text('.trusted-contact__cancelled')).toContain('El plan se ha cancelado');
    expect(element().querySelector('.trusted-contact__facts')).toBeNull();
    expect(element().querySelector('.trusted-contact__create')).toBeNull();
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);

    await click('.trusted-link__revoke');
    await click('.revoke-yes');

    expect(api.revoke).toHaveBeenCalledWith('plan-1', 'l1');
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(0);
    // The section stays after its last link, so that the revocation is announced and the focus is not lost
    expect(text('.trusted-contact__status')).toContain('Enlace revocado');
    expect(document.activeElement).toBe(element().querySelector('.trusted-contact__status'));
  });

  it('should keep the section and its focus while the links of a cancelled plan are read again', async () => {
    const again = new Subject<TrustedLink[]>();
    api.mine.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 503 })));
    api.mine.mockReturnValueOnce(again);
    await create({ ...PLAN, status: 'CANCELLED' });
    expect(text('.trusted-contact__failed')).toContain('No se han podido cargar tus enlaces');

    await click('.trusted-contact__retry');

    expect(text('.trusted-contact')).toContain('Cargando tus enlaces');
    expect(document.activeElement).toBe(element().querySelector('.trusted-contact__title'));

    again.next([link('l1')]);
    await render();

    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
    expect(document.activeElement).toBe(element().querySelector('.trusted-contact__title'));
  });

  it('should show nothing for a cancelled plan without links in force', async () => {
    const answer = new Subject<TrustedLink[]>();
    api.mine.mockReturnValue(answer);
    await create({ ...PLAN, status: 'CANCELLED' });
    // Not even while loading: most cancelled plans have nothing to revoke
    expect(element().querySelector('.trusted-contact')).toBeNull();

    answer.next([]);
    await render();

    expect(api.mine).toHaveBeenCalledWith('plan-1');
    expect(element().querySelector('.trusted-contact')).toBeNull();
  });

  it('should take the focus to the list once done with a link of a plan cancelled meanwhile', async () => {
    await create();
    await click('.trusted-contact__create');
    fixture.componentRef.setInput('plan', { ...PLAN, status: 'CANCELLED' });
    await render();

    await click('.trusted-done');

    expect(element().querySelector('.trusted-contact__create')).toBeNull();
    expect(document.activeElement).toBe(element().querySelector('.trusted-contact__list-title'));
  });

  it('should say that the links are loading and show only those of the last plan', async () => {
    const first = new Subject<TrustedLink[]>();
    api.mine.mockReturnValueOnce(first);
    await create();
    expect(text('.trusted-contact')).toContain('Cargando tus enlaces');
    expect(element().querySelector('.trusted-contact__create')).toBeNull();

    api.mine.mockReturnValueOnce(of([link('other')]));
    fixture.componentRef.setInput('plan', { ...PLAN, id: 'plan-2' });
    await render();
    first.next([link('l1'), link('l2')]);
    await render();

    expect(api.mine).toHaveBeenLastCalledWith('plan-2');
    expect(element().querySelectorAll('.trusted-link')).toHaveLength(1);
  });

  it('should keep the address just created when the same plan is refreshed', async () => {
    await create();
    await click('.trusted-contact__create');
    expect(text('.trusted-created')).toContain(URL_OF_LINK);
    const reads = api.mine.mock.calls.length;

    // The detail of the plan sets a new object with the same id each time it is refreshed
    fixture.componentRef.setInput('plan', { ...PLAN });
    await render();

    expect(text('.trusted-created')).toContain(URL_OF_LINK);
    expect(api.mine).toHaveBeenCalledTimes(reads);
  });

  it('should show the dates and the texts in English too', async () => {
    api.mine.mockReturnValue(of([link('l1')]));
    await create();
    TestBed.inject(TranslocoService).setActiveLang('en');
    await render();

    expect(text('#trusted-contact-title')).toContain('Trusted contact');
    expect(text('.trusted-link')).toContain('Link 1');

    fixture.componentRef.setInput('plan', { ...PLAN, status: 'CANCELLED' });
    await render();
    expect(text('.trusted-contact__cancelled')).toContain('The plan was cancelled');
  });
});
