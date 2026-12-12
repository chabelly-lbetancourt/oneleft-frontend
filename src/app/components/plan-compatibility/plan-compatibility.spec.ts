import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { translocoTesting } from '@testing/transloco-testing';
import { PlanCompatibility } from './plan-compatibility';

describe('PlanCompatibility', () => {
  const create = (compatibility: unknown) => {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const fixture = TestBed.createComponent(PlanCompatibility);
    fixture.componentRef.setInput('compatibility', compatibility);
    fixture.detectChanges();
    return fixture;
  };
  const reasons = (element: HTMLElement) =>
    [...element.querySelectorAll('.plan-compatibility__reason')].map((reason) =>
      reason.textContent?.trim(),
    );

  it('should say the score as a text and the two reasons in plain words', () => {
    const element = create({ score: 80, reasons: ['SAME_ACTIVITY', 'CLOSE_LEVEL'] })
      .nativeElement as HTMLElement;
    expect(element.querySelector('.plan-compatibility__score')?.textContent?.trim()).toBe(
      '80 % compatible',
    );
    expect(reasons(element)).toEqual(['Es una de tus aficiones', 'Cerca de tu nivel']);
    // The icon is decoration: the text says it all
    expect(element.querySelector('.pi')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('should show a compatibility of zero too', () => {
    const element = create({ score: 0, reasons: ['NEW_ACTIVITY', 'NEEDS_EXPERIENCE'] })
      .nativeElement as HTMLElement;
    expect(element.textContent).toContain('0 % compatible');
    expect(reasons(element)).toEqual(['Una actividad nueva para ti', 'Pide experiencia']);
  });

  it('should leave out a reason it does not know, without breaking', () => {
    const element = create({ score: 60, reasons: ['SAME_ACTIVITY', 'FAVOURITE_PLACE'] })
      .nativeElement as HTMLElement;
    expect(reasons(element)).toEqual(['Es una de tus aficiones']);
    expect(element.textContent).not.toContain('FAVOURITE_PLACE');
    expect(element.textContent).not.toContain('compatibility.reasons');
  });

  it('should show nothing without a compatibility', () => {
    for (const none of [null, undefined, {}]) {
      const element = create(none).nativeElement as HTMLElement;
      expect(element.textContent?.trim()).toBe('');
      expect(element.querySelector('.plan-compatibility__score')).toBeNull();
      TestBed.resetTestingModule();
    }
  });

  it('should say it in the active language', () => {
    const fixture = create({ score: 100, reasons: ['SAME_ACTIVITY', 'SAME_LEVEL'] });
    TestBed.inject(TranslocoService).setActiveLang('en');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('100% compatible');
    expect(reasons(element)).toEqual(['One of your hobbies', 'At your level']);
  });
});
