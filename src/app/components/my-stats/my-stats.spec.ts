import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { of, throwError } from 'rxjs';
import { ReputationApi } from '@core/api/reputation-api';
import { Language } from '@core/i18n/language';
import { MyStats } from '@shared/model/reputation';
import { translocoTesting } from '@testing/transloco-testing';
import { MyStatsCard } from './my-stats';

describe('MyStatsCard', () => {
  let fixture: ComponentFixture<MyStatsCard>;
  const api = { myStats: vi.fn() };
  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const mine: MyStats = {
    plansThisMonth: 6,
    plansCompleted: 42,
    plansOrganized: 12,
    plansJoined: 30,
    favoriteActivity: 'PADEL',
    activities: [
      { activity: 'PADEL', plans: 17 },
      { activity: 'RUNNING', plans: 1 },
    ],
    months: [
      { month: '2026-09', plans: 0, organized: 0, joined: 0 },
      { month: '2026-10', plans: 4, organized: 1, joined: 3 },
      { month: '2026-11', plans: 8, organized: 8, joined: 0 },
    ],
  };
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const create = async () => {
    TestBed.configureTestingModule({
      imports: [MyStatsCard, translocoTesting()],
      providers: [{ provide: ReputationApi, useValue: api }],
    });
    fixture = TestBed.createComponent(MyStatsCard);
    await render();
  };

  beforeEach(() => vi.clearAllMocks());

  it('should say the plans of this month, the total and my favourite activity in words', async () => {
    api.myStats.mockReturnValue(of(mine));
    await create();

    expect(text('.my-stats__month')).toBe('Este mes, 6 planes');
    expect(text('.my-stats__completed')).toBe('42');
    expect(text('.my-stats__favorite')).toBe('Pádel');
    expect(element().querySelector('.my-stats')!.getAttribute('aria-busy')).toBe('false');
  });

  it('should tell one plan and no plans of this month apart', async () => {
    api.myStats.mockReturnValue(of({ ...mine, plansThisMonth: 1 }));
    await create();
    expect(text('.my-stats__month')).toBe('Este mes, 1 plan');

    api.myStats.mockReturnValue(of({ ...mine, plansThisMonth: 0 }));
    fixture = TestBed.createComponent(MyStatsCard);
    await render();
    expect(text('.my-stats__month')).toBe('Este mes, todavía ningún plan');
  });

  it('should set organized against joined in words and as a proportion', async () => {
    api.myStats.mockReturnValue(of(mine));
    await create();

    expect(text('.my-stats__split-text')).toBe('12 organizados por ti y 30 de otras personas');
    const bar = element().querySelector<HTMLElement>('.split-bar')!;
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    expect(bar.querySelector<HTMLElement>('.tone--organized')!.style.flexGrow).toBe('29');
    expect(bar.querySelector<HTMLElement>('.tone--joined')!.style.flexGrow).toBe('71');
  });

  it('should leave out of the proportion the side without plans', async () => {
    api.myStats.mockReturnValue(of({ ...mine, plansOrganized: 0, plansJoined: 42 }));
    await create();

    expect(element().querySelector('.split-bar .tone--organized')).toBeNull();
    expect(element().querySelector('.split-bar .tone--joined')).not.toBeNull();
  });

  it('should list the activities I do the most with their plans', async () => {
    api.myStats.mockReturnValue(of(mine));
    await create();

    const activities = Array.from(element().querySelectorAll('.my-stats__activity')).map((item) => [
      item.querySelector('.my-stats__activity-name')!.textContent,
      item.querySelector('.my-stats__activity-plans')!.textContent,
    ]);
    expect(activities).toEqual([
      ['Pádel', '17 planes'],
      ['Running', '1 plan'],
    ]);
  });

  it('should draw a bar by month against the best one, with its number and its two tones', async () => {
    api.myStats.mockReturnValue(of(mine));
    await create();

    const chart = element().querySelector('.chart')!;
    expect(chart.getAttribute('aria-hidden')).toBe('true');
    const columns = Array.from(chart.querySelectorAll('.chart__column'));
    expect(columns.map((column) => column.querySelector('.chart__value')!.textContent)).toEqual([
      '0',
      '4',
      '8',
    ]);
    expect(columns.map((column) => column.querySelector('.chart__label')!.textContent)).toEqual([
      'sept',
      'oct',
      'nov',
    ]);
    const heights = columns.map(
      (column) => column.querySelector<HTMLElement>('.chart__bar')!.style.height,
    );
    expect(heights).toEqual(['0%', '50%', '100%']);
    // September has no plans: no tones; November was all organized: only that tone
    expect(columns[0].querySelectorAll('.chart__bar .tone').length).toBe(0);
    expect(columns[1].querySelectorAll('.chart__bar .tone').length).toBe(2);
    expect(columns[2].querySelector('.chart__bar .tone--joined')).toBeNull();
    expect(text('.chart__legend')).toBe('Organizados por ti De otras personas');
  });

  it('should give a screen reader the months as a table with the same numbers', async () => {
    api.myStats.mockReturnValue(of(mine));
    await create();

    const table = element().querySelector('.my-stats__table')!;
    expect(table.getAttribute('aria-labelledby')).toBe('my-stats-months-title');
    expect(Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent)).toEqual([
      'Mes',
      'Planes a los que llegaste',
      'Organizados por ti',
      'De otras personas',
    ]);
    const rows = Array.from(table.querySelectorAll('tbody tr')).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent),
    );
    expect(rows).toEqual([
      ['septiembre de 2026', '0', '0', '0'],
      ['octubre de 2026', '4', '1', '3'],
      ['noviembre de 2026', '8', '8', '0'],
    ]);
    expect(table.querySelector('tbody th')!.getAttribute('scope')).toBe('row');
  });

  it('should name the months in English', async () => {
    api.myStats.mockReturnValue(of(mine));
    await create();
    TestBed.inject(TranslocoService).setActiveLang('en');
    TestBed.inject(Language).current.set('en');
    await render();

    expect(text('.my-stats__month')).toBe('This month, 6 plans');
    expect(element().querySelector('tbody th')!.textContent).toBe('September 2026');
  });

  it('should keep a month it cannot read as it came', async () => {
    api.myStats.mockReturnValue(
      of({ ...mine, months: [{ month: 'soon', plans: 2, organized: 1, joined: 1 }] }),
    );
    await create();

    expect(text('.chart__label')).toBe('soon');
  });

  it('should say there is nothing to count before my first plan', async () => {
    api.myStats.mockReturnValue(
      of({
        plansThisMonth: 0,
        plansCompleted: 0,
        plansOrganized: 0,
        plansJoined: 0,
        favoriteActivity: null,
        activities: [],
        months: [{ month: '2026-11', plans: 0, organized: 0, joined: 0 }],
      }),
    );
    await create();

    expect(text('.my-stats__empty')).toContain('Todavía no has llegado a ningún plan');
    expect(element().querySelector('.my-stats__month')).toBeNull();
    expect(element().querySelector('.chart')).toBeNull();
  });

  it('should show the figures of a service that gives neither activities nor months', async () => {
    api.myStats.mockReturnValue(
      of({ plansThisMonth: 2, plansCompleted: 3, plansOrganized: 1, plansJoined: 2 }),
    );
    await create();

    expect(text('.my-stats__completed')).toBe('3');
    expect(element().querySelector('.my-stats__favorite')).toBeNull();
    expect(element().querySelector('.my-stats__activities')).toBeNull();
    expect(element().querySelector('.chart')).toBeNull();
  });

  it.each([404, 403, 401])(
    'should hide itself when the service answers %i',
    async (status: number) => {
      api.myStats.mockReturnValue(throwError(() => ({ status })));
      await create();

      expect(element().querySelector('.my-stats')).toBeNull();
    },
  );

  it('should say it failed and load again when asked to', async () => {
    api.myStats.mockReturnValue(throwError(() => ({ status: 503 })));
    await create();

    const error = element().querySelector('.my-stats__error')!;
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).toContain('No se han podido cargar tus estadísticas.');

    api.myStats.mockReturnValue(of(mine));
    element().querySelector<HTMLButtonElement>('.my-stats__retry button')!.click();
    await render();

    expect(element().querySelector('.my-stats__error')).toBeNull();
    expect(text('.my-stats__completed')).toBe('42');
  });

  it('should translate the reason the service gives', async () => {
    api.myStats.mockReturnValue(
      throwError(() => ({ status: 400, error: { code: 'stats.invalid' } })),
    );
    await create();

    expect(element().querySelector('.my-stats__error')!.textContent).toContain(
      'No se pueden pedir tantos meses o actividades.',
    );
  });
});
