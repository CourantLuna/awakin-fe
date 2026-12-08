import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import * as htmlToImage from 'html-to-image';
import { AthleteService } from '../../../../core/services/athlete.service';
import { KinService } from '../../../../core/services/kin.service';
import {
  composeStoryWithBackground,
  fetchImageAsDataUrl,
} from '../../../../core/helpers/image-data-url.helper';
import { WorkoutSupabaseService } from '../../services/workout-supabase.service';
import { WorkoutLog } from '../../models/workout.models';
import {
  WorkoutMiniBodyMapComponent,
  WorkoutMuscleLegendItem,
  getAwakinSunTone,
} from '../body-map/workout-mini-body-map.component';
import { BodyMapGender } from '../body-map/body-map.component';
import { WorkoutStoryModalComponent } from '../workout-story-modal/workout-story-modal.component';

@Component({
  selector: 'app-workout-story-auto-publisher',
  standalone: true,
  imports: [CommonModule, WorkoutMiniBodyMapComponent, WorkoutStoryModalComponent],
  template: `
    @if (savedToastMessage(); as toastMsg) {
      <div
        class="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] px-4 py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider shadow-xl flex items-center gap-2 animate-fadeIn"
      >
        <i class="pi pi-check-circle text-sm"></i>
        <span>{{ toastMsg }}</span>
      </div>
    }

    <app-workout-story-modal
      [(visible)]="isPostSaveStoryOpen"
      [log]="postSaveStoryLog()"
      [athlete]="currentAthlete()"
      [gender]="athleteGender()"
      (closed)="closePostSaveStory()"
    />

    @if (activeLog(); as log) {
      <div
        class="fixed top-0 left-0 w-[360px] h-[640px] opacity-[0.001] -z-50 overflow-hidden pointer-events-none select-none"
        aria-hidden="true"
      >
        <div
          #captureRoot
          class="relative w-[360px] h-[640px] overflow-hidden flex items-center justify-center"
          [style.backgroundColor]="useCanvasBg() ? 'transparent' : '#0C0A09'"
        >
          @if (!useCanvasBg()) {
            @if (safeBgPhoto(); as bgUrl) {
              <img
                [src]="bgUrl"
                alt=""
                class="absolute inset-0 w-full h-full object-cover"
              />
              <div class="absolute inset-0 bg-black/35"></div>
              <div class="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/70"></div>
            } @else {
              <div class="absolute inset-0 bg-[#0C0A09]">
                <div
                  class="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(254,151,10,0.22)_0%,rgba(12,10,9,0.95)_70%)]"
                ></div>
                <div
                  class="absolute inset-0 opacity-[0.04]"
                  style="background-image: radial-gradient(#fff 1px, transparent 1px); background-size: 16px 16px;"
                ></div>
              </div>
            }
          }

          <div class="relative z-20 w-full px-4">
            <div class="w-full rounded-2xl p-3 bg-transparent drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] space-y-2.5 text-center text-white">
              <div class="space-y-0.5">
                <h4 class="text-sm font-black uppercase tracking-tight leading-tight">
                  {{ routineTitle() }}
                </h4>
                <div class="text-[10px] font-bold text-stone-300 uppercase tracking-wider">
                  {{ workoutDateFormatted() }}
                </div>
              </div>

              @if (muscleBreakdown().length > 0) {
                <div class="h-44 w-full flex items-center justify-center pointer-events-none my-1">
                  <app-workout-mini-body-map
                    variant="dark"
                    [showLabels]="false"
                    [gender]="athleteGender()"
                    [muscleBreakdown]="muscleBreakdown()"
                  />
                </div>
              }

              @if (topMuscles().length > 0) {
                <div class="flex flex-col items-center gap-1 pt-0.5">
                  @for (m of topMuscles(); track m.muscle) {
                    <span
                      class="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-black/45 border border-white/15"
                    >
                      <span
                        class="w-2 h-2 rounded-full shrink-0"
                        [style.background-color]="m.color"
                      ></span>
                      <span class="text-white">{{ m.muscle }}:</span>
                      <span class="text-awakin-sun">{{ m.sets }}</span>
                    </span>
                  }
                </div>
              }

              <div class="grid grid-cols-3 gap-2 pt-2 border-t border-white/15">
                <div>
                  <span class="text-[9px] font-bold uppercase text-stone-300 block">Duración</span>
                  <span class="text-xs font-black text-white">{{ formattedDuration() }}</span>
                </div>
                <div class="border-x border-white/15">
                  <span class="text-[9px] font-bold uppercase text-stone-300 block">Volumen</span>
                  <span class="text-xs font-black text-emerald-400">{{ formattedVolume() }}</span>
                </div>
                <div>
                  <span class="text-[9px] font-bold uppercase text-stone-300 block">Series</span>
                  <span class="text-xs font-black text-awakin-sun">{{ log.total_sets || 0 }}</span>
                </div>
              </div>

              <div class="pt-2 mt-2 border-t border-white/15 flex items-center justify-between text-left gap-2">
                <div class="flex items-center gap-1.5 shrink-0">
                  <img [src]="safeWorkoutLogo()" alt="Awakin Workout" class="w-4 h-4 object-contain" />
                  @if (safeKinLogo(); as kinLogo) {
                    <span class="text-[9px] text-stone-400 font-bold">×</span>
                    <img [src]="kinLogo" alt="Kin logo" class="w-3.5 h-3.5 object-contain" />
                  }
                </div>
                <div class="flex items-center gap-1.5 min-w-0 shrink-0">
                  @if (safeAthleteAvatar(); as avatarUrl) {
                    <img
                      [src]="avatarUrl"
                      [alt]="athleteDisplayName()"
                      class="w-5 h-5 rounded-full object-cover border border-white/30 shrink-0"
                    />
                  } @else {
                    <div
                      class="w-5 h-5 rounded-full bg-awakin-sun/25 border border-awakin-sun/50 text-awakin-sun flex items-center justify-center text-[8px] font-black shrink-0"
                    >
                      {{ athleteInitials() }}
                    </div>
                  }
                  <div class="flex flex-col text-left min-w-0">
                    <span class="text-[9px] font-black text-white leading-tight truncate max-w-[110px]">
                      {{ athleteDisplayName() }}
                    </span>
                    <span class="text-[8px] font-bold text-stone-300 leading-tight truncate max-w-[110px]">
                      {{ athleteHandle() }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class WorkoutStoryAutoPublisherComponent {
  private readonly workoutSupabase = inject(WorkoutSupabaseService);
  private readonly athleteService = inject(AthleteService);
  private readonly kinService = inject(KinService);
  private readonly cdr = inject(ChangeDetectorRef);

  @ViewChild('captureRoot') captureRoot?: ElementRef<HTMLDivElement>;

  activeLog = signal<WorkoutLog | null>(null);
  useCanvasBg = signal<boolean>(false);
  safeBgPhoto = signal<string | null>(null);
  safeAthleteAvatar = signal<string | null>(null);
  safeKinLogo = signal<string | null>(null);
  safeWorkoutLogo = signal<string>('/icons/awakin-workout-logo.png');
  savedToastMessage = signal<string | null>(null);
  isPostSaveStoryOpen = signal<boolean>(false);
  postSaveStoryLog = signal<WorkoutLog | null>(null);
  private toastTimer: any = null;

  currentAthlete = computed(() => this.athleteService.currentAthlete());

  athleteGender = computed<BodyMapGender>(() => {
    const a = this.currentAthlete();
    const raw = (a?.gender || a?.sexo || a?.genero || '').toLowerCase().trim();
    return raw === 'female' || raw === 'f' || raw === 'mujer' || raw === 'femenino' ? 'female' : 'male';
  });

  athleteDisplayName = computed(() => {
    const ath = this.currentAthlete();
    const fullName = `${ath?.first_name || ''} ${ath?.last_name || ''}`.trim();
    if (fullName) return fullName;
    if (ath?.username) return `@${ath.username}`;
    return 'Atleta Awakin';
  });

  athleteHandle = computed(() => {
    const ath = this.currentAthlete();
    if (ath?.username) return `@${ath.username}`;
    return '@awakinapp';
  });

  athleteInitials = computed(() => {
    const name = this.athleteDisplayName().replace(/^@/, '').trim();
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0]?.slice(0, 2) || 'AW').toUpperCase();
  });

  routineTitle = computed(() => {
    const name = this.activeLog()?.routine_name?.trim();
    if (name && !name.toLowerCase().includes('entrenamiento del d')) {
      return name;
    }
    return this.workoutDateFormatted();
  });

  workoutDateFormatted = computed(() => {
    const dStr = this.activeLog()?.workout_date;
    const d = dStr ? new Date(dStr) : new Date();
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
      .format(d)
      .toUpperCase();
  });

  formattedDuration = computed(() => {
    const mins = Math.max(1, Math.round(this.activeLog()?.duration_minutes || 0));
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${m}min` : `${h}h`;
    }
    return `${mins} min`;
  });

  formattedVolume = computed(() => {
    const vol = Math.round(this.activeLog()?.total_volume || 0);
    const unit = this.activeLog()?.volume_unit || 'lb';
    return `${vol.toLocaleString('en-US')} ${unit}`;
  });

  muscleBreakdown = computed<WorkoutMuscleLegendItem[]>(() => {
    const log = this.activeLog();
    if (!log) return [];
    const map = new Map<string, number>();

    if (log.exercises?.length) {
      for (const ex of log.exercises) {
        const sets = (ex.sets || []).filter((s) => s.is_completed !== false).length;
        if (sets <= 0) continue;
        const m = this.translateMuscle(ex.target_muscle || 'General');
        map.set(m, (map.get(m) || 0) + sets);
      }
    }
    if (map.size === 0 && log.sets_by_muscle) {
      for (const [k, v] of Object.entries(log.sets_by_muscle)) {
        if (v > 0) {
          const m = this.translateMuscle(k);
          map.set(m, (map.get(m) || 0) + v);
        }
      }
    }

    const list = Array.from(map.entries())
      .map(([muscle, sets]) => ({ muscle, sets }))
      .sort((a, b) => b.sets - a.sets);
    if (list.length === 0) return [];
    const maxSets = Math.max(...list.map((i) => i.sets), 1);
    return list.map((i) => {
      const tone = getAwakinSunTone(i.sets, maxSets);
      return { muscle: i.muscle, sets: i.sets, color: tone.color, levelLabel: tone.levelLabel };
    });
  });

  topMuscles = computed(() => this.muscleBreakdown().slice(0, 4));

  constructor() {
    effect(() => {
      const log = this.workoutSupabase.pendingWhatsappStoryLog();
      if (!log || !log.id) return;
      untracked(() => {
        const localPhoto = this.workoutSupabase.pendingWhatsappStoryLocalPhoto();
        this.workoutSupabase.pendingWhatsappStoryLog.set(null);
        this.workoutSupabase.pendingWhatsappStoryLocalPhoto.set(null);
        void this.publishStoryToWhatsapp(log, localPhoto);
      });
    });

    effect(() => {
      const savedLog = this.workoutSupabase.recentSavedWorkoutForStory();
      if (!savedLog || !savedLog.id) return;
      untracked(() => {
        this.workoutSupabase.recentSavedWorkoutForStory.set(null);
        this.showSavedToastAndOpenStory(savedLog);
      });
    });
  }

  private showSavedToastAndOpenStory(log: WorkoutLog): void {
    this.savedToastMessage.set('¡Entrenamiento guardado con éxito!');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.savedToastMessage.set(null), 4000);

    this.postSaveStoryLog.set(log);
    this.isPostSaveStoryOpen.set(true);
  }

  closePostSaveStory(): void {
    this.isPostSaveStoryOpen.set(false);
    this.postSaveStoryLog.set(null);
  }

  private async publishStoryToWhatsapp(
    log: WorkoutLog,
    localPhotoDataUrl?: string | null
  ): Promise<void> {
    try {
      const ath = this.currentAthlete();
      const [remoteBg, avatar, kinLogo, workoutLogo] = await Promise.all([
        !localPhotoDataUrl && log.photo_url ? fetchImageAsDataUrl(log.photo_url) : Promise.resolve(null),
        ath?.profile_image_url ? fetchImageAsDataUrl(ath.profile_image_url) : Promise.resolve(null),
        ath?.kin?.team_logo_url ? fetchImageAsDataUrl(ath.kin.team_logo_url) : Promise.resolve(null),
        this.localAssetToDataUrl('/icons/awakin-workout-logo.png'),
      ]);

      const resolvedBg = localPhotoDataUrl || remoteBg || null;
      this.useCanvasBg.set(!!resolvedBg);
      this.safeBgPhoto.set(null);
      this.safeAthleteAvatar.set(avatar);
      this.safeKinLogo.set(kinLogo);
      this.safeWorkoutLogo.set(workoutLogo || '/icons/awakin-workout-logo.png');
      this.activeLog.set(log);
      this.cdr.detectChanges();

      await this.waitForRenderAndImages();
      const el = this.captureRoot?.nativeElement;
      if (!el) return;

      this.prepareSvgForExport(el);

      let dataUrl: string | null = null;

      if (resolvedBg) {
        const overlayOptions = {
          quality: 0.92,
          pixelRatio: 2,
          cacheBust: false,
        };
        try {
          await htmlToImage.toPng(el, overlayOptions);
        } catch { }
        await new Promise((r) => setTimeout(r, 120));
        const overlayDataUrl = await htmlToImage.toPng(el, overlayOptions);

        dataUrl = await composeStoryWithBackground({
          bgSource: resolvedBg,
          overlayDataUrl,
          width: 720,
          height: 1280,
          scrimAlpha: 0.35,
          gradientTopAlpha: 0.5,
          gradientMidAlpha: 0,
          gradientBottomAlpha: 0.7,
        });
      }

      if (!dataUrl) {
        this.useCanvasBg.set(false);
        this.safeBgPhoto.set(resolvedBg);
        this.cdr.detectChanges();
        await this.waitForRenderAndImages();
        const fallbackOptions = {
          quality: 0.92,
          pixelRatio: 2,
          cacheBust: false,
          backgroundColor: '#0C0A09',
        };
        try {
          await htmlToImage.toPng(el, fallbackOptions);
        } catch { }
        await new Promise((r) => setTimeout(r, 120));
        dataUrl = await htmlToImage.toPng(el, fallbackOptions);
      }

      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://awakin.app';
      const publicUrl = `${origin}/w/${log.id}`;
      this.kinService
        .notifyWorkoutWhatsapp(log.id, dataUrl, publicUrl, undefined, this.athleteDisplayName())
        .subscribe({
          error: (err) => console.warn('No se pudo notificar historia a WhatsApp:', err),
        });
    } catch (err) {
      console.warn('Error generando historia automática de entrenamiento:', err);
    } finally {
      this.activeLog.set(null);
      this.useCanvasBg.set(false);
      this.safeBgPhoto.set(null);
      this.safeAthleteAvatar.set(null);
      this.safeKinLogo.set(null);
    }
  }

  private async waitForRenderAndImages(): Promise<void> {
    await new Promise((r) => setTimeout(r, 200));
    const el = this.captureRoot?.nativeElement;
    if (el) {
      const imgs = Array.from(el.querySelectorAll('img'));
      await Promise.all(
        imgs.map(async (img) => {
          if (!img.complete || img.naturalWidth === 0) {
            await new Promise<void>((resolve) => {
              const done = () => resolve();
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', done, { once: true });
              setTimeout(done, 3500);
            });
          }
          if (typeof img.decode === 'function') {
            try {
              await img.decode();
            } catch { }
          }
        })
      );
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  private async localAssetToDataUrl(path: string): Promise<string | null> {
    try {
      const res = await fetch(path);
      if (!res.ok) return null;
      const blob = await res.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve((reader.result as string) || null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }

  private prepareSvgForExport(rootElement: HTMLElement): void {
    const svgs = rootElement.querySelectorAll('svg');
    svgs.forEach((svg) => {
      svg.setAttribute('overflow', 'visible');
      svg.style.overflow = 'visible';
      const paths = svg.querySelectorAll('path');
      paths.forEach((path) => {
        const style = window.getComputedStyle(path);
        const fill = style.fill;
        if (fill && fill !== 'none') {
          path.setAttribute('fill', fill);
        } else if (!path.getAttribute('fill')) {
          path.setAttribute('fill', 'none');
        }
        const stroke = style.stroke;
        if (stroke && stroke !== 'none') {
          path.setAttribute('stroke', stroke);
          if (style.strokeWidth) {
            path.setAttribute('stroke-width', style.strokeWidth);
          }
        }
        if (style.opacity === '0' || style.display === 'none') {
          path.setAttribute('opacity', '0');
        }
      });
    });
  }

  private translateMuscle(raw: string): string {
    const clean = (raw || '').toLowerCase().trim();
    if (clean.includes('chest') || clean.includes('pecho') || clean.includes('pectoral')) return 'Pecho';
    if (clean.includes('quad') || clean.includes('cuádriceps') || clean.includes('cuadriceps')) return 'Cuádriceps';
    if (clean.includes('glute') || clean.includes('glúteo') || clean.includes('gluteo')) return 'Glúteos';
    if (clean.includes('hamstring') || clean.includes('isquio') || clean.includes('femoral')) return 'Isquiotibiales';
    if (clean.includes('back') || clean.includes('espalda') || clean.includes('dorsal') || clean.includes('lat')) return 'Dorsales';
    if (clean.includes('trap') || clean.includes('trapecio')) return 'Trapecios';
    if (clean.includes('shoulder') || clean.includes('hombro') || clean.includes('delt')) return 'Hombros';
    if (clean.includes('bicep') || clean.includes('bíceps')) return 'Bíceps';
    if (clean.includes('tricep') || clean.includes('tríceps')) return 'Tríceps';
    if (clean.includes('calf') || clean.includes('calves') || clean.includes('pantorrilla') || clean.includes('gemelo')) return 'Pantorrillas';
    if (clean.includes('ab') || clean.includes('core') || clean.includes('oblicuo')) return 'Abdomen';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
}
