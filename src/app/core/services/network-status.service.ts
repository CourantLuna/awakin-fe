import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class NetworkStatusService {
  private readonly initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  public readonly isOnline = signal<boolean>(this.initialOnline);
  public readonly justReconnected = signal<boolean>(false);

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleOnline());
      window.addEventListener('offline', () => this.handleOffline());
    }
  }

  private handleOnline(): void {
    const wasOffline = !this.isOnline();
    this.isOnline.set(true);
    if (wasOffline) {
      this.justReconnected.set(true);
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => {
        this.justReconnected.set(false);
      }, 4000);
    }
  }

  private handleOffline(): void {
    this.isOnline.set(false);
    this.justReconnected.set(false);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  public checkNow(): boolean {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.isOnline.set(online);
    return online;
  }
}
