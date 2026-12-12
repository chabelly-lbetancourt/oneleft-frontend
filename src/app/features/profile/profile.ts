import {
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { SelectButton } from 'primeng/selectbutton';
import { Tag } from 'primeng/tag';
import { Textarea } from 'primeng/textarea';
import { catchError, forkJoin, of } from 'rxjs';
import { CardSkeleton } from '@components/card-skeleton/card-skeleton';
import { DemographicsCard } from '@components/demographics/demographics';
import { LanguageSwitcher } from '@components/language-switcher/language-switcher';
import { MyStatsCard } from '@components/my-stats/my-stats';
import { PersonAvatar } from '@components/person-avatar/person-avatar';
import { ReputationBadge } from '@components/reputation-badge/reputation-badge';
import { ReputationApi } from '@core/api/reputation-api';
import { UsersApi } from '@core/api/users-api';
import { Theme, THEME_MODES } from '@core/theme/theme';
import { Session } from '@core/auth/session';
import { ApproximateLocation, LocationError } from '@core/geo/approximate-location';
import { apiErrorMessage } from '@core/i18n/api-error';
import { MyPhoto } from '@core/photos/my-photo';
import { PageLayout } from '@layout/page-layout/page-layout';
import { activityKey } from '@shared/model/activities';
import { Catalog, Level, levelKey, MAX_BIO, MAX_HOBBIES, MyProfile } from '@shared/model/profile';
import { endorsedBy, EndorsementCount } from '@shared/model/reputation';
import { UserProfile } from '@shared/model/user';
import { PhotoFileError } from '@shared/image/square-photo';

type HobbyForm = FormGroup<{ activity: FormControl<string>; level: FormControl<Level> }>;

/** The zone is optional, but when given it needs a name and coordinates. */
const zoneComplete = (group: AbstractControl): ValidationErrors | null => {
  const { zoneName, latitude, longitude } = group.value as {
    zoneName: string;
    latitude: number | null;
    longitude: number | null;
  };
  const hasName = !!zoneName?.trim();
  const hasCoordinates = latitude !== null && longitude !== null;
  return hasName === hasCoordinates ? null : { zoneIncomplete: true };
};

@Component({
  selector: 'app-profile',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    Button,
    CardSkeleton,
    DemographicsCard,
    InputText,
    LanguageSwitcher,
    Message,
    MyStatsCard,
    Select,
    SelectButton,
    Tag,
    Textarea,
    TranslocoPipe,
    PageLayout,
    PersonAvatar,
    ReputationBadge,
    RouterLink,
  ],
  templateUrl: './profile.html',
  styleUrl: './profile.scss',
})
export class Profile implements OnInit {
  protected readonly session = inject(Session);
  private readonly api = inject(UsersApi);
  /** My reputation next to its link (HU-009): without it, the link alone */
  private readonly reputationApi = inject(ReputationApi);
  protected readonly reputation = toSignal(
    this.reputationApi.mine().pipe(catchError(() => of(null))),
    { initialValue: null },
  );
  /** Who vouches for my levels (HU-061); empty when it cannot be known */
  protected readonly endorsements = signal<EndorsementCount[]>([]);
  private readonly location = inject(ApproximateLocation);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly transloco = inject(TranslocoService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  /** My profile photo (HU-020), the same one as in the header */
  protected readonly myPhoto = inject(MyPhoto);
  protected readonly photoBusy = signal(false);
  protected readonly photoStatus = signal<{
    severity: 'success' | 'error';
    key: string;
    params?: Record<string, unknown>;
  } | null>(null);
  protected readonly maxBio = MAX_BIO;
  protected readonly user = signal<UserProfile | null>(null);
  protected readonly catalog = signal<Catalog | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);
  protected readonly saving = signal(false);
  protected readonly locating = signal(false);
  /** Message under the form, as a translation key. */
  protected readonly status = signal<{
    severity: 'success' | 'error';
    key: string;
    params?: Record<string, unknown>;
  } | null>(null);

