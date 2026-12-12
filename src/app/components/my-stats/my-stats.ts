import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { CardSkeleton } from '@components/card-skeleton/card-skeleton';
import { ReputationApi } from '@core/api/reputation-api';
import { ApiErrorMessage, apiErrorMessage } from '@core/i18n/api-error';
import { Language } from '@core/i18n/language';
import { activityKey } from '@shared/model/activities';
import { MonthPlans, MyStats } from '@shared/model/reputation';

/** loading, ready, error (it can be tried again) or hidden (the service does not have the statistics) */
type State = 'loading' | 'ready' | 'error' | 'hidden';

/** A month of the chart: its names and how tall its bar is, from 0 to 100, against the best month. */
interface ChartMonth extends MonthPlans {
  shortName: string;
  longName: string;
  height: number;
}

/** Statuses of a service that does not have the statistics yet, or that does not let me read them */
const HIDING_STATUSES: readonly number[] = [401, 403, 404];

/** «2026-11» as the name of its month; the text as it came if it is not a month. */
const monthName = (month: string, locale: string, options: Intl.DateTimeFormatOptions): string => {
  const [year, number] = month.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(number) || number < 1 || number > 12) {
    return month;
  }
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, number - 1, 1)),
  );
};

/**
 * My statistics (HU-043), in my profile and only mine: the plans of this month in words, the plans I arrived at, my
 * favourite activity, organized against joined and the latest months as a chart. The chart is drawn with HTML and
 * CSS and is decoration for a screen reader, which gets the same numbers as a table; organized and joined are told
 * apart by a pattern and by their numbers, not only by their colour. When the service does not have the statistics
 * the section hides itself and the profile goes on.
 */
@Component({
  selector: 'app-my-stats',
  imports: [Button, CardSkeleton, Message, TranslocoPipe],
  templateUrl: './my-stats.html',
  styleUrl: './my-stats.scss',
})
export class MyStatsCard implements OnInit {
  private readonly api = inject(ReputationApi);
  private readonly language = inject(Language);
  private readonly transloco = inject(TranslocoService);

  protected readonly state = signal<State>('loading');
  protected readonly stats = signal<MyStats | null>(null);
  protected readonly error = signal<ApiErrorMessage | null>(null);
  protected readonly activityKey = activityKey;

  /** Without a plan I arrived at there is nothing to count yet */
  protected readonly empty = computed(() => !this.stats()?.plansCompleted);
  protected readonly activities = computed(() => this.stats()?.activities ?? []);
  /** How much of what I did I organized, from 0 to 100 */
  protected readonly organizedShare = computed(() => {
    const organized = this.stats()?.plansOrganized ?? 0;
    const total = organized + (this.stats()?.plansJoined ?? 0);
    return total ? Math.round((organized / total) * 100) : 0;
  });
  protected readonly months = computed<ChartMonth[]>(() => {
    const months = this.stats()?.months ?? [];
    const locale = this.language.locale();
    const best = Math.max(1, ...months.map((month) => month.plans));
    return months.map((month) => ({
      ...month,
      shortName: monthName(month.month, locale, { month: 'short' }),
      longName: monthName(month.month, locale, { month: 'long', year: 'numeric' }),
      height: Math.round((month.plans / best) * 100),
    }));
  });

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.error.set(null);
    this.api.myStats().subscribe({
      next: (stats) => {
        this.stats.set(stats);
        this.state.set('ready');
      },
      error: (error: unknown) => {
        const status = (error as { status?: number } | null)?.status;
        if (status !== undefined && HIDING_STATUSES.includes(status)) {
          this.state.set('hidden');
          return;
        }
        this.error.set(apiErrorMessage(this.transloco, error, 'myStats.loadError'));
        this.state.set('error');
      },
    });
  }

  /** «1 plan» or «6 plans» */
  protected plansKey(count: number): string {
    return count === 1 ? 'myStats.plansOne' : 'myStats.plans';
  }

  protected thisMonthKey(count: number): string {
    if (count === 0) {
      return 'myStats.thisMonthNone';
    }
    return count === 1 ? 'myStats.thisMonthOne' : 'myStats.thisMonth';
  }
}
