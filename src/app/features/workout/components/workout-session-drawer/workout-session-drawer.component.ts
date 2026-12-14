import { Component, computed, signal, inject } from '@angular/core';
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
  inspectedExercise = signal<ActiveSessionExercise | null>(null);
  inspectedExerciseTab = signal<'instructions' | 'history'>('instructions');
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

  // Editor de tiempo de sesión (pausar / ajustar cronómetro tipo Hevy)
  isTimerEditorOpen = signal<boolean>(false);
  timerEditMinutes = signal<number>(0);
  timerEditSeconds = signal<number>(0);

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

  openTimerEditor(): void {
    const sec = this.activeSession.elapsedSeconds();
    this.timerEditMinutes.set(Math.floor(sec / 60));
    this.timerEditSeconds.set(sec % 60);
    this.isTimerEditorOpen.set(true);
  }

  adjustTimerDraft(deltaSeconds: number): void {
    const current = Math.max(0, (Number(this.timerEditMinutes()) || 0) * 60 + (Number(this.timerEditSeconds()) || 0) + deltaSeconds);
    this.timerEditMinutes.set(Math.floor(current / 60));
    this.timerEditSeconds.set(current % 60);
  }

  applyTimerEdit(): void {
    const mins = Math.max(0, Math.round(Number(this.timerEditMinutes()) || 0));
    const secs = Math.max(0, Math.min(59, Math.round(Number(this.timerEditSeconds()) || 0)));
    this.activeSession.setElapsedSeconds(mins * 60 + secs);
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
    return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url) || url.includes('video');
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
  isFinishStepOpen = signal<boolean>(false);
  finishDurationMinutes = signal<number>(45);
  finishLocation = signal<string>('');
  finishNotes = signal<string>('');
  finishPhotoFile = signal<File | null>(null);
  finishPhotoPreview = signal<string | null>(null);
  isSavingLog = signal<boolean>(false);
  saveError = signal<string | null>(null);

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
    const mins = Math.max(1, Math.round(this.activeSession.elapsedSeconds() / 60));
    this.finishDurationMinutes.set(mins);
    this.saveError.set(null);
    this.isFinishStepOpen.set(true);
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

      this.isFinishStepOpen.set(false);
      this.finishLocation.set('');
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
