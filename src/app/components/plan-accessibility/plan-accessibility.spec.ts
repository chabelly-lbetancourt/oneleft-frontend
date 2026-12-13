import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { translocoTesting } from '@testing/transloco-testing';
import { PlanAccessibility } from './plan-accessibility';

describe('PlanAccessibility', () => {
  const create = (accessibility: unknown, withSource = false) => {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const fixture = TestBed.createComponent(PlanAccessibility);
    fixture.componentRef.setInput('accessibility', accessibility);
    fixture.componentRef.setInput('withSource', withSource);
    fixture.detectChanges();
    return fixture;
  };
  const features = (element: HTMLElement) =>
    [...element.querySelectorAll('.plan-accessibility__feature')].map((feature) =>
      feature.textContent?.trim(),
    );

  it('should say each declared feature in words, in the order of the list', () => {
    const element = create(['ACCESSIBLE_TOILET', 'WHEELCHAIR_ACCESSIBLE'])
      .nativeElement as HTMLElement;
    expect(features(element)).toEqual(['Accesible en silla de ruedas', 'Aseo adaptado']);
    // A list with a name, and the icons are decoration: the text says it all
    const list = element.querySelector('ul');
    expect(list?.getAttribute('role')).toBe('list');
    expect(list?.getAttribute('aria-label')).toBe('Accesibilidad del lugar');
    expect(element.querySelector('.pi')?.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelector('.plan-accessibility__source')).toBeNull();
  });

  it('should say that the organizer declares it when asked to', () => {
    const element = create(['STEP_FREE_ACCESS', 'ACCESSIBLE_PARKING'], true)
      .nativeElement as HTMLElement;
    expect(features(element)).toEqual(['Acceso sin escalones', 'Aparcamiento adaptado']);
    expect(element.querySelector('.plan-accessibility__source')?.textContent).toContain(
      'Lo declara quien organiza',
    );
  });

  it('should show nothing with nothing declared, never «not accessible»', () => {
    for (const none of [[], null, undefined, ['A_FEATURE_FROM_THE_FUTURE']]) {
      const element = create(none, true).nativeElement as HTMLElement;
      expect(element.textContent?.trim()).toBe('');
      expect(element.querySelector('ul')).toBeNull();
      TestBed.resetTestingModule();
    }
  });

  it('should say it in the active language', () => {
    const fixture = create(['WHEELCHAIR_ACCESSIBLE'], true);
    TestBed.inject(TranslocoService).setActiveLang('en');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(features(element)).toEqual(['Wheelchair accessible']);
    expect(element.querySelector('ul')?.getAttribute('aria-label')).toBe(
      'Accessibility of the place',
    );
    expect(element.textContent).toContain('Declared by the organizer');
  });
});
