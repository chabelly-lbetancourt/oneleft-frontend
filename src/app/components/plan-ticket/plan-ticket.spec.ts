import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '@testing/transloco-testing';
import { Plan } from '@shared/model/published-plan';
import { PlanTicket } from './plan-ticket';

describe('PlanTicket', () => {
  const plan = {
    id: 'p1',
    activity: 'RUNNING',
    title: 'Rodaje suave',
    startsAt: new Date(Date.now() + 90 * 60_000).toISOString(),
    meetingPoint: { name: 'Parque de Palomeras', latitude: 40.38, longitude: -3.63 },
    organizerName: 'Ana Pruebas',
    participants: [{ userId: 'u2', name: 'Diego Ruiz', joinedAt: '' }],
    freeSpots: 2,
  } as Plan;

  const render = (distanceMeters: number | null, overrides: Partial<Plan> = {}) => {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const fixture = TestBed.createComponent(PlanTicket);
    fixture.componentRef.setInput('plan', { ...plan, ...overrides });
    fixture.componentRef.setInput('distanceMeters', distanceMeters);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('should show the activity, when, where, who is in and the free spots', () => {
    const element = render(1234);
    expect(element.textContent).toContain('Running');
    expect(element.textContent).toContain('Rodaje suave');
    expect(element.textContent).toContain('Parque de Palomeras');
    expect(element.querySelector('.nearby-distance')?.textContent).toBe('1,2 km');
    expect(element.querySelector('.spots-left')?.textContent?.trim()).toBe('Faltan 2');
    expect(element.querySelectorAll('.person-slot')).toHaveLength(2);
    expect(element.querySelector('.tone-sky')).not.toBeNull();
  });

  it('should describe the start according to the status of the plan', () => {
    const past = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    const relative = (overrides: Partial<Plan>) =>
      render(null, overrides).querySelector('.plan-ticket__relative')?.textContent?.trim();

    expect(relative({ status: 'OPEN' })).toMatch(/en 1 h (29|30) min/);
    TestBed.resetTestingModule();
    expect(relative({ startsAt: past, status: 'IN_PROGRESS' })).toBe('ya ha empezado');
    TestBed.resetTestingModule();
    expect(relative({ startsAt: past, status: 'FINISHED' })).toBe('ya terminó');
    TestBed.resetTestingModule();
    const cancelled = render(null, { startsAt: past, status: 'CANCELLED' });
    expect(cancelled.querySelector('.plan-ticket__relative')).toBeNull();
    expect(cancelled.querySelector('.plan-ticket__meta')?.textContent).not.toContain(
      'ya ha empezado',
    );
  });

  it('should leave the distance out when there is none', () => {
    expect(render(null).querySelector('.nearby-distance')).toBeNull();
  });

  it('should say who organizes with their reputation, their level and the seal of trusted organizer', () => {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const fixture = TestBed.createComponent(PlanTicket);
    fixture.componentRef.setInput('plan', plan);
    fixture.componentRef.setInput('organizerReputation', 135);
    fixture.componentRef.setInput('organizerLevel', 'REGULAR');
    fixture.detectChanges();
    const organizer = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('.plan-ticket__organizer')
        ?.textContent?.replace(/\s+/g, ' ');

    expect(organizer()).toContain('Organiza Ana Pruebas · Reputación 135 Nivel⚡ Habitual');
    expect(organizer()).not.toContain('Organizador de confianza');

    fixture.componentRef.setInput('organizerTrusted', true);
    fixture.detectChanges();
    expect(organizer()).toContain('Nivel⚡ Habitual Organizador de confianza');
  });

  it('should say how well the plan fits me, and nothing when it is not known (HU-031)', () => {
    const fits = render(null, {
      compatibility: { score: 80, reasons: ['SAME_ACTIVITY', 'CLOSE_LEVEL'] },
    }).querySelector('.plan-ticket__compatibility');
    expect(fits?.textContent).toContain('80 % compatible');
    expect(fits?.textContent).toContain('Es una de tus aficiones');
    expect(fits?.textContent).toContain('Cerca de tu nivel');

    TestBed.resetTestingModule();
    expect(
      render(null, { compatibility: null }).querySelector('app-plan-compatibility'),
    ).toBeNull();
    TestBed.resetTestingModule();
    expect(render(null).querySelector('app-plan-compatibility')).toBeNull();
  });

  it('should say what the organizer declared about the place, and nothing without it (HU-046)', () => {
    const point = plan.meetingPoint;
    const declared = render(null, {
      meetingPoint: { ...point, accessibility: ['STEP_FREE_ACCESS', 'WHEELCHAIR_ACCESSIBLE'] },
    }).querySelector('.plan-ticket__accessibility');
    expect(
      [...(declared?.querySelectorAll('.plan-accessibility__feature') ?? [])].map((feature) =>
        feature.textContent?.trim(),
      ),
    ).toEqual(['Accesible en silla de ruedas', 'Acceso sin escalones']);
    // Only in the page of the plan does it say who declares it
    expect(declared?.querySelector('.plan-accessibility__source')).toBeNull();

    for (const none of [{ ...point, accessibility: [] }, point]) {
      TestBed.resetTestingModule();
      const element = render(null, { meetingPoint: none });
      expect(element.querySelector('.plan-accessibility__feature')).toBeNull();
      expect(element.textContent).not.toContain('accesib');
    }
  });

  it('should say the cost per person and how many things are missing (HU-041)', () => {
    const material = [
      { id: 'm1', name: 'Pala', covered: false },
      { id: 'm2', name: 'Pelotas', covered: true },
      { id: 'm3', name: 'Agua', covered: false },
    ];
    const needs = render(null, { costPerPerson: { amountCents: 650, currency: 'EUR' }, material });
    expect(needs.querySelector('.ticket-cost')?.textContent?.replace(/\s/g, ' ').trim()).toBe(
      '6,50 €/persona',
    );
    expect(needs.querySelector('.ticket-missing')?.textContent?.trim()).toBe('Faltan 2 cosas');

    TestBed.resetTestingModule();
    const one = render(null, {
      costPerPerson: { amountCents: 0, currency: 'EUR' },
      material: material.slice(0, 2),
    });
    expect(one.querySelector('.ticket-cost')?.textContent?.trim()).toBe('Gratis');
    expect(one.querySelector('.ticket-missing')?.textContent?.trim()).toBe('Falta 1 cosa');

    TestBed.resetTestingModule();
    const covered = render(null, { costPerPerson: null, material: [material[1]] });
    expect(covered.querySelector('.plan-ticket__needs')).toBeNull();
  });

  it('should say nothing about needs when the service does not send them (HU-041)', () => {
    const element = render(null);
    expect(element.querySelector('.plan-ticket__needs')).toBeNull();
    expect(element.textContent).not.toContain('persona');
  });
});
