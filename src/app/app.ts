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
  public readonly activeAnnouncements = signal<
    Array<{ id: string; title: string; image_url: string; cta_label: string; dispatch_version?: number }>
  >([]);
  public readonly announcementSlideIndex = signal<number>(0);
  public readonly announcementReachedEnd = signal<boolean>(false);
  public readonly activeAnnouncement = computed(() => {
    const list = this.activeAnnouncements();
    if (list.length === 0) return null;
    const idx = Math.min(this.announcementSlideIndex(), list.length - 1);
    return list[idx] || list[0];
  });
  public readonly isLastAnnouncementSlide = computed(() => {
    const list = this.activeAnnouncements();
    return list.length <= 1 || this.announcementSlideIndex() >= list.length - 1 || this.announcementReachedEnd();
  });
  private readonly announcementStorageKey = 'awakin_seen_announcement_id';
  private readonly announcementsSeenListKey = 'awakin_seen_announcements_v2';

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

    effect(() => {
      const requestedId = this.pushService.requestedAnnouncementId();
      if (requestedId && this.isLoggedIn()) {
        this.pushService.requestedAnnouncementId.set(null);
        void this.openAnnouncementById(requestedId);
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

  private getSeenAnnouncementKeys(): Set<string> {
    const set = new Set<string>();
    if (typeof localStorage === 'undefined') return set;
    const legacy = localStorage.getItem(this.announcementStorageKey);
    if (legacy) set.add(legacy);
    try {
      const raw = localStorage.getItem(this.announcementsSeenListKey);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const k of arr) {
            if (typeof k === 'string' && k) set.add(k);
          }
        }
      }
    } catch {
      // Ignorar JSON corrupto
    }
    return set;
  }

  private getAnnouncementVersionKey(ann: { id: string; dispatch_version?: number }): string {
    return `${ann.id}:v${ann.dispatch_version ?? 1}`;
  }

  async loadActiveAnnouncement(): Promise<void> {
    try {
      let { data, error } = await supabaseClient
        .from('app_announcements')
        .select('id, title, image_url, cta_label, dispatch_version, target_app')
        .eq('is_active', true)
        .in('target_app', ['client', 'both'])
        .gt('expires_at', new Date().toISOString())
        .order('last_sent_at', { ascending: false })
        .limit(10);
      if (
        error &&
        (error.message?.includes('target_app') ||
          error.message?.includes('dispatch_version') ||
          error.message?.includes('last_sent_at'))
      ) {
        const fallback = await supabaseClient
          .from('app_announcements')
          .select('id, title, image_url, cta_label')
          .eq('is_active', true)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
          .limit(10);
        data = fallback.data as any;
        error = fallback.error;
      }
      if (error || !data || data.length === 0) {
        this.activeAnnouncements.set([]);
        return;
      }

      const seen = this.getSeenAnnouncementKeys();
      const unseen = (data as any[]).filter((ann) => {
        const vKey = this.getAnnouncementVersionKey(ann);
        if (seen.has(vKey)) return false;
        if ((ann.dispatch_version ?? 1) === 1 && seen.has(ann.id)) return false;
        return true;
      });

      this.activeAnnouncements.set(unseen);
      this.announcementSlideIndex.set(0);
      this.announcementReachedEnd.set(unseen.length <= 1);
    } catch {
      // Silencioso si no hay red o la tabla aún no existe
    }
  }

  async openAnnouncementById(announcementId: string): Promise<void> {
    if (!announcementId) return;
    try {
      let { data, error } = await supabaseClient
        .from('app_announcements')
        .select('id, title, image_url, cta_label, dispatch_version')
        .eq('id', announcementId)
        .maybeSingle();
      if (error && error.message?.includes('dispatch_version')) {
        const fallback = await supabaseClient
          .from('app_announcements')
          .select('id, title, image_url, cta_label')
          .eq('id', announcementId)
          .maybeSingle();
        data = fallback.data as any;
        error = fallback.error;
      }
      if (error || !data) return;
      this.activeAnnouncements.set([data as any]);
      this.announcementSlideIndex.set(0);
      this.announcementReachedEnd.set(true);
    } catch {
      // Silencioso si el anuncio ya fue eliminado o no hay conexión
    }
  }

  onAnnouncementCarouselScroll(el: HTMLElement): void {
    const width = el.clientWidth;
    if (!width) return;
    const total = this.activeAnnouncements().length;
    if (total <= 1) return;
    const idx = Math.max(0, Math.min(total - 1, Math.round(el.scrollLeft / width)));
    if (idx !== this.announcementSlideIndex()) {
      this.announcementSlideIndex.set(idx);
    }
    if (idx >= total - 1) {
      this.announcementReachedEnd.set(true);
    }
  }

  scrollAnnouncementCarouselTo(el: HTMLElement, index: number): void {
    const total = this.activeAnnouncements().length;
    if (total === 0) return;
    const target = Math.max(0, Math.min(total - 1, index));
    el.scrollTo({ left: target * el.clientWidth, behavior: 'smooth' });
    this.announcementSlideIndex.set(target);
    if (target >= total - 1) {
      this.announcementReachedEnd.set(true);
    }
  }

  dismissAnnouncement(): void {
    const list = this.activeAnnouncements();
    if (list.length > 0 && typeof localStorage !== 'undefined') {
      const seen = this.getSeenAnnouncementKeys();
      for (const ann of list) {
        seen.add(this.getAnnouncementVersionKey(ann));
      }
      const trimmed = Array.from(seen).slice(-50);
      localStorage.setItem(this.announcementsSeenListKey, JSON.stringify(trimmed));
      localStorage.setItem(this.announcementStorageKey, this.getAnnouncementVersionKey(list[0]));
    }
    this.activeAnnouncements.set([]);
    this.announcementSlideIndex.set(0);
    this.announcementReachedEnd.set(false);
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
