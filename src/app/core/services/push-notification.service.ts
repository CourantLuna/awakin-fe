import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, take } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

export interface AppNotificationItem {
  id: string;
  athlete_id: string;
  type: string;
  title: string;
  body: string;
  url: string;
  data?: Record<string, any>;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  athlete_id: string;
  push_enabled: boolean;
  workout_reminder: boolean;
  meal_reminder: boolean;
  weekly_checkin: boolean;
  streak_saver: boolean;
  preferred_workout_hour: number;
  preferred_meal_hour: number;
  weekly_checkin_day: number;
  timezone: string;
}

@Injectable({ providedIn: 'root' })
export class PushNotificationService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private swPush = inject(SwPush);
  private authService = inject(AuthService);

  private readonly API_URL = `${environment.apiUrl}/notifications`;

  notifications = signal<AppNotificationItem[]>([]);
  unreadCount = signal<number>(0);
  preferences = signal<NotificationPreferences | null>(null);
  isLoadingInbox = signal<boolean>(false);
  isSavingPrefs = signal<boolean>(false);
  isSubscribing = signal<boolean>(false);
  isSubscribed = signal<boolean>(false);
  vapidPublicKey = signal<string>('');
  vapidConfigured = signal<boolean>(false);
  permissionState = signal<'default' | 'granted' | 'denied' | 'unsupported'>('unsupported');
  drawerOpen = signal<boolean>(false);
  activeTab = signal<'inbox' | 'settings'>('inbox');
  statusBanner = signal<{ text: string; isError: boolean } | null>(null);
  requestedAnnouncementId = signal<string | null>(null);

  isPushSupported = computed(() => this.swPush.isEnabled && typeof Notification !== 'undefined');
  isIosNonStandalone = computed(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isStandalone =
      (window.navigator as any).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    return isIos && !isStandalone;
  });

  private initializedForAthleteId: string | null = null;
  private pollTimer: any = null;

  constructor() {
    this.refreshPermissionState();

    if (this.swPush.isEnabled) {
      // Navegar cuando el usuario toca la notificación push del teléfono
      this.swPush.notificationClicks.subscribe(({ notification }) => {
        const data = (notification?.data || {}) as Record<string, any>;
        const targetUrl = typeof data['url'] === 'string' && data['url'] ? data['url'] : '/home';
        const notifId = data['notificationId'];
        if (notifId) {
          void this.markAsRead(String(notifId));
        }
        const annId = data['announcementId'] || data['announcement_id'];
        if (annId) {
          this.requestedAnnouncementId.set(String(annId));
        }
        if (data['openActiveWorkout'] && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('awakin:open-active-workout'));
        }
        void this.router.navigateByUrl(targetUrl);
      });

      // Cuando llega una push con la app abierta, refrescar bandeja
      this.swPush.messages.subscribe(() => {
        void this.refreshInbox();
      });

      // Detectar si ya existe una suscripción activa en este dispositivo
      this.swPush.subscription.subscribe((sub) => {
        this.isSubscribed.set(!!sub);
      });
    }
  }

  private getCurrentAthleteId(): string | null {
    return this.authService.currentSession()?.avatar?.id || null;
  }

  private refreshPermissionState(): void {
    if (typeof Notification === 'undefined') {
      this.permissionState.set('unsupported');
      return;
    }
    this.permissionState.set(Notification.permission as 'default' | 'granted' | 'denied');
  }

  async initForCurrentAthlete(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    if (this.initializedForAthleteId === athleteId) return;
    this.initializedForAthleteId = athleteId;

    this.refreshPermissionState();
    await Promise.allSettled([
      this.loadVapidKey(),
      this.refreshInbox(),
      this.loadPreferences(),
    ]);
    void this.syncExistingSubscription(athleteId);

    // Refresco ligero de bandeja cada 90 segundos mientras está abierta la app
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && this.authService.isAuthenticated()) {
        void this.refreshInbox();
      }
    }, 90000);
  }

  openDrawer(tab: 'inbox' | 'settings' = 'inbox'): void {
    this.activeTab.set(tab);
    this.drawerOpen.set(true);
    this.statusBanner.set(null);
    void this.refreshInbox();
    if (!this.preferences()) {
      void this.loadPreferences();
    }
  }

  closeDrawer(): void {
    this.drawerOpen.set(false);
  }

  private async syncExistingSubscription(athleteId: string): Promise<void> {
    if (!this.swPush.isEnabled || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    try {
      let sub = await firstValueFrom(this.swPush.subscription.pipe(take(1)));
      if (!sub && this.vapidPublicKey()) {
        sub = await this.swPush.requestSubscription({ serverPublicKey: this.vapidPublicKey() });
      }
      const json = sub?.toJSON();
      if (!json?.endpoint || !json.keys?.['p256dh'] || !json.keys?.['auth']) return;
      await firstValueFrom(
        this.http.post(`${this.API_URL}/subscribe`, {
          athlete_id: athleteId,
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys['p256dh'],
            auth: json.keys['auth'],
          },
          user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        })
      );
      this.isSubscribed.set(true);
    } catch {
      // Silencioso si está offline o falla el navegador
    }
  }

  private async loadVapidKey(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{ public_key: string; configured: boolean }>(`${this.API_URL}/vapid-public-key`)
      );
      this.vapidPublicKey.set(res.public_key || '');
      this.vapidConfigured.set(!!res.configured && !!res.public_key);
    } catch {
      this.vapidConfigured.set(false);
    }
  }

  async refreshInbox(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    this.isLoadingInbox.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<{ notifications: AppNotificationItem[]; unread_count: number }>(this.API_URL, {
          params: { athlete_id: athleteId, limit: '40' },
        })
      );
      this.notifications.set(res.notifications || []);
      this.unreadCount.set(Number(res.unread_count || 0));
    } catch {
      // Silencioso si no hay conexión
    } finally {
      this.isLoadingInbox.set(false);
    }
  }

  async loadPreferences(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    try {
      const prefs = await firstValueFrom(
        this.http.get<NotificationPreferences>(`${this.API_URL}/preferences`, {
          params: { athlete_id: athleteId },
        })
      );
      this.preferences.set(prefs);
    } catch {
      // Ignorar si está offline
    }
  }

  async savePreferences(partial: Partial<NotificationPreferences>): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    const current = this.preferences();
    if (!athleteId || !current) return;

    const detectedTz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || current.timezone
        : current.timezone;

    const next: NotificationPreferences = {
      ...current,
      ...partial,
      athlete_id: athleteId,
      timezone: partial.timezone || detectedTz || 'America/Santo_Domingo',
    };
    this.preferences.set(next);
    this.isSavingPrefs.set(true);
    try {
      const saved = await firstValueFrom(
        this.http.put<NotificationPreferences>(`${this.API_URL}/preferences`, next)
      );
      this.preferences.set(saved);
      this.setBanner('Preferencias guardadas', false);
    } catch {
      this.setBanner('No se pudieron guardar las preferencias', true);
    } finally {
      this.isSavingPrefs.set(false);
    }
  }

  async enablePush(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;

    if (!this.swPush.isEnabled) {
      this.setBanner('Las notificaciones Push solo funcionan en la app publicada (HTTPS / PWA instalada).', true);
      return;
    }

    if (!this.vapidPublicKey()) {
      await this.loadVapidKey();
    }
    const pubKey = this.vapidPublicKey();
    if (!pubKey) {
      this.setBanner('Falta configurar la clave VAPID en el servidor.', true);
      return;
    }

    this.isSubscribing.set(true);
    try {
      const sub = await this.swPush.requestSubscription({ serverPublicKey: pubKey });
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.['p256dh'] || !json.keys?.['auth']) {
        throw new Error('Suscripción push incompleta.');
      }
      await firstValueFrom(
        this.http.post(`${this.API_URL}/subscribe`, {
          athlete_id: athleteId,
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys['p256dh'],
            auth: json.keys['auth'],
          },
          user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        })
      );
      this.refreshPermissionState();
      this.isSubscribed.set(true);
      await this.loadPreferences();
      this.setBanner('¡Notificaciones activadas en este dispositivo!', false);
    } catch (err: any) {
      this.refreshPermissionState();
      if (this.permissionState() === 'denied') {
        this.setBanner('Permiso bloqueado. Actívalo en los ajustes del navegador o de tu teléfono.', true);
      } else {
        this.setBanner(err?.message || 'No se pudo activar Web Push en este dispositivo.', true);
      }
    } finally {
      this.isSubscribing.set(false);
    }
  }

  async disablePush(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    this.isSubscribing.set(true);
    try {
      const currentSub = await firstValueFrom(this.swPush.subscription);
      if (currentSub?.endpoint) {
        await firstValueFrom(
          this.http.post(`${this.API_URL}/unsubscribe`, {
            athlete_id: athleteId,
            endpoint: currentSub.endpoint,
          })
        );
      }
      if (this.swPush.isEnabled) {
        await this.swPush.unsubscribe().catch(() => {});
      }
      this.isSubscribed.set(false);
      this.setBanner('Notificaciones pausadas en este dispositivo.', false);
    } catch {
      this.setBanner('No se pudo desactivar la suscripción.', true);
    } finally {
      this.isSubscribing.set(false);
    }
  }

  async sendTestPush(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    try {
      const res: any = await firstValueFrom(
        this.http.post(`${this.API_URL}/test`, { athlete_id: athleteId })
      );
      await this.refreshInbox();
      if (res?.push_sent > 0) {
        this.setBanner('¡Prueba enviada! Revisa la barra de notificaciones de tu teléfono.', false);
      } else if (res?.push_disabled_by_user) {
        this.setBanner('Tienes el Push pausado en tus preferencias.', true);
      } else if (res?.push_warning) {
        this.setBanner(res.push_warning, true);
      } else if (res?.push_error) {
        this.setBanner(`No se pudo entregar el Push (${res.push_error}). Revisa la suscripción.`, true);
      } else {
        this.setBanner('Guardada en tu bandeja In-App (activa Web Push arriba para recibirla en el teléfono).', false);
      }
    } catch {
      this.setBanner('Error enviando notificación de prueba.', true);
    }
  }

  async markAsRead(notificationId: string): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    const prev = this.notifications();
    const updated = prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n));
    this.notifications.set(updated);
    this.unreadCount.set(updated.filter((n) => !n.is_read).length);
    try {
      await firstValueFrom(
        this.http.patch(
          `${this.API_URL}/${encodeURIComponent(notificationId)}/read`,
          {},
          { params: { athlete_id: athleteId } }
        )
      );
    } catch {
      // Optimista
    }
  }

  async markAllAsRead(): Promise<void> {
    const athleteId = this.getCurrentAthleteId();
    if (!athleteId) return;
    this.notifications.set(this.notifications().map((n) => ({ ...n, is_read: true })));
    this.unreadCount.set(0);
    try {
      await firstValueFrom(
        this.http.patch(`${this.API_URL}/read-all`, {}, { params: { athlete_id: athleteId } })
      );
    } catch {
      // Optimista
    }
  }

  async openNotification(item: AppNotificationItem): Promise<void> {
    if (!item.is_read) {
      void this.markAsRead(item.id);
    }
    this.closeDrawer();
    const annId = item.data?.['announcementId'] || item.data?.['announcement_id'];
    if (annId) {
      this.requestedAnnouncementId.set(String(annId));
      return;
    }
    const target = item.url || '/home';
    await this.router.navigateByUrl(target);
  }

  private setBanner(text: string, isError: boolean): void {
    this.statusBanner.set({ text, isError });
    setTimeout(() => {
      if (this.statusBanner()?.text === text) {
        this.statusBanner.set(null);
      }
    }, 4500);
  }
}
