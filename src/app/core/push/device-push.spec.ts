import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { PermissionState } from '@capacitor/core';
import { of, Subject, throwError } from 'rxjs';
import { NotificationsApi } from '@core/api/notifications-api';
import { Language } from '@core/i18n/language';
import { NativePlatform } from '@core/platform';
import { DEVICE_PUSH_KEY, DevicePush, FCM_AVAILABLE, PUSH_NOTIFICATIONS } from './device-push';

type Listener = (event: never) => void;

/** The Capacitor plugin, enough for the tests: it keeps the listeners so that a test can fire their events. */
class FakePlugin {
  permission: PermissionState = 'prompt';
  answer: PermissionState = 'granted';
  readonly listeners = new Map<string, Listener>();
  readonly addListener = vi.fn(async (event: string, listener: Listener) => {
    this.listeners.set(event, listener);
    return { remove: async () => undefined };
  });
  readonly checkPermissions = vi.fn(async () => ({ receive: this.permission }));
  readonly requestPermissions = vi.fn(async () => {
    this.permission = this.answer;
    return { receive: this.answer };
  });
  readonly register = vi.fn(async () => undefined);
  readonly unregister = vi.fn(async () => undefined);

  fire(event: string, payload: unknown): void {
    (this.listeners.get(event) as (value: unknown) => void)(payload);
  }
}

