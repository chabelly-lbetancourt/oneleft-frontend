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
import { HttpErrorResponse } from '@angular/common/http';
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

/**
 * hidden: the links are not mine to read (the service does not have them yet, or I am not of the plan any more);
 * failed: they could not be read this time (network, 5xx, 429), and can be asked for again
 */
type LinksState = 'loading' | 'ready' | 'hidden' | 'failed';

type Read = TrustedLink[] | Exclude<LinksState, 'loading' | 'ready'>;

/** A read of the links of a plan; a quiet one only changes the section when it brings the links */
interface Load {
  planId: string;
  quiet: boolean;
}

/** The answers that mean the links are not there for me, rather than a failure worth trying again */
const NOT_MINE = new Set([403, 404]);

/** The link just created, with the id that tells which line of the list it is */
interface Created {
  id: string;
  url: string;
}

/** What just happened, said in words in the live region */
interface Outcome extends ApiErrorMessage {
  severity: 'success' | 'error';
}

/**
 * «Trusted contact» (HU-034), for whoever goes to a plan that has not finished: a secret link so that someone they
 * trust knows where, when and with whom they are meeting, without an account. The address of a link comes only when it
 * is created: it is shared at once (share sheet, or the clipboard where there is none) and stays on the screen, in
 * memory only, until the person is done with it. The links in force are listed with when they expire and can be revoked.
 * Once the plan is cancelled no link can be created, but those in force still work until they expire: while there are
 * any, they are listed so that they can be revoked.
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
  protected readonly cancelled = computed(() => this.plan().status === 'CANCELLED');

  protected readonly state = signal<LinksState>('loading');
  private readonly items = signal<TrustedLink[]>([]);
  protected readonly creating = signal(false);
  /** The link just created with its address: only here, never stored or logged, and gone once dismissed */
  protected readonly created = signal<Created | null>(null);
  /** The link about to be revoked, waiting for the confirmation */
  protected readonly confirming = signal<string | null>(null);
  protected readonly revoking = signal<string | null>(null);
  protected readonly outcome = signal<Outcome | null>(null);
  /**
   * Once I act on the section of a cancelled plan (revoke, try again), it stays until I leave the plan: otherwise it
   * would go with its last link or while it is read again, and take the focus and what is announced with it
   */
  private readonly engaged = signal(false);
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
  /** A cancelled plan only shows the section while there is something to revoke, or once I have acted on it */
  protected readonly visible = computed(() => {
    const state = this.state();
    if (state === 'hidden') {
      return false;
    }
    return (
      !this.cancelled() ||
      this.engaged() ||
      state === 'failed' ||
      (state === 'ready' && this.items().length > 0)
    );
  });

  /** Plans whose links to load: only the answer for the last one is shown */
  private readonly loads = new Subject<Load>();

  constructor() {
    this.loads
      .pipe(
        switchMap(({ planId, quiet }) => this.read(planId).pipe(map((read) => ({ read, quiet })))),
        takeUntilDestroyed(),
      )
      .subscribe(({ read, quiet }) => this.show(read, quiet));
    effect(() => {
      const planId = this.planId();
      untracked(() => {
        this.created.set(null);
        this.confirming.set(null);
        this.outcome.set(null);
        this.engaged.set(false);
        this.load(planId);
      });
    });
  }

  protected retry(): void {
    this.engaged.set(true);
    this.outcome.set(null);
    this.load(this.plan().id);
    this.focus('.trusted-contact__title');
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
        this.created.set({ id, url });
        this.focus('.trusted-created');
        void (this.canShare ? this.share() : this.copy());
      },
      error: (error) => {
        this.creating.set(false);
        if (plan.id !== this.plan().id) {
          return;
        }
        this.fail(error, 'errors.trustedLinkFailed');
        // The list may be behind (the limit was reached from another device); a failed read keeps this message
        this.loads.next({ planId: plan.id, quiet: true });
      },
    });
  }

  /** Share sheet of the device with the link just created. */
  protected async share(): Promise<void> {
    const url = this.created()?.url;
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
    const url = this.created()?.url;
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
    this.created.set(null);
    this.outcome.set(null);
    // Without a «Create» button to go back to (disabled at the limit, absent once cancelled), the list is next
    this.focus(
      this.atLimit() || this.cancelled()
        ? '.trusted-contact__list-title'
        : '.trusted-contact__create button',
    );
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
    this.engaged.set(true);
    this.revoking.set(linkId);
    this.api.revoke(planId, linkId).subscribe({
      next: () => {
        this.revoking.set(null);
        this.confirming.set(null);
        this.items.update((links) => links.filter(({ id }) => id !== linkId));
        // The address on the screen goes only with its own link: a revoked address must not be shared
        if (this.created()?.id === linkId) {
          this.created.set(null);
        }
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

  private load(planId: string): void {
    this.state.set('loading');
    this.loads.next({ planId, quiet: false });
  }

  private show(read: Read, quiet: boolean): void {
    if (typeof read !== 'string') {
      this.items.set(read);
      this.state.set('ready');
    } else if (!quiet) {
      this.items.set([]);
      this.state.set(read);
    }
  }

  /**
   * My links. 404 and 403 hide the section (the service does not have them, or I am not of the plan): the rest of the
   * plan stays as it is. Any other failure can be tried again.
   */
  private read(planId: string): Observable<Read> {
    return this.api.mine(planId).pipe(
      map((links): Read => (Array.isArray(links) ? links : 'hidden')),
      catchError((error: unknown) =>
        of<Read>(
          error instanceof HttpErrorResponse && NOT_MINE.has(error.status) ? 'hidden' : 'failed',
        ),
      ),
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
