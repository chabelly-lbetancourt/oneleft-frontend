import { Component, inject, OnInit, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { DevicePush } from '@core/push/device-push';

/**
 * The moment to ask for the notices of the Android app (frontend#55): right after publishing a plan or joining one,
 * when «someone joins» or «you got a spot» matters. It explains what they are for before Android asks, and shows
 * nothing once the person has answered (the option stays in the notice settings).
 */
@Component({
  selector: 'app-device-push-prompt',
  imports: [Button, Message, TranslocoPipe],
  templateUrl: './device-push-prompt.html',
  styleUrl: './device-push-prompt.scss',
})
export class DevicePushPrompt implements OnInit {
  protected readonly push = inject(DevicePush);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  ngOnInit(): void {
    void this.push.refresh();
  }

  protected async enable(): Promise<void> {
    this.busy.set(true);
    this.failed.set(false);
    try {
      await this.push.enable();
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected decline(): void {
    this.push.decline();
  }
}
