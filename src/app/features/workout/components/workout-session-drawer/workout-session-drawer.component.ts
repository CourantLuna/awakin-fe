import { Component, computed, effect, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import {
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  isYouTubeUrl,
} from '../../../../core/helpers/youtube-media.helper';
import { DrawerModule } from 'primeng/drawer';
import { DialogModule } from 'primeng/dialog';
import { ExerciseApiService } from '../../services/exercise-api.service';
import { ActiveWorkoutSessionService } from '../../services/active-workout-session.service';
import { ThemeService } from '../../../../core/services/theme.service';
import { AthleteService } from '../../../../core/services/athlete.service';
import { ExerciseSummary } from '../../models/exercises.models';
import {
  ActiveSessionExercise,
  ActiveSessionSet,
  WORKOUT_SET_TYPE_LABELS,
  WorkoutSetType
} from '../../models/workout.models';
import { CustomExerciseModalComponent } from '../custom-exercise-modal/custom-exercise-modal.component';
import { ExerciseGalleryDrawerComponent } from '../exercise-gallery-drawer/exercise-gallery-drawer.component';
import { SetTypeSheetComponent, getCompactSetDisplay } from '../set-type-sheet/set-type-sheet.component';
import {
  WorkoutMiniBodyMapComponent,
  WorkoutMuscleLegendItem,
  getAwakinSunTone
} from '../body-map/workout-mini-body-map.component';
import { getEquipmentMeta } from '../exercise-gallery-drawer/equipment-icons';
import { NumericOnlyDirective } from '../../../../shared/directives/numeric-only.directive';
import { GymWeightQuickBarComponent } from '../../../../shared/components/gym-weight-quick-bar/gym-weight-quick-bar.component';
import { ExerciseHistoryPanelComponent } from '../exercise-history-panel/exercise-history-panel.component';

@Component({
  selector: 'app-workout-session-drawer',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DrawerModule,
    DialogModule,
    CustomExerciseModalComponent,
    ExerciseGalleryDrawerComponent,
    WorkoutMiniBodyMapComponent,
    SetTypeSheetComponent,
    NumericOnlyDirective,
    GymWeightQuickBarComponent,
    ExerciseHistoryPanelComponent
  ],
  templateUrl: './workout-session-drawer.component.html'
})
export class WorkoutSessionDrawerComponent {
  private readonly exerciseApi = inject(ExerciseApiService);
  private readonly themeService = inject(ThemeService);
  private readonly athleteService = inject(AthleteService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly ytEmbedCache = new Map<string, SafeResourceUrl>();
  public readonly activeSession = inject(ActiveWorkoutSessionService);
  private autoAdvanceTimer: any = null;

  constructor() {
    effect(() => {
      const target = this.activeSession.lastAutoAdvanceTarget();
      if (!target) return;
      if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer);
      this.autoAdvanceTimer = setTimeout(() => {
        if (this.inspectedExerciseTempId()) {
          this.jumpToInspectedExerciseIndex(target.toIndex);
        } else if (typeof document !== 'undefined') {
          const el = document.querySelector(`[data-session-ex-idx="${target.toIndex}"]`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 320);
    });
  }
  isYouTubeUrl = isYouTubeUrl;
  getYouTubeThumbnailUrl = getYouTubeThumbnailUrl;

  getYouTubeEmbedSafeUrl(url?: string | null): SafeResourceUrl | null {
    const embedUrl = getYouTubeEmbedUrl(url);
    if (!embedUrl) return null;
    const cached = this.ytEmbedCache.get(embedUrl);
    if (cached) return cached;
    const safe = this.sanitizer.bypassSecurityTrustResourceUrl(embedUrl);
    this.ytEmbedCache.set(embedUrl, safe);
    return safe;
  }

  readonly setTypeLabels = WORKOUT_SET_TYPE_LABELS;
  readonly setTypes: WorkoutSetType[] = ['WARMUP', 'WORKING', 'DROPSET', 'FAILURE', 'AMRAP', 'SUPERSET'];

  // Modales auxiliares dentro de la sesión
  inspectedExerciseTempId = signal<string | null>(null);
  private inspectedExerciseFallback = signal<ActiveSessionExercise | null>(null);
  inspectedExerciseIndex = computed<number>(() => {
    const tempId = this.inspectedExerciseTempId();
    if (!tempId) return -1;
    return this.activeSession.sessionExercises().findIndex((e) => e.tempId === tempId);
  });
  inspectedExercise = computed<ActiveSessionExercise | null>(() => {
    const tempId = this.inspectedExerciseTempId();
    if (!tempId) return null;
    const live = this.activeSession.sessionExercises().find((e) => e.tempId === tempId);
    return live || this.inspectedExerciseFallback();
  });
  inspectedExerciseTab = signal<'log' | 'instructions' | 'history'>('log');
  activeMediaIndex = signal<number>(0);

  inspectedGroupPeers = computed(() => {
    const idx = this.inspectedExerciseIndex();
    const list = this.activeSession.sessionExercises();
    const meta = this.activeSession.sessionGroupMeta();
    const cur = list[idx];
    if (idx < 0 || !cur?.group_id || !meta[idx]?.isGrouped) return [];
    return list
      .map((ex, i) => ({ ex, i, meta: meta[i] }))
      .filter((item) => item.ex.group_id === cur.group_id);
  });
  isDarkMode = this.themeService.isDarkMode;

  isLightMediaOverlay = computed<boolean>(() => {
    if (this.isDarkMode()) return false;
    const list = this.inspectedMediaList();
    if (!list.length) return true;
    const active = list[this.activeMediaIndex()] || list[0];
    return active?.type !== 'youtube';
  });

  inspectedMediaList = computed<Array<{ url: string; rawUrl: string; type: 'youtube' | 'video' | 'image'; isLibrary: boolean }>>(() => {
    const ex = this.inspectedExercise();
    if (!ex) return [];
    const items: Array<{ url: string; rawUrl: string; type: 'youtube' | 'video' | 'image'; isLibrary: boolean }> = [];
    const seen = new Set<string>();

    for (const mUrl of ex.media_urls || []) {
      const trimmed = (mUrl || '').trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      if (isYouTubeUrl(trimmed)) {
        items.push({ url: trimmed, rawUrl: trimmed, type: 'youtube', isLibrary: false });
      } else {
        const resolved = this.getMediaUrl(trimmed);
        items.push({
          url: resolved,
          rawUrl: trimmed,
          type: this.isVideoMediaUrl(resolved) ? 'video' : 'image',
          isLibrary: false,
        });
      }
    }

    const libMedia = ex.gif_url || ex.image_url;
    if (libMedia && !seen.has(libMedia)) {
      const resolved = this.getMediaUrl(libMedia);
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        items.push({
          url: resolved,
          rawUrl: libMedia,
          type: this.isVideoMediaUrl(resolved) ? 'video' : 'image',
          isLibrary: true,
        });
      }
    }

    return items;
  });

  manualRestPickerOpen = signal<boolean>(false);
  manualRestMin = signal<number>(1);
  manualRestSec = signal<number>(30);

  startManualRest(totalSeconds?: number): void {
    const secs =
      totalSeconds !== undefined
        ? Math.max(5, Math.round(totalSeconds))
        : Math.max(5, (Number(this.manualRestMin()) || 0) * 60 + (Number(this.manualRestSec()) || 0));
    this.activeSession.startRestTimer(secs);
    this.manualRestPickerOpen.set(false);
    this.isTimerEditorOpen.set(false);
  }

  openExerciseDetail(ex: ActiveSessionExercise): void {
    this.inspectedExerciseFallback.set(ex);
    this.inspectedExerciseTempId.set(ex.tempId);
    this.inspectedExerciseTab.set('log');
    this.activeMediaIndex.set(0);
    if (
      !ex.is_custom &&
      ex.exercise_api_id &&
      (!ex.image_url || !ex.gif_url || !ex.instruction_steps || ex.instruction_steps.length === 0)
    ) {
      void this.activeSession.hydrateMissingExerciseDetails([ex]);
    }
  }

  closeExerciseDetail(): void {
    this.inspectedExerciseTempId.set(null);
    this.inspectedExerciseFallback.set(null);
    this.inspectedExerciseTab.set('log');
    this.activeMediaIndex.set(0);
  }

  navigateInspectedExercise(delta: -1 | 1): void {
    const list = this.activeSession.sessionExercises();
    const curIdx = this.inspectedExerciseIndex();
    const nextIdx = curIdx + delta;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    this.jumpToInspectedExerciseIndex(nextIdx);
  }

  jumpToInspectedExerciseIndex(targetIdx: number): void {
    const list = this.activeSession.sessionExercises();
    const nextEx = list[targetIdx];
    if (!nextEx) return;
    this.activeSession.dismissNextSupersetPrompt();
    this.inspectedExerciseFallback.set(nextEx);
    this.inspectedExerciseTempId.set(nextEx.tempId);
    this.activeMediaIndex.set(0);
    if (typeof document !== 'undefined') {
      const carousel = document.getElementById('awakin-exercise-media-carousel');
      if (carousel) carousel.scrollTo({ left: 0, behavior: 'auto' });
    }
    if (
      !nextEx.is_custom &&
      nextEx.exercise_api_id &&
      (!nextEx.image_url || !nextEx.gif_url || !nextEx.instruction_steps || nextEx.instruction_steps.length === 0)
    ) {
      void this.activeSession.hydrateMissingExerciseDetails([nextEx]);
    }
  }

  getExerciseCompletedSetsCount(ex: ActiveSessionExercise): number {
    return (ex.sets || []).filter((s) => s.is_completed).length;
  }

  onMediaCarouselScroll(event: Event): void {
    const el = event.target as HTMLElement | null;
    if (!el || !el.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== this.activeMediaIndex()) {
      this.activeMediaIndex.set(idx);
    }
  }

  scrollToMediaSlide(index: number): void {
    this.activeMediaIndex.set(index);
    const container = typeof document !== 'undefined'
      ? document.getElementById('awakin-exercise-media-carousel')
      : null;
    if (!container) return;
    container.scrollTo({ left: index * container.clientWidth, behavior: 'smooth' });
  }

  showAllSessionMuscles = signal<boolean>(false);
  isMuscleCardCollapsed = signal<boolean>(false);
  isCustomModalOpen = signal<boolean>(false);
  isBodyMapPickerOpen = signal<boolean>(false);
  isLibraryPickerOpen = signal<boolean>(false);
  replacingExerciseIndex = signal<number | null>(null);
  replaceTargetMuscle = signal<string | null>(null);
  replaceExerciseName = signal<string | null>(null);
  setSheetVisible = signal<boolean>(false);
  setSheetTarget = signal<{ exIdx: number; setIdx: number; setType: WorkoutSetType; setNumber: number; canDelete: boolean } | null>(null);
  activeWeightTarget = signal<{ exIdx: number; setIdx: number } | null>(null);
  private weightBlurTimer: any = null;

  // Editor de tiempo de sesión (Horas : Minutos, sin AM/PM)
  isTimerEditorOpen = signal<boolean>(false);
  timerEditHours = signal<number>(0);
  timerEditMinutes = signal<number>(0);

  activeWeightExercise = computed(() => {
    const t = this.activeWeightTarget();
    if (!t) return null;
    return this.activeSession.sessionExercises()[t.exIdx] || null;
  });

  activeWeightSet = computed(() => {
    const t = this.activeWeightTarget();
    const ex = this.activeWeightExercise();
    if (!t || !ex) return null;
    return ex.sets[t.setIdx] || null;
  });

  onWeightFocus(exIdx: number, setIdx: number, event?: FocusEvent): void {
    if (this.weightBlurTimer) {
      clearTimeout(this.weightBlurTimer);
      this.weightBlurTimer = null;
    }
    this.activeWeightTarget.set({ exIdx, setIdx });
    const input = event?.target as HTMLInputElement | null;
    if (input && (input.value === '0' || input.value === '')) {
      setTimeout(() => input.select?.(), 0);
    }
  }

  onWeightBlur(): void {
    if (this.weightBlurTimer) clearTimeout(this.weightBlurTimer);
    this.weightBlurTimer = setTimeout(() => {
      this.activeWeightTarget.set(null);
      this.weightBlurTimer = null;
    }, 180);
  }

  applyQuickWeight(weight: number): void {
    if (this.weightBlurTimer) {
      clearTimeout(this.weightBlurTimer);
      this.weightBlurTimer = null;
    }
    const t = this.activeWeightTarget();
    if (!t) return;
    this.activeSession.updateSetWeight(t.exIdx, t.setIdx, weight);
  }

  onSetWeightInput(exIdx: number, setIdx: number, val: any): void {
    this.activeSession.updateSetWeight(exIdx, setIdx, val);
  }

  onSetRepsInput(exIdx: number, setIdx: number, val: any): void {
    this.activeSession.updateSetReps(exIdx, setIdx, val);
  }

  getSetWeightInput(set: ActiveSessionSet): number | null {
    if (set.weight_used > 0 || set._manualWeightEdited) {
      return set.weight_used;
    }
    return null;
  }

  getSetRepsInput(set: ActiveSessionSet): number | null {
    if (!set._manualRepsEdited && !set.is_completed && set.prev_reps != null && set.prev_reps > 0) {
      return null;
    }
    return set.reps_completed;
  }

  getPreviousSetLabel(set: ActiveSessionSet): string {
    if (set.prev_weight == null && (set.prev_reps == null || set.prev_reps <= 0)) {
      return '—';
    }
    const w = set.prev_weight != null ? set.prev_weight : 0;
    const r = set.prev_reps != null && set.prev_reps > 0 ? set.prev_reps : '-';
    return `${w}×${r}`;
  }

  applyPreviousSet(exIdx: number, setIdx: number): void {
    this.activeSession.applyPreviousToSet(exIdx, setIdx);
  }

  formatDurationLabel(totalMinutes: number): string {
    const m = Math.max(1, Math.round(Number(totalMinutes) || 0));
    const hrs = Math.floor(m / 60);
    const rem = m % 60;
    if (hrs > 0) {
      return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
    }
    return `${rem} min`;
  }

  openTimerEditor(): void {
    const totalMins = Math.floor(this.activeSession.elapsedSeconds() / 60);
    this.timerEditHours.set(Math.floor(totalMins / 60));
    this.timerEditMinutes.set(totalMins % 60);
    this.isTimerEditorOpen.set(true);
  }

  applyTimerEdit(): void {
    const hrs = Math.max(0, Math.min(23, Math.round(Number(this.timerEditHours()) || 0)));
    const mins = Math.max(0, Math.min(59, Math.round(Number(this.timerEditMinutes()) || 0)));
    this.activeSession.setElapsedSeconds((hrs * 60 + mins) * 60);
    this.isTimerEditorOpen.set(false);
  }

  applyQuickWeightUnit(unit: 'lb' | 'kg'): void {
    this.activeSession.volumeUnit.set(unit);
    for (const ex of this.activeSession.sessionExercises()) {
      for (const s of ex.sets) {
        s.weight_unit = unit;
      }
    }
    this.activeSession.touchExercises();
  }

  dismissWeightBar(): void {
    this.activeWeightTarget.set(null);
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  getCompactSetDisplay = getCompactSetDisplay;

  openSetTypeSheet(exIdx: number, setIdx: number): void {
    const ex = this.activeSession.sessionExercises()[exIdx];
    const s = ex?.sets?.[setIdx];
    if (!s) return;
    this.setSheetTarget.set({
      exIdx,
      setIdx,
      setType: s.set_type || 'WORKING',
      setNumber: s.set_number,
      canDelete: ex.sets.length > 1,
    });
    this.setSheetVisible.set(true);
  }

  onSetTypeSelected(type: WorkoutSetType): void {
    const t = this.setSheetTarget();
    if (!t) return;
    const ex = this.activeSession.sessionExercises()[t.exIdx];
    if (ex?.sets?.[t.setIdx]) {
      ex.sets[t.setIdx].set_type = type;
      this.activeSession.touchExercises();
    }
  }

  onSetDeletedFromSheet(): void {
    const t = this.setSheetTarget();
    if (!t) return;
    this.activeSession.removeSet(t.exIdx, t.setIdx);
  }
  librarySearchQuery = signal<string>('');
  librarySearchResults = signal<ExerciseSummary[]>([]);
  isSearchingLibrary = signal<boolean>(false);
  private librarySearchTimer: any = null;

  athleteGender = computed<'male' | 'female'>(() => {
    const current = this.athleteService.currentAthlete();
    const raw = (current?.gender || current?.sexo || current?.genero || '').toLowerCase().trim();
    return raw === 'female' || raw === 'f' || raw === 'mujer' || raw === 'femenino' ? 'female' : 'male';
  });

  sessionMuscleBreakdown = computed<WorkoutMuscleLegendItem[]>(() => {
    const exercises = this.activeSession.sessionExercises();
    if (!exercises || exercises.length === 0) return [];
    const map = new Map<string, number>();
    for (const ex of exercises) {
      const setsCount = ex.sets?.length || 1;
      const target = this.translateMuscleName(ex.target_muscle || 'General');
      map.set(target, (map.get(target) || 0) + setsCount);

      const secWeight = Math.max(1, Math.round(setsCount * 0.5));
      for (const sec of ex.secondary_muscles || []) {
        const secKey = this.translateMuscleName(sec);
        if (secKey && secKey !== 'General' && secKey !== target) {
          map.set(secKey, (map.get(secKey) || 0) + secWeight);
        }
      }
    }
    const list = Array.from(map.entries())
      .map(([muscle, sets]) => ({ muscle, sets }))
      .sort((a, b) => b.sets - a.sets);
    if (list.length === 0) return [];
    const primary = this.themeService.kinPrimaryColor();
    const secondary = this.themeService.kinSecondaryColor();
    const maxSets = Math.max(...list.map((i) => i.sets), 1);
    return list.map((item) => {
      const tone = getAwakinSunTone(item.sets, maxSets, primary, secondary);
      return {
        muscle: item.muscle,
        sets: item.sets,
        color: tone.color,
        levelLabel: tone.levelLabel
      };
    });
  });

  async onBodyMapExercisePicked(summary: ExerciseSummary): Promise<void> {
    await this.onBodyMapExercisesPicked([summary]);
  }

  async onBodyMapExercisesPicked(summaries: ExerciseSummary[]): Promise<void> {
    for (const s of summaries) {
      await this.activeSession.addLibraryExercise(s);
    }
    this.isBodyMapPickerOpen.set(false);
  }

  isVideoMediaUrl(url?: string | null): boolean {
    if (!url) return false;
    // Imágenes/GIFs nunca deben renderizarse en <video>, aunque vivan en una carpeta /videos/ (ej: videos/0001.gif)
    if (/\.(gif|png|jpe?g|webp|avif|svg)(\?.*)?$/i.test(url)) return false;
    return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url);
  }

  getMediaUrl(path?: string | null): string {
    if (!path) return '';
    return this.exerciseApi.getMediaUrl(path);
  }

  getExerciseThumb(ex: ActiveSessionExercise): string | null {
    if (ex.media_urls && ex.media_urls.length > 0) {
      const ytThumb = getYouTubeThumbnailUrl(ex.media_urls[0]);
      if (ytThumb) return ytThumb;
      return this.getMediaUrl(ex.media_urls[0]);
    }
    if (ex.image_url) return this.getMediaUrl(ex.image_url);
    if (ex.gif_url) return this.getMediaUrl(ex.gif_url);
    return null;
  }

  translateMuscleName(raw: string | null | undefined): string {
    if (!raw) return 'General';
    const key = raw.toLowerCase().trim();
    const map: Record<string, string> = {
      abs: 'Abdominales',
      'upper back': 'Espalda Superior',
      'lower back': 'Espalda Baja',
      biceps: 'Bíceps',
      triceps: 'Tríceps',
      chest: 'Pecho',
      pectorals: 'Pectorales',
      delts: 'Deltoides',
      shoulders: 'Hombros',
      lats: 'Dorsales',
      quads: 'Cuádriceps',
      quadriceps: 'Cuádriceps',
      hamstrings: 'Isquiosurales',
      calves: 'Pantorrillas',
      glutes: 'Glúteos',
      forearms: 'Antebrazos',
      traps: 'Trapecios',
      trapezius: 'Trapecios',
      adductors: 'Aductores',
      abductors: 'Abductores',
      neck: 'Cuello',
      cardio: 'Cardio',
      waist: 'Cintura / Core'
    };
    return map[key] || (key.charAt(0).toUpperCase() + key.slice(1));
  }

  translateEquipmentName(raw: string | null | undefined): string {
    if (!raw) return 'Peso Corporal';
    return getEquipmentMeta(raw).label;
  }

  // Confirmación explícita de cancelar sesión
  isCancelConfirmOpen = signal<boolean>(false);

  // Paso de finalización (Guardar Log)
  readonly workoutLocationOptions: string[] = [
    'Gimnasio',
    'Casa',
    'Aire libre / Parque',
    'Box / Estudio',
    'Hotel / Viaje',
    'Otro',
  ];
  isFinishStepOpen = signal<boolean>(false);
  finishDurationMinutes = signal<number>(45);
  finishDurationHours = signal<number>(0);
  finishDurationMins = signal<number>(45);
  finishLocation = signal<string>('Gimnasio');
  finishNotes = signal<string>('');
  finishPhotoFile = signal<File | null>(null);
  finishPhotoPreview = signal<string | null>(null);
  isSavingLog = signal<boolean>(false);
  saveError = signal<string | null>(null);
  private wasRunningBeforeFinish = false;

  minimize(): void {
    this.activeSession.minimizeDrawer();
  }

  openCancelConfirm(): void {
    this.isCancelConfirmOpen.set(true);
  }

  confirmCancelSession(): void {
    this.isCancelConfirmOpen.set(false);
    this.isFinishStepOpen.set(false);
    this.finishLocation.set('');
    this.finishNotes.set('');
    this.finishPhotoFile.set(null);
    this.finishPhotoPreview.set(null);
    this.saveError.set(null);
    this.activeSession.cancelSession();
  }

  // Añadir ejercicio desde Librería Awakin
  openLibraryPicker(): void {
    this.isLibraryPickerOpen.set(true);
    if (this.librarySearchResults().length === 0) {
      this.searchLibrary();
    }
  }

  onLibrarySearchInput(): void {
    if (this.librarySearchTimer) clearTimeout(this.librarySearchTimer);
    this.librarySearchTimer = setTimeout(() => this.searchLibrary(), 300);
  }

  searchLibrary(): void {
    this.isSearchingLibrary.set(true);
    this.exerciseApi.searchExercises({
      search: this.librarySearchQuery().trim() || undefined,
      limit: 20
    }).subscribe({
      next: (res) => {
        this.librarySearchResults.set(res.data || []);
        this.isSearchingLibrary.set(false);
      },
      error: () => {
        this.isSearchingLibrary.set(false);
      }
    });
  }

  async addLibraryExercise(summary: ExerciseSummary): Promise<void> {
    await this.activeSession.addLibraryExercise(summary);
    this.isLibraryPickerOpen.set(false);
  }

  openAddExercisePicker(): void {
    this.replacingExerciseIndex.set(null);
    this.replaceTargetMuscle.set(null);
    this.replaceExerciseName.set(null);
    this.isBodyMapPickerOpen.set(true);
  }

  openReplaceExercisePicker(exIdx: number, ex: ActiveSessionExercise): void {
    this.replacingExerciseIndex.set(exIdx);
    this.replaceTargetMuscle.set(ex.target_muscle || null);
    this.replaceExerciseName.set(ex.exercise_name || null);
    this.isBodyMapPickerOpen.set(true);
  }

  async onExerciseReplaced(summary: ExerciseSummary): Promise<void> {
    const idx = this.replacingExerciseIndex();
    this.replacingExerciseIndex.set(null);
    this.replaceTargetMuscle.set(null);
    this.replaceExerciseName.set(null);
    if (idx !== null) {
      await this.activeSession.replaceExerciseWithLibrary(idx, summary);
    }
  }

  onCustomExerciseCreated(ex: ActiveSessionExercise): void {
    this.activeSession.addExercise(ex);
  }

  // Finalizar sesión y guardar en workout_logs
  openFinishStep(): void {
    this.wasRunningBeforeFinish = !this.activeSession.isPaused();
    this.activeSession.pauseTimer();

    const mins = Math.max(1, Math.round(this.activeSession.elapsedSeconds() / 60));
    this.finishDurationMinutes.set(mins);
    this.finishDurationHours.set(Math.floor(mins / 60));
    this.finishDurationMins.set(mins % 60);
    if (!this.finishLocation()) {
      this.finishLocation.set('Gimnasio');
    }
    this.saveError.set(null);
    this.isFinishStepOpen.set(true);
  }

  closeFinishStep(): void {
    this.isFinishStepOpen.set(false);
    if (this.wasRunningBeforeFinish && this.activeSession.hasActiveSession()) {
      this.activeSession.resumeTimer();
    }
    this.wasRunningBeforeFinish = false;
  }

  onFinishDurationPartsChange(hours: any, mins: any): void {
    const h = Math.max(0, Math.min(23, Math.round(Number(hours) || 0)));
    const m = Math.max(0, Math.min(59, Math.round(Number(mins) || 0)));
    this.finishDurationHours.set(h);
    this.finishDurationMins.set(m);
    this.finishDurationMinutes.set(Math.max(1, h * 60 + m));
  }

  onPhotoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const file = input.files[0];
      this.finishPhotoFile.set(file);
      const reader = new FileReader();
      reader.onload = (e: any) => this.finishPhotoPreview.set(e.target.result);
      reader.readAsDataURL(file);
    }
  }

  removePhoto(): void {
    this.finishPhotoFile.set(null);
    this.finishPhotoPreview.set(null);
  }

  async confirmSaveWorkoutLog(): Promise<void> {
    if (this.isSavingLog()) return;
    this.isSavingLog.set(true);
    this.saveError.set(null);

    try {
      await this.activeSession.finishAndSaveSession({
        durationMinutes: this.finishDurationMinutes(),
        location: this.finishLocation(),
        notes: this.finishNotes(),
        photoFile: this.finishPhotoFile()
      });

      this.wasRunningBeforeFinish = false;
      this.isFinishStepOpen.set(false);
      this.finishLocation.set('Gimnasio');
      this.finishNotes.set('');
      this.finishPhotoFile.set(null);
      this.finishPhotoPreview.set(null);
    } catch (err: any) {
      this.saveError.set(err?.message || 'Error guardando entrenamiento.');
    } finally {
      this.isSavingLog.set(false);
    }
  }
}
