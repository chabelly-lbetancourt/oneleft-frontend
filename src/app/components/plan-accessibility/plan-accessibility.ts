import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { accessibilityKey, accessibilityOf } from '@shared/model/accessibility';

/**
 * What makes the place of a plan accessible (HU-046), as its organizer declares it: each feature in words, never an
 * icon or a colour alone. With nothing declared, or a service that does not send it yet, nothing is shown: OneLeft
 * never says that a place is «not accessible».
 */
@Component({
  selector: 'app-plan-accessibility',
  imports: [TranslocoPipe],
  template: `@if (features().length) {
    <ul
      class="plan-accessibility__list"
      role="list"
      [attr.aria-label]="'accessibility.label' | transloco"
    >
      @for (feature of features(); track feature) {
        <li class="plan-accessibility__feature pill pill--sm">
          <i class="pi pi-check" aria-hidden="true"></i>
          {{ key(feature) | transloco }}
        </li>
      }
    </ul>
    @if (withSource()) {
      <p class="plan-accessibility__source hint">{{ 'accessibility.declared' | transloco }}</p>
    }
  }`,
  styleUrl: './plan-accessibility.scss',
})
export class PlanAccessibility {
  /** The list of the meeting point, as the service sends it: absent or null in an older one */
  readonly accessibility = input<readonly string[] | null | undefined>(null);
  /** Says that it is the organizer who declares it: in the page of the plan, not in a card of a list */
  readonly withSource = input(false);

  protected readonly features = computed(() =>
    accessibilityOf({ accessibility: this.accessibility() }),
  );
  protected readonly key = accessibilityKey;
}
