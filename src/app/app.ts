import { Component, signal, inject, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet, Router } from '@angular/router'; // <-- Importamos Router
import { PrimeNGModule } from './shared/prime-ng.module';
import { NavigationComponent } from './components/navigation/navigation.component';
import { AuthService } from './core/services/auth.service';
import { supabaseClient } from './core/services/supabase.service';
import { installGlobalAvatarFallback } from './core/helpers/avatar-fallback.helper';
import { ThemeService } from './core/services/theme.service';
import { PwaUpdateService } from './core/services/pwa-update.service';
import { KinService } from './core/services/kin.service';
import { NetworkStatusService } from './core/services/network-status.service';
import { WorkoutSupabaseService } from './features/workout/services/workout-supabase.service';
import { WorkoutSessionDrawerComponent } from './features/workout/components/workout-session-drawer/workout-session-drawer.component';
import { WorkoutStoryAutoPublisherComponent } from './features/workout/components/workout-story-auto-publisher/workout-story-auto-publisher.component';
import { FoodStoryAutoPublisherComponent } from './features/intake/components/food-story-auto-publisher/food-story-auto-publisher.component';
import { GlobalDialogComponent } from './shared/components/global-dialog/global-dialog.component';
import { ActiveWorkoutSessionService } from './features/workout/services/active-workout-session.service';
import { PushNotificationService } from './core/services/push-notification.service';
import { NotificationCenterComponent } from './shared/components/notification-center/notification-center.component';

// ¡OJO! Hemos borrado la importación de IntakeUserComponent porque ahora es Lazy Loaded

@Component({
  selector: 'app-root',
  standalone: true,
  // Ya no declaramos IntakeUserComponent en los imports
  imports: [CommonModule, RouterOutlet, PrimeNGModule, NavigationComponent, WorkoutSessionDrawerComponent, WorkoutStoryAutoPublisherComponent, FoodStoryAutoPublisherComponent, GlobalDialogComponent, NotificationCenterComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  // Inyectamos el motor de rutas de Angular
  private router = inject(Router);

  // ESTADO: Valor inicial coincide con la ruta por defecto
  activeTab = signal<string>('intake');
  private authService = inject(AuthService);
  public readonly themeService = inject(ThemeService);
  public readonly pwaUpdate = inject(PwaUpdateService);
  public readonly kinService = inject(KinService);
  public readonly networkStatus = inject(NetworkStatusService);
  public readonly workoutSupabase = inject(WorkoutSupabaseService);
  public readonly activeSession = inject(ActiveWorkoutSessionService);
  public readonly pushService = inject(PushNotificationService);
  public readonly activeAnnouncement = signal<{ id: string; title: string; image_url: string; cta_label: string } | null>(null);
  private readonly announcementStorageKey = 'awakin_seen_announcement_id';

  constructor() {
    installGlobalAvatarFallback();
    effect(() => {
      const loggedIn = this.isLoggedIn();
      const kinId = this.themeService.activeKin()?.id;
      const online = this.networkStatus.isOnline();
      if (loggedIn && online) {
        void this.pushService.initForCurrentAthlete();
        void this.loadActiveAnnouncement();
      }
      if (loggedIn && kinId && online) {
        this.kinService.loadEvents(kinId);
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.isLoggedIn() && this.networkStatus.isOnline()) {
          void this.loadActiveAnnouncement();
        }
      });
    }

    effect(() => {
      if (this.networkStatus.isOnline()) {
        void this.workoutSupabase.syncPendingWorkoutLogs();
      } else {
        const clean = this.router.url.split('?')[0].split('#')[0];
        const seg = clean.split('/').filter(Boolean)[0] || '';
        if (['intake', 'home', 'kin', 'avatar'].includes(seg)) {
          void this.router.navigate(['/offline'], { queryParams: { module: seg } });
        }
      }
    });
  }

  openKinAgendaFromPopup(eventId: string): void {
    this.kinService.dismissPopupEvent(eventId);
    this.router.navigate(['/kin']);
  }

  async loadActiveAnnouncement(): Promise<void> {
    try {
      let { data, error } = await supabaseClient
        .from('app_announcements')
        .select('id, title, image_url, cta_label, dispatch_version')
        .eq('is_active', true)
        .gt('expires_at', new Date().toISOString())
        .order('last_sent_at', { ascending: false })
        .limit(1);
      if (error && (error.message?.includes('dispatch_version') || error.message?.includes('last_sent_at'))) {
        const fallback = await supabaseClient
          .from('app_announcements')
          .select('id, title, image_url, cta_label')
          .eq('is_active', true)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
          .limit(1);
        data = fallback.data as any;
        error = fallback.error;
      }
      if (error || !data || data.length === 0) {
        this.activeAnnouncement.set(null);
        return;
      }
      const ann: any = data[0];
      const versionedKey = `${ann.id}:v${ann.dispatch_version ?? 1}`;
      const seenKey = typeof localStorage !== 'undefined' ? localStorage.getItem(this.announcementStorageKey) : null;
      if (seenKey === versionedKey || ((ann.dispatch_version ?? 1) === 1 && seenKey === ann.id)) {
        this.activeAnnouncement.set(null);
        return;
      }
      this.activeAnnouncement.set(ann);
    } catch {
      // Silencioso si no hay red o la tabla aún no existe
    }
  }

  dismissAnnouncement(): void {
    const current: any = this.activeAnnouncement();
    if (current && typeof localStorage !== 'undefined') {
      const versionedKey = `${current.id}:v${current.dispatch_version ?? 1}`;
      localStorage.setItem(this.announcementStorageKey, versionedKey);
    }
    this.activeAnnouncement.set(null);
  }

  // Computed Signal: Muestra navegación solo cuando está activo y completó el onboarding
  isLoggedIn = computed(() => this.authService.isAuthenticated() && this.authService.hasCompletedOnboarding());

  // ACCIÓN: El Bottom Bar llama a esta función
  selectModule(moduleName: string) {
    this.activeTab.set(moduleName);
    console.log(`⚡ Enrutando al módulo: /${moduleName}`);

    // Ejecutamos la navegación real en la PWA
    this.router.navigate(['/' + moduleName]);
  }
}
