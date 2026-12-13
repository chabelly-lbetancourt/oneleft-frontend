import { Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Language } from '@core/i18n/language';
import { formatDistance } from '@shared/geo/distance';
import { activityKey, activityOf } from '@shared/model/activities';
import { audienceParts } from '@shared/model/audience';
import { costOf, formatCost, materialOf, missingCount } from '@shared/model/plan-needs';
import { Plan } from '@shared/model/published-plan';
import { ReputationLevel } from '@shared/model/reputation';
import { clockTime, relativeStart, spotsKey } from '@shared/time/plan-time';
import { IconTile } from '@components/icon-tile/icon-tile';
import { PersonAvatar } from '@components/person-avatar/person-avatar';
import { PlanAccessibility } from '@components/plan-accessibility/plan-accessibility';
import { PlanCompatibility } from '@components/plan-compatibility/plan-compatibility';
import { ReputationBadge } from '@components/reputation-badge/reputation-badge';
import { SpotSlots } from '@components/spot-slots/spot-slots';

/**
 * A plan in a list: the activity, when, where, who is in and how many spots are left. The caller wraps it in its link (so each list keeps its own class for the tests).
 */
@Component({
  selector: 'app-plan-ticket',
  imports: [
    IconTile,
    PersonAvatar,
    PlanAccessibility,
    PlanCompatibility,
    ReputationBadge,
    SpotSlots,
    TranslocoPipe,
  ],
  templateUrl: './plan-ticket.html',
  styleUrl: './plan-ticket.scss',
})
export class PlanTicket {
  private readonly language = inject(Language);

  readonly plan = input.required<Plan>();
  readonly distanceMeters = input<number | null>(null);
  /** The reputation of the organizer (HU-009): with it, the ticket says who organizes */
  readonly organizerReputation = input<number | null>(null);
  /** The level of the organizer (HU-062), next to their reputation */
  readonly organizerLevel = input<ReputationLevel | null>(null);
  /** Whether the organizer has the seal of trusted organizer (HU-063) */
  readonly organizerTrusted = input(false);
  /** The photo of the organizer (HU-020), next to their name */
  readonly organizerPhoto = input<string | null>(null);

  protected readonly activity = computed(() => activityOf(this.plan().activity));
  protected readonly activityKey = computed(() => activityKey(this.plan().activity));
  protected readonly time = computed(() =>
    clockTime(new Date(this.plan().startsAt), this.language.locale()),
  );
  /** Follows the status: «already finished», «already started», nothing if cancelled */
  protected readonly relative = computed(() =>
    relativeStart(new Date(this.plan().startsAt), this.plan().status, new Date()),
  );
  protected readonly audience = computed(() => audienceParts(this.plan().audience));
  protected readonly names = computed(() => [
    this.plan().organizerName,
    ...(this.plan().participants ?? []).map((participant) => participant.name),
  ]);
  /** Only the photo of the organizer is known in the list */
  protected readonly photos = computed(() => [this.organizerPhoto()]);
  protected readonly distance = computed(() =>
    formatDistance(this.distanceMeters() ?? 0, this.language.locale()),
  );
  /**
   * The cost per person and how many things nobody brings yet (HU-041); null with neither, as with an older service.
   * Free is said in words.
   */
  protected readonly needs = computed(() => {
    const plan = this.plan();
    const cost = costOf(plan.costPerPerson);
    const missing = missingCount(materialOf(plan));
    const amount = formatCost(cost, this.language.locale());
    if (!amount && !missing) {
      return null;
    }
    return {
      cost: amount,
      free: cost?.amountCents === 0,
      missing,
      missingKey: missing === 1 ? 'needs.ticketMissingOne' : 'needs.ticketMissingOther',
    };
  });
  protected readonly spotsKey = spotsKey;
}
