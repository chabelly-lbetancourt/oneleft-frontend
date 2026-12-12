import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Compatibility, knownReasons, scoreOf } from '@shared/model/compatibility';

/**
 * How well a plan fits me (HU-031): the score as a text («85 % compatible», never a colour alone) and why, in plain
 * words. Nothing is shown without a compatibility (my own plan, or my profile is not known), and a reason the web does
 * not know is left out.
 */
@Component({
  selector: 'app-plan-compatibility',
  imports: [TranslocoPipe],
  template: `@if (score(); as value) {
    <span class="plan-compatibility__score pill pill--sm pill--brand">
      <i class="pi pi-heart-fill" aria-hidden="true"></i>
      {{ 'compatibility.score' | transloco: { score: value.percent } }}
    </span>
    @for (reason of reasons(); track reason) {
      <span class="plan-compatibility__reason">{{
        'compatibility.reasons.' + reason | transloco
      }}</span>
    }
  }`,
  styleUrl: './plan-compatibility.scss',
})
export class PlanCompatibility {
  readonly compatibility = input<Compatibility | null | undefined>(null);

  /** Wrapped, so a score of 0 is shown too */
  protected readonly score = computed(() => {
    const percent = scoreOf(this.compatibility());
    return percent === null ? null : { percent };
  });
  protected readonly reasons = computed(() => knownReasons(this.compatibility()));
}
