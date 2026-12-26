import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AthleteProfile, AthleteService, KinCustomLink } from '../../core/services/athlete.service';
import { AuthService } from '../../core/services/auth.service';
import { ThemeService } from '../../core/services/theme.service';
import {
  KinAuthorSummary,
  KinCalendarEvent,
  KinFeedPostItem,
  KinMealPhotoItem,
  KinMemberItem,
  KinService,
} from '../../core/services/kin.service';
import { WorkoutLog } from '../workout/models/workout.models';
import { WorkoutLogCardComponent } from '../workout/components/workout-log-card/workout-log-card.component';
import { WorkoutLogDetailModalComponent } from '../workout/components/workout-log-detail-modal/workout-log-detail-modal.component';
import { WorkoutLogEditModalComponent } from '../workout/components/workout-log-edit-modal/workout-log-edit-modal.component';
import { WorkoutStoryModalComponent } from '../workout/components/workout-story-modal/workout-story-modal.component';
import { BodyMapGender } from '../workout/components/body-map/body-map.component';
import { KinMealsCollageModalComponent } from './components/kin-meals-collage-modal/kin-meals-collage-modal.component';
import { KinRankingStoryModalComponent } from './components/kin-ranking-story-modal/kin-ranking-story-modal.component';

type LeaderboardMode = 'streak' | 'workouts' | 'level';
type KinSectionTab = 'feed' | 'meals' | 'leaderboard' | 'agenda' | 'more';
type AgendaViewMode = 'month' | 'week' | 'list';

export interface KinMuroItem {
  id: string;
  item_type: 'post' | 'workout';
  sort_date: string;
  post?: KinFeedPostItem;
  workout_log?: WorkoutLog;
  author_profile?: AthleteProfile;
}

export interface CalendarDayCell {
  date: Date;
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  events: KinCalendarEvent[];
}

@Component({
  selector: 'app-kin-community.component',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    WorkoutLogCardComponent,
    WorkoutLogDetailModalComponent,
    WorkoutLogEditModalComponent,
    WorkoutStoryModalComponent,
    KinMealsCollageModalComponent,
    KinRankingStoryModalComponent,
  ],
  templateUrl: './kin-community.component.html',
  styleUrl: './kin-community.component.css',
})
export class KinCommunityComponent {
  public athleteService = inject(AthleteService);
  public authService = inject(AuthService);
  public themeService = inject(ThemeService);
  public kinService = inject(KinService);
  private router = inject(Router);

  public inviteInput = signal<string>('');
  public isClaimingInvite = signal<boolean>(false);
  public isCheckingJoinStatus = signal<boolean>(false);
  public isCancellingJoin = signal<boolean>(false);
  public inviteFeedback = signal<string | null>(null);
  public inviteIsError = signal<boolean>(false);

  public activeTab = signal<KinSectionTab>('feed');
  public agendaViewMode = signal<AgendaViewMode>('month');
  public leaderboardMode = signal<LeaderboardMode>('streak');

  public async submitInviteCode(): Promise<void> {
    const raw = this.inviteInput().trim();
    if (!raw || this.isClaimingInvite()) return;
    this.isClaimingInvite.set(true);
    this.inviteFeedback.set(null);
    this.inviteIsError.set(false);

    try {
      const res = await this.authService.claimInviteToken(raw);
      this.inviteInput.set('');
      const athleteId = this.athleteService.currentAthlete()?.id;
      if (athleteId) {
        await this.athleteService.loadAthleteProfile(athleteId);
      }
      const statusUpper = String(res?.status || '').toUpperCase();
      if (statusUpper === 'APPROVED' || statusUpper === 'ACTIVE' || statusUpper === 'JOINED') {
        this.inviteFeedback.set('¡Te uniste al Kin exitosamente!');
      } else {
        this.inviteFeedback.set('¡Solicitud enviada! Tu ingreso quedó en cola pendiente de aprobación.');
      }
    } catch (err: any) {
      this.inviteIsError.set(true);
      this.inviteFeedback.set(err?.error?.detail || err?.message || 'Enlace o código de invitación inválido.');
    } finally {
      this.isClaimingInvite.set(false);
    }
  }

  public async checkPendingJoinStatus(): Promise<void> {
    if (this.isCheckingJoinStatus()) return;
    this.isCheckingJoinStatus.set(true);
    try {
      await this.authService.verifyCurrentAccountAccess(true);
      const athleteId = this.athleteService.currentAthlete()?.id;
      if (athleteId) {
        await this.athleteService.loadAthleteProfile(athleteId);
      }
    } finally {
      this.isCheckingJoinStatus.set(false);
    }
  }

  public async cancelPendingJoinRequest(requestId: string): Promise<void> {
    if (this.isCancellingJoin()) return;
    this.isCancellingJoin.set(true);
    this.inviteFeedback.set(null);
    this.inviteIsError.set(false);
    try {
      await this.authService.cancelPendingJoinRequest(requestId);
      this.inviteFeedback.set('Solicitud cancelada.');
    } catch (err: any) {
      this.inviteIsError.set(true);
      this.inviteFeedback.set(err?.error?.detail || err?.message || 'No se pudo cancelar la solicitud.');
    } finally {
      this.isCancellingJoin.set(false);
    }
  }
  public selectedEvent = signal<KinCalendarEvent | null>(null);
  public selectedMeal = signal<KinMealPhotoItem | null>(null);
  public selectedPost = signal<KinFeedPostItem | null>(null);

  public selectedWorkoutLog = signal<WorkoutLog | null>(null);
  public selectedWorkoutGender = signal<BodyMapGender | null>(null);
  public showWorkoutDetail = signal<boolean>(false);

  public isWorkoutEditModalOpen = signal<boolean>(false);
  public logToEdit = signal<WorkoutLog | null>(null);
  public isShareWorkoutModalOpen = signal<boolean>(false);
  public shareWorkoutTargetLog = signal<WorkoutLog | null>(null);

