import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { translocoTesting } from '@testing/transloco-testing';
import { DevicePush } from '@core/push/device-push';
import { DevicePushPrompt } from './device-push-prompt';

describe('DevicePushPrompt', () => {
  let fixture: ComponentFixture<DevicePushPrompt>;
  const push = {
    undecided: signal(true),
    refresh: vi.fn(async () => 'off'),
    enable: vi.fn(async () => {
      push.undecided.set(false);
      return 'on';
    }),
    decline: vi.fn(() => push.undecided.set(false)),
  };
  const element = () => fixture.nativeElement as HTMLElement;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const click = (selector: string) =>
    element().querySelector<HTMLButtonElement>(`${selector} button`)!.click();

  beforeEach(async () => {
    vi.clearAllMocks();
    push.undecided.set(true);
    TestBed.configureTestingModule({
      imports: [DevicePushPrompt, translocoTesting()],
      providers: [{ provide: DevicePush, useValue: push }],
    });
    fixture = TestBed.createComponent(DevicePushPrompt);
    await render();
  });

  it('should explain what the notices are for before Android asks', () => {
    expect(push.refresh).toHaveBeenCalled();
    const section = element().querySelector('section')!;
    expect(section.getAttribute('aria-labelledby')).toBe('device-push-prompt-title');
    expect(section.querySelector('h2')?.id).toBe('device-push-prompt-title');
    expect(section.textContent).toContain('alguien se apunta a tu plan');
    expect(section.textContent).toContain('Android te pedirá permiso');
    expect(push.enable).not.toHaveBeenCalled();
  });

  it('should ask for the permission only when the person taps the button, and then hide', async () => {
    click('.device-push-prompt__enable');
    await render();
    expect(push.enable).toHaveBeenCalled();
    expect(element().querySelector('section')).toBeNull();
  });

  it('should hide on «not now» without asking Android', async () => {
    click('.device-push-prompt__later');
    await render();
    expect(push.decline).toHaveBeenCalled();
    expect(push.enable).not.toHaveBeenCalled();
    expect(element().querySelector('section')).toBeNull();
  });

  it('should say when the notices could not be turned on', async () => {
    push.enable.mockRejectedValueOnce(new Error('no Google Play services'));
    click('.device-push-prompt__enable');
    await render();
    expect(element().querySelector('.device-push-prompt__error')?.textContent).toContain(
      'No se han podido activar los avisos en este móvil',
    );
  });

  it('should show nothing once the person has answered', async () => {
    push.undecided.set(false);
    await render();
    expect(element().textContent?.trim()).toBe('');
  });
});
