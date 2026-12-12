import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, of, throwError } from 'rxjs';
import { ReputationApi } from '@core/api/reputation-api';
import { Hobby } from '@shared/model/profile';
import { PersonEndorsements } from '@shared/model/reputation';
import { translocoTesting } from '@testing/transloco-testing';
import { PersonHobbies } from './person-hobbies';

describe('PersonHobbies', () => {
  let fixture: ComponentFixture<PersonHobbies>;
  const hobbies: Hobby[] = [
    { activity: 'PADEL', level: 'INTERMEDIATE' },
    { activity: 'RUNNING', level: 'ADVANCED' },
    { activity: 'CINEMA', level: 'BEGINNER' },
  ];
  const theirs: PersonEndorsements = {
    userId: 'diego',
    endorsements: [
      { activity: 'PADEL', level: 'BEGINNER', count: 3 },
      { activity: 'PADEL', level: 'INTERMEDIATE', count: 7 },
      { activity: 'CINEMA', level: 'ADVANCED', count: 2 },
    ],
    mine: [{ activity: 'CINEMA', level: 'ADVANCED', givenAt: '2026-11-02T10:00:00Z' }],
    endorsable: ['RUNNING', 'YOGA'],
  };
  const api = {
    endorsementsOf: vi.fn((): Observable<PersonEndorsements> => of(theirs)),
    endorse: vi.fn((): Observable<unknown> => of({})),
  };
  const element = () => fixture.nativeElement as HTMLElement;
  const chips = () =>
    Array.from(element().querySelectorAll('.hobby-chip')).map((chip) =>
      chip.textContent?.replace(/\s+/g, ' ').trim(),
    );
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const create = async (canEndorse = true) => {
    TestBed.configureTestingModule({
      imports: [PersonHobbies, translocoTesting()],
      providers: [{ provide: ReputationApi, useValue: api }],
    });
    fixture = TestBed.createComponent(PersonHobbies);
    fixture.componentRef.setInput('userId', 'diego');
    fixture.componentRef.setInput('name', 'Diego');
    fixture.componentRef.setInput('hobbies', hobbies);
    fixture.componentRef.setInput('canEndorse', canEndorse);
    await render();
  };
  const click = async (selector: string) => {
    element().querySelector<HTMLButtonElement>(`${selector} button`)!.click();
    await render();
  };

  beforeEach(() => vi.clearAllMocks());

  it('should say how many people vouch for the level declared now, and nothing without any', async () => {
    await create();

    expect(api.endorsementsOf).toHaveBeenCalledWith('diego');
    // Padel: the 7 of intermediate, not the 3 of beginner; cinema: its 2 are of another level
    expect(chips()).toEqual([
      'Pádel · Intermedio (avalado por 7)',
      'Running · Avanzado',
      'Cine · Principiante',
    ]);
  });

  it('should offer to endorse only where I still can and they declare a level', async () => {
    await create();

    const buttons = Array.from(element().querySelectorAll('.endorse-button button'));
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Avalar su nivel en Running',
    ]);
    // The one I gave them is said to me, whatever its level was
    const mine = element().querySelectorAll('.hobby')[2].querySelector('.hobby__mine');
    expect(mine?.textContent).toContain('Tu aval');
  });

  it('should not offer to endorse myself', async () => {
    await create(false);

    expect(element().querySelector('.endorse-button')).toBeNull();
    expect(chips()[0]).toBe('Pádel · Intermedio (avalado por 7)');
  });

  it('should ask first, saying that it is for good and that they will not know who', async () => {
    await create();
    await click('.endorse-button');

    const confirm = element().querySelector<HTMLElement>('.endorse-confirm')!;
    expect(confirm.getAttribute('role')).toBe('group');
    expect(confirm.textContent).toContain('¿Avalas el nivel «Avanzado» de Diego en Running?');
    expect(confirm.textContent).toContain('Es definitivo');
    expect(confirm.textContent).toContain('nunca sabrá quién');
    expect(document.activeElement).toBe(confirm);
    expect(api.endorse).not.toHaveBeenCalled();
  });

  it('should give the focus back to the button when I change my mind', async () => {
    await create();
    await click('.endorse-button');
    await click('.endorse-cancel');

    expect(element().querySelector('.endorse-confirm')).toBeNull();
    expect(document.activeElement).toBe(element().querySelector('.endorse-button button'));
    expect(api.endorse).not.toHaveBeenCalled();
  });

  it('should endorse the level they declare, say it in the live region and read the counts again', async () => {
    await create();
    await click('.endorse-button');
    api.endorsementsOf.mockReturnValueOnce(
      of({
        ...theirs,
        endorsements: [
          ...theirs.endorsements,
          { activity: 'RUNNING', level: 'ADVANCED', count: 1 },
        ],
        endorsable: ['YOGA'],
      }),
    );
    await click('.endorse-confirm-button');

    expect(api.endorse).toHaveBeenCalledWith('diego', 'RUNNING', 'ADVANCED');
    const status = element().querySelector<HTMLElement>('.endorse-status')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toContain('Has avalado el nivel de Diego en Running.');
    expect(document.activeElement).toBe(status);
    expect(element().querySelector('.endorse-confirm')).toBeNull();
    expect(chips()[1]).toBe('Running · Avanzado (avalado por 1)');
    expect(element().querySelector('.endorse-button')).toBeNull();
  });

  it.each([
    ['endorsement.alreadyGiven', 'Ya avalaste su nivel en esta actividad.'],
    ['endorsement.notPlayedTogether', 'Solo puedes avalar a alguien con quien hayas llegado'],
    ['endorsement.self', 'No puedes avalar tu propio nivel.'],
    ['validation', 'Revisa los datos enviados'],
    ['something.new', 'No se ha podido guardar el aval. Inténtalo de nuevo.'],
  ])('should translate the reason %s of the service', async (code: string, message: string) => {
    api.endorse.mockReturnValueOnce(throwError(() => ({ error: { code } })));
    await create();
    await click('.endorse-button');
    await click('.endorse-confirm-button');

    const status = element().querySelector('.endorse-status')!;
    expect(status.textContent).toContain(message);
    expect(element().querySelector('.endorse-confirm')).toBeNull();
    expect(api.endorsementsOf).toHaveBeenCalledTimes(2);
  });

  it('should keep the hobbies alone when the endorsements cannot be read', async () => {
    api.endorsementsOf.mockReturnValueOnce(throwError(() => ({ status: 404 })));
    await create();

    expect(chips()).toEqual(['Pádel · Intermedio', 'Running · Avanzado', 'Cine · Principiante']);
    expect(element().querySelector('.endorse-button')).toBeNull();
    expect(element().querySelector('.hobby__mine')).toBeNull();
  });

  it('should keep the hobbies alone when the service answers something else', async () => {
    api.endorsementsOf.mockReturnValueOnce(
      of({ userId: 'diego', score: 45 } as unknown as PersonEndorsements),
    );
    await create();

    expect(chips()).toEqual(['Pádel · Intermedio', 'Running · Avanzado', 'Cine · Principiante']);
    expect(element().querySelector('.endorse-button')).toBeNull();
  });

  it('should say it in English', async () => {
    await create();
    TestBed.inject(TranslocoService).setActiveLang('en');
    await render();
    await click('.endorse-button');

    expect(chips()[0]).toBe('Padel · Intermediate (endorsed by 7)');
    expect(element().querySelector('.endorse-confirm')!.textContent).toContain(
      'Do you endorse the level «Advanced» of Diego in Running?',
    );
  });

  it('should never say who endorsed', async () => {
    await create();

    expect(element().textContent).not.toContain('2026-11-02');
    expect(element().querySelectorAll('a').length).toBe(0);
  });
});
