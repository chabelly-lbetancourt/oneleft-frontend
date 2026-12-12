import {
  afterNextRender,
  Component,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { catchError, of } from 'rxjs';
import { ReputationApi } from '@core/api/reputation-api';
import { apiErrorMessage } from '@core/i18n/api-error';
import { activityKey } from '@shared/model/activities';
import { Hobby, levelKey } from '@shared/model/profile';
import { endorsedBy, PersonEndorsements } from '@shared/model/reputation';

/** What is said after endorsing, as a translation key with its parameters */
interface EndorseResult {
  severity: 'success' | 'error';
  key: string;
  params?: Record<string, unknown>;
}

/**
 * The hobbies of someone with the level they declare and how many people vouch for it (HU-061): «Intermediate in
 * padel (endorsed by 7)». Only the endorsements of the level declared now count. Whoever arrived at a plan of that
 * activity with them may endorse their level: it asks first, because it is for good, and the other person never
 * knows who did it. Without the endorsements (a service that does not have them), the hobbies alone.
 */
@Component({
  selector: 'app-person-hobbies',
  imports: [Button, Message, TranslocoPipe],
  templateUrl: './person-hobbies.html',
  styleUrl: './person-hobbies.scss',
})
export class PersonHobbies {
  private readonly api = inject(ReputationApi);
  private readonly transloco = inject(TranslocoService);
  private readonly injector = inject(Injector);

  readonly userId = input.required<string>();
  readonly name = input.required<string>();
  readonly hobbies = input.required<Hobby[]>();
  /** Whether I may endorse them: never myself */
  readonly canEndorse = input(false);

  /** Their endorsements; null when they cannot be known */
  protected readonly endorsements = signal<PersonEndorsements | null>(null);
  /** The hobby whose level I am asked to confirm that I endorse */
  protected readonly confirming = signal<Hobby | null>(null);
  protected readonly busy = signal(false);
  protected readonly result = signal<EndorseResult | null>(null);
  protected readonly activityKey = activityKey;
  protected readonly levelKey = levelKey;
  private readonly confirmPanel = viewChild<ElementRef<HTMLElement>>('confirmPanel');
  private readonly status = viewChild<ElementRef<HTMLElement>>('status');
  /** The button that asked, to give it the focus back when I change my mind */
  private asker: HTMLElement | null = null;

  constructor() {
    effect(() => this.load(this.userId()));
  }

  protected endorsedBy(hobby: Hobby): number {
    return endorsedBy(this.endorsements()?.endorsements, hobby);
  }

  /** I already endorsed them in this activity, whatever the level was then */
  protected endorsedByMe(hobby: Hobby): boolean {
    return !!this.endorsements()?.mine?.some((each) => each.activity === hobby.activity);
  }

  protected endorsable(hobby: Hobby): boolean {
    return this.canEndorse() && !!this.endorsements()?.endorsable?.includes(hobby.activity);
  }

  protected ask(hobby: Hobby, event: Event): void {
    this.asker = (event.target as HTMLElement | null)?.closest('button') ?? null;
    this.result.set(null);
    this.confirming.set(hobby);
    afterNextRender(() => this.confirmPanel()?.nativeElement.focus(), { injector: this.injector });
  }

  protected cancel(): void {
    this.confirming.set(null);
    this.asker?.focus();
  }

  protected endorse(hobby: Hobby): void {
    this.busy.set(true);
    this.api.endorse(this.userId(), hobby.activity, hobby.level).subscribe({
      next: () =>
        this.finish({
          severity: 'success',
          key: 'endorsements.done',
          params: { name: this.name(), activity: this.activityName(hobby) },
        }),
      error: (error: unknown) =>
        this.finish({
          severity: 'error',
          ...apiErrorMessage(this.transloco, error, 'errors.endorsementFailed'),
        }),
    });
  }

  protected activityName(hobby: Hobby): string {
    return this.transloco.translate(activityKey(hobby.activity));
  }

  protected levelName(hobby: Hobby): string {
    return this.transloco.translate(levelKey(hobby.level));
  }

  /** Says how it went where a screen reader hears it, and reads their endorsements again: they may have changed */
  private finish(result: EndorseResult): void {
    this.busy.set(false);
    this.confirming.set(null);
    this.result.set(result);
    this.load(this.userId());
    afterNextRender(() => this.status()?.nativeElement.focus(), { injector: this.injector });
  }

  private load(userId: string): void {
    this.api
      .endorsementsOf(userId)
      .pipe(catchError(() => of(null)))
      .subscribe((found) => this.endorsements.set(found));
  }
}