const PLAN_ID = '3f2b8c1e-5d4a-4e7b-9c1d-2a3b4c5d6e7f';
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe('DevicePush', () => {
  const api = {
    registerDevice: vi.fn(() => of(undefined)),
    forgetDevice: vi.fn(() => of(undefined)),
  };
  const platform = { isNative: vi.fn(() => true) };
  const language = { current: signal<'es' | 'en'>('es') };
  const routerEvents = new Subject<unknown>();
  const router = {
    navigated: true,
    events: routerEvents,
    navigate: vi.fn(() => Promise.resolve(true)),
  };
  let plugin: FakePlugin;
  let push: DevicePush;

  /** fcm: the app was built with google-services.json */
  const setUp = (fcm: boolean) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: NotificationsApi, useValue: api },
        { provide: NativePlatform, useValue: platform },
        { provide: Language, useValue: language },
        { provide: Router, useValue: router },
        { provide: PUSH_NOTIFICATIONS, useValue: plugin },
        { provide: FCM_AVAILABLE, useValue: fcm },
      ],
    });
    push = TestBed.inject(DevicePush);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    platform.isNative.mockReturnValue(true);
    language.current.set('es');
    router.navigated = true;
    plugin = new FakePlugin();
    setUp(true);
  });

  const expectNoPluginCall = () => {
    expect(plugin.addListener).not.toHaveBeenCalled();
    expect(plugin.checkPermissions).not.toHaveBeenCalled();
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
    expect(plugin.unregister).not.toHaveBeenCalled();
    expect(api.forgetDevice).not.toHaveBeenCalled();
  };

  afterEach(() => localStorage.clear());

  describe('in the web', () => {
    beforeEach(() => platform.isNative.mockReturnValue(false));

    it('should never call the plugin: the web has Web Push', async () => {
      await push.listen();
      await expect(push.refresh()).resolves.toBe('unsupported');
      await push.resume();
      await expect(push.enable()).resolves.toBe('unsupported');
      await push.forget();

      expect(push.undecided()).toBe(false);
      expectNoPluginCall();
    });
  });

  // Without Firebase, register() and unregister() throw on the plugin thread and Android closes the app
  describe('in an Android app built without google-services.json', () => {
    beforeEach(() => setUp(false));

    it('should hide the option and never call the plugin, also when signing in and out', async () => {
      localStorage.setItem(DEVICE_PUSH_KEY, 'on');

      await push.listen();
      await expect(push.refresh()).resolves.toBe('unsupported');
      await push.resume();
      await expect(push.enable()).resolves.toBe('unsupported');
      await push.forget();

      expect(push.undecided()).toBe(false);
      expect(push.state()).toBe('unsupported');
      expectNoPluginCall();
    });
  });

  it('should not unregister when signing out if no token came in this run', async () => {
    localStorage.setItem(DEVICE_PUSH_KEY, 'off');
    await push.listen();

    await expect(push.forget()).resolves.toBeUndefined();
    expect(plugin.unregister).not.toHaveBeenCalled();
    expect(api.forgetDevice).not.toHaveBeenCalled();
  });

  it('should be undecided until the person answers, without asking Android', async () => {
    await expect(push.refresh()).resolves.toBe('off');
    expect(push.undecided()).toBe(true);
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
  });

  it('should ask for the permission, register the device and send its token in the language of the app', async () => {
    await push.listen();
    language.current.set('en');

    await expect(push.enable()).resolves.toBe('on');
    expect(plugin.requestPermissions).toHaveBeenCalled();
    expect(plugin.register).toHaveBeenCalled();
    expect(push.undecided()).toBe(false);
    expect(localStorage.getItem(DEVICE_PUSH_KEY)).toBe('on');

    plugin.fire('registration', { value: 'fcm:token-1' });
    await flush();
    expect(api.registerDevice).toHaveBeenCalledWith({ token: 'fcm:token-1', language: 'en' });
  });

  it('should keep the app working when the permission is denied, and ask no more', async () => {
    plugin.answer = 'denied';

    await expect(push.enable()).resolves.toBe('denied');
    expect(plugin.register).not.toHaveBeenCalled();
    expect(localStorage.getItem(DEVICE_PUSH_KEY)).toBe('off');
    await push.refresh();
    expect(push.undecided()).toBe(false);
    expect(push.state()).toBe('denied');
  });

  it('should stay off when the person closes the dialog of Android without answering', async () => {
    plugin.answer = 'prompt-with-rationale';
    await expect(push.enable()).resolves.toBe('off');
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('should not ask again after «not now», and could still turn them on later', async () => {
    await push.refresh();
    push.decline();
    expect(push.undecided()).toBe(false);
    await push.refresh();
    expect(push.undecided()).toBe(false);

    await expect(push.enable()).resolves.toBe('on');
  });

  it('should register again after every sign-in only if the person turned the notices on', async () => {
    plugin.permission = 'granted';
    await push.resume();
    expect(plugin.register).not.toHaveBeenCalled();

    localStorage.setItem(DEVICE_PUSH_KEY, 'on');
    await push.resume();
    expect(plugin.register).toHaveBeenCalledTimes(1);
    expect(push.state()).toBe('on');

    // Revoked later in the settings of Android
    plugin.permission = 'denied';
    await push.resume();
    expect(plugin.register).toHaveBeenCalledTimes(1);
    expect(push.state()).toBe('denied');
  });

  // The plugin resolves register() and reports a failed token (no Google Play services) as an event
  it('should show the notices off when Firebase cannot give a token', async () => {
    await push.listen();
    await expect(push.enable()).resolves.toBe('on');

    plugin.fire('registrationError', { error: 'SERVICE_NOT_AVAILABLE' });
    expect(push.state()).toBe('off');

    await push.forget();
    expect(plugin.unregister).not.toHaveBeenCalled();
  });

  it('should send a renewed token and register it again when the language changes', async () => {
    await push.listen();
    plugin.fire('registration', { value: 'fcm:token-1' });
    plugin.fire('registration', { value: 'fcm:token-2' });
    await flush();
    expect(api.registerDevice).toHaveBeenLastCalledWith({ token: 'fcm:token-2', language: 'es' });

    language.current.set('en');
    TestBed.tick();
    await flush();
    expect(api.registerDevice).toHaveBeenLastCalledWith({ token: 'fcm:token-2', language: 'en' });
  });

  it('should show the option off again when the token cannot be registered', async () => {
    await push.listen();
    await push.enable();
    api.registerDevice.mockReturnValueOnce(throwError(() => new Error('offline')));
    plugin.fire('registration', { value: 'fcm:token-1' });
    await flush();
    expect(push.state()).toBe('off');

    plugin.fire('registrationError', { error: 'SERVICE_NOT_AVAILABLE' });
    expect(push.state()).toBe('off');
  });

  it('should forget the device on the server and in Firebase when signing out', async () => {
    await push.listen();
    plugin.fire('registration', { value: 'fcm:token-1' });
    await flush();

    await push.forget();
    expect(api.forgetDevice).toHaveBeenCalledWith('fcm:token-1');
    expect(plugin.unregister).toHaveBeenCalled();

    // Signing out again: there is no token any more
    await push.forget();
    expect(api.forgetDevice).toHaveBeenCalledTimes(1);
  });

  it('should sign out even when the server or Firebase fail', async () => {
    await push.listen();
    plugin.fire('registration', { value: 'fcm:token-1' });
    await flush();
    api.forgetDevice.mockReturnValueOnce(throwError(() => new Error('offline')));
    plugin.unregister.mockRejectedValueOnce(new Error('no Google Play services'));

    await expect(push.forget()).resolves.toBeUndefined();
  });

  it('should forget the device and remember the choice when turned off', async () => {
    await push.listen();
    await push.enable();
    plugin.fire('registration', { value: 'fcm:token-1' });
    await flush();

    await expect(push.disable()).resolves.toBe('off');
    expect(api.forgetDevice).toHaveBeenCalledWith('fcm:token-1');
    expect(localStorage.getItem(DEVICE_PUSH_KEY)).toBe('off');
    await push.resume();
    expect(plugin.register).toHaveBeenCalledTimes(1);
  });

  it('should open the plan of a tapped notice', async () => {
    await push.listen();
    plugin.fire('pushNotificationActionPerformed', {
      actionId: 'tap',
      notification: {
        id: '1',
        data: { type: 'joined', planId: PLAN_ID, url: `/plans/${PLAN_ID}` },
      },
    });
    await flush();
    expect(router.navigate).toHaveBeenCalledWith(['/plans', PLAN_ID]);
  });

  it('should wait for the first page when the notice opened the app', async () => {
    router.navigated = false;
    await push.listen();
    plugin.fire('pushNotificationActionPerformed', {
      actionId: 'tap',
      notification: { id: '1', data: { type: 'spot-freed', planId: PLAN_ID } },
    });
    await flush();
    expect(router.navigate).not.toHaveBeenCalled();

    routerEvents.next(new NavigationEnd(1, '/', '/'));
    await flush();
    expect(router.navigate).toHaveBeenCalledWith(['/plans', PLAN_ID]);
  });

  it('should open nothing for a notice without a valid plan', async () => {
    await push.listen();
    for (const data of [{}, { planId: '../profile' }, { planId: 42 }]) {
      plugin.fire('pushNotificationActionPerformed', {
        actionId: 'tap',
        notification: { id: '1', data },
      });
    }
    await flush();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