  // Modales de Collage Comidas Kin, Podio Ranking 9:16, Miembros, Leaderboard Completo y Personalización Visual del Kin
  public isMealsCollageModalOpen = signal<boolean>(false);
  public isRankingStoryModalOpen = signal<boolean>(false);
  public isMembersModalOpen = signal<boolean>(false);
  public membersModalFilter = signal<string>('');
  public isLeaderboardModalOpen = signal<boolean>(false);
  public isBrandingModalOpen = signal<boolean>(false);
  public brandingHeaderUrl = signal<string>('');
  public brandingMealsBannerUrl = signal<string>('');
  public brandingRankingBgUrl = signal<string>('');
  public brandingAgendaBgUrl = signal<string>('');
  public isSavingBranding = signal<boolean>(false);
  public uploadingBrandingSlot = signal<'header' | 'meals' | 'ranking' | 'agenda' | null>(null);
  public brandingError = signal<string | null>(null);

  // Gestión de Invitaciones Privadas y Solicitudes (Solo Coach/Instructor)
  public isInvitesModalOpen = signal<boolean>(false);
  public invitesModalTab = signal<'links' | 'requests'>('links');
  public kinInvites = signal<any[]>([]);
  public kinJoinRequests = signal<any[]>([]);
  public isLoadingInvites = signal<boolean>(false);
  public isCreatingInvite = signal<boolean>(false);
  public newInviteLabel = signal<string>('');
  public newInviteRequiresApproval = signal<boolean>(true);
  public newInviteMaxUses = signal<number | null>(null);
  public newInviteExpiresHours = signal<number | null>(168);
  public copiedInviteId = signal<string | null>(null);
  public copiedCodeId = signal<string | null>(null);
  public reviewingRequestId = signal<string | null>(null);
  public invitesError = signal<string | null>(null);

  // Salida voluntaria del Kin (Atleta o Instructor secundario; Head Coach no puede salirse directamente)
  public isLeaveKinModalOpen = signal<boolean>(false);
  public isLeavingKin = signal<boolean>(false);
  public leaveKinError = signal<string | null>(null);

  public isHeadCoachOfActiveKin = computed<boolean>(() => {
    const a = this.athleteService.currentAthlete();
    const k: any = this.kinSummary();
    if (!a || !k?.id) return false;
    return k.head_coach_id === a.id || k.instructor_id === a.id;
  });

  public leaveKinScope = computed<'member' | 'instructor' | null>(() => {
    const a = this.athleteService.currentAthlete();
    const k: any = this.kinSummary();
    if (!a || !k?.id || this.isHeadCoachOfActiveKin()) return null;
    if (this.canEditKinBranding()) return 'instructor';
    if (String(a.kin_id || '') === String(k.id)) return 'member';
    return null;
  });

  public canEditKinBranding = computed<boolean>(() => {
    const a = this.athleteService.currentAthlete();
    const k: any = this.kinSummary();
    if (!a || !k?.id) return false;

    // Estrictamente por pertenencia como coach de ESTE Kin:
    // 1. Head Coach en tabla public.kin
    if (k.head_coach_id === a.id || k.instructor_id === a.id) return true;

    // 2. Asignación explícita en tabla public.kin_instructors para ESTE kin_id
    if (Array.isArray(k.instructor_ids) && k.instructor_ids.includes(a.id)) return true;
    if (Array.isArray(k.instructors) && k.instructors.some((i: any) => i.instructor_id === a.id)) return true;
    if ((a.instructor_kins || []).some((ik) => ik.id === k.id)) return true;

    const ov = this.kinService.overview();
    if (ov && ov.kin?.id === k.id) {
      const overviewMember = ov.members?.find((m) => m.id === a.id);
      if (overviewMember && overviewMember.kin_role && overviewMember.kin_role !== 'member') {
        return true;
      }
    }

    // Si solo pertenece al Kin como miembro (athletes.kin_id), NO es coach en este Kin
    // independientemente de sus roles globales (ADMINISTRATOR / INSTRUCTOR).
    return false;
  });

  // Estado de navegación del calendario (Mes / Semana)
  public calendarCursor = signal<Date>(new Date());
  public selectedDateKey = signal<string>(this.toDateKey(new Date()));

  public activeKin = computed(() => this.themeService.activeKin());
  public currentAthleteId = computed(() => this.athleteService.currentAthlete()?.id || '');
  public currentAthleteGender = computed<BodyMapGender>(() => {
    const a = this.athleteService.currentAthlete();
    const raw = (a?.gender || a?.sexo || a?.genero || '').toLowerCase().trim();
    return raw === 'female' || raw === 'f' || raw === 'mujer' || raw === 'femenino' ? 'female' : 'male';
  });

  public kinSummary = computed(() => {
    const active = this.activeKin();
    const ovKin = this.kinService.overview()?.kin;
    if (active && ovKin && ovKin.id === active.id) return ovKin;
    return active || ovKin;
  });

  public sortedLeaderboard = computed<KinMemberItem[]>(() => {
    const members = [...(this.kinService.overview()?.members || [])];
    const mode = this.leaderboardMode();

    return members.sort((a, b) => {
      if (mode === 'workouts') {
        return b.weekly_workouts - a.weekly_workouts || b.streak_days - a.streak_days;
      }
      if (mode === 'level') {
        return b.current_level - a.current_level || b.streak_days - a.streak_days;
      }
      return b.streak_days - a.streak_days || b.weekly_workouts - a.weekly_workouts;
    });
  });

  public previewLeaderboard = computed<KinMemberItem[]>(() => this.sortedLeaderboard().slice(0, 5));

  public remainingLeaderboardCount = computed<number>(() =>
    Math.max(0, this.sortedLeaderboard().length - 5)
  );

