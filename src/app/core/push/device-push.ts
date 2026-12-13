import { effect, inject, Injectable, InjectionToken, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import {
  ActionPerformed,
  PushNotifications,
  PushNotificationsPlugin,
} from '@capacitor/push-notifications';
import { filter, firstValueFrom } from 'rxjs';
import { NotificationsApi } from '@core/api/notifications-api';
import { Language } from '@core/i18n/language';
import { NativePlatform } from '@core/platform';
import { PushState } from './web-push';

/** The Capacitor plugin behind a token, so that the tests can use a fake one. */
export const PUSH_NOTIFICATIONS = new InjectionToken<PushNotificationsPlugin>(
  'PUSH_NOTIFICATIONS',
  { providedIn: 'root', factory: () => PushNotifications },
);

declare const ONELEFT_FCM: boolean | undefined;

/**
 * Whether the app was built with google-services.json (scripts/ng-with-license.mjs defines ONELEFT_FCM then). Without
 * it Firebase is not initialized and the native register()/unregister() throw on the plugin thread, which kills the
 * app instead of rejecting the promise: the option is hidden and the plugin is never called.
 */
export const FCM_AVAILABLE = new InjectionToken<boolean>('FCM_AVAILABLE', {
  providedIn: 'root',
  factory: () => typeof ONELEFT_FCM === 'boolean' && ONELEFT_FCM,
});

/** What the person chose on this device ('on' or 'off'); missing until the person answers. */
export const DEVICE_PUSH_KEY = 'oneleft.devicePush';

type Choice = 'on' | 'off';

/**
 * Notices of the Android app with the app closed (frontend#55):
 * - unsupported: the web, which has Web Push instead, or an app built without Firebase
 * - denied: the person blocked the notifications of OneLeft in Android
 * - off / on: this device is (not) registered for the person's notices
 */
export type DevicePushState = Extract<PushState, 'unsupported' | 'denied' | 'off' | 'on'>;

/** The plans have UUIDs: anything else in a notice is not opened. */
const PLAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Firebase Cloud Messaging in the Android app. The person turns the notices on after an explanation (never when the
 * app opens); from then on, every sign-in registers the token again and signing out forgets it.
 */
@Injectable({ providedIn: 'root' })
export class DevicePush {
  private readonly api = inject(NotificationsApi);
  private readonly language = inject(Language);
  private readonly platform = inject(NativePlatform);
  private readonly router = inject(Router);
  private readonly plugin = inject(PUSH_NOTIFICATIONS);
  private readonly fcm = inject(FCM_AVAILABLE);

  readonly state = signal<DevicePushState>('off');
  /** The person has not said yes or no on this device yet: the app may explain the notices and ask, once. */
  readonly undecided = signal(false);
  private token: string | null = null;

  constructor() {
    // The notices arrive in the language the device registered with: another language registers it again
    effect(() => {
      const language = this.language.current();
      untracked(() => {
        if (this.token) {
          void this.save(this.token, language);
        }
      });
    });
  }

  /** Listens to Firebase from the start: tapping a notice may be what opened the app. */
  async listen(): Promise<void> {
    if (!this.supported()) {
      return;
    }
    await this.plugin.addListener('registration', ({ value }) => void this.onToken(value));
    await this.plugin.addListener('registrationError', () => this.state.set('off'));
    await this.plugin.addListener(
      'pushNotificationActionPerformed',
      (action) => void this.open(action),
    );
  }

  /** Works out the state of this device; call it before showing the option. */
  async refresh(): Promise<DevicePushState> {
    if (!this.supported()) {
      this.undecided.set(false);
      return this.set('unsupported');
    }
    const { receive } = await this.plugin.checkPermissions();
    const choice = this.choice();
    this.undecided.set(choice === null && receive !== 'denied');
    if (receive === 'denied') {
      return this.set('denied');
    }
    return this.set(choice === 'on' && receive === 'granted' ? 'on' : 'off');
  }

  /**
   * After every sign-in: registers this device again (a new token comes as a registration event). It never fails: the
   * sign-in goes on, and the option shows the notices off.
   */
  async resume(): Promise<void> {
    try {
      if ((await this.refresh()) === 'on') {
        await this.plugin.register();
      }
    } catch {
      // The plugin could not answer: the sign-in goes on with the notices off
      this.set('off');
    }
  }

  /** Asks Android for the permission (only after the person taps a button) and registers this device. */
  async enable(): Promise<DevicePushState> {
    if (!this.supported()) {
      return this.set('unsupported');
    }
    const { receive } = await this.plugin.requestPermissions();
    this.undecided.set(false);
    if (receive !== 'granted') {
      this.remember('off');
      return this.set(receive === 'denied' ? 'denied' : 'off');
    }
    // Without Google Play services the token never comes: a registrationError event shows the option off again
    await this.plugin.register();
    this.remember('on');
    return this.set('on');
  }

  /** «Not now»: the app does not ask again; the option stays in the notice settings. */
  decline(): void {
    this.remember('off');
    this.undecided.set(false);
  }

  async disable(): Promise<DevicePushState> {
    this.remember('off');
    await this.forget();
    return this.set('off');
  }

  /**
   * Before signing out, while the access token still works: the server forgets this device and Firebase deletes its
   * token. It never fails, so that signing out always goes on: a token the server keeps is already dead, and the
   * server deletes it the next time Firebase says so.
   */
  async forget(): Promise<void> {
    const token = this.token;
    this.token = null;
    // Only a token received in this run proves that Firebase works: otherwise unregister() could kill the app
    if (!token) {
      return;
    }
    try {
      await firstValueFrom(this.api.forgetDevice(token));
    } catch {
      // Offline or the session already expired: Firebase still deletes the token below
    }
    try {
      await this.plugin.unregister();
    } catch {
      // Without Google Play services there is no token to delete
    }
  }

  /** Only the Android app built with Firebase: the web has Web Push. */
  private supported(): boolean {
    return this.fcm && this.platform.isNative();
  }

  private async onToken(token: string): Promise<void> {
    this.token = token;
    await this.save(token, this.language.current());
  }

  private async save(token: string, language: string): Promise<void> {
    try {
      await firstValueFrom(this.api.registerDevice({ token, language }));
    } catch {
      // Not registered (offline, no session): the option offers to turn the notices on again
      this.set('off');
    }
  }

  /** Tapping a notice opens its plan, once the first page of the app is on screen. */
  private async open({ notification }: ActionPerformed): Promise<void> {
    const planId: unknown = notification.data?.['planId'];
    if (typeof planId !== 'string' || !PLAN_ID.test(planId)) {
      return;
    }
    if (!this.router.navigated) {
      await firstValueFrom(
        this.router.events.pipe(filter((event) => event instanceof NavigationEnd)),
      );
    }
    await this.router.navigate(['/plans', planId]);
  }

  private choice(): Choice | null {
    try {
      const stored = localStorage.getItem(DEVICE_PUSH_KEY);
      return stored === 'on' || stored === 'off' ? stored : null;
    } catch {
      return null;
    }
  }

  private remember(choice: Choice): void {
    try {
      localStorage.setItem(DEVICE_PUSH_KEY, choice);
    } catch {
      // Without storage the app asks again next time
    }
  }

  private set(state: DevicePushState): DevicePushState {
    this.state.set(state);
    return state;
  }
}
