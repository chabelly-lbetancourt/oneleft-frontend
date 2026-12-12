import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { catchError, map, Observable, of, Subject, switchMap } from 'rxjs';
import { TrustedLinksApi } from '@core/api/trusted-links-api';
import { ApiErrorMessage, apiErrorMessage } from '@core/i18n/api-error';
import { Language } from '@core/i18n/language';
import { NativePlatform } from '@core/platform';
import { Plan } from '@shared/model/published-plan';
import { MAX_TRUSTED_LINKS, TrustedLink } from '@shared/model/trusted-link';

/** hidden: the links cannot be read (the service does not have them yet, or I am not of the plan any more) */
type LinksState = 'loading' | 'ready' | 'hidden';

/** What just happened, said in words in the live region */
interface Outcome extends ApiErrorMessage {
  severity: 'success' | 'error';
}

/**
 * «Trusted contact» (HU-034), for whoever goes to a plan that has not finished: a secret link so that someone they
 * trust knows where, when and with whom they are meeting, without an account. The address of a link comes only when it
 * is created: it is shared at once (share sheet, or the clipboard where there is none) and stays on the screen, in
 * memory only, until the person is done with it. The links in force are listed with when they expire and can be revoked.
 */
@Component({
  selector: 'app-trusted-contact',
  imports: [Button, TranslocoPipe],
  templateUrl: './trusted-contact.html',
  styleUrl: './trusted-contact.scss',
})
export class TrustedContact {
  private readonly api = inject(TrustedLinksApi);
  private readonly platform = inject(NativePlatform);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(Language);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** A plan I go to, as its organizer or as a participant */
  readonly plan = input.required<Plan>();
  /** Only the id: the plan is refreshed with a new object each time, and that must not reset this section */
  private readonly planId = computed(() => this.plan().id);

  protected readonly state = signal<LinksState>('loading');
  private readonly items = signal<TrustedLink[]>([]);
  protected readonly creating = signal(false);
  /** The address of the link just created: only here, never stored or logged, and gone once dismissed */
  protected readonly createdUrl = signal<string | null>(null);
  /** The link about to be revoked, waiting for the confirmation */
  protected readonly confirming = signal<string | null>(null);
  protected readonly revoking = signal<string | null>(null);
  protected readonly outcome = signal<Outcome | null>(null);
  protected readonly max = MAX_TRUSTED_LINKS;
  /** The Android app and the browsers with the Web Share API have a share sheet; the rest copy the link */
  protected readonly canShare = this.platform.isNative() || typeof navigator.share === 'function';

  protected readonly links = computed(() => {
    const format = new Intl.DateTimeFormat(this.language.locale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    return this.items().map((link, index) => ({
      id: link.id,
      number: index + 1,
      created: format.format(new Date(link.createdAt)),
      expires: format.format(new Date(link.expiresAt)),
    }));
  });
  protected readonly atLimit = computed(() => this.items().length >= MAX_TRUSTED_LINKS);

  /** Plans whose links to load: only the answer for the last one is shown */
  private readonly loads = new Subject<string>();

  constructor() {
    this.loads
      .pipe(
        switchMap((planId) => this.read(planId)),
        takeUntilDestroyed(),
      )
      .subscribe((links) => {
        this.items.set(links ?? []);
        this.state.set(links ? 'ready' : 'hidden');
      });
    effect(() => {
      const planId = this.planId();
      untracked(() => {
        this.state.set('loading');
        this.createdUrl.set(null);
        this.confirming.set(null);
        this.outcome.set(null);
        this.loads.next(planId);
      });
    });
  }

  /** Creates a link and hands it over at once: the share sheet or, without one, the clipboard. */
  protected create(): void {
    const plan = this.plan();
    this.creating.set(true);
    this.outcome.set(null);
    this.api.create(plan.id).subscribe({
      next: ({ id, planId, createdAt, expiresAt, url }) => {
        this.creating.set(false);
        if (plan.id !== this.plan().id) {
          return;
        }
        // Only what the list would give is kept: the address and its secret go to the screen and nowhere else
        const link: TrustedLink = { id, planId, createdAt, expiresAt };
        this.items.update((links) => [...links.filter((other) => other.id !== id), link]);
        this.createdUrl.set(url);
        this.focus('.trusted-created');
        void (this.canShare ? this.share() : this.copy());
      },
      error: (error) => {
        this.creating.set(false);
        this.fail(error, 'errors.trustedLinkFailed');
        // The list may be behind (the limit was reached from another device)
        this.loads.next(plan.id);
      },
    });
  }

  /** Share sheet of the device with the link just created. */
  protected async share(): Promise<void> {
    const url = this.createdUrl();
    if (!url) {
      return;
    }
    const { title } = this.plan();
    const content = { title, text: this.transloco.translate('trusted.shareText', { title }), url };
    try {
      await (this.platform.isNative() ? this.platform.share(content) : navigator.share(content));
    } catch {
      // The sheet was closed, or the browser wants a new tap: the link is still on the screen with its buttons
    }
  }

  protected async copy(): Promise<void> {
    const url = this.createdUrl();
    if (!url) {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this.outcome.set({ severity: 'success', key: 'trusted.copied' });
    } catch {
      this.outcome.set({ severity: 'error', key: 'trusted.copyFailed' });
    }
  }

  /** The address is forgotten: from now on the link is only a line of the list. */
  protected done(): void {
    this.createdUrl.set(null);
    this.outcome.set(null);
    this.focus('.trusted-contact__create button');
  }

  protected askRevoke(linkId: string): void {
    this.outcome.set(null);
    this.confirming.set(linkId);
    this.focus(`[data-confirm-for="${CSS.escape(linkId)}"]`);
  }

  protected keep(linkId: string): void {
    this.confirming.set(null);
    this.focus(`[data-revoke-for="${CSS.escape(linkId)}"] button`);
  }

  protected revoke(linkId: string): void {
    const planId = this.plan().id;
    this.revoking.set(linkId);
    this.api.revoke(planId, linkId).subscribe({
      next: () => {
        this.revoking.set(null);
        this.confirming.set(null);
        this.items.update((links) => links.filter(({ id }) => id !== linkId));
        // Which address was on the screen is not known (the list never has it): better gone than shown revoked
        this.createdUrl.set(null);
        this.outcome.set({ severity: 'success', key: 'trusted.revoked' });
        this.focus('.trusted-contact__status');
      },
      error: (error) => {
        this.revoking.set(null);
        this.confirming.set(null);
        this.fail(error, 'errors.trustedLinkRevokeFailed');
        this.focus('.trusted-contact__status');
      },
    });
  }

  /** My links, or null when they cannot be read: the rest of the plan stays as it is. */
  private read(planId: string): Observable<TrustedLink[] | null> {
    return this.api.mine(planId).pipe(
      map((links) => (Array.isArray(links) ? links : null)),
      catchError(() => of(null)),
    );
  }

  private fail(error: unknown, fallback: string): void {
    this.outcome.set({
      severity: 'error',
      ...apiErrorMessage(this.transloco, error, fallback),
    });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