  public previewMembers = computed<KinMemberItem[]>(() =>
    (this.kinService.overview()?.members || []).slice(0, 4)
  );

  public remainingMembersCount = computed<number>(() =>
    Math.max(0, (this.kinService.overview()?.members || []).length - 4)
  );

  public filteredModalMembers = computed<KinMemberItem[]>(() => {
    const members = this.kinService.overview()?.members || [];
    const q = this.membersModalFilter().trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        (m.full_name || '').toLowerCase().includes(q) ||
        (m.username || '').toLowerCase().includes(q)
    );
  });

  public openMembersModal(): void {
    this.membersModalFilter.set('');
    this.isMembersModalOpen.set(true);
  }

  public openLeaderboardModal(): void {
    this.isLeaderboardModalOpen.set(true);
  }

  public openPublicProfileFromModal(identifier: string): void {
    this.isMembersModalOpen.set(false);
    this.isLeaderboardModalOpen.set(false);
    this.openPublicProfile(identifier);
  }

  public getMemberRoleLabel(role?: string): string {
    if (role === 'head_coach') return 'Head Coach';
    if (role === 'instructor') return 'Coach';
    return 'Miembro';
  }

  public muroItems = computed<KinMuroItem[]>(() => {
    const ov = this.kinService.overview();
    if (!ov) return [];

    const items: KinMuroItem[] = [];
    for (const post of ov.feed_posts || []) {
      items.push({
        id: `post-${post.id}`,
        item_type: 'post',
        sort_date: post.created_at || '',
        post,
      });
    }
    for (const wItem of ov.workout_logs || []) {
      const log = wItem.workout_log;
      items.push({
        id: `workout-${log.id}`,
        item_type: 'workout',
        sort_date: log.created_at || log.workout_date || '',
        workout_log: log,
        author_profile: this.toAthleteProfile(wItem.author),
      });
    }

    return items.sort((a, b) => (b.sort_date || '').localeCompare(a.sort_date || ''));
  });

  public extraMealPhotos = signal<KinMealPhotoItem[]>([]);
  public mealPhotosPage = signal<number>(1);
  public loadingMoreMeals = signal<boolean>(false);
  public extraHasMoreMeals = signal<boolean | null>(null);
  private prefetchedMealPages = signal<Record<number, { items: KinMealPhotoItem[]; has_more: boolean }>>({});
  private prefetchingKinId = signal<string | null>(null);
  private prefetchToken = 0;
  private photoFingerprints = signal<Record<string, string>>({});
  private inFlightFingerprints = new Set<string>();
  private failedFingerprints = new Set<string>();

  private normalizePhotoUrl(url: string): string {
    const clean = String(url || '').trim();
    if (!clean) return '';
    return clean.split('?')[0].split('#')[0].replace(/\/+$/, '').toLowerCase();
  }

  private hammingDistance(a: string, b: string): number {
    const len = Math.min(a.length, b.length);
    let diff = Math.abs(a.length - b.length);
    for (let i = 0; i < len; i++) {
      if (a[i] !== b[i]) diff++;
    }
    return diff;
  }

  private dedupeUrlsByFingerprint(urls: string[], fingerprints: Record<string, string>): string[] {
    if (urls.length <= 1) return urls;
    const kept: string[] = [];
    const keptHashes: string[] = [];
    for (const u of urls) {
      const hash = fingerprints[u];
      if (!hash) {
        kept.push(u);
        continue;
      }
      const isVisualDuplicate = keptHashes.some((existing) => this.hammingDistance(existing, hash) <= 4);
      if (!isVisualDuplicate) {
        kept.push(u);
        keptHashes.push(hash);
      }
    }
    return kept.length > 0 ? kept : [urls[0]];
  }

  public getMealVisiblePhotos(meal: KinMealPhotoItem): string[] {
    const raw = Array.isArray(meal.foto_urls) && meal.foto_urls.length > 0
      ? meal.foto_urls
      : (meal.foto_url ? [meal.foto_url] : []);
    return this.dedupeUrlsByFingerprint(raw, this.photoFingerprints());
  }

  private computePhotoDHash(url: string): Promise<string | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), 6000);
      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 9;
          canvas.height = 8;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, 9, 8);
          const data = ctx.getImageData(0, 0, 9, 8).data;
          let bits = '';
          for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 8; x++) {
              const i1 = (y * 9 + x) * 4;
              const i2 = (y * 9 + x + 1) * 4;
              const g1 = data[i1] * 0.299 + data[i1 + 1] * 0.587 + data[i1 + 2] * 0.114;
              const g2 = data[i2] * 0.299 + data[i2 + 1] * 0.587 + data[i2 + 2] * 0.114;
              bits += g1 > g2 ? '1' : '0';
            }
          }
          resolve(bits);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  }

  private schedulePhotoFingerprinting(urls: string[]): void {
    const existing = untracked(() => this.photoFingerprints());
    const pending = urls.filter(
      (u) => u && !existing[u] && !this.inFlightFingerprints.has(u) && !this.failedFingerprints.has(u)
    );
    if (pending.length === 0) return;

    for (const url of pending) {
      this.inFlightFingerprints.add(url);
      this.computePhotoDHash(url)
        .then((hash) => {
          this.inFlightFingerprints.delete(url);
          if (hash) {
            this.photoFingerprints.update((curr) => ({ ...curr, [url]: hash }));
          } else {
            this.failedFingerprints.add(url);
          }
        })
        .catch(() => {
          this.inFlightFingerprints.delete(url);
          this.failedFingerprints.add(url);
        });
    }
  }

  public hasMoreMealPhotos = computed(() => {
    const extraFlag = this.extraHasMoreMeals();
    if (extraFlag !== null) return extraFlag;
    return Boolean(this.kinService.overview()?.meal_photos_has_more);
  });

  public mealPhotos = computed(() => {
    const base = this.kinService.overview()?.meal_photos || [];
    const extra = this.extraMealPhotos();
    return this.groupMealPhotos([...base, ...extra]);
  });

  public allMealPhotosForCollage = computed(() => {
    const base = this.kinService.overview()?.meal_photos || [];
    const extra = this.extraMealPhotos();
    const prefetchedMap = this.prefetchedMealPages();
    const prefetchedPages = Object.keys(prefetchedMap)
      .map((k) => Number(k))
      .sort((a, b) => a - b);
    const prefetched: KinMealPhotoItem[] = [];
    for (const p of prefetchedPages) {
      prefetched.push(...(prefetchedMap[p]?.items || []));
    }
    return this.groupMealPhotos([...base, ...extra, ...prefetched]);
  });

  private groupMealPhotos(items: KinMealPhotoItem[]): KinMealPhotoItem[] {
    const seenIds = new Set<string>();
    const raw: KinMealPhotoItem[] = [];
    for (const item of items) {
      const uid = String(item.id || `${item.foto_url}_${item.timestamp}`);
      if (seenIds.has(uid)) continue;
      seenIds.add(uid);
      raw.push(item);
    }
    const groups = new Map<string, KinMealPhotoItem[]>();

    for (const meal of raw) {
      const authorId = String(meal.author?.id || meal.email || 'unknown');
      const idOrigMatch = String((meal as any).id_original || '').match(/^(\d{4}-\d{2}-\d{2})/);
      let dateKey = '';
      if ((meal as any).fecha && /^\d{4}-\d{2}-\d{2}/.test(String((meal as any).fecha))) {
        dateKey = String((meal as any).fecha).slice(0, 10);
      } else if (idOrigMatch) {
        dateKey = idOrigMatch[1];
      } else {
        const rawTs = String(meal.timestamp || (meal as any).created_at || '');
        const parsed = rawTs ? new Date(rawTs) : null;
        if (parsed && !Number.isNaN(parsed.getTime())) {
          dateKey = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
        } else {
          dateKey = rawTs.length >= 10 ? rawTs.slice(0, 10) : 'nodate';
        }
      }
      const mealType = String(meal.tipo_comida || 'SNACK_PM').toUpperCase().trim();
      const key = `${authorId}|${dateKey}|${mealType}`;

      const list = groups.get(key) || [];
      list.push(meal);
      groups.set(key, list);
    }

    const fingerprints = this.photoFingerprints();
    const urlsToFingerprint: string[] = [];
    const result: KinMealPhotoItem[] = [];
    for (const [, groupItems] of groups.entries()) {
      const first = groupItems[0];
      const uniquePhotos: string[] = [];
      const seenNormalized = new Set<string>();
      for (const item of groupItems) {
        const urls = Array.isArray(item.foto_urls) && item.foto_urls.length > 0
          ? item.foto_urls
          : (item.foto_url ? [item.foto_url] : []);
        for (const u of urls) {
          const clean = String(u || '').trim();
          const norm = this.normalizePhotoUrl(clean);
          if (clean && norm && !seenNormalized.has(norm)) {
            seenNormalized.add(norm);
            uniquePhotos.push(clean);
          }
        }
      }

      if (uniquePhotos.length === 0) continue;

      let dedupedPhotos = uniquePhotos;
      if (uniquePhotos.length > 1) {
        urlsToFingerprint.push(...uniquePhotos);
        dedupedPhotos = this.dedupeUrlsByFingerprint(uniquePhotos, fingerprints);
      }

      const dishNames: string[] = [];
      let totalKcal = 0;
      let totalP = 0;
      let totalC = 0;
      let totalF = 0;

      for (const item of groupItems) {
        const name = String(item.plato_estimado || item.nombre || '').trim();
        if (name && !dishNames.includes(name)) {
          dishNames.push(name);
        }
        totalKcal += Number(item.calorias || 0);
        totalP += Number(item.proteina_g || 0);
        totalC += Number(item.carbohidratos_g || 0);
        totalF += Number(item.grasas_g || 0);
      }

      result.push({
        ...first,
        foto_url: dedupedPhotos[0],
        foto_urls: dedupedPhotos,
        nombre: dishNames.join(' + ') || first.nombre || 'Comida Kin',
        plato_estimado: dishNames.join(' + ') || first.plato_estimado,
        calorias: Math.round(totalKcal),
        proteina_g: Math.round(totalP * 10) / 10,
        carbohidratos_g: Math.round(totalC * 10) / 10,
        grasas_g: Math.round(totalF * 10) / 10,
        items_count: groupItems.length,
        dishes: dishNames,
        items: groupItems,
      });
    }

    if (urlsToFingerprint.length > 0 && typeof Image !== 'undefined' && typeof document !== 'undefined') {
      queueMicrotask(() => this.schedulePhotoFingerprinting(urlsToFingerprint));
    }

    return result;
  }

  public loadMoreMealPhotos(): void {
    const kinId = this.kinSummary()?.id;
    if (!kinId || this.loadingMoreMeals() || !this.hasMoreMealPhotos()) return;

    const nextPage = this.mealPhotosPage() + 1;
    const cached = this.prefetchedMealPages()[nextPage];
    if (cached) {
      this.extraMealPhotos.update((curr) => [...curr, ...cached.items]);
      this.mealPhotosPage.set(nextPage);
      this.extraHasMoreMeals.set(Boolean(cached.has_more));
      return;
    }

    this.loadingMoreMeals.set(true);
    this.kinService.getKinMealPhotos(kinId, nextPage, 50).subscribe({
      next: (res) => {
        const incoming = res?.items || [];
        this.extraMealPhotos.update((curr) => [...curr, ...incoming]);
        this.mealPhotosPage.set(nextPage);
        this.extraHasMoreMeals.set(Boolean(res?.has_more));
        this.loadingMoreMeals.set(false);
      },
      error: () => {
        this.loadingMoreMeals.set(false);
      },
    });
  }

  private resetMealPagination(): void {
    this.prefetchToken++;
    this.extraMealPhotos.set([]);
    this.mealPhotosPage.set(1);
    this.extraHasMoreMeals.set(null);
    this.prefetchedMealPages.set({});
    this.prefetchingKinId.set(null);
  }

  private preloadMealImages(items: KinMealPhotoItem[]): void {
    if (typeof Image === 'undefined') return;
    for (const item of items) {
      if (item.foto_url) {
        const img = new Image();
        img.src = item.foto_url;
      }
    }
  }

  private startBackgroundMealPrefetch(kinId: string, startPage = 2): void {
    const token = ++this.prefetchToken;
    this.prefetchingKinId.set(kinId);

    const fetchPage = (page: number) => {
      if (token !== this.prefetchToken) return;
      if (this.prefetchedMealPages()[page]) {
        if (this.prefetchedMealPages()[page].has_more) {
          fetchPage(page + 1);
        }
        return;
      }

      this.kinService.getKinMealPhotos(kinId, page, 50).subscribe({
        next: (res) => {
          if (token !== this.prefetchToken) return;
          const items = res?.items || [];
          const hasMore = Boolean(res?.has_more);
          this.prefetchedMealPages.update((curr) => ({
            ...curr,
            [page]: { items, has_more: hasMore },
          }));
          this.preloadMealImages(items);
          if (hasMore && items.length > 0) {
            fetchPage(page + 1);
          }
        },
        error: () => {
          // Silently stop background prefetch; user can still load on demand
        },
      });
    };

    fetchPage(startPage);
  }

  public calendarEvents = computed(() => this.kinService.events());

  public eventsByDateMap = computed<Map<string, KinCalendarEvent[]>>(() => {
    const map = new Map<string, KinCalendarEvent[]>();
    for (const evt of this.calendarEvents()) {
      const d = this.kinService.parseEventDate(evt.start, evt.all_day);
      if (Number.isNaN(d.getTime())) continue;
      const key = this.toDateKey(d);
      const list = map.get(key) || [];
      list.push(evt);
      map.set(key, list);
    }
    return map;
  });

  public monthLabel = computed(() => {
    const d = this.calendarCursor();
    const label = d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  });

  public weekLabel = computed(() => {
    const days = this.weekDays();
    if (days.length < 7) return '';
    const first = days[0].date;
    const last = days[6].date;
    const startStr = first.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
    const endStr = last.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${startStr} – ${endStr}`;
  });

  public monthCells = computed<CalendarDayCell[]>(() => {
    const cursor = this.calendarCursor();
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Lunes = 0
    const gridStart = new Date(year, month, 1 - startOffset);

    const todayKey = this.toDateKey(new Date());
    const evMap = this.eventsByDateMap();
    const cells: CalendarDayCell[] = [];

    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const key = this.toDateKey(d);
      cells.push({
        date: d,
        dateKey: key,
        dayNumber: d.getDate(),
        inCurrentMonth: d.getMonth() === month,
        isToday: key === todayKey,
        events: evMap.get(key) || [],
      });
    }
    return cells;
  });

  public weekDays = computed<CalendarDayCell[]>(() => {
    const cursor = this.calendarCursor();
    const startOffset = (cursor.getDay() + 6) % 7; // Lunes = 0
    const monday = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - startOffset);

    const todayKey = this.toDateKey(new Date());
    const evMap = this.eventsByDateMap();
    const days: CalendarDayCell[] = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const key = this.toDateKey(d);
      days.push({
        date: d,
        dateKey: key,
        dayNumber: d.getDate(),
        inCurrentMonth: d.getMonth() === cursor.getMonth(),
        isToday: key === todayKey,
        events: evMap.get(key) || [],
      });
    }
    return days;
  });

  public selectedDayEvents = computed<KinCalendarEvent[]>(() => {
    return this.eventsByDateMap().get(this.selectedDateKey()) || [];
  });

  public googleCalendarPublicUrl = computed<string | null>(() => {
    const calId = this.kinSummary()?.google_calendar_id?.trim();
    if (!calId) return null;
    return `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(calId)}`;
  });

  constructor() {
    effect(() => {
      const kinId = this.activeKin()?.id;
      if (!kinId) return;
      untracked(() => {
        this.resetMealPagination();
        this.kinService.loadOverview(kinId);
        if (this.canEditKinBranding()) {
          this.loadPendingJoinRequestsBadge(kinId);
        }
      });
    });

    effect(() => {
      const ov = this.kinService.overview();
      const kinId = ov?.kin?.id;
      if (!ov || !kinId) return;
      untracked(() => {
        if (ov.meal_photos?.length) {
          this.preloadMealImages(ov.meal_photos);
        }
        if (ov.meal_photos_has_more && this.prefetchingKinId() !== kinId) {
          this.startBackgroundMealPrefetch(kinId, 2);
        }
      });
    });
  }

  public refreshKin(): void {
    const kinId = this.activeKin()?.id;
    if (kinId) {
      this.resetMealPagination();
      this.kinService.loadOverview(kinId);
    }
  }

  public navigateCalendar(step: number): void {
    const cur = this.calendarCursor();
    if (this.agendaViewMode() === 'week') {
      this.calendarCursor.set(new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + step * 7));
    } else {
      this.calendarCursor.set(new Date(cur.getFullYear(), cur.getMonth() + step, 1));
    }
  }

  public goToToday(): void {
    const now = new Date();
    this.calendarCursor.set(now);
    this.selectedDateKey.set(this.toDateKey(now));
  }

  public selectCalendarDay(cell: CalendarDayCell): void {
    this.selectedDateKey.set(cell.dateKey);
    if (cell.events.length === 1) {
      this.selectedEvent.set(cell.events[0]);
    }
  }

  public openEventDetail(evt: KinCalendarEvent, event?: Event): void {
    event?.stopPropagation();
    this.selectedEvent.set(evt);
  }

  public openWorkoutDetail(log: WorkoutLog, author?: AthleteProfile): void {
    const raw = (author?.gender || author?.sexo || author?.genero || '').toLowerCase().trim();
    const gender: BodyMapGender =
      raw === 'female' || raw === 'f' || raw === 'mujer' || raw === 'femenino' ? 'female' : 'male';
    this.selectedWorkoutLog.set(log);
    this.selectedWorkoutGender.set(gender);
    this.showWorkoutDetail.set(true);
  }

  public openWorkoutEditModal(log: WorkoutLog): void {
    this.showWorkoutDetail.set(false);
    this.logToEdit.set(log);
    this.isWorkoutEditModalOpen.set(true);
  }

  public onWorkoutLogSaved(): void {
    this.isWorkoutEditModalOpen.set(false);
    this.logToEdit.set(null);
    this.refreshKin();
  }

  public openWorkoutStoryModal(log: WorkoutLog): void {
    this.shareWorkoutTargetLog.set(log);
    this.isShareWorkoutModalOpen.set(true);
  }

  public openWhatsAppGroup(): void {
    const url = this.kinSummary()?.whatsapp_group_url?.trim();
    if (!url || typeof window === 'undefined') return;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  public openPublicProfile(identifier?: string | null): void {
    if (!identifier) return;
    this.router.navigate(['/avatar', identifier]);
  }

  public openBrandingModal(): void {
    const k = this.kinSummary();
    this.brandingHeaderUrl.set(k?.header_image_url || '');
    this.brandingMealsBannerUrl.set(k?.meals_banner_url || '');
    this.brandingRankingBgUrl.set(k?.ranking_bg_url || '');
    this.brandingAgendaBgUrl.set(k?.agenda_bg_url || '');
    this.brandingError.set(null);
    this.isBrandingModalOpen.set(true);
  }

  private loadPendingJoinRequestsBadge(kinId: string): void {
    this.kinService.listKinJoinRequests(kinId, 'PENDING').subscribe({
      next: (reqs) => this.kinJoinRequests.set(reqs || []),
      error: () => {},
    });
  }

  public openInvitesModal(initialTab: 'links' | 'requests' = 'links'): void {
    const kinId = this.kinSummary()?.id;
    if (!kinId) return;
    this.invitesModalTab.set(initialTab);
    this.invitesError.set(null);
    this.isInvitesModalOpen.set(true);
    this.refreshInvitesData(kinId);
  }

  public refreshInvitesData(kinId?: string): void {
    const id = kinId || this.kinSummary()?.id;
    if (!id) return;
    this.isLoadingInvites.set(true);
    this.kinService.listKinInvites(id).subscribe({
      next: (list) => {
        this.kinInvites.set(list || []);
        this.isLoadingInvites.set(false);
      },
      error: () => this.isLoadingInvites.set(false),
    });
    this.kinService.listKinJoinRequests(id, 'PENDING').subscribe({
      next: (reqs) => this.kinJoinRequests.set(reqs || []),
      error: () => {},
    });
  }

  public createNewInviteLink(): void {
    const kinId = this.kinSummary()?.id;
    const coachId = this.currentAthleteId();
    if (!kinId || !coachId || this.isCreatingInvite()) return;

    this.isCreatingInvite.set(true);
    this.invitesError.set(null);

    this.kinService
      .createKinInvite(kinId, {
        created_by: coachId,
        label: this.newInviteLabel().trim() || null,
        requires_approval: this.newInviteRequiresApproval(),
        max_uses: this.newInviteMaxUses(),
        expires_in_hours: this.newInviteExpiresHours(),
      })
      .subscribe({
        next: (created) => {
          this.kinInvites.update((list) => [created, ...list]);
          this.newInviteLabel.set('');
          this.isCreatingInvite.set(false);
        },
        error: (err) => {
          this.invitesError.set(err?.error?.detail || 'No se pudo generar el enlace.');
          this.isCreatingInvite.set(false);
        },
      });
  }

  public buildInviteUrl(token: string): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://awakin.app';
    return `${origin}/join/${token}`;
  }

  public async copyInviteUrl(invite: any): Promise<void> {
    const url = this.buildInviteUrl(invite.token);
    try {
      await navigator.clipboard.writeText(url);
      this.copiedInviteId.set(invite.id);
      setTimeout(() => {
        if (this.copiedInviteId() === invite.id) this.copiedInviteId.set(null);
      }, 2000);
    } catch {
      this.invitesError.set('Copia manualmente: ' + url);
    }
  }

  public async shareInviteUrl(invite: any): Promise<void> {
    const url = this.buildInviteUrl(invite.token);
    const teamName = this.kinSummary()?.team_name || 'Mi Kin';
    const text = `Te invito a unirte a ${teamName} en AWAKIN. Solicita acceso aquí: ${url}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: `Invitación a ${teamName}`, text, url });
        return;
      } catch {
        // Usuario canceló
      }
    }
    this.copyInviteUrl(invite);
  }

  public async copyInviteCode(invite: any): Promise<void> {
    const code = String(invite.token || '');
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      this.copiedCodeId.set(invite.id);
      setTimeout(() => {
        if (this.copiedCodeId() === invite.id) this.copiedCodeId.set(null);
      }, 2000);
    } catch {
      this.invitesError.set('Copia manualmente el código: ' + code);
    }
  }

  public deleteInviteLink(invite: any): void {
    const coachId = this.currentAthleteId();
    if (!coachId) return;
    this.invitesError.set(null);
    this.kinService.deleteKinInvite(invite.id, coachId).subscribe({
      next: () => {
        this.kinInvites.update((list) => list.filter((i) => i.id !== invite.id));
      },
      error: (err) => {
        this.invitesError.set(err?.error?.detail || 'No se pudo eliminar el enlace.');
      },
    });
  }

  public toggleInviteActive(invite: any): void {
    const next = !invite.is_active;
    this.kinService.toggleKinInvite(invite.id, next).subscribe({
      next: (updated) => {
        this.kinInvites.update((list) => list.map((i) => (i.id === invite.id ? updated : i)));
      },
      error: () => {},
    });
  }

  public approveJoinRequest(req: any): void {
    const coachId = this.currentAthleteId();
    if (!coachId || this.reviewingRequestId()) return;
    this.reviewingRequestId.set(req.id);
    this.kinService.approveKinJoinRequest(req.id, coachId).subscribe({
      next: () => {
        this.kinJoinRequests.update((list) => list.filter((r) => r.id !== req.id));
        this.reviewingRequestId.set(null);
        this.refreshKin();
      },
      error: (err) => {
        this.invitesError.set(err?.error?.detail || 'No se pudo aprobar la solicitud.');
        this.reviewingRequestId.set(null);
      },
    });
  }

  public rejectJoinRequest(req: any): void {
    const coachId = this.currentAthleteId();
    if (!coachId || this.reviewingRequestId()) return;
    this.reviewingRequestId.set(req.id);
    this.kinService.rejectKinJoinRequest(req.id, coachId).subscribe({
      next: () => {
        this.kinJoinRequests.update((list) => list.filter((r) => r.id !== req.id));
        this.reviewingRequestId.set(null);
      },
      error: (err) => {
        this.invitesError.set(err?.error?.detail || 'No se pudo rechazar la solicitud.');
        this.reviewingRequestId.set(null);
      },
    });
  }

  public onBrandingFileSelected(slot: 'header' | 'meals' | 'ranking' | 'agenda', event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;
    this.uploadingBrandingSlot.set(slot);
    this.brandingError.set(null);

    this.athleteService.uploadMedia(file, 'brand_kin', `kin_${slot}_${Date.now()}.jpg`).subscribe({
      next: (res) => {
        const url = res.public_url;
        if (slot === 'header') this.brandingHeaderUrl.set(url);
        else if (slot === 'meals') this.brandingMealsBannerUrl.set(url);
        else if (slot === 'ranking') this.brandingRankingBgUrl.set(url);
        else if (slot === 'agenda') this.brandingAgendaBgUrl.set(url);
        this.uploadingBrandingSlot.set(null);
        input.value = '';
      },
      error: (err) => {
        this.brandingError.set(err?.error?.detail || 'No se pudo subir la imagen.');
        this.uploadingBrandingSlot.set(null);
        input.value = '';
      },
    });
  }

  public saveKinBranding(): void {
    const kinId = this.kinSummary()?.id;
    if (!kinId || this.isSavingBranding()) return;
    this.isSavingBranding.set(true);
    this.brandingError.set(null);

    this.kinService
      .updateKinBranding(kinId, {
        header_image_url: this.brandingHeaderUrl().trim() || null,
        meals_banner_url: this.brandingMealsBannerUrl().trim() || null,
        ranking_bg_url: this.brandingRankingBgUrl().trim() || null,
        agenda_bg_url: this.brandingAgendaBgUrl().trim() || null,
      })
      .subscribe({
        next: () => {
          this.isSavingBranding.set(false);
          this.isBrandingModalOpen.set(false);
          this.refreshKin();
        },
        error: (err) => {
          this.brandingError.set(err?.error?.detail || 'Error al guardar la personalización visual.');
          this.isSavingBranding.set(false);
        },
      });
  }

  public addToMyGoogleCalendar(evt: KinCalendarEvent, event?: Event): void {
    event?.stopPropagation();
    if (typeof window === 'undefined') return;
    const url = this.kinService.buildGoogleCalendarEventUrl(evt);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  public isTodayEvent(evt: KinCalendarEvent): boolean {
    const d = this.kinService.parseEventDate(evt.start, evt.all_day);
    if (Number.isNaN(d.getTime())) return false;
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  }

  public formatEventDay(evt: KinCalendarEvent): string {
    const d = this.kinService.parseEventDate(evt.start, evt.all_day);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  public formatEventTime(evt: KinCalendarEvent): string {
    if (evt.all_day) return 'Todo el día';
    const d = new Date(evt.start);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }

  public formatWeekDayHeader(date: Date): string {
    return date.toLocaleDateString('es-ES', { weekday: 'short' }).toUpperCase();
  }

  public formatSelectedDateLabel(): string {
    const [y, m, d] = this.selectedDateKey().split('-').map(Number);
    if (!y || !m || !d) return '';
    return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  }

  public translateMealType(type?: string | null): string {
    const map: Record<string, string> = {
      breakfast: 'Desayuno',
      lunch: 'Almuerzo',
      dinner: 'Cena',
      snack: 'Snack',
    };
    const key = (type || '').toLowerCase().trim();
    return map[key] || type || 'Comida';
  }

  public getMetricValue(member: KinMemberItem): string {
    switch (this.leaderboardMode()) {
      case 'workouts':
        return `${member.weekly_workouts} ${member.weekly_workouts === 1 ? 'entreno' : 'entrenos'}`;
      case 'level':
        return `Nv. ${member.current_level}`;
      case 'streak':
      default:
        return `${member.streak_days} 🔥`;
    }
  }

  public openLeaveKinModal(): void {
    this.leaveKinError.set(null);
    this.isLeaveKinModalOpen.set(true);
  }

  public confirmLeaveKin(): void {
    const a = this.athleteService.currentAthlete();
    const k = this.kinSummary();
    const scope = this.leaveKinScope();
    if (!a?.id || !k?.id || !scope) return;

    this.isLeavingKin.set(true);
    this.leaveKinError.set(null);
    this.kinService.leaveKin(k.id, a.id, scope).subscribe({
      next: (res) => {
        this.isLeavingKin.set(false);
        this.isLeaveKinModalOpen.set(false);
        if (a.email || a.id) {
          this.athleteService.loadAthleteProfile(a.email || a.id);
        }
        if (res.is_active === false) {
          this.router.navigateByUrl('/pending-access');
        }
      },
      error: (err) => {
        this.isLeavingKin.set(false);
        this.leaveKinError.set(err?.error?.detail || 'No se pudo salir del Kin.');
      },
    });
  }

  // Gestión de botones / enlaces personalizados en tab "Más opciones" (Solo Head Coach)
  public customLinks = computed<KinCustomLink[]>(() => this.kinSummary()?.custom_links || []);
  public isCustomLinkModalOpen = signal<boolean>(false);
  public editingCustomLinkId = signal<string | null>(null);
  public customLinkLabel = signal<string>('');
  public customLinkUrl = signal<string>('');
  public customLinkDescription = signal<string>('');
  public customLinkIcon = signal<string>('pi-link');
  public isSavingCustomLinks = signal<boolean>(false);
  public customLinksError = signal<string | null>(null);
  public readonly customLinkIconOptions: { icon: string; label: string }[] = [
    { icon: 'pi-link', label: 'Enlace' },
    { icon: 'pi-shopping-bag', label: 'Tienda' },
    { icon: 'pi-whatsapp', label: 'WhatsApp' },
    { icon: 'pi-youtube', label: 'YouTube' },
    { icon: 'pi-instagram', label: 'Instagram' },
    { icon: 'pi-file-pdf', label: 'Guía / PDF' },
    { icon: 'pi-book', label: 'Manual' },
    { icon: 'pi-calendar', label: 'Reservas' },
    { icon: 'pi-star', label: 'Destacado' },
    { icon: 'pi-bolt', label: 'Reto' },
    { icon: 'pi-globe', label: 'Web' },
    { icon: 'pi-heart', label: 'Comunidad' },
  ];

  public openAddCustomLink(): void {
    if (!this.isHeadCoachOfActiveKin()) return;
    this.editingCustomLinkId.set(null);
    this.customLinkLabel.set('');
    this.customLinkUrl.set('');
    this.customLinkDescription.set('');
    this.customLinkIcon.set('pi-link');
    this.customLinksError.set(null);
    this.isCustomLinkModalOpen.set(true);
  }

  public openEditCustomLink(link: KinCustomLink): void {
    if (!this.isHeadCoachOfActiveKin()) return;
    this.editingCustomLinkId.set(link.id);
    this.customLinkLabel.set(link.label || '');
    this.customLinkUrl.set(link.url || '');
    this.customLinkDescription.set(link.description || '');
    this.customLinkIcon.set(link.icon || 'pi-link');
    this.customLinksError.set(null);
    this.isCustomLinkModalOpen.set(true);
  }

  public saveCustomLink(): void {
    const kinId = this.kinSummary()?.id;
    const athleteId = this.athleteService.currentAthlete()?.id;
    if (!kinId || !athleteId || !this.isHeadCoachOfActiveKin()) return;

    const label = this.customLinkLabel().trim();
    const url = this.customLinkUrl().trim();
    if (!label || !url) {
      this.customLinksError.set('Ingresa el nombre del botón y la URL.');
      return;
    }

    const editId = this.editingCustomLinkId();
    const current = [...this.customLinks()];
    const item: KinCustomLink = {
      id: editId || `lnk-${Date.now()}`,
      label,
      url,
      icon: this.customLinkIcon() || 'pi-link',
      description: this.customLinkDescription().trim() || null,
    };

    const next = editId ? current.map((l) => (l.id === editId ? item : l)) : [...current, item];
    this.persistCustomLinks(kinId, athleteId, next, true);
  }

  public deleteCustomLink(linkId: string): void {
    const kinId = this.kinSummary()?.id;
    const athleteId = this.athleteService.currentAthlete()?.id;
    if (!kinId || !athleteId || !this.isHeadCoachOfActiveKin()) return;
    const next = this.customLinks().filter((l) => l.id !== linkId);
    this.persistCustomLinks(kinId, athleteId, next, false);
  }

  public moveCustomLink(linkId: string, delta: -1 | 1): void {
    const kinId = this.kinSummary()?.id;
    const athleteId = this.athleteService.currentAthlete()?.id;
    if (!kinId || !athleteId || !this.isHeadCoachOfActiveKin()) return;
    const list = [...this.customLinks()];
    const idx = list.findIndex((l) => l.id === linkId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    this.persistCustomLinks(kinId, athleteId, list, false);
  }

  private persistCustomLinks(
    kinId: string,
    athleteId: string,
    nextLinks: KinCustomLink[],
    closeModalOnSuccess: boolean
  ): void {
    this.isSavingCustomLinks.set(true);
    this.customLinksError.set(null);
    this.kinService.updateKinCustomLinks(kinId, athleteId, nextLinks).subscribe({
      next: () => {
        this.isSavingCustomLinks.set(false);
        if (closeModalOnSuccess) {
          this.isCustomLinkModalOpen.set(false);
        }
        this.kinService.loadOverview(kinId);
      },
      error: (err) => {
        this.isSavingCustomLinks.set(false);
        this.customLinksError.set(err?.error?.detail || 'No se pudieron guardar los botones.');
      },
    });
  }

  private toDateKey(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private toAthleteProfile(author?: KinAuthorSummary): AthleteProfile | undefined {
    if (!author) return undefined;
    return {
      id: author.id,
      email: '',
      username: author.username,
      first_name: author.first_name || undefined,
      last_name: author.last_name || undefined,
      profile_image_url: author.profile_image_url || undefined,
      gender: author.gender || undefined,
      sexo: author.sexo || undefined,
      genero: author.genero || undefined,
      current_level: 1,
      streak_days: 0,
      roles: ['athlete'],
    };
  }
}
