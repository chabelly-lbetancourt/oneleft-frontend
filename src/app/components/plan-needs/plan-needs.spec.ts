import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { translocoTesting } from '@testing/transloco-testing';
import { FakeSession } from '@testing/fake-session';
import { PlansApi } from '@core/api/plans-api';
import { Session } from '@core/auth/session';
import { MaterialItem } from '@shared/model/plan-needs';
import { Plan } from '@shared/model/published-plan';
import { PlanNeeds } from './plan-needs';

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const PALA: MaterialItem = { id: 'm1', name: 'Pala de pádel', covered: false };
const PELOTAS: MaterialItem = {
  id: 'm2',
  name: 'Bote de pelotas',
  covered: true,
  broughtBy: 'lucia',
  broughtByName: 'Lucía',
};

const PLAN: Plan = {
  id: 'plan-1',
  organizerId: 'ana',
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
  participants: [{ userId: 'lucia', name: 'Lucía', joinedAt: '' }],
  waitlist: [],
  costPerPerson: { amountCents: 650, currency: 'EUR' },
  material: [PALA, PELOTAS],
};

const conflict = (code: string) =>
  throwError(() => new HttpErrorResponse({ status: 409, error: { code } }));

describe('PlanNeeds', () => {
  let fixture: ComponentFixture<PlanNeeds>;
  let session: FakeSession;
  let changed: Plan[];
  let failed: number;
  const api = {
    estimateCost: vi.fn(),
    clearCost: vi.fn(),
    addMaterial: vi.fn(),
    removeMaterial: vi.fn(),
    bringMaterial: vi.fn(),
    releaseMaterial: vi.fn(),
  };
  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const create = async (plan: Plan = PLAN, me: string | null = 'ana') => {
    if (me) {
      session.signIn('Persona', me);
    }
    fixture = TestBed.createComponent(PlanNeeds);
    fixture.componentRef.setInput('plan', plan);
    changed = [];
    failed = 0;
    fixture.componentInstance.changed.subscribe((next) => changed.push(next));
    fixture.componentInstance.failed.subscribe(() => failed++);
    await render();
  };
  const click = async (selector: string, index = 0) => {
    element().querySelectorAll<HTMLButtonElement>(`${selector} button`)[index].click();
    await render();
  };
  const type = async (selector: string, value: string) => {
    const field = element().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await render();
  };
  const submit = async (selector: string) => {
    element().querySelector<HTMLFormElement>(selector)!.dispatchEvent(new Event('submit'));
    await render();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    session = new FakeSession();
    TestBed.configureTestingModule({
      imports: [PlanNeeds, translocoTesting()],
      providers: [
        { provide: PlansApi, useValue: api },
        { provide: Session, useValue: session },
      ],
    });
  });

  it('should show the cost per person and the material with who brings it, for the group', async () => {
    await create(PLAN, 'lucia');

    expect(text('.plan-needs__amount')).toBe('6,50 €');
    expect(text('.plan-needs')).toContain('en OneLeft no se paga');
    const items = element().querySelectorAll('.material-item');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Pala de pádel');
    expect(items[0].querySelector('.material-missing')?.textContent?.trim()).toBe('Falta');
    expect(items[0].querySelector('.sr-only')?.textContent).toContain(
      'Falta alguien con Pala de pádel',
    );
    // Lucía brings the balls: she reads it as hers
    expect(items[1].textContent).toContain('Lo llevas tú');
  });

  it('should say who brings something to the group, and only that it is covered to anyone else', async () => {
    await create(PLAN, 'ana');
    expect(element().querySelectorAll('.material-item')[1].textContent).toContain('Lo lleva Lucía');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PlanNeeds, translocoTesting()],
      providers: [
        { provide: PlansApi, useValue: api },
        { provide: Session, useValue: session },
      ],
    });
    // As the service sends it to someone outside the group: no name
    const outside = { ...PELOTAS, broughtBy: null, broughtByName: null };
    await create({ ...PLAN, material: [PALA, outside] }, 'someone');
    const item = element().querySelectorAll('.material-item')[1];
    expect(item.textContent).toContain('Cubierto');
    expect(item.textContent).not.toContain('Lucía');
    // Nothing to do for someone outside the group
    expect(element().querySelector('.material-bring')).toBeNull();
    expect(element().querySelector('.cost-form')).toBeNull();
  });

  it('should say a plan is free in words', async () => {
    await create({ ...PLAN, costPerPerson: { amountCents: 0, currency: 'EUR' } }, 'lucia');
    expect(text('.plan-needs__amount')).toBe('Gratis');
  });

  it('should show nothing without cost and material, as with an older service', async () => {
    const older: Plan = { ...PLAN };
    delete older.costPerPerson;
    delete older.material;
    await create(older, 'ana');
    expect(element().querySelector('.plan-needs')).toBeNull();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PlanNeeds, translocoTesting()],
      providers: [
        { provide: PlansApi, useValue: api },
        { provide: Session, useValue: session },
      ],
    });
    await create({ ...PLAN, costPerPerson: null, material: [] }, 'lucia');
    expect(element().querySelector('.plan-needs')).toBeNull();
  });

  it('should let the organizer write the needs of a plan that has none yet', async () => {
    await create({ ...PLAN, costPerPerson: null, material: [] }, 'ana');
    expect(element().querySelector('.cost-form')).not.toBeNull();
    expect(element().querySelector('.material-form')).not.toBeNull();
    expect(text('.plan-needs__empty')).toBe('Aún no hay nada en la lista.');
    expect(element().querySelector('.cost-clear')).toBeNull();
  });

  it('should mark me as bringing something, and say it in the live region', async () => {
    const after = { ...PLAN, material: [{ ...PALA, covered: true, broughtBy: 'lucia' }, PELOTAS] };
    api.bringMaterial.mockReturnValue(of(after));
    await create(PLAN, 'lucia');
    const bring = element().querySelector('.material-bring button');
    expect(bring?.getAttribute('aria-label')).toBe('Lo llevo yo: Pala de pádel');

    await click('.material-bring');

    expect(api.bringMaterial).toHaveBeenCalledWith('plan-1', 'm1');
    expect(changed).toEqual([after]);
    expect(element().querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    expect(text('.plan-needs__status')).toBe('Llevas Pala de pádel.');
  });

  it('should let me stop bringing only what I bring', async () => {
    const after = { ...PLAN, material: [PALA, { ...PELOTAS, covered: false, broughtBy: null }] };
    api.releaseMaterial.mockReturnValue(of(after));
    await create(PLAN, 'lucia');
    expect(element().querySelectorAll('.material-release')).toHaveLength(1);

    await click('.material-release');

    expect(api.releaseMaterial).toHaveBeenCalledWith('plan-1', 'm2');
    expect(text('.plan-needs__status')).toContain('Ya no llevas Bote de pelotas');
  });

  it('should not offer to bring what someone else brings', async () => {
    await create(PLAN, 'ana');
    const items = element().querySelectorAll('.material-item');
    expect(items[0].querySelector('.material-bring')).not.toBeNull();
    expect(items[1].querySelector('.material-bring')).toBeNull();
    expect(items[1].querySelector('.material-release')).toBeNull();
  });

  it('should tell when someone else took it first, and ask the page for the plan again', async () => {
    api.bringMaterial.mockReturnValue(conflict('plan.material.taken'));
    await create(PLAN, 'lucia');

    await click('.material-bring');

    expect(text('.needs-error')).toBe('Otra persona ya ha dicho que lo lleva.');
    expect(failed).toBe(1);
    expect(changed).toEqual([]);
  });

  it.each([
    ['plan.started', 'El plan ya ha empezado.'],
    ['plan.notParticipant', 'No estás apuntado a este plan.'],
    ['plan.busy', 'Mucha gente se está apuntando a la vez. Inténtalo de nuevo.'],
    ['plan.material.notFound', 'Eso ya no está en la lista.'],
    ['something.unknown', 'No se ha podido guardar. Inténtalo de nuevo.'],
  ])('should translate %s', async (code, message) => {
    api.bringMaterial.mockReturnValue(conflict(code));
    await create(PLAN, 'lucia');
    await click('.material-bring');
    expect(text('.needs-error')).toBe(message);
  });

  it('should save the cost typed in euros as whole cents', async () => {
    const after = { ...PLAN, costPerPerson: { amountCents: 29, currency: 'EUR' } };
    api.estimateCost.mockReturnValue(of(after));
    await create(PLAN, 'ana');
    expect(element().querySelector<HTMLInputElement>('#plan-needs-cost')?.value).toBe('6,50');

    await type('#plan-needs-cost', '0,29');
    await submit('.cost-form');

    expect(api.estimateCost).toHaveBeenCalledWith('plan-1', 29);
    expect(text('.plan-needs__status')).toBe('Coste guardado: 0,29 € por persona.');
  });

  it.each([
    ['1000,01', 'El coste por persona va de 0 (gratis) a 1000 €.'],
    ['seis', 'Escribe un importe en euros, como 6 o 6,50.'],
    ['6,505', 'Escribe un importe en euros, como 6 o 6,50.'],
    ['', 'Escribe un importe en euros, como 6 o 6,50.'],
  ])('should not send the cost «%s»', async (typed, message) => {
    await create(PLAN, 'ana');
    await type('#plan-needs-cost', typed);
    await submit('.cost-form');

    expect(api.estimateCost).not.toHaveBeenCalled();
    expect(text('#plan-needs-cost-error')).toBe(message);
    const field = element().querySelector('#plan-needs-cost')!;
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe('plan-needs-cost-error');
  });

  it('should take back the cost', async () => {
    api.clearCost.mockReturnValue(of({ ...PLAN, costPerPerson: null }));
    await create(PLAN, 'ana');
    await click('.cost-clear');
    expect(api.clearCost).toHaveBeenCalledWith('plan-1');
    expect(text('.plan-needs__status')).toBe('Has quitado el coste por persona.');
  });

  it('should add something with its name trimmed, and not an empty one', async () => {
    api.addMaterial.mockReturnValue(of(PLAN));
    await create(PLAN, 'ana');

    await type('#plan-needs-material', '   ');
    await submit('.material-form');
    expect(api.addMaterial).not.toHaveBeenCalled();
    expect(text('#plan-needs-material-error')).toBe('Escribe entre 1 y 60 caracteres.');

    await type('#plan-needs-material', '  Agua  ');
    await submit('.material-form');
    expect(api.addMaterial).toHaveBeenCalledWith('plan-1', 'Agua');
    expect(text('.plan-needs__status')).toBe('Añadido a la lista: Agua.');
    expect(element().querySelector<HTMLInputElement>('#plan-needs-material')?.value).toBe('');
  });

  it('should remove something, named in its button', async () => {
    api.removeMaterial.mockReturnValue(of({ ...PLAN, material: [PELOTAS] }));
    await create(PLAN, 'ana');
    expect(element().querySelector('.material-remove button')?.getAttribute('aria-label')).toBe(
      'Quitar Pala de pádel de la lista',
    );
    await click('.material-remove');
    expect(api.removeMaterial).toHaveBeenCalledWith('plan-1', 'm1');
  });

  it('should not offer to add more than 20 things', async () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      id: `m${index}`,
      name: `Cosa ${index}`,
      covered: false,
    }));
    await create({ ...PLAN, material: twenty }, 'ana');
    expect(element().querySelector('.material-form')).toBeNull();
    expect(text('.material-limit')).toBe('La lista ya tiene 20 cosas, el máximo.');
  });

  it.each([
    ['IN_PROGRESS', minutesFromNow(-5)],
    ['FINISHED', minutesFromNow(-120)],
    ['CANCELLED', minutesFromNow(90)],
    ['OPEN', minutesFromNow(-1)],
  ] as const)('should hide every change once the plan is %s', async (status, startsAt) => {
    await create({ ...PLAN, status, startsAt }, 'ana');
    expect(element().querySelector('.plan-needs')).not.toBeNull();
    for (const action of [
      '.cost-form',
      '.material-form',
      '.material-bring',
      '.material-release',
      '.material-remove',
    ]) {
      expect(element().querySelector(action)).toBeNull();
    }
  });
});