  /** Active language as a signal: the PrimeNG option labels are recomputed when it changes. */
  private readonly lang = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });
  private readonly translate = (key: string) => {
    this.lang();
    return this.transloco.translate(key);
  };

  protected readonly theme = inject(Theme);
  protected readonly themeOptions = computed(() =>
    THEME_MODES.map((value) => ({ label: this.translate(`theme.${value}`), value })),
  );
  protected readonly levelOptions = computed(() =>
    (this.catalog()?.levels ?? []).map((level) => ({
      label: this.translate(levelKey(level)),
      value: level,
    })),
  );

  protected readonly form = this.fb.group(
    {
      displayName: ['', [Validators.required, Validators.maxLength(50)]],
      bio: ['', Validators.maxLength(MAX_BIO)],
      zoneName: ['', Validators.maxLength(60)],
      latitude: this.fb.control<number | null>(null),
      longitude: this.fb.control<number | null>(null),
      hobbies: this.fb.array<HobbyForm>([]),
    },
    { validators: zoneComplete },
  );

  protected get hobbies() {
    return this.form.controls.hobbies;
  }

  ngOnInit(): void {
    // Without Zone.js, form changes (which are not signals) do not refresh the view on their own
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.changeDetector.markForCheck());
    forkJoin({
      user: this.api.me(),
      profile: this.api.myProfile(),
      catalog: this.api.catalog(),
    }).subscribe({
      next: ({ user, profile, catalog }) => {
        this.user.set(user);
        this.catalog.set(catalog);
        this.fill(profile);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set(true);
        this.loading.set(false);
      },
    });
    const myId = this.session.userId();
    if (myId) {
      this.reputationApi
        .endorsementsOf(myId)
        .pipe(catchError(() => of(null)))
        .subscribe((found) => this.endorsements.set(found?.endorsements ?? []));
    }
  }

  /** How many people vouch for the level of a row as it is now: changing the level leaves its endorsements behind */
  protected endorsedBy(hobby: HobbyForm): number {
    return endorsedBy(this.endorsements(), hobby.getRawValue());
  }

  protected async choosePhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Choosing the same file again must work too
    input.value = '';
    if (file) {
      await this.photoTask(() => this.myPhoto.change(file), 'photo.changed');
    }
  }

  protected async removePhoto(): Promise<void> {
    await this.photoTask(() => this.myPhoto.remove(), 'photo.removed');
  }

  private async photoTask(task: () => Promise<void>, done: string): Promise<void> {
    this.photoBusy.set(true);
    this.photoStatus.set(null);
    try {
      await task();
      this.photoStatus.set({ severity: 'success', key: done });
    } catch (error) {
      const message =
        error instanceof PhotoFileError
          ? { key: `photo.errors.${error.problem}` }
          : apiErrorMessage(this.transloco, error, 'errors.photoFailed');
      this.photoStatus.set({ severity: 'error', ...message });
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected roleKey(role: string): string {
    return role === 'ADMIN' ? 'roles.ADMIN' : 'roles.USER';
  }

  /** Activities that can be chosen in a row: those not used in the other rows. */
  protected activityOptions(index: number): { code: string; name: string }[] {
    const usedElsewhere = new Set(
      this.hobbies.controls
        .filter((_, i) => i !== index)
        .map((hobby) => hobby.controls.activity.value),
    );
    return (this.catalog()?.activities ?? [])
      .filter((code) => !usedElsewhere.has(code))
      .map((code) => ({ code, name: this.translate(activityKey(code)) }));
  }

  protected canAddHobby(): boolean {
    return this.hobbies.length < MAX_HOBBIES && this.nextFreeActivity() !== undefined;
  }

  protected addHobby(): void {
    const next = this.nextFreeActivity();
    if (next && this.hobbies.length < MAX_HOBBIES) {
      this.hobbies.push(this.hobbyGroup(next, 'INTERMEDIATE'));
    }
  }

  protected removeHobby(index: number): void {
    this.hobbies.removeAt(index);
  }

  protected async useMyLocation(): Promise<void> {
    this.locating.set(true);
    this.status.set(null);
    try {
      const { latitude, longitude } = await this.location.current();
      this.form.patchValue({ latitude, longitude });
      if (!this.form.controls.zoneName.value.trim()) {
        this.form.controls.zoneName.setValue(this.transloco.translate('profile.myZone'));
      }
    } catch (error) {
      this.status.set({
        severity: 'error',
        key: error instanceof LocationError ? error.translationKey : 'errors.location.denied',
      });
    } finally {
      this.locating.set(false);
    }
  }

  protected clearZone(): void {
    this.form.patchValue({ zoneName: '', latitude: null, longitude: null });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { displayName, bio, zoneName, latitude, longitude, hobbies } = this.form.getRawValue();
    const zone =
      zoneName.trim() && latitude !== null && longitude !== null
        ? { name: zoneName.trim(), latitude, longitude }
        : null;
    this.saving.set(true);
    this.status.set(null);
    this.api
      .updateMyProfile({ displayName: displayName.trim(), bio: bio.trim() || null, zone, hobbies })
      .subscribe({
        next: (profile) => {
          this.fill(profile);
          this.saving.set(false);
          this.status.set({ severity: 'success', key: 'profile.saved' });
        },
        error: (error) => {
          this.saving.set(false);
          this.status.set({
            severity: 'error',
            ...apiErrorMessage(this.transloco, error, 'errors.saveFailed'),
          });
        },
      });
  }

  private nextFreeActivity(): string | undefined {
    const used = new Set(this.hobbies.controls.map((hobby) => hobby.controls.activity.value));
    return this.catalog()?.activities.find((activity) => !used.has(activity));
  }

  private fill(profile: MyProfile): void {
    this.hobbies.clear();
    profile.hobbies.forEach((hobby) =>
      this.hobbies.push(this.hobbyGroup(hobby.activity, hobby.level)),
    );
    this.form.patchValue({
      displayName: profile.displayName,
      bio: profile.bio ?? '',
      zoneName: profile.zone?.name ?? '',
      latitude: profile.zone?.latitude ?? null,
      longitude: profile.zone?.longitude ?? null,
    });
    this.form.markAsPristine();
  }

  private hobbyGroup(activity: string, level: Level): HobbyForm {
    return this.fb.group({
      activity: [activity, Validators.required],
      level: this.fb.control<Level>(level, Validators.required),
    });
  }
}
