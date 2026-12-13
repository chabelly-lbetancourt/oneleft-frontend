import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Observable } from 'rxjs';
import { PlansApi } from '@core/api/plans-api';
import { Session } from '@core/auth/session';
import { ApiErrorMessage, apiErrorMessage } from '@core/i18n/api-error';
import { Language } from '@core/i18n/language';
import {
  centsToEuros,
  costOf,
  costProblem,
  eurosToCents,
  formatCost,
  MAX_MATERIAL,
  MAX_MATERIAL_NAME,
  materialOf,
  MaterialItem,
} from '@shared/model/plan-needs';
import { Plan } from '@shared/model/published-plan';

/** What was just done, said in the live region: a translation key and its parameters */
interface Done {
  key: string;
  params?: Record<string, unknown>;
}

/** A typed amount must be euros with up to two decimals, from free to 1000 € */
const costValidator = (control: AbstractControl<string>): ValidationErrors | null => {
  const problem = costProblem(control.value);
  return problem ? { [problem]: true } : null;
};

/** A name with something more than spaces */
const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() ? null : { required: true };

/**
 * «What is needed» of a plan (HU-041): the cost its organizer estimates for each person and the material, with who
 * brings each thing (only the group sees who) or that it is still missing. The organizer writes the cost and the
 * list; anyone in the group says what they bring. It is all information: nobody pays anything. Nothing can be changed
 * once the plan has started, and a plan from a service that does not know it yet shows nothing.
 */
@Component({
  selector: 'app-plan-needs',
  imports: [Button, InputText, Message, ReactiveFormsModule, TranslocoPipe],
  templateUrl: './plan-needs.html',
  styleUrl: './plan-needs.scss',
})
export class PlanNeeds {
  private readonly api = inject(PlansApi);
  private readonly session = inject(Session);
  private readonly language = inject(Language);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly plan = input.required<Plan>();
  /** The plan as it is after a change */
  readonly changed = output<Plan>();
  /** A change failed: the plan may have changed meanwhile (someone took the thing, the plan started) */
  readonly failed = output<void>();

  protected readonly maxName = MAX_MATERIAL_NAME;
  protected readonly maxMaterial = MAX_MATERIAL;
  protected readonly material = computed(() => materialOf(this.plan()));
  protected readonly cost = computed(() => costOf(this.plan().costPerPerson));
  private readonly costCents = computed(() => this.cost()?.amountCents ?? null);
  protected readonly costText = computed(() =>
    formatCost(this.plan().costPerPerson, this.language.locale()),
  );
  protected readonly isOrganizer = computed(
    () => this.plan().organizerId === this.session.userId(),
  );
  /** The organizer and whoever joined: they say what they bring */
  protected readonly inGroup = computed(() => {
    const me = this.session.userId();
    const plan = this.plan();
    return (
      !!me && (plan.organizerId === me || plan.participants.some(({ userId }) => userId === me))
    );
  });
  /** Everything can be changed until the plan starts */
  protected readonly editable = computed(() => {
    const { status, startsAt } = this.plan();
    return (status === 'OPEN' || status === 'FULL') && new Date(startsAt).getTime() > Date.now();
  });
  /** The service knows the needs of a plan when it sends its list, even empty */
  private readonly supported = computed(() => Array.isArray(this.plan().material));
  protected readonly canWrite = computed(
    () => this.supported() && this.isOrganizer() && this.editable(),
  );
  protected readonly canBring = computed(() => this.inGroup() && this.editable());
  /** Without cost and material there is nothing to say, except to the organizer who can write them */
  protected readonly visible = computed(
    () => this.cost() !== null || this.material().length > 0 || this.canWrite(),
  );
  protected readonly full = computed(() => this.material().length >= MAX_MATERIAL);

  protected readonly busy = signal(false);
  protected readonly done = signal<Done | null>(null);
  protected readonly error = signal<ApiErrorMessage | null>(null);

  protected readonly costForm = this.fb.group({
    euros: ['', [Validators.required, costValidator]],
  });
  protected readonly materialForm = this.fb.group({
    name: ['', [notBlank, Validators.maxLength(MAX_MATERIAL_NAME)]],
  });

  constructor() {
    // The field shows the cost of the plan as it comes, ready to be changed
    // (a number, so that a reload of the plan with the same cost does not wipe what is being typed)
    effect(() => {
      const cents = this.costCents();
      this.costForm.reset({
        euros: cents === null ? '' : centsToEuros(cents, this.language.locale()),
      });
    });
  }

  protected isMine(item: MaterialItem): boolean {
    return !!item.broughtBy && item.broughtBy === this.session.userId();
  }

  protected saveCost(): void {
    const cents = eurosToCents(this.costForm.controls.euros.value);
    if (this.costForm.invalid || cents === null) {
      this.costForm.markAllAsTouched();
      return;
    }
    this.run(this.api.estimateCost(this.plan().id, cents), (plan) => ({
      key: 'needs.costSaved',
      params: { cost: formatCost(plan.costPerPerson, this.language.locale()) ?? '' },
    }));
  }

  protected clearCost(): void {
    this.run(this.api.clearCost(this.plan().id), () => ({ key: 'needs.costCleared' }));
  }

  protected addMaterial(): void {
    const name = this.materialForm.controls.name.value.trim();
    if (this.materialForm.invalid || !name) {
      this.materialForm.markAllAsTouched();
      return;
    }
    this.run(this.api.addMaterial(this.plan().id, name), () => {
      this.materialForm.reset();
      return { key: 'needs.added', params: { name } };
    });
  }

  protected remove(item: MaterialItem): void {
    this.run(this.api.removeMaterial(this.plan().id, item.id), () => ({
      key: 'needs.removed',
      params: { name: item.name },
    }));
  }

  protected bring(item: MaterialItem): void {
    this.run(this.api.bringMaterial(this.plan().id, item.id), () => ({
      key: 'needs.brought',
      params: { name: item.name },
    }));
  }

  protected release(item: MaterialItem): void {
    this.run(this.api.releaseMaterial(this.plan().id, item.id), () => ({
      key: 'needs.released',
      params: { name: item.name },
    }));
  }

  /** One change at a time: the page gets the new plan and the live region says what happened, or why not. */
  private run(request: Observable<Plan>, said: (plan: Plan) => Done): void {
    this.busy.set(true);
    this.done.set(null);
    this.error.set(null);
    request.subscribe({
      next: (plan) => {
        this.busy.set(false);
        this.done.set(said(plan));
        this.changed.emit(plan);
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(this.transloco, error, 'errors.needsFailed'));
        this.failed.emit();
      },
    });
  }
}
